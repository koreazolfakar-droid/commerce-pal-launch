// Attack and contract tests for supabase/functions/care-customer against a stub
// database and a stub auth.getUser. The same handler runs against the real
// local database in e2e/care/care-customer.stack.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import { careCustomerSource, loadHandler, request } from "./care/edge-harness.mjs";

const env = {
  SUPABASE_URL: "https://fixture.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-server-only",
};
const path = "/functions/v1/care-customer";
const tokenUser = "11111111-1111-4111-8111-111111111111";
const otherUser = "22222222-2222-4222-8222-222222222222";
// Low-entropy on purpose: fixtures, not credentials (Gitleaks generic-api-key).
const bearer = "fixture-session-token";
const goodKey = "k".repeat(32);
const auth = { authorization: `Bearer ${bearer}`, "cf-connecting-ip": "203.0.113.7" };

const ownerRepair = () => ({
  reference: "SC-R-ABC123",
  status: "in_repair",
  device: { model: "iPhone 15", custom_name: "Lina's phone" },
  contact: {
    name: "Lina",
    phone: "+961 70 123 456",
    email: "lina@example.com",
    preferred_channel: "whatsapp",
  },
  device_identifiers: {
    serial_number: "F2LXK9P0Q1",
    imei: "356938035643809",
    purchase_date: "2025-03-01",
  },
  problem: { description: "Cracked screen" },
});

function harness({
  rpc = {},
  rateAllowed = true,
  rateError = false,
  user = { id: tokenUser, is_anonymous: false },
  authError = null,
  logs,
  sign = async () => {
    throw new Error("Unexpected signing");
  },
} = {}) {
  const calls = [];
  const db = {
    storage: {
      from: (bucket) => ({
        createSignedUrl: async (path, expiresIn) => {
          calls.push({ name: "storage.sign", args: { bucket, path, expiresIn } });
          return sign(bucket, path, expiresIn);
        },
      }),
    },
    auth: {
      getUser: async (token) => {
        calls.push({ name: "auth.getUser", args: { token } });
        return { data: { user: authError ? null : user }, error: authError };
      },
    },
    rpc: async (name, args) => {
      // Copied out of the handler's VM realm so deepStrictEqual compares values.
      calls.push({ name, args: JSON.parse(JSON.stringify(args)) });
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
  const handler = loadHandler(careCustomerSource, {
    createClient: () => db,
    env,
    console: logs,
  });
  const invoke = async (body, headers = auth) => {
    const response = await handler(request(body, headers, path));
    return { response, body: response.status === 204 ? null : await response.json() };
  };
  return { invoke, handler, calls };
}

const rpcCalls = (calls) =>
  calls.filter(
    (c) =>
      c.name !== "consume_edge_rate_limit" &&
      c.name !== "auth.getUser" &&
      c.name !== "storage.sign",
  );
const signCalls = (calls) => calls.filter((c) => c.name === "storage.sign");
const rateKeys = (calls) =>
  calls.filter((c) => c.name === "consume_edge_rate_limit").map((c) => c.args);

test("untrusted origins are refused before any auth or database call", async () => {
  const h = harness();
  const r = await h.invoke({ action: "list" }, { ...auth, origin: "https://evil.example" });
  assert.equal(r.response.status, 403);
  assert.equal(r.body.error, "origin_not_allowed");
  assert.equal(h.calls.length, 0);
});

test("only POST with JSON is accepted, with private no-store responses", async () => {
  const h = harness();
  const get = await h.handler(
    new Request("https://fixture.supabase.co" + path, { method: "GET", headers: auth }),
  );
  assert.equal(get.status, 405);
  const text = await h.handler(
    new Request("https://fixture.supabase.co" + path, {
      method: "POST",
      headers: { ...auth, "content-type": "text/plain" },
      body: "{}",
    }),
  );
  assert.equal(text.status, 415);
  assert.match(text.headers.get("cache-control"), /private, no-store/);
  assert.equal(h.calls.length, 0);
});

test("no bearer token: 401 authentication_required, and getUser is not called", async () => {
  const h = harness();
  const r = await h.invoke({ action: "list" }, { "cf-connecting-ip": "203.0.113.7" });
  assert.equal(r.response.status, 401);
  assert.equal(r.body.error, "authentication_required");
  assert.equal(h.calls.length, 0);
});

test("an invalid session: 401 invalid_session", async () => {
  const h = harness({ authError: { message: "invalid JWT" } });
  const r = await h.invoke({ action: "list" });
  assert.equal(r.response.status, 401);
  assert.equal(r.body.error, "invalid_session");
  assert.deepEqual(
    h.calls.map((c) => c.name),
    ["auth.getUser"],
  );
  assert.equal(h.calls[0].args.token, bearer);
});

test("anonymous users: 403 account_required, no database call", async () => {
  const h = harness({ user: { id: tokenUser, is_anonymous: true } });
  const r = await h.invoke({ action: "list" });
  assert.equal(r.response.status, 403);
  assert.equal(r.body.error, "account_required");
  assert.deepEqual(
    h.calls.map((c) => c.name),
    ["auth.getUser"],
  );
});

test("the user id comes only from the verified token", async () => {
  const spoof = { user_id: otherUser, p_user_id: otherUser, customer_user_id: otherUser };
  const h = harness({
    rpc: {
      care_customer_repairs_internal: async () => ({
        data: { summary: {}, rows: [] },
        error: null,
      }),
      care_customer_repair_internal: async () => ({ data: ownerRepair(), error: null }),
      care_customer_submit_internal: async () => ({
        data: { reference: "SC-R-1", status: "requested", replayed: false },
        error: null,
      }),
      care_claim_repair_internal: async () => ({
        data: { reference: "SC-R-1", claimed: true, already_owned: false },
        error: null,
      }),
    },
  });
  await h.invoke({ action: "list", filter: "all", page: 0, ...spoof });
  await h.invoke({ action: "get", reference: "SC-R-1", ...spoof });
  await h.invoke({
    action: "submit",
    payload: { ...spoof, contact: { phone: "1" } },
    idempotency_key: goodKey,
    ...spoof,
  });
  await h.invoke({ action: "claim", reference: "SC-R-1", code: "ABCD-EFGH", ...spoof });
  const calls = rpcCalls(h.calls);
  assert.equal(calls.length, 4);
  for (const call of calls) assert.equal(call.args.p_user_id, tokenUser, call.name);
  for (const rate of rateKeys(h.calls)) assert.doesNotMatch(rate._key, new RegExp(otherUser));
});

test("the per-user bucket is consumed before the body is parsed", async () => {
  const h = harness({ rateAllowed: false });
  const r = await h.invoke("{not json");
  assert.equal(r.response.status, 429);
  assert.equal(r.body.error, "rate_limited");
  assert.ok(Number(r.response.headers.get("retry-after")) >= 1);
  assert.deepEqual(rateKeys(h.calls), [
    { _key: `care-customer:user:${tokenUser}`, _window_seconds: 600, _limit: 120 },
  ]);
  assert.equal(rpcCalls(h.calls).length, 0);
});

test("submit and claim also use their own per-user and per-IP buckets", async () => {
  const h = harness({
    rpc: {
      care_customer_submit_internal: async () => ({
        data: { reference: "SC-R-1", status: "requested", replayed: false },
        error: null,
      }),
      care_claim_repair_internal: async () => ({
        data: { reference: "SC-R-1", claimed: true, already_owned: false },
        error: null,
      }),
    },
  });
  await h.invoke({ action: "submit", payload: {}, idempotency_key: goodKey });
  const submitKeys = rateKeys(h.calls);
  h.calls.length = 0;
  await h.invoke({ action: "claim", reference: "SC-R-1", code: "ABCD-EFGH" });
  const claimKeys = rateKeys(h.calls);
  const ipHash = submitKeys[2]._key.split(":").at(-1);
  assert.match(ipHash, /^[0-9a-f]{64}$/, "the IP is hashed, never stored in the key");
  assert.deepEqual(submitKeys, [
    { _key: `care-customer:user:${tokenUser}`, _window_seconds: 600, _limit: 120 },
    { _key: `care-customer:submit:${tokenUser}`, _window_seconds: 3600, _limit: 5 },
    { _key: `care-customer:submit-ip:${ipHash}`, _window_seconds: 3600, _limit: 10 },
  ]);
  assert.deepEqual(claimKeys, [
    { _key: `care-customer:user:${tokenUser}`, _window_seconds: 600, _limit: 120 },
    { _key: `care-customer:claim:${tokenUser}`, _window_seconds: 3600, _limit: 20 },
    { _key: `care-customer:claim-ip:${ipHash}`, _window_seconds: 3600, _limit: 30 },
  ]);
});

test("a full per-IP submit bucket stops the request before the database", async () => {
  const h = harness({ rateAllowed: (args) => !args._key.includes(":submit-ip:") });
  const r = await h.invoke({ action: "submit", payload: {}, idempotency_key: goodKey });
  assert.equal(r.response.status, 429);
  assert.equal(rpcCalls(h.calls).length, 0);
});

test("a failing rate limiter fails closed", async () => {
  const h = harness({ rateError: true });
  const r = await h.invoke({ action: "list" });
  assert.equal(r.response.status, 503);
  assert.equal(r.body.error, "temporarily_unavailable");
  assert.equal(rpcCalls(h.calls).length, 0);
});

test("list validates filter and page", async () => {
  const h = harness({
    rpc: {
      care_customer_repairs_internal: async () => ({
        data: {
          summary: { total: 1 },
          rows: [{ reference: "SC-R-1", device: { model: "X", custom_name: "secret" } }],
        },
        error: null,
      }),
    },
  });
  for (const bad of [{ filter: "x" }, { page: -1 }, { page: 1.5 }, { page: "2" }]) {
    const r = await h.invoke({ action: "list", ...bad });
    assert.equal(r.response.status, 400, JSON.stringify(bad));
    assert.equal(r.body.error, "invalid_request");
  }
  assert.equal(rpcCalls(h.calls).length, 0);
  const r = await h.invoke({ action: "list", filter: "ready_for_pickup", page: 3 });
  assert.equal(r.response.status, 200);
  const [call] = rpcCalls(h.calls);
  assert.deepEqual(call.args, {
    p_user_id: tokenUser,
    p_filter: "ready_for_pickup",
    p_limit: 20,
    p_offset: 60,
  });
  assert.deepEqual(r.body.summary, { total: 1 });
  assert.equal(r.body.rows[0].device.custom_name, null, "a named model hides the free text");
  assert.equal(r.body.page_size, 20);
});

test("get: someone else's repair looks like not found", async () => {
  const h = harness({
    rpc: { care_customer_repair_internal: async () => ({ data: null, error: null }) },
  });
  const r = await h.invoke({ action: "get", reference: "SC-R-ABC123" });
  assert.equal(r.response.status, 404);
  assert.deepEqual(r.body, { error: "not_found" });
  for (const bad of [{}, { reference: "" }, { reference: "x".repeat(33) }, { reference: 7 }]) {
    const b = await h.invoke({ action: "get", ...bad });
    assert.equal(b.response.status, 400, JSON.stringify(bad));
  }
});

test("get: the owner view is masked on the server", async () => {
  const h = harness({
    rpc: { care_customer_repair_internal: async () => ({ data: ownerRepair(), error: null }) },
  });
  const r = await h.invoke({ action: "get", reference: "SC-R-ABC123" });
  assert.equal(r.response.status, 200);
  const { repair } = r.body;
  assert.equal(repair.contact.phone, "•••456");
  assert.equal(repair.contact.email, "l•••@example.com");
  assert.equal(repair.contact.name, "Lina");
  assert.equal(repair.contact.preferred_channel, "whatsapp");
  assert.equal(repair.device_identifiers.imei, "•••3809");
  assert.equal(repair.device_identifiers.serial_number, "•••P0Q1");
  assert.equal("purchase_date" in repair.device_identifiers, false);
  assert.equal(repair.problem.description, "Cracked screen");
  const text = JSON.stringify(r.body);
  for (const secret of ["123 456", "lina@", "356938035643809", "F2LXK9", "2025-03-01"]) {
    assert.equal(text.includes(secret), false, `${secret} must not leave the server`);
  }
});

test("get: short identifiers and missing contact details stay hidden", async () => {
  const repair = ownerRepair();
  repair.contact = { name: "Ali", phone: null, email: "", preferred_channel: "call" };
  repair.device_identifiers = { serial_number: "AB12", imei: null };
  const h = harness({
    rpc: { care_customer_repair_internal: async () => ({ data: repair, error: null }) },
  });
  const r = await h.invoke({ action: "get", reference: "SC-R-ABC123" });
  assert.equal(r.body.repair.contact.phone, null);
  assert.equal(r.body.repair.contact.email, null);
  assert.equal(r.body.repair.device_identifiers.serial_number, "•••");
  assert.equal(r.body.repair.device_identifiers.imei, null);
});

test("submit never returns the tracking code", async () => {
  const h = harness({
    rpc: {
      care_customer_submit_internal: async (args) => ({
        data: {
          id: "33333333-3333-4333-8333-333333333333",
          reference: "SC-R-NEW1",
          status: "requested",
          tracking_secret: "SECRET-CODE-1234",
          replayed: args.p_idempotency_key === "r".repeat(40),
        },
        error: null,
      }),
    },
  });
  const r = await h.invoke({ action: "submit", payload: { a: 1 }, idempotency_key: goodKey });
  assert.equal(r.response.status, 201);
  assert.deepEqual(Object.keys(r.body).sort(), ["ok", "reference", "replayed", "status"]);
  assert.deepEqual(r.body, {
    ok: true,
    reference: "SC-R-NEW1",
    status: "requested",
    replayed: false,
  });
  const replay = await h.invoke({
    action: "submit",
    payload: { a: 1 },
    idempotency_key: "r".repeat(40),
  });
  assert.equal(replay.response.status, 200);
  assert.equal(replay.body.replayed, true);
  assert.equal(JSON.stringify(replay.body).includes("SECRET"), false);
  const [call] = rpcCalls(h.calls);
  assert.deepEqual(call.args, {
    p_user_id: tokenUser,
    p_payload: { a: 1 },
    p_idempotency_key: goodKey,
  });
});

test("submit refuses a malformed payload or idempotency key before the database", async () => {
  const h = harness();
  for (const bad of [
    { payload: [], idempotency_key: goodKey },
    { payload: null, idempotency_key: goodKey },
    { payload: {}, idempotency_key: "short" },
    { payload: {}, idempotency_key: "k".repeat(31) },
    { payload: {}, idempotency_key: "k".repeat(129) },
    { payload: {}, idempotency_key: "k".repeat(31) + "!" },
    { payload: {} },
  ]) {
    const r = await h.invoke({ action: "submit", ...bad });
    assert.equal(r.response.status, 400, JSON.stringify(bad).slice(0, 60));
    assert.equal(r.body.error, "invalid_request");
  }
  assert.equal(rpcCalls(h.calls).length, 0);
});

test("submit: validation codes and field pass through, other errors are generic", async () => {
  const failWith = (error) =>
    harness({ rpc: { care_customer_submit_internal: async () => ({ data: null, error }) } });
  const send = (h) => h.invoke({ action: "submit", payload: {}, idempotency_key: goodKey });

  let r = await send(failWith({ message: "care_contact_phone_invalid", code: "22023" }));
  assert.equal(r.response.status, 422);
  assert.deepEqual(r.body, { error: "care_contact_phone_invalid" });

  r = await send(
    failWith({ message: "care_attribute_required", code: "22023", details: "battery_health" }),
  );
  assert.deepEqual(r.body, { error: "care_attribute_required", field: "battery_health" });

  r = await send(
    failWith({ message: "care_attribute_required", details: "DROP TABLE; --", code: "22023" }),
  );
  assert.deepEqual(r.body, { error: "care_attribute_required" }, "only a clean key is echoed");

  r = await send(failWith({ message: "care_disabled", code: "55000" }));
  assert.equal(r.response.status, 404);
  assert.deepEqual(r.body, { error: "not_available" });

  r = await send(failWith({ message: "care_idempotency_conflict", code: "23505" }));
  assert.equal(r.response.status, 409);
  assert.deepEqual(r.body, { error: "idempotency_conflict" });

  r = await send(failWith({ message: "care_authentication_required", code: "42501" }));
  assert.equal(r.response.status, 401);
  assert.deepEqual(r.body, { error: "invalid_session" });

  r = await send(
    failWith({ message: 'relation "private.x" does not exist at SECRET', code: "42P01" }),
  );
  assert.equal(r.response.status, 503);
  assert.deepEqual(r.body, { error: "temporarily_unavailable" });
});

test("each portal flag off reads as not_available on every action", async () => {
  const off = async () => ({ data: null, error: { message: "care_disabled", code: "55000" } });
  const h = harness({
    rpc: {
      care_customer_repairs_internal: off,
      care_customer_repair_internal: off,
      care_customer_submit_internal: off,
      care_claim_repair_internal: off,
    },
  });
  for (const body of [
    { action: "list" },
    { action: "get", reference: "SC-R-1" },
    { action: "submit", payload: {}, idempotency_key: goodKey },
    { action: "claim", reference: "SC-R-1", code: "ABCD" },
  ]) {
    const r = await h.invoke(body);
    assert.equal(r.response.status, 404, body.action);
    assert.deepEqual(r.body, { error: "not_available" });
  }
});

test("claim: every failure looks the same", async () => {
  const h = harness({
    rpc: { care_claim_repair_internal: async () => ({ data: null, error: null }) },
  });
  const r = await h.invoke({ action: "claim", reference: "SC-R-1", code: "WRONG-CODE" });
  assert.equal(r.response.status, 404);
  assert.deepEqual(r.body, { error: "not_found" });
  for (const bad of [
    { reference: "x".repeat(33), code: "ABCD" },
    { reference: "SC-R-1", code: "c".repeat(65) },
    { reference: "SC-R-1" },
    { reference: "", code: "ABCD" },
    { reference: "SC-R-1", code: 1234 },
  ]) {
    const b = await h.invoke({ action: "claim", ...bad });
    assert.equal(b.response.status, 400, JSON.stringify(bad).slice(0, 60));
    assert.equal(b.body.error, "invalid_request");
  }
  assert.equal(rpcCalls(h.calls).length, 1);
  assert.deepEqual(rpcCalls(h.calls)[0].args, {
    p_user_id: tokenUser,
    p_reference: "SC-R-1",
    p_secret: "WRONG-CODE",
  });
});

test("claim success reports claimed or already owned", async () => {
  const h = harness({
    rpc: {
      care_claim_repair_internal: async () => ({
        data: { reference: "SC-R-1", claimed: false, already_owned: true, extra: "x" },
        error: null,
      }),
    },
  });
  const r = await h.invoke({ action: "claim", reference: "SC-R-1", code: "ABCD" });
  assert.equal(r.response.status, 200);
  assert.deepEqual(r.body, { ok: true, reference: "SC-R-1", claimed: false, already_owned: true });
});

test("unknown actions are refused", async () => {
  const h = harness();
  const r = await h.invoke({ action: "delete" });
  assert.equal(r.response.status, 400);
  assert.equal(r.body.error, "unknown_action");
  assert.equal(rpcCalls(h.calls).length, 0);
});

test("bodies over 8 KB (list) and 24 KB (submit) are refused", async () => {
  const h = harness({
    rpc: {
      care_customer_submit_internal: async () => ({
        data: { reference: "SC-R-1", status: "requested", replayed: false },
        error: null,
      }),
    },
  });
  const pad = (n) => "x".repeat(n);
  let r = await h.invoke({ action: "list", pad: pad(9 * 1024) });
  assert.equal(r.response.status, 413);
  r = await h.invoke({ action: "claim", reference: "SC-R-1", code: "A", pad: pad(9 * 1024) });
  assert.equal(r.response.status, 413);
  r = await h.invoke({
    action: "submit",
    payload: { pad: pad(20 * 1024) },
    idempotency_key: goodKey,
  });
  assert.equal(r.response.status, 201, "a 20 KB request is within the submit limit");
  r = await h.invoke({
    action: "submit",
    payload: { pad: pad(25 * 1024) },
    idempotency_key: goodKey,
  });
  assert.equal(r.response.status, 413);
  assert.equal(rpcCalls(h.calls).length, 1);
});

test("logs never contain the token, the code or the payload", async () => {
  const lines = [];
  const capture = (...args) => lines.push(args.map(String).join(" "));
  const logs = { log: capture, warn: capture, error: capture, info: capture, debug: capture };
  const failure = async () => ({
    data: null,
    error: { message: "boom SECRET-CODE-9 +96170123456", code: "XX000" },
  });
  const h = harness({
    logs,
    rpc: {
      care_customer_submit_internal: failure,
      care_claim_repair_internal: failure,
      care_customer_repair_internal: failure,
      care_customer_repairs_internal: failure,
    },
  });
  await h.invoke({
    action: "submit",
    payload: { contact: { phone: "+96170123456" } },
    idempotency_key: goodKey,
  });
  await h.invoke({ action: "claim", reference: "SC-R-1", code: "SECRET-CODE-9" });
  await h.invoke({ action: "get", reference: "SC-R-1" });
  await h.invoke({ action: "list" });
  const harnessRate = harness({ logs, rateError: true });
  await harnessRate.invoke({ action: "claim", reference: "SC-R-1", code: "SECRET-CODE-9" });
  assert.ok(lines.length > 0, "failures are logged");
  const all = lines.join("\n");
  for (const secret of [bearer, "SECRET-CODE-9", "96170123456", goodKey]) {
    assert.equal(all.includes(secret), false, `${secret} must not be logged`);
  }
});

test("the source never puts the tracking code into a URL or reads a user id from the body", () => {
  assert.doesNotMatch(careCustomerSource, /tracking_secret\s*[:,]/);
  assert.doesNotMatch(careCustomerSource, /searchParams|URLSearchParams/);
  assert.doesNotMatch(careCustomerSource, /body\??\.(user_id|p_user_id|userId)/);
});

// ---------------------------------------------------------------------------
// Phase 3B: files the shop shared with the customer
// ---------------------------------------------------------------------------

const fileId = "33333333-3333-4333-8333-333333333333";
const filePath = `repairs/44444444-4444-4444-8444-444444444444/${fileId}.jpg`;
const signedUrl = `https://fixture.supabase.co/storage/v1/object/sign/repair-private/${filePath}?token=fixture-signed`;

test("attachment: the reference and the id are checked before the database", async () => {
  const h = harness();
  for (const bad of [
    { reference: "SC-R-1" },
    { reference: "SC-R-1", attachment_id: "not-a-uuid" },
    { reference: "SC-R-1", attachment_id: `${fileId}x` },
    { reference: "SC-R-1", attachment_id: 42 },
    { reference: "x".repeat(33), attachment_id: fileId },
    { attachment_id: fileId },
  ]) {
    const r = await h.invoke({ action: "attachment", ...bad });
    assert.equal(r.response.status, 400, JSON.stringify(bad).slice(0, 60));
    assert.equal(r.body.error, "invalid_request");
  }
  assert.equal(rpcCalls(h.calls).length, 0);
  assert.equal(signCalls(h.calls).length, 0);
});

test("attachment: not yours, not shared or missing is one 404, and nothing is signed", async () => {
  const h = harness({
    rpc: { care_customer_attachment_internal: async () => ({ data: null, error: null }) },
  });
  const r = await h.invoke({ action: "attachment", reference: "SC-R-1", attachment_id: fileId });
  assert.equal(r.response.status, 404);
  assert.deepEqual(r.body, { error: "not_found" });
  assert.deepEqual(rpcCalls(h.calls)[0], {
    name: "care_customer_attachment_internal",
    args: { p_user_id: tokenUser, p_reference: "SC-R-1", p_attachment_id: fileId },
  });
  assert.equal(signCalls(h.calls).length, 0);
});

test("attachment: the owner's shared file gets a 5-minute signed link, never the path", async () => {
  const h = harness({
    rpc: {
      care_customer_attachment_internal: async () => ({
        data: { storage_path: filePath, mime_type: "image/jpeg" },
        error: null,
      }),
    },
    sign: async () => ({ data: { signedUrl }, error: null }),
  });
  const r = await h.invoke({ action: "attachment", reference: "SC-R-1", attachment_id: fileId });
  assert.equal(r.response.status, 200);
  assert.deepEqual(r.body, {
    ok: true,
    url: signedUrl,
    expires_in: 300,
    mime_type: "image/jpeg",
  });
  assert.match(r.response.headers.get("cache-control"), /private, no-store/);
  assert.deepEqual(signCalls(h.calls)[0].args, {
    bucket: "repair-private",
    path: filePath,
    expiresIn: 300,
  });
  assert.ok(!("storage_path" in r.body));
});

test("attachment: a malformed answer or a signing failure is generic and logs no path or link", async () => {
  const lines = [];
  const capture = (...args) => lines.push(args.map(String).join(" "));
  const logs = { log: capture, warn: capture, error: capture, info: capture, debug: capture };
  const found = async () => ({
    data: { storage_path: filePath, mime_type: "image/jpeg" },
    error: null,
  });
  for (const sign of [
    async () => ({ data: null, error: { message: `cannot sign ${filePath}` } }),
    async () => ({ data: { signedUrl: "" }, error: null }),
    async () => {
      throw new Error(`network ${signedUrl}`);
    },
  ]) {
    const h = harness({ logs, rpc: { care_customer_attachment_internal: found }, sign });
    const r = await h.invoke({ action: "attachment", reference: "SC-R-1", attachment_id: fileId });
    assert.equal(r.response.status, 503);
    assert.deepEqual(r.body, { error: "temporarily_unavailable" });
  }
  const odd = harness({
    logs,
    rpc: {
      care_customer_attachment_internal: async () => ({
        data: { mime_type: "image/jpeg" },
        error: null,
      }),
    },
  });
  const r = await odd.invoke({ action: "attachment", reference: "SC-R-1", attachment_id: fileId });
  assert.equal(r.response.status, 503);
  assert.equal(signCalls(odd.calls).length, 0);
  assert.ok(lines.length > 0, "failures are logged");
  const all = lines.join("\n");
  for (const secret of [filePath, signedUrl, "fixture-signed", bearer]) {
    assert.equal(all.includes(secret), false, `${secret} must not be logged`);
  }
});

test("attachment: the portal off reads as not_available", async () => {
  const h = harness({
    rpc: {
      care_customer_attachment_internal: async () => ({
        data: null,
        error: { message: "care_disabled", code: "55000" },
      }),
    },
  });
  const r = await h.invoke({ action: "attachment", reference: "SC-R-1", attachment_id: fileId });
  assert.equal(r.response.status, 404);
  assert.deepEqual(r.body, { error: "not_available" });
  assert.equal(signCalls(h.calls).length, 0);
});
