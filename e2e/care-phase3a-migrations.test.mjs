// Static guards for the Space Call Care Phase 3A migration (diagnostics and
// quality checks) and its rollback. They run in `bun run test:unit` without
// Docker; behaviour is tested in e2e/care/care-phase3a.stack.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
// Line comments are stripped so prose never satisfies or breaks a check.
const stripComments = (sql) => sql.replace(/--[^\n]*/g, "");

const migration = stripComments(
  await read("supabase/migrations/20261220190000_care_phase3a_diagnostics_quality.sql"),
);
const rollback = stripComments(
  await read("supabase/rollbacks/20261220190000_care_phase3a.down.sql"),
);
const phase1Rollback = await read("supabase/rollbacks/20261219200000_care_phase1.down.sql");
const phase1 = stripComments(
  (
    await Promise.all(
      ["20261219200100_care_phase1_repairs.sql", "20261219200200_care_phase1_access_paths.sql"].map(
        (name) => read(`supabase/migrations/${name}`),
      ),
    )
  ).join("\n"),
);

function absent(text, pattern, label) {
  const hit = text.match(pattern);
  assert.ok(!hit, `${label}: unexpected "${hit?.[0]}"`);
}

const REPLACED = ["private.care_staff_repair_json", "private.care_owner_repair_json"];
const functions = [
  ...migration.matchAll(/create (or replace )?function (\w+)\.(\w+)\(([\s\S]*?)\$\$/g),
].map(([, replaced, schema, name, header]) => ({
  replaced: Boolean(replaced),
  schema,
  name,
  qualified: `${schema}.${name}`,
  definer: /security definer/i.test(header),
  searchPath: /set search_path = ''/.test(header),
}));
const created = functions.filter((fn) => !fn.replaced);
const tables = [...migration.matchAll(/create table (\w+)\.(\w+)/g)].map(([, s, t]) => `${s}.${t}`);

function privilegeList(kind, role) {
  const pattern = new RegExp(
    `${kind} [a-z ,]*on function([\\s\\S]*?)(?:from|to) ([a-z_, ]+);`,
    "g",
  );
  return [...migration.matchAll(pattern)]
    .filter(([, , roles]) =>
      roles
        .split(",")
        .map((r) => r.trim())
        .includes(role),
    )
    .flatMap(([, list]) => [...list.matchAll(/(\w+\.\w+)\(/g)].map((m) => m[1]));
}

/** The text of one function definition, from `create` to its closing `$$;`. */
function definition(sql, qualified) {
  const escaped = qualified.replace(".", "\\.");
  const match = sql.match(
    new RegExp(`create (?:or replace )?function ${escaped}\\([\\s\\S]*?\\n\\$\\$;`),
  );
  assert.ok(match, `${qualified} definition`);
  return match[0].replace(/^create or replace function/, "create function");
}

test("3A is additive and replaces only the two repair views", () => {
  absent(migration, /\bdrop\s+(table|column|schema|policy|function|type|index|trigger)\b/i, "3A");
  absent(migration, /^\s*truncate\b/im, "3A");
  absent(migration, /\bcascade\b/i, "3A");
  absent(migration, /alter table (?!private\.repair_)\S+/i, "3A");
  assert.deepEqual(
    functions.filter((fn) => fn.replaced).map((fn) => fn.qualified),
    REPLACED,
  );
  absent(
    migration,
    /(insert into|update|delete from|alter table)\s+public\.(user_roles|store_)/i,
    "3A",
  );
});

test("the new tables are private, RLS-protected and granted to no client role", () => {
  assert.deepEqual(tables, ["private.repair_diagnostics", "private.repair_quality_checks"]);
  for (const table of tables) {
    const escaped = table.replace(".", "\\.");
    assert.match(migration, new RegExp(`alter table ${escaped} enable row level security`), table);
    absent(migration, new RegExp(`grant [^;]* on (table )?[^;]*${escaped}`, "i"), table);
  }
  assert.match(
    migration,
    /revoke all on table private\.repair_diagnostics, private\.repair_quality_checks\s+from public, anon, authenticated, service_role;/,
  );
});

test("every 3A function pins search_path and is revoked from PUBLIC", () => {
  assert.equal(functions.length, 10);
  const revoked = new Set(privilegeList("revoke", "public"));
  for (const fn of functions) {
    assert.ok(fn.searchPath, `${fn.qualified} must set search_path = ''`);
    assert.ok(revoked.has(fn.qualified), `${fn.qualified} not revoked from public`);
  }
  absent(migration, /grant [^;]* to [^;]*\banon\b/i, "anon grant");
});

test("public entry points are invoker wrappers; definers stay private", () => {
  const toAuthenticated = new Set(privilegeList("grant", "authenticated"));
  for (const fn of functions.filter((f) => f.schema === "public")) {
    assert.equal(fn.definer, false, `${fn.qualified} must be SECURITY INVOKER`);
    assert.ok(toAuthenticated.has(fn.qualified), `${fn.qualified} callable by staff`);
  }
  for (const fn of REPLACED) assert.ok(!toAuthenticated.has(fn), `${fn} must stay ungranted`);
  for (const fn of [
    "private.care_diagnostic_guard",
    "private.care_quality_gate",
    "private.care_json_checklist",
    "private.care_checklist_template_version",
  ]) {
    assert.ok(!toAuthenticated.has(fn), `${fn} must stay ungranted`);
  }
});

test("version checks are null-safe and payloads use the strict readers", () => {
  absent(migration, /version\s*(<>|!=)\s*p_expected_version/i, "null-unsafe version check");
  assert.match(migration, /version is distinct from p_expected_version/);
  absent(
    migration,
    /->>?\s*'[^']+'\s*(,\s*''\s*)?\)\s*::\s*(uuid|boolean|bool|int|integer|bigint|smallint|numeric|date|timestamptz|timestamp)\b/i,
    "raw JSON cast",
  );
});

test("checks are append-only; submitted diagnostics are locked", () => {
  for (const event of ["update", "delete"]) {
    assert.match(
      migration,
      new RegExp(
        `before [a-z ]*\\b${event}\\b[a-z ]* on private\\.repair_quality_checks\\s+for each row execute function private\\.care_forbid_mutation\\(\\)`,
      ),
      `quality checks ${event}`,
    );
    assert.match(
      migration,
      new RegExp(
        `before [a-z ]*\\b${event}\\b[a-z ]* on private\\.repair_diagnostics\\s+for each row execute function private\\.care_diagnostic_guard\\(\\)`,
      ),
      `diagnostics ${event}`,
    );
  }
  for (const table of tables) {
    assert.match(
      migration,
      new RegExp(
        `before truncate on ${table.replace(".", "\\.")}\\s+for each statement execute function private\\.care_forbid_mutation\\(\\)`,
      ),
      `${table} truncate`,
    );
  }
});

test("the quality gate is a trigger on the status column", () => {
  assert.match(
    migration,
    /before update of status on public\.repair_requests\s+for each row execute function private\.care_quality_gate\(\)/,
  );
});

test("the rollback drops every 3A object without CASCADE", () => {
  absent(rollback, /\bcascade\b/i, "rollback");
  for (const table of tables)
    assert.match(rollback, new RegExp(`drop table if exists ${table.replace(".", "\\.")};`), table);
  for (const fn of created)
    assert.match(rollback, new RegExp(`drop function if exists ${fn.qualified}\\(`), fn.qualified);
  assert.match(
    rollback,
    /drop trigger if exists repair_requests_quality_gate on public\.repair_requests;/,
  );
  absent(rollback, /user_roles|store_|drop table if exists public\./, "rollback");
});

test("the rollback restores the Phase 1 repair views word for word", () => {
  for (const fn of REPLACED) {
    assert.equal(definition(rollback, fn), definition(phase1, fn), fn);
    assert.notEqual(definition(migration, fn), definition(phase1, fn), `${fn} changes in 3A`);
    absent(definition(rollback, fn), /repair_diagnostics|repair_quality_checks/, fn);
  }
  assert.match(
    rollback,
    /revoke all on function\s+private\.care_staff_repair_json\(uuid\),\s+private\.care_owner_repair_json\(uuid\)\s+from public, anon, authenticated, service_role;/,
  );
});

test("the Phase 1 rollback says to undo 3A first", () => {
  assert.match(phase1Rollback, /run 20261220190000_care_phase3a\.down\.sql first/);
});
