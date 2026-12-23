import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// The passkey step-up "status" call runs on every dashboard open. The function
// runs near the user while Auth and the database are in Sydney, so its reads
// must run together, and only be trusted after the session is validated.
const source = await readFile(
  new URL("../supabase/functions/dashboard-passkey-stepup/index.ts", import.meta.url),
  "utf8",
);
const js = ts.transpileModule(source.replace(/^import[\s\S]*?;\s*$/gm, ""), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

const USER = "11111111-1111-4111-8111-111111111111";
const SESSION = "22222222-2222-4222-8222-222222222222";
const DELAY = 40;
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (claims) => `${b64({ alg: "HS256" })}.${b64(claims)}.sig`;

class RequestBodyTooLargeError extends Error {}
async function readBoundedText(request) {
  return request.text();
}

function load({ validUser = USER, role = "editor", assuranceExpires = "2999-01-01T00:00:00Z" } = {}) {
  const calls = [];
  const wait = () => new Promise((resolve) => setTimeout(resolve, DELAY));
  const query = (table) => {
    const filters = {};
    const builder = {
      select: () => builder,
      eq: (column, value) => ((filters[column] = value), builder),
      gt: () => builder,
      async maybeSingle() {
        calls.push({ name: table, at: Date.now(), filters: { ...filters } });
        await wait();
        if (table === "user_roles") return { data: role ? { role } : null, error: null };
        return { data: assuranceExpires ? { expires_at: assuranceExpires } : null, error: null };
      },
    };
    return builder;
  };
  const admin = {
    auth: {
      async getUser() {
        calls.push({ name: "getUser", at: Date.now() });
        await wait();
        return validUser
          ? { data: { user: { id: validUser } }, error: null }
          : { data: { user: null }, error: { message: "invalid" } };
      },
    },
    from: query,
  };
  let handler;
  const Deno = {
    serve: (fn) => (handler = fn),
    env: { get: (key) => ({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" })[key] },
  };
  new Function("exports", "Deno", "createClient", "readBoundedText", "RequestBodyTooLargeError", js)(
    {},
    Deno,
    () => admin,
    readBoundedText,
    RequestBodyTooLargeError,
  );
  const call = async (body, claims = { sub: USER, session_id: SESSION }) => {
    const response = await handler(
      new Request("https://x/functions/v1/dashboard-passkey-stepup", {
        method: "POST",
        headers: { authorization: `Bearer ${token(claims)}`, origin: "https://spacecallapp.store" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );
    return { status: response.status, json: await response.json() };
  };
  return { call, calls };
}

test("status reads run together: one round trip instead of three", async () => {
  const { call, calls } = load();
  await call({ action: "status" }); // warm up the runtime, then time a real call
  calls.length = 0;
  const t0 = Date.now();
  const result = await call({ action: "status" });
  const elapsed = Date.now() - t0;
  assert.deepEqual(result, { status: 200, json: { ok: true, ready: true } });
  assert.deepEqual(calls.map((c) => c.name).sort(), [
    "dashboard_passkey_session_assurance",
    "getUser",
    "user_roles",
  ]);
  const starts = calls.map((c) => c.at);
  assert.ok(Math.max(...starts) - Math.min(...starts) < DELAY / 2, "all three start together");
  assert.ok(elapsed < DELAY * 2, `expected one round trip, took ${elapsed} ms`);
  const assurance = calls.find((c) => c.name === "dashboard_passkey_session_assurance");
  assert.deepEqual(assurance.filters, { session_id: SESSION, user_id: USER });
});

test("status without assurance is not ready", async () => {
  const { call } = load({ assuranceExpires: null });
  assert.deepEqual(await call({ action: "status" }), { status: 200, json: { ok: true, ready: false } });
});

test("an invalid session never returns step-up status", async () => {
  const { call } = load({ validUser: null });
  assert.deepEqual(await call({ action: "status" }), {
    status: 401,
    json: { error: "authentication_required" },
  });
});

test("a token whose sub is not the validated user is rejected", async () => {
  const other = "33333333-3333-4333-8333-333333333333";
  const { call } = load({ validUser: other });
  assert.deepEqual(await call({ action: "status" }), { status: 401, json: { error: "invalid_session" } });
});

test("a token without a session id is rejected", async () => {
  const { call } = load();
  assert.deepEqual(await call({ action: "status" }, { sub: USER }), {
    status: 401,
    json: { error: "invalid_session" },
  });
});

test("non-staff users are refused before any step-up result", async () => {
  for (const role of [null, "customer"]) {
    const { call } = load({ role });
    assert.deepEqual(await call({ action: "status" }), {
      status: 403,
      json: { error: "dashboard_access_required" },
    });
  }
});

test("a malformed body is reported only after authentication and role checks", async () => {
  assert.deepEqual(await load({ validUser: null }).call("not json"), {
    status: 401,
    json: { error: "authentication_required" },
  });
  assert.deepEqual(await load({ role: null }).call("not json"), {
    status: 403,
    json: { error: "dashboard_access_required" },
  });
  assert.deepEqual(await load().call("not json"), { status: 400, json: { error: "invalid_json" } });
});

test("other actions do not read the assurance table early", async () => {
  const { call, calls } = load();
  await call({ action: "sensitive-status" });
  assert.ok(!calls.some((c) => c.name === "dashboard_passkey_session_assurance"));
});
