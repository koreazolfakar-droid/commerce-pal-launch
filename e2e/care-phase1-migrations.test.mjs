// Static guards for the Space Call Care Phase 1 migrations. They run in
// `bun run test:unit` without Docker; the behavioural tests live in
// e2e/care/care-phase1.stack.mjs and need the local Supabase stack.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const names = [
  "20261219200000_care_phase1_foundation.sql",
  "20261219200100_care_phase1_repairs.sql",
  "20261219200200_care_phase1_access_paths.sql",
];
// Line comments are stripped so prose never satisfies or breaks a check.
const stripComments = (sql) => sql.replace(/--[^\n]*/g, "");
const files = await Promise.all(
  names.map(async (name) => ({
    name,
    sql: stripComments(
      await readFile(new URL(`../supabase/migrations/${name}`, import.meta.url), "utf8"),
    ),
  })),
);
const all = files.map((f) => f.sql).join("\n");
const rollback = stripComments(
  await readFile(
    new URL("../supabase/rollbacks/20261219200000_care_phase1.down.sql", import.meta.url),
    "utf8",
  ),
);
/** Like assert.doesNotMatch, without dumping whole migration files on failure. */
function absent(text, pattern, label) {
  const hit = text.match(pattern);
  assert.ok(!hit, `${label}: unexpected "${hit?.[0]}"`);
}

const functions = [...all.matchAll(/create function (\w+)\.(\w+)\(([\s\S]*?)\$\$/g)].map(
  ([, schema, name, header]) => ({
    schema,
    name,
    qualified: `${schema}.${name}`,
    definer: /security definer/i.test(header),
    searchPath: /set search_path = ''/.test(header),
  }),
);
const tables = [...all.matchAll(/create table (\w+)\.(\w+)/g)].map(([, s, t]) => `${s}.${t}`);

function privilegeLists(kind, role) {
  const pattern = new RegExp(
    `${kind} [a-z ,]*on function([\\s\\S]*?)(?:from|to) ([a-z_, ]+);`,
    "g",
  );
  return [...all.matchAll(pattern)]
    .filter(([, , roles]) =>
      roles
        .split(",")
        .map((r) => r.trim())
        .includes(role),
    )
    .flatMap(([, list]) => [...list.matchAll(/(\w+\.\w+)\(/g)].map((m) => m[1]));
}

test("migrations are additive: no destructive statements", () => {
  for (const { name, sql } of files) {
    absent(sql, /\bdrop\s+(table|column|schema|policy|function|type|index|trigger)\b/i, name);
    absent(sql, /^\s*truncate\b/im, name);
    absent(sql, /\bdrop\b[^;]*\bcascade\b/i, name);
    absent(sql, /alter table (?!public\.repair_|private\.repair_)\S+/i, name);
  }
});

test("the existing authorization, inventory and billing models are not modified", () => {
  absent(all, /(insert into|update|delete from|alter table)\s+public\.user_roles/i, "user_roles");
  absent(all, /(insert into|update|delete from|alter table)\s+public\.store_/i, "store tables");
  absent(all, /store_inventory_movements|store_invoices|store_sales/, "inventory/billing");
  absent(all, /create or replace function/i, "replacing existing functions");
});

test("every Care table enables RLS", () => {
  assert.ok(tables.length >= 15, `found ${tables.length} tables`);
  for (const table of tables) {
    assert.match(
      all,
      new RegExp(`alter table ${table.replace(".", "\\.")} enable row level security`),
      table,
    );
  }
});

test("every Care function pins search_path to an empty string", () => {
  assert.ok(functions.length >= 50, `found ${functions.length} functions`);
  for (const fn of functions) assert.ok(fn.searchPath, `${fn.qualified} must set search_path = ''`);
});

test("anon is never granted anything", () => {
  absent(all, /grant [^;]* to [^;]*\banon\b/i, "anon grant");
});

test("every function is revoked from PUBLIC before any grant", () => {
  const revoked = new Set(privilegeLists("revoke", "public"));
  for (const fn of functions)
    assert.ok(revoked.has(fn.qualified), `${fn.qualified} not revoked from public`);
});

test("public SECURITY DEFINER functions are reachable by service_role only", () => {
  const toAuthenticated = new Set(privilegeLists("grant", "authenticated"));
  const publicDefiners = functions.filter((fn) => fn.schema === "public" && fn.definer);
  assert.ok(publicDefiners.length >= 7);
  for (const fn of publicDefiners) {
    assert.match(
      fn.name,
      /_internal$/,
      `${fn.qualified} should be an *_internal Edge Function entry point`,
    );
    assert.ok(
      !toAuthenticated.has(fn.qualified),
      `${fn.qualified} must not be granted to authenticated`,
    );
  }
  for (const fn of functions.filter((f) => f.schema === "public" && !f.definer)) {
    assert.ok(
      toAuthenticated.has(fn.qualified),
      `${fn.qualified} wrapper should be callable by staff`,
    );
  }
});

test("optimistic concurrency checks are null-safe", () => {
  // `version <> null` is NULL, which an IF treats as false: a caller who
  // omitted the version would skip the conflict check entirely.
  absent(all, /version\s*(<>|!=)\s*p_expected_version/i, "null-unsafe version check");
  const checks = all.match(/version is distinct from p_expected_version/g) ?? [];
  assert.equal(checks.length, 3, "settings, transition and assignment each check the version");
});

test("payload values are read through the strict JSON readers, never cast raw", () => {
  // A raw cast such as (payload ->> 'id')::uuid turns a client typo into an
  // unhandled database error (a 503 at the gateway) instead of a care_* code.
  absent(
    all,
    /->>?\s*'[^']+'\s*(,\s*''\s*)?\)\s*::\s*(uuid|boolean|bool|int|integer|bigint|smallint|numeric|date|timestamptz|timestamp)\b/i,
    "raw JSON cast",
  );
});

test("Care ships switched off", () => {
  for (const flag of [
    "care_enabled",
    "public_tracking_enabled",
    "guest_submissions_enabled",
    "customer_portal_enabled",
    "pickup_enabled",
  ]) {
    assert.match(all, new RegExp(`${flag} boolean not null default false`), flag);
  }
});

test("tracking secrets are stored only as 32-byte hashes", () => {
  const table = all.match(/create table private\.repair_tracking_credentials \(([\s\S]*?)\n\);/)[1];
  assert.match(table, /secret_hash bytea not null/);
  assert.match(table, /octet_length\(secret_hash\) = 32/);
  assert.doesNotMatch(table, /^\s*(secret|token|plain\w*)\s+text/m);
  assert.match(all, /extensions\.digest\(/);
  assert.match(all, /extensions\.gen_random_bytes\(/);
});

test("history and internal notes are append-only", () => {
  for (const table of ["public.repair_status_history", "private.repair_internal_notes"]) {
    const escaped = table.replace(".", "\\.");
    for (const event of ["update", "delete", "truncate"]) {
      const trigger = new RegExp(
        `before [a-z ]*\\b${event}\\b[a-z ]* on ${escaped}\\s+for each (row|statement) execute function private\\.care_forbid_mutation\\(\\)`,
      );
      assert.match(all, trigger, `${table} ${event}`);
    }
  }
});

test("the rollback removes every Care table and function without CASCADE", () => {
  absent(rollback, /\bcascade\b/i, "rollback");
  for (const table of tables)
    assert.match(rollback, new RegExp(`drop table if exists ${table.replace(".", "\\.")};`), table);
  for (const fn of functions)
    assert.match(rollback, new RegExp(`drop function if exists ${fn.qualified}\\(`), fn.qualified);
  absent(rollback, /user_roles|store_/, "rollback");
});

test("the rollback clears every Care rate-limit bucket", async () => {
  const gateway = await readFile(
    new URL("../supabase/functions/care-public/index.ts", import.meta.url),
    "utf8",
  );
  // Bucket families: the first segment of each key, e.g. care-track-ref: or
  // care-public: (the gateway's per-IP buckets).
  const families = new Set(
    [...`${all}\n${gateway}`.matchAll(/['`](care-[a-z-]+:)/g)].map(([, family]) => family),
  );
  assert.ok(families.size >= 3, [...families].join(", "));
  for (const family of families) {
    assert.ok(rollback.includes(`key like '${family}%'`), `rollback must delete ${family}*`);
  }
});
