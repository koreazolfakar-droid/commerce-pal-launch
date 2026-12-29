import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import ts from "typescript";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const [edgeSource, bodySource, migration] = await Promise.all([
  read("supabase/functions/dashboard-passkey-stepup/index.ts"),
  read("supabase/functions/_shared/requestBody.ts"),
  read("supabase/migrations/20261229100000_dashboard_passkey_live_session_check.sql"),
]);
const uid = "11111111-1111-4111-8111-111111111111";
const sessionId = "22222222-2222-4222-8222-222222222222";
const passkeyId = "33333333-3333-4333-8333-333333333333";
const nowSeconds = Math.floor(Date.now() / 1000);
const token = `fixture.${Buffer.from(JSON.stringify({
  sub: uid,
  session_id: sessionId,
  aal: "aal2",
  exp: nowSeconds + 300,
  amr: [{ method: "totp", timestamp: nowSeconds }],
})).toString("base64url")}.fixture`;

function compile(source, moduleRequire, extra = {}) {
  const exports = {};
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  vm.runInNewContext(outputText, {
    exports,
    require: moduleRequire,
    Request,
    Response,
    Headers,
    TextEncoder,
    TextDecoder,
    URL,
    atob,
    btoa,
    crypto: webcrypto,
    console: { warn() {}, error() {} },
    ...extra,
  }, { timeout: 5000 });
  return exports;
}

function setup({ sessionLive = true, sessionError = null } = {}) {
  let handler;
  let deleteCalled = false;
  let listCalled = false;
  const calls = [];
  const db = {
    auth: {
      getUser: async (presentedToken) => ({
        data: { user: presentedToken === token ? { id: uid } : null },
        error: presentedToken === token ? null : { message: "invalid token" },
      }),
      admin: {
        passkey: {
          listPasskeys: async () => {
            listCalled = true;
            return { data: [{ id: passkeyId }], error: null };
          },
          deletePasskey: async () => {
            deleteCalled = true;
            return { error: null };
          },
        },
        mfa: { listFactors: async () => ({ data: { factors: [{ status: "verified" }] }, error: null }) },
      },
    },
    rpc: async (name, args) => {
      calls.push({ name, args });
      assert.equal(name, "dashboard_session_is_live");
      return { data: sessionLive, error: sessionError };
    },
    from(table) {
      const query = {
        select() { return query; },
        eq() { return query; },
        order() { return query; },
        limit() { return query; },
        async maybeSingle() {
          return table === "user_roles" ? { data: { role: "admin" }, error: null } : { data: null, error: null };
        },
        async insert() { return { error: null }; },
      };
      return query;
    },
  };
  const bodyModule = compile(bodySource, () => { throw new Error("Unexpected request-body import"); });
  const Deno = {
    env: { get: (name) => ({
      SUPABASE_URL: "https://fixture.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "fixture-only-not-a-secret",
      ALLOW_NON_PRODUCTION_ORIGINS: "false",
    })[name] },
    serve: (fn) => { handler = fn; },
  };
  compile(edgeSource, (name) => {
    if (name === "jsr:@supabase/functions-js/edge-runtime.d.ts") return {};
    if (name.startsWith("npm:@supabase/supabase-js@")) return { createClient: () => db };
    if (name === "../_shared/requestBody.ts") return bodyModule;
    throw new Error(`Unexpected import: ${name}`);
  }, { Deno });
  return {
    calls,
    get deleteCalled() { return deleteCalled; },
    get listCalled() { return listCalled; },
    invoke: async () => {
      const request = new Request("https://fixture.invalid/functions/v1/dashboard-passkey-stepup", {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          origin: "https://www.spacecallapp.store",
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "delete", passkeyId }),
      });
      const response = await handler(request);
      return { response, payload: await response.json() };
    },
  };
}

test("revoked session is rejected before passkey lookup or deletion", async () => {
  const app = setup({ sessionLive: false });
  const { response, payload } = await app.invoke();
  assert.equal(response.status, 401);
  assert.equal(payload.error, "invalid_session");
  assert.equal(app.calls.length, 1);
  assert.equal(app.calls[0].name, "dashboard_session_is_live");
  assert.equal(app.calls[0].args.p_user_id, uid);
  assert.equal(app.calls[0].args.p_session_id, sessionId);
  assert.equal(app.listCalled, false);
  assert.equal(app.deleteCalled, false);
});

test("session validation failure fails closed", async () => {
  const app = setup({ sessionLive: true, sessionError: { message: "database unavailable" } });
  const { response, payload } = await app.invoke();
  assert.equal(response.status, 503);
  assert.equal(payload.error, "session_validation_unavailable");
  assert.equal(app.listCalled, false);
  assert.equal(app.deleteCalled, false);
});

test("a live session can still remove its own passkey after fresh TOTP", async () => {
  const app = setup({ sessionLive: true });
  const { response, payload } = await app.invoke();
  assert.equal(response.status, 200);
  assert.equal(payload.ok, true);
  assert.equal(app.listCalled, true);
  assert.equal(app.deleteCalled, true);
});

test("database RPC checks user, session id and expiry and is service-role-only", () => {
  assert.match(migration, /from auth\.sessions s/);
  assert.match(migration, /s\.id = p_session_id/);
  assert.match(migration, /s\.user_id = p_user_id/);
  assert.match(migration, /s\.not_after is null or s\.not_after > now\(\)/);
  assert.match(migration, /revoke all on function public\.dashboard_session_is_live\(uuid, uuid\)[\s\S]*from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.dashboard_session_is_live\(uuid, uuid\)[\s\S]*to service_role/);
});
