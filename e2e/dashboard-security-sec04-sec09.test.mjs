import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";

// SEC-04: a user with several user_roles rows must not be locked out (every role lookup picks the
// highest role and limits to one row before .maybeSingle()).
// SEC-09: the dashboard auth edge functions trust exact origins only; Lovable/GPT-Engineer preview
// wildcards are gone and localhost needs ALLOW_NON_PRODUCTION_ORIGINS=true (same as create-order).

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [throttleSource, passkeySource, bodySource, catalog] = await Promise.all([
  read("supabase/functions/dashboard-auth-throttle/index.ts"),
  read("supabase/functions/dashboard-passkey-stepup/index.ts"),
  read("supabase/functions/_shared/requestBody.ts"),
  read("src/dashboard/data/catalog.ts"),
]);
// N-01: the same exact-origin rules for the three other dashboard edge functions.
const [updatePasswordSource, syncHeroSource, aiAssistSource] = await Promise.all([
  read("supabase/functions/dashboard-update-password/index.ts"),
  read("supabase/functions/sync-current-hero/index.ts"),
  read("supabase/functions/dashboard-ai-assist/index.ts"),
]);

function compile(source, require, extra = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  vm.runInNewContext(outputText, {
    exports, require, Request, Response, Headers, ReadableStream,
    TextEncoder, TextDecoder, URL, crypto: webcrypto,
    console: { error() {}, warn() {}, log() {} }, ...extra,
  }, { timeout: 5000 });
  return exports;
}

const bodyModule = compile(bodySource, (specifier) => {
  throw new Error("unexpected reader dependency " + specifier);
});

// Minimal PostgREST-like builder: .maybeSingle() fails like PostgREST (PGRST116) when more than
// one row remains, so a lookup without .limit(1) on a multi-role user is caught.
function tableClient(rowsByTable, calls) {
  return (table) => {
    let rows = [...(rowsByTable[table] ?? [])];
    let mutation = false;
    const steps = [];
    const query = {
      select() { steps.push("select"); return query; },
      delete() { mutation = true; return query; },
      eq(column, value) {
        steps.push("eq");
        if (mutation) return Promise.resolve({ error: null });
        rows = rows.filter((row) => row[column] === undefined || row[column] === value);
        return query;
      },
      order(column, options = {}) {
        steps.push("order:" + column + ":" + (options.ascending === false ? "desc" : "asc"));
        rows.sort((a, b) => String(a[column]).localeCompare(String(b[column])) * (options.ascending === false ? -1 : 1));
        return query;
      },
      limit(n) { steps.push("limit:" + n); rows = rows.slice(0, n); return query; },
      lt() { return Promise.resolve({ error: null }); },
      maybeSingle() {
        calls.push({ type: "table", table, steps });
        if (rows.length > 1) {
          return Promise.resolve({ data: null, error: { code: "PGRST116", message: "multiple rows" } });
        }
        return Promise.resolve({ data: rows[0] ?? null, error: null });
      },
    };
    calls.push({ type: "from", table });
    return query;
  };
}

function throttleHarness({ env = {}, roles = [{ user_id: "staff-1", role: "editor" }] } = {}) {
  let handler;
  const calls = [];
  const client = {
    rpc: async (name, args) => {
      calls.push({ type: "rpc", name, args });
      return { data: { allowed: true, retryAfter: 0, remainingBeforeBlock: 4 }, error: null };
    },
    auth: {
      async getUser() {
        return { data: { user: { id: "staff-1", email: "staff@spacecall.test" } }, error: null };
      },
    },
    from: tableClient({ user_roles: roles }, calls),
  };
  compile(throttleSource, (specifier) => {
    if (specifier.startsWith("jsr:")) return {};
    if (specifier.startsWith("npm:@supabase/supabase-js")) return { createClient: () => client };
    if (specifier === "../_shared/requestBody.ts") return bodyModule;
    throw new Error("unexpected edge dependency " + specifier);
  }, {
    Deno: {
      env: { get: (key) => ({
        SUPABASE_URL: "https://fixture.supabase.co",
        SUPABASE_SERVICE_ROLE_KEY: "test-service-only",
        ...env,
      })[key] },
      serve(fn) { handler = fn; },
    },
  });
  return { handler, calls };
}

function passkeyHarness({ env = {} } = {}) {
  let handler;
  compile(passkeySource, (specifier) => {
    if (specifier.startsWith("jsr:")) return {};
    if (specifier.startsWith("npm:@supabase/supabase-js")) {
      return { createClient: () => { throw new Error("must not create a client in this test"); } };
    }
    if (specifier === "../_shared/requestBody.ts") return bodyModule;
    throw new Error("unexpected edge dependency " + specifier);
  }, {
    // No SUPABASE_URL: an allowed origin gets past the origin check and stops at 503.
    Deno: { env: { get: (key) => env[key] }, serve(fn) { handler = fn; } },
  });
  return { handler };
}

function post(url, origin, body = {}, headers = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.5",
      ...(origin ? { origin } : {}), ...headers },
    body: JSON.stringify(body),
  });
}

const PREVIEW_ORIGINS = [
  "https://preview-1.lovable.app",
  "https://x.lovableproject.com",
  "https://x.lovableproject-dev.com",
  "https://x.gpt-eng.com",
  "https://x.gptengineer.run",
];
const PRODUCTION = ["https://spacecallapp.store", "https://www.spacecallapp.store", "https://app.spacecallapp.store"];
const LOCAL = ["http://localhost:3000", "http://localhost:5173"];
const THROTTLE_URL = "https://fixture.supabase.co/functions/v1/dashboard-auth-throttle";
const PASSKEY_URL = "https://fixture.supabase.co/functions/v1/dashboard-passkey-stepup";
const attempt = { email: "staff@spacecall.test", outcome: "attempt" };

test("SEC-09 throttle: preview wildcard origins are refused, production origins allowed", async () => {
  for (const origin of PREVIEW_ORIGINS) {
    const h = throttleHarness({ env: { ALLOW_NON_PRODUCTION_ORIGINS: "true" } });
    const response = await h.handler(post(THROTTLE_URL, origin, attempt));
    assert.equal(response.status, 403, origin);
    assert.equal((await response.json()).error, "origin_not_allowed");
    assert.equal(response.headers.has("access-control-allow-origin"), false);
    assert.equal(h.calls.length, 0, "no DB call for " + origin);
  }
  for (const origin of PRODUCTION) {
    const h = throttleHarness();
    const response = await h.handler(post(THROTTLE_URL, origin, attempt));
    assert.equal(response.status, 200, origin);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
  }
});

test("SEC-09 throttle: localhost only with ALLOW_NON_PRODUCTION_ORIGINS=true", async () => {
  for (const origin of LOCAL) {
    const closed = await throttleHarness().handler(post(THROTTLE_URL, origin, attempt));
    assert.equal(closed.status, 403, origin);
    const open = await throttleHarness({ env: { ALLOW_NON_PRODUCTION_ORIGINS: " TRUE " } })
      .handler(post(THROTTLE_URL, origin, attempt));
    assert.equal(open.status, 200, origin);
    assert.equal(open.headers.get("access-control-allow-origin"), origin);
  }
});

test("SEC-09 passkey step-up: same origin rules", async () => {
  for (const origin of PREVIEW_ORIGINS) {
    const response = await passkeyHarness({ env: { ALLOW_NON_PRODUCTION_ORIGINS: "true" } })
      .handler(post(PASSKEY_URL, origin));
    assert.equal(response.status, 403, origin);
    assert.equal((await response.json()).error, "origin_not_allowed");
    assert.equal(response.headers.has("access-control-allow-origin"), false);
  }
  for (const origin of PRODUCTION) {
    const response = await passkeyHarness().handler(post(PASSKEY_URL, origin));
    assert.equal(response.status, 503, origin); // passed the origin gate, then no server config
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
  }
  for (const origin of LOCAL) {
    assert.equal((await passkeyHarness().handler(post(PASSKEY_URL, origin))).status, 403, origin);
    const open = await passkeyHarness({ env: { ALLOW_NON_PRODUCTION_ORIGINS: "true" } })
      .handler(post(PASSKEY_URL, origin));
    assert.equal(open.status, 503, origin);
  }
});

test("SEC-09 no preview wildcard remains in the two dashboard auth functions", () => {
  for (const source of [throttleSource, passkeySource]) {
    assert.doesNotMatch(source, /\.lovable\.app|\.lovableproject|\.gpt-eng\.com|\.gptengineer\.run|TRUSTED_PREVIEW_SUFFIXES/);
    assert.match(source, /ALLOW_NON_PRODUCTION_ORIGINS/);
  }
});

test("SEC-04 throttle reset works for a user holding both admin and editor rows", async () => {
  const roles = [
    { user_id: "staff-1", role: "editor" },
    { user_id: "staff-1", role: "admin" },
  ];
  const h = throttleHarness({ roles });
  const response = await h.handler(post(THROTTLE_URL, "https://www.spacecallapp.store",
    { email: "x@spacecall.test", outcome: "success" }, { authorization: "Bearer staff-token" }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).allowed, true);
  const lookup = h.calls.find((call) => call.type === "table" && call.table === "user_roles");
  assert.deepEqual(lookup.steps, ["select", "eq", "order:role:asc", "limit:1"]);
});

test("SEC-04 every user_roles lookup with .maybeSingle() orders by role and limits to one row", () => {
  const lookups = [
    ...[throttleSource, passkeySource, catalog].flatMap((source) =>
      [...source.matchAll(/\.from\("user_roles"\)([\s\S]*?)(?:;|,\n)/g)].map((m) => m[1])),
  ];
  const single = lookups.filter((chain) => chain.includes(".maybeSingle()"));
  assert.equal(single.length, 4, "expected the 4 known single-row role lookups");
  for (const chain of single) {
    assert.match(chain, /\.order\("role", \{ ascending: true \}\)\s*\.limit\(1\)\s*\.maybeSingle\(\)/);
  }
});

// N-01 harnesses: no SUPABASE_URL, so a request that passes the origin gate stops at the
// "server not configured" / missing-bearer step before any client, database or network call.
function n01Harness(source, { env = {} } = {}) {
  let handler;
  compile(source, (specifier) => {
    if (specifier.startsWith("jsr:")) return {};
    if (specifier.startsWith("npm:@supabase/supabase-js")) {
      return { createClient: () => { throw new Error("must not create a client in this test"); } };
    }
    if (specifier === "../_shared/requestBody.ts") return bodyModule;
    if (specifier === "../_shared/trustedHeroSource.ts") {
      return { fetchTrustedHeroImage: async () => { throw new Error("must not fetch in this test"); } };
    }
    if (specifier.startsWith("./")) {
      // dashboard-ai-assist helpers: never reached before the origin gate / config check.
      return new Proxy({}, { get: (_target, name) => name === "DEFAULT_CLOUDFLARE_MODEL"
        ? "fixture-model"
        : () => { throw new Error("must not call " + String(name) + " in this test"); } });
    }
    throw new Error("unexpected edge dependency " + specifier);
  }, {
    Deno: { env: { get: (key) => env[key] }, serve(fn) { handler = fn; } },
    fetch: () => { throw new Error("must not fetch in this test"); },
  });
  return { handler };
}

const N01_FUNCTIONS = [
  ["dashboard-update-password", updatePasswordSource],
  ["sync-current-hero", syncHeroSource],
  ["dashboard-ai-assist", aiAssistSource],
];

test("N-01 three dashboard edge functions refuse preview wildcard and unknown origins", async () => {
  for (const [name, source] of N01_FUNCTIONS) {
    const url = "https://fixture.supabase.co/functions/v1/" + name;
    for (const origin of [...PREVIEW_ORIGINS, "https://attacker.test"]) {
      for (const method of ["POST", "OPTIONS"]) {
        const request = method === "POST"
          ? post(url, origin)
          : new Request(url, { method, headers: { origin } });
        const response = await n01Harness(source, { env: { ALLOW_NON_PRODUCTION_ORIGINS: "true" } })
          .handler(request);
        assert.equal(response.status, 403, name + " " + method + " " + origin);
        assert.equal((await response.json()).error, "origin_not_allowed", name + " " + origin);
        assert.equal(response.headers.has("access-control-allow-origin"), false, name + " " + origin);
      }
    }
  }
});

test("N-01 three dashboard edge functions allow production origins and no-Origin calls", async () => {
  for (const [name, source] of N01_FUNCTIONS) {
    const url = "https://fixture.supabase.co/functions/v1/" + name;
    for (const origin of PRODUCTION) {
      const preflight = await n01Harness(source)
        .handler(new Request(url, { method: "OPTIONS", headers: { origin } }));
      assert.equal(preflight.status, 204, name + " " + origin);
      assert.equal(preflight.headers.get("access-control-allow-origin"), origin, name + " " + origin);
      assert.match(preflight.headers.get("vary") ?? "", /Origin/, name);
      const response = await n01Harness(source).handler(post(url, origin));
      assert.notEqual(response.status, 403, name + " " + origin);
      assert.equal(response.headers.get("access-control-allow-origin"), origin, name + " " + origin);
    }
    // Server-to-server or curl call without an Origin header is not refused by the gate.
    const noOrigin = await n01Harness(source).handler(post(url, null));
    assert.notEqual(noOrigin.status, 403, name + " no Origin");
    assert.equal(noOrigin.headers.has("access-control-allow-origin"), false, name + " no Origin");
  }
});

test("N-01 three dashboard edge functions allow localhost only with ALLOW_NON_PRODUCTION_ORIGINS=true", async () => {
  for (const [name, source] of N01_FUNCTIONS) {
    const url = "https://fixture.supabase.co/functions/v1/" + name;
    for (const origin of LOCAL) {
      const closed = await n01Harness(source).handler(post(url, origin));
      assert.equal(closed.status, 403, name + " " + origin);
      const open = await n01Harness(source, { env: { ALLOW_NON_PRODUCTION_ORIGINS: " TRUE " } })
        .handler(post(url, origin));
      assert.notEqual(open.status, 403, name + " " + origin);
      assert.equal(open.headers.get("access-control-allow-origin"), origin, name + " " + origin);
    }
  }
});

test("N-01 no preview wildcard remains in the three dashboard edge functions", () => {
  for (const [name, source] of N01_FUNCTIONS) {
    assert.doesNotMatch(source, /\.lovable\.app|\.lovableproject|\.gpt-eng\.com|\.gptengineer\.run|TRUSTED_PREVIEW_SUFFIXES|previewSuffixes/, name);
    assert.match(source, /ALLOW_NON_PRODUCTION_ORIGINS/, name);
    assert.match(source, /const PRODUCTION_ORIGINS = new Set\(\[/, name);
  }
  // ai-assist gates the origin before answering a preflight.
  const serve = aiAssistSource.slice(aiAssistSource.indexOf("Deno.serve("));
  assert.ok(serve.indexOf("origin_not_allowed") > 0, "ai-assist has an origin gate");
  assert.ok(serve.indexOf("origin_not_allowed") < serve.indexOf('req.method === "OPTIONS"'),
    "ai-assist origin gate comes before OPTIONS");
});
