// Attack and contract tests for supabase/functions/care-public against a stub
// database. The same handler runs against the real local database in
// e2e/care/care-public.stack.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import { carePublicSource, loadHandler, request, turnstileStub } from "./care/edge-harness.mjs";

const env = {
  SUPABASE_URL: "https://fixture.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-server-only",
  CARE_TURNSTILE_SECRET_KEY: "fixture-turnstile-secret",
};
// Low-entropy on purpose: a fixture, not a credential (Gitleaks generic-api-key).
const goodKey = "k".repeat(32);
const submitBody = (overrides = {}) => ({
  action: "submit",
  payload: { device: { custom_name: "Fan" } },
  idempotency_key: goodKey,
  turnstile_token: "fixture-token",
  ...overrides,
});

function harness({
  rpc = {},
  rateAllowed = true,
  rateError = false,
  turnstile = "pass",
  envOverrides = {},
  settings = { data: null, error: null },
} = {}) {
  const calls = [];
  const db = {
    from: (table) => ({
      select: (columns) => ({
        maybeSingle: async () => {
          calls.push({ name: `from:${table}`, args: { columns } });
          if (typeof settings === "function") return settings();
          return settings;
        },
      }),
    }),
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (name === "consume_edge_rate_limit") {
        return {
          data: [{ allowed: typeof rateAllowed === "function" ? rateAllowed(args) : rateAllowed }],
          error: rateError ? { message: "down" } : null,
        };
      }
      if (name in rpc) return rpc[name](args);
      throw new Error("Unexpected RPC " + name);
    },
  };
  const captcha = turnstileStub(turnstile);
  const handler = loadHandler(carePublicSource, {
    createClient: () => db,
    env: { ...env, ...envOverrides },
    fetch: captcha.fetch,
  });
  const invoke = async (body, headers, path) => {
    const response = await handler(request(body, headers, path));
    return { response, body: response.status === 204 ? null : await response.json() };
  };
  return { invoke, handler, calls, captcha };
}

const rpcNames = (calls) => calls.map((c) => c.name).filter((n) => n !== "consume_edge_rate_limit");

test("untrusted origins are refused before any database call", async () => {
  const h = harness();
  const r = await h.invoke({ action: "catalog" }, { origin: "https://evil.example" });
  assert.equal(r.response.status, 403);
  assert.equal(h.calls.length, 0);
});

const preflight = (h, origin) =>
  h.handler(
    new Request("https://fixture.supabase.co/functions/v1/care-public", {
      method: "OPTIONS",
      headers: { origin },
    }),
  );

test("production origins are allowed and echoed exactly", async () => {
  const h = harness();
  for (const origin of ["https://spacecallapp.store", "https://www.spacecallapp.store"]) {
    const r = await preflight(h, origin);
    assert.equal(r.status, 204, origin);
    assert.equal(r.headers.get("access-control-allow-origin"), origin);
  }
});

test("no hosting suffix is trusted: other apps on shared preview domains are refused", async () => {
  const h = harness();
  for (const origin of [
    "https://attacker.lovable.app",
    "https://anything.lovableproject.com",
    "https://anything.lovableproject-dev.com",
    "https://anything.gpt-eng.com",
    "https://anything.gptengineer.run",
    "https://spacecallapp.store.evil.example",
    "http://spacecallapp.store",
  ]) {
    const r = await preflight(h, origin);
    assert.equal(r.status, 403, origin);
    assert.equal(r.headers.get("access-control-allow-origin"), null, origin);
  }
  assert.equal(h.calls.length, 0);
});

test("extra origins come only as exact https entries in CARE_PUBLIC_ALLOWED_ORIGINS", async () => {
  const h = harness({
    envOverrides: {
      CARE_PUBLIC_ALLOWED_ORIGINS:
        " https://preview-1234.lovable.app , https://staging.example.com/, *.lovable.app, http://plain.example, https://path.example/app",
    },
  });
  for (const origin of ["https://preview-1234.lovable.app", "https://staging.example.com"]) {
    const r = await preflight(h, origin);
    assert.equal(r.status, 204, origin);
    assert.equal(r.headers.get("access-control-allow-origin"), origin);
  }
  for (const origin of [
    "https://other.lovable.app",
    "https://x.lovable.app",
    "http://plain.example",
    "https://path.example",
  ]) {
    assert.equal((await preflight(h, origin)).status, 403, origin);
  }
});

test("only JSON POST is accepted", async () => {
  const h = harness();
  const get = await h.handler(new Request("https://fixture.supabase.co/functions/v1/care-public"));
  assert.equal(get.status, 405);
  const text = await h.invoke("x", { "content-type": "text/plain" });
  assert.equal(text.response.status, 415);
  assert.equal(h.calls.length, 0);
});

test("oversized bodies are refused even with a lying Content-Length", async () => {
  const h = harness();
  const big = JSON.stringify({ action: "track", reference: "x".repeat(30 * 1024) });
  const r = await h.invoke(big, { "content-length": "10" });
  assert.equal(r.response.status, 413);
});

test("the IP bucket is consumed before the body is parsed", async () => {
  const h = harness({ rateAllowed: false });
  const r = await h.invoke("{not json");
  assert.equal(r.response.status, 429);
  assert.ok(r.response.headers.get("retry-after"));
  assert.deepEqual(rpcNames(h.calls), []);
});

test("a failing rate limiter fails closed", async () => {
  const h = harness({ rateError: true });
  const r = await h.invoke({ action: "catalog" });
  assert.equal(r.response.status, 503);
  assert.deepEqual(rpcNames(h.calls), []);
});

test("rate-limit keys use only the gateway IP, hashed", async () => {
  const h = harness({ rpc: { care_public_catalog_internal: () => ({ data: null, error: null }) } });
  await h.invoke({ action: "catalog" }, { "x-forwarded-for": "1.1.1.1" });
  await h.invoke({ action: "catalog" }, { "x-forwarded-for": "2.2.2.2", "x-real-ip": "3.3.3.3" });
  await h.invoke({ action: "catalog" }, { "cf-connecting-ip": "203.0.113.9" });
  const keys = h.calls.filter((c) => c.name === "consume_edge_rate_limit").map((c) => c.args._key);
  assert.equal(keys[0], keys[1], "forged forwarding headers must not open a new bucket");
  assert.notEqual(keys[1], keys[2]);
  for (const key of keys) {
    assert.match(key, /^care-public:ip:[0-9a-f]{64}$/);
    assert.ok(!key.includes("203.0.113.9"));
  }
});

test("catalog: disabled Care reads as not_available", async () => {
  const off = harness({
    rpc: { care_public_catalog_internal: () => ({ data: null, error: null }) },
  });
  assert.equal((await off.invoke({ action: "catalog" })).response.status, 404);
  const on = harness({
    rpc: { care_public_catalog_internal: () => ({ data: { categories: [] }, error: null }) },
  });
  const r = await on.invoke({ action: "catalog" });
  assert.equal(r.response.status, 200);
  assert.deepEqual(r.body, { ok: true, catalog: { categories: [] } });
});

test("track: input is bounded and every miss looks identical", async () => {
  const h = harness({ rpc: { care_public_track_internal: () => ({ data: null, error: null }) } });
  for (const bad of [
    { action: "track" },
    { action: "track", reference: 1, secret: "x" },
    { action: "track", reference: "RC-1", secret: "x".repeat(65) },
    { action: "track", reference: "R".repeat(33), secret: "x" },
  ]) {
    assert.equal((await h.invoke(bad)).response.status, 400);
  }
  assert.deepEqual(rpcNames(h.calls), []);
  const miss = await h.invoke({ action: "track", reference: "RC-AAAA-BBBB", secret: "x" });
  assert.equal(miss.response.status, 404);
  assert.deepEqual(miss.body, { error: "not_found" });
});

test("track: database errors are not echoed", async () => {
  const h = harness({
    rpc: {
      care_public_track_internal: () => ({
        data: null,
        error: { message: "permission denied for table repair_requests", code: "42501" },
      }),
    },
  });
  const r = await h.invoke({ action: "track", reference: "RC-AAAA-BBBB", secret: "x" });
  assert.equal(r.response.status, 503);
  assert.deepEqual(r.body, { error: "temporarily_unavailable" });
});

test("track has its own tighter per-IP bucket", async () => {
  const h = harness({
    rateAllowed: (args) => !args._key.startsWith("care-public:track:"),
    rpc: { care_public_track_internal: () => ({ data: {}, error: null }) },
  });
  const r = await h.invoke({ action: "track", reference: "RC-AAAA-BBBB", secret: "x" });
  assert.equal(r.response.status, 429);
  assert.deepEqual(rpcNames(h.calls), []);
});

test("submit: Turnstile fails closed when the secret is missing", async () => {
  const h = harness({
    envOverrides: { CARE_TURNSTILE_SECRET_KEY: "" },
    rpc: { care_public_submit_internal: () => ({ data: {}, error: null }) },
  });
  const r = await h.invoke(submitBody());
  assert.equal(r.response.status, 503);
  assert.deepEqual(r.body, { error: "captcha_unavailable" });
  assert.deepEqual(rpcNames(h.calls), []);
  assert.equal(h.captcha.calls.length, 0);
});

for (const [outcome, status] of [
  ["fail", 403],
  ["wrong-action", 403],
  ["http-error", 503],
  ["throw", 503],
]) {
  test(`submit: Turnstile outcome "${outcome}" never reaches the database`, async () => {
    const h = harness({
      turnstile: outcome,
      rpc: { care_public_submit_internal: () => ({ data: {}, error: null }) },
    });
    const r = await h.invoke(submitBody());
    assert.equal(r.response.status, status);
    assert.deepEqual(rpcNames(h.calls), []);
  });
}

test("submit: Turnstile is verified server-side with the trusted IP", async () => {
  const h = harness({
    rpc: {
      care_public_submit_internal: () => ({
        data: {
          id: "internal-id",
          reference: "RC-AAAA-BBBB",
          tracking_secret: "S",
          status: "requested",
          replayed: false,
        },
        error: null,
      }),
    },
  });
  await h.invoke(submitBody(), { "cf-connecting-ip": "203.0.113.9" });
  assert.equal(h.captcha.calls.length, 1);
  assert.equal(h.captcha.calls[0].url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  assert.deepEqual(h.captcha.calls[0].form, {
    secret: "fixture-turnstile-secret",
    response: "fixture-token",
    remoteip: "203.0.113.9",
  });
});

test("submit: weak idempotency keys and malformed bodies are refused", async () => {
  const h = harness();
  for (const body of [
    submitBody({ idempotency_key: "short-but-16-chars" }),
    submitBody({ idempotency_key: "a".repeat(31) }),
    submitBody({ idempotency_key: "has spaces in it 0123456789abcdef" }),
    submitBody({ payload: ["x"] }),
    submitBody({ turnstile_token: "" }),
    submitBody({ turnstile_token: "t".repeat(2049) }),
  ]) {
    assert.equal((await h.invoke(body)).response.status, 400);
  }
  assert.equal(h.captcha.calls.length, 0);
});

test("submit: guests see validation codes, never other database errors", async () => {
  const outcomes = {
    care_contact_phone_required: [422, "care_contact_phone_required"],
    care_attribute_required: [422, "care_attribute_required"],
    care_disabled: [404, "not_available"],
    care_idempotency_conflict: [409, "idempotency_conflict"],
    'duplicate key value violates unique constraint "repair_requests_reference_key"': [
      503,
      "temporarily_unavailable",
    ],
    care_permission_denied: [503, "temporarily_unavailable"],
  };
  for (const [message, [status, code]] of Object.entries(outcomes)) {
    const h = harness({
      rpc: {
        care_public_submit_internal: () => ({ data: null, error: { message, code: "P0001" } }),
      },
    });
    const r = await h.invoke(submitBody());
    assert.equal(r.response.status, status, message);
    assert.deepEqual(r.body, { error: code }, message);
  }
});

test("submit: the response is an allowlist (no internal id)", async () => {
  const h = harness({
    rpc: {
      care_public_submit_internal: (args) => {
        // args were built inside the VM realm: compare structurally.
        assert.deepEqual(JSON.parse(JSON.stringify(args)), {
          p_payload: { device: { custom_name: "Fan" } },
          p_idempotency_key: goodKey,
        });
        return {
          data: {
            id: "internal-id",
            reference: "RC-AAAA-BBBB",
            tracking_secret: "SECRET",
            status: "requested",
            replayed: false,
            extra: 1,
          },
          error: null,
        };
      },
    },
  });
  const r = await h.invoke(submitBody());
  assert.equal(r.response.status, 201);
  assert.deepEqual(r.body, {
    ok: true,
    reference: "RC-AAAA-BBBB",
    tracking_secret: "SECRET",
    status: "requested",
    replayed: false,
  });
  assert.equal(r.response.headers.get("cache-control"), "private, no-store, max-age=0");
});

test("submit has a strict hourly per-IP bucket checked before Turnstile", async () => {
  const h = harness({ rateAllowed: (args) => !args._key.startsWith("care-public:submit:") });
  const r = await h.invoke(submitBody());
  assert.equal(r.response.status, 429);
  assert.equal(h.captcha.calls.length, 0);
  const bucket = h.calls.find((c) => c.args?._key?.startsWith("care-public:submit:"));
  assert.equal(bucket.args._window_seconds, 3600);
  assert.equal(bucket.args._limit, 5);
});

test("unknown actions are refused", async () => {
  const h = harness();
  const r = await h.invoke({ action: "list" });
  assert.equal(r.response.status, 400);
  assert.deepEqual(rpcNames(h.calls), []);
});

test("the function is anonymous by config and not yet deployed by CI", async () => {
  const { readFile } = await import("node:fs/promises");
  const config = await readFile(new URL("../supabase/config.toml", import.meta.url), "utf8");
  assert.match(config, /\[functions\.care-public\][^[]*verify_jwt = false/);
  assert.doesNotMatch(carePublicSource, /SUPABASE_ANON_KEY/);
});

test("the only table read is the four settings flags", () => {
  const reads = carePublicSource.match(/\.from\(/g) ?? [];
  assert.equal(reads.length, 1);
  assert.match(
    carePublicSource,
    /\.from\("repair_settings"\)\.select\(FEATURE_FLAGS\)\.maybeSingle\(\)/,
  );
  assert.match(
    carePublicSource,
    /FEATURE_FLAGS =\s*"care_enabled, public_tracking_enabled, guest_submissions_enabled, customer_portal_enabled";/,
  );
});

const FEATURES_PATH = "/functions/v1/care-public/features";
const flags = (overrides = {}) => ({
  data: {
    care_enabled: true,
    public_tracking_enabled: true,
    guest_submissions_enabled: false,
    customer_portal_enabled: true,
    ...overrides,
  },
  error: null,
});

test("features: only the four flags, its own bucket, and all false on error", async () => {
  const h = harness({ settings: flags() });
  const r = await h.invoke("", {}, FEATURES_PATH);
  assert.equal(r.response.status, 200);
  assert.deepEqual(r.body, {
    ok: true,
    features: { tracking: true, guest_requests: false, portal: true },
  });
  const buckets = h.calls.filter((c) => c.name === "consume_edge_rate_limit");
  assert.equal(buckets.length, 1, "only the features bucket");
  assert.match(buckets[0].args._key, /^care-public:features:[0-9a-f]{64}$/);
  assert.equal(buckets[0].args._limit, 300);
  assert.equal(buckets[0].args._window_seconds, 600);

  const off = harness({ settings: flags({ care_enabled: false }) });
  assert.deepEqual((await off.invoke("", {}, FEATURES_PATH)).body.features, {
    tracking: false,
    guest_requests: false,
    portal: false,
  });
  for (const settings of [
    { data: null, error: { message: "permission denied" } },
    { data: null, error: null },
    flags({ public_tracking_enabled: "true" }),
  ]) {
    const failing = harness({ settings });
    const result = await failing.invoke("", {}, FEATURES_PATH);
    assert.equal(result.response.status, 200);
    assert.equal(result.body.features.tracking, false);
  }
  const limited = harness({ settings: flags(), rateAllowed: false });
  const blocked = await limited.invoke("", {}, FEATURES_PATH);
  assert.equal(blocked.response.status, 429);
  assert.ok(!limited.calls.some((c) => c.name === "from:repair_settings"));
});

test("features: the origin check and the method still apply", async () => {
  const h = harness({ settings: flags() });
  assert.equal(
    (await h.invoke("", { origin: "https://evil.example" }, FEATURES_PATH)).response.status,
    403,
  );
  const get = await h.handler(new Request("https://fixture.supabase.co" + FEATURES_PATH));
  assert.equal(get.status, 405);
  assert.equal(h.calls.length, 0);
});

test("submit: attribute errors name the field, and only a clean key", async () => {
  for (const [details, expected] of [
    ["grinder", { error: "care_attribute_required", field: "grinder" }],
    ["x; y", { error: "care_attribute_required" }],
    [null, { error: "care_attribute_required" }],
  ]) {
    const h = harness({
      rpc: {
        care_public_submit_internal: () => ({
          data: null,
          error: { message: "care_attribute_required", code: "22023", details },
        }),
      },
    });
    const r = await h.invoke(submitBody());
    assert.equal(r.response.status, 422);
    assert.deepEqual(r.body, expected, String(details));
  }
  const other = harness({
    rpc: {
      care_public_submit_internal: () => ({
        data: null,
        error: { message: "care_contact_phone_invalid", details: "phone" },
      }),
    },
  });
  assert.deepEqual((await other.invoke(submitBody())).body, {
    error: "care_contact_phone_invalid",
  });
});

test("track: a free-text device name is dropped when a model is known", async () => {
  const device = (model) => ({ brand: "Apple", model, custom_name: "Lina's phone" });
  for (const [model, expected] of [
    ["iPhone 13", null],
    [null, "Lina's phone"],
  ]) {
    const h = harness({
      rpc: {
        care_public_track_internal: () => ({
          data: {
            reference: "RC-AAAA-BBBB",
            status: "received",
            device: device(model),
            timeline: [],
          },
          error: null,
        }),
      },
    });
    const r = await h.invoke({
      action: "track",
      reference: "RC-AAAA-BBBB",
      secret: "S".repeat(24),
    });
    assert.equal(r.response.status, 200);
    assert.equal(r.body.repair.device.custom_name, expected);
  }
});
