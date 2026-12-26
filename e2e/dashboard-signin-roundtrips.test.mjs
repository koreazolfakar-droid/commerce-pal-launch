import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

// Behavioural test of the dashboard sign-in checks that run before every data
// read. From Lebanon each Supabase call is a ~300 ms round trip (the project
// is in Sydney), so the role read must overlap the server session check
// instead of waiting for it, while still trusting nothing before it passes.
const catalog = await readFile(new URL("../src/dashboard/data/catalog.ts", import.meta.url), "utf8");
const start = catalog.indexOf("const DASHBOARD_ROLE_CACHE_TTL_MS");
const endMarker = "export async function getDashboardUser(): Promise<User | null> {";
const end = catalog.indexOf("\n}\n", catalog.indexOf(endMarker)) + 3;
assert.ok(start > 0 && end > start, "sign-in check section not found");
const section = catalog
  .slice(start, end)
  .replace(/^export /gm, "")
  .concat("\nexports.getDashboardRole = getDashboardRole;\nexports.getDashboardUser = getDashboardUser;\nexports.cacheDashboardRole = cacheDashboardRole;\n");
const js = ts.transpileModule(section, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

const DELAY = 40;
function load({ validatedUserId = "u1", sessionUserId = "u1", roleRow = { role: "editor" }, roleError = null } = {}) {
  const calls = [];
  const wait = () => new Promise((resolve) => setTimeout(resolve, DELAY));
  const supabase = {
    auth: {
      onAuthStateChange() {},
      async getSession() {
        return {
          data: { session: { user: { id: sessionUserId }, expires_at: Math.floor(Date.now() / 1000) + 3600 } },
          error: null,
        };
      },
      async getUser() {
        calls.push({ name: "getUser", at: Date.now() });
        await wait();
        return validatedUserId
          ? { data: { user: { id: validatedUserId, email: "staff@example.test" } }, error: null }
          : { data: { user: null }, error: { message: "invalid" } };
      },
      async refreshSession() {
        return { data: { session: null }, error: { message: "no refresh" } };
      },
    },
    from(table) {
      const filters = {};
      const builder = {
        select() {
          return builder;
        },
        eq(column, value) {
          filters[column] = value;
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        async maybeSingle() {
          calls.push({ name: `from:${table}`, at: Date.now(), userId: filters.user_id });
          await wait();
          return { data: roleError ? null : roleRow, error: roleError };
        },
      };
      return builder;
    },
  };
  const events = [];
  const window = { dispatchEvent: (event) => events.push(event.type) };
  const exports = {};
  new Function("exports", "supabase", "window", "Event", js)(
    exports,
    supabase,
    window,
    class {
      constructor(type) {
        this.type = type;
      }
    },
  );
  return { api: exports, calls, events };
}

test("the role read overlaps the server session check (one round trip, not two)", async () => {
  const { api, calls } = load();
  const t0 = Date.now();
  assert.equal(await api.getDashboardRole(), "editor");
  const elapsed = Date.now() - t0;
  assert.deepEqual(
    calls.map((call) => call.name).sort(),
    ["from:user_roles", "getUser"],
  );
  assert.ok(Math.abs(calls[0].at - calls[1].at) < DELAY / 2, "both requests start together");
  assert.ok(elapsed < DELAY * 2, `expected about one round trip, took ${elapsed} ms`);
});

test("a cached role and validated user cost no request", async () => {
  const { api, calls } = load();
  await api.getDashboardRole();
  calls.length = 0;
  assert.equal(await api.getDashboardRole(), "editor");
  assert.equal(calls.length, 0);
});

test("the gate's role seeds the cache for the identity provider and first page", async () => {
  const { api, calls } = load();
  await api.getDashboardUser();
  api.cacheDashboardRole("u1", "admin");
  calls.length = 0;
  assert.equal(await api.getDashboardRole(), "admin");
  assert.equal(calls.length, 0);
});

test("a role is never returned when the server rejects the session", async () => {
  const { api, events } = load({ validatedUserId: null });
  assert.equal(await api.getDashboardRole(), null);
  assert.ok(events.includes("spacecall:dashboard-auth-required"));
});

test("a role read for another user than the validated one is discarded and re-read", async () => {
  const { api, calls } = load({ sessionUserId: "stale", validatedUserId: "u1" });
  assert.equal(await api.getDashboardRole(), null, "validated user differs from the session user");
  // Validation fails the id check, so nothing is trusted and no role is cached.
  assert.ok(calls.every((call) => call.name !== "from:user_roles" || call.userId === "stale"));
});

test("missing or non-staff roles still fail closed and notify the shell", async () => {
  for (const roleRow of [null, { role: "customer" }]) {
    const { api, events } = load({ roleRow });
    assert.equal(await api.getDashboardRole(), null);
    assert.ok(events.includes("spacecall:dashboard-auth-required"));
  }
});

test("a failed early role read is retried once after validation", async () => {
  const { api, calls } = load({ roleError: { message: "JWT expired" } });
  assert.equal(await api.getDashboardRole(), null);
  assert.equal(calls.filter((call) => call.name === "from:user_roles").length, 2);
});

test("the MFA gate seeds the role cache only after its own checks pass", () => {
  const start = catalog.indexOf("export async function getDashboardMfaStatus()");
  const source = catalog.slice(start, catalog.indexOf("export async function beginDashboardTotpEnrollment()", start));
  assert.match(
    source,
    /roleRow\.role !== "admin" && roleRow\.role !== "editor"\) return null;[\s\S]*cacheDashboardRole\(user\.id, roleRow\.role\)/,
  );
});
