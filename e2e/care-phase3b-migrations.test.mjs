// Static guards for the Space Call Care Phase 3B migration (attachments and
// photos) and its rollback. They run in `bun run test:unit` without Docker;
// behaviour is tested in e2e/care/care-phase3b.stack.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
// Line comments are stripped so prose never satisfies or breaks a check.
const stripComments = (sql) => sql.replace(/--[^\n]*/g, "");

const migration = stripComments(
  await read("supabase/migrations/20261220200000_care_phase3b_attachments.sql"),
);
const rollback = stripComments(
  await read("supabase/rollbacks/20261220200000_care_phase3b.down.sql"),
);
const phase3a = stripComments(
  await read("supabase/migrations/20261220190000_care_phase3a_diagnostics_quality.sql"),
);
const phase3aRollback = await read("supabase/rollbacks/20261220190000_care_phase3a.down.sql");

function absent(text, pattern, label) {
  const hit = text.match(pattern);
  assert.ok(!hit, `${label}: unexpected "${hit?.[0]}"`);
}

const REPLACED = ["private.care_staff_repair_json", "private.care_owner_repair_json"];
const POLICY_HELPERS = [
  "private.care_can_read_attachment_object",
  "private.care_can_upload_attachment_object",
];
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

function definition(sql, qualified) {
  const escaped = qualified.replace(".", "\\.");
  const match = sql.match(
    new RegExp(`create (?:or replace )?function ${escaped}\\([\\s\\S]*?\\n\\$\\$;`),
  );
  assert.ok(match, `${qualified} definition`);
  return match[0].replace(/^create or replace function/, "create function");
}

test("3B is additive and replaces only the two repair views", () => {
  absent(migration, /\bdrop\s+(table|column|schema|policy|function|type|index|trigger)\b/i, "3B");
  absent(migration, /^\s*truncate\b/im, "3B");
  absent(migration, /\bcascade\b/i, "3B");
  absent(migration, /^\s*delete\b/im, "3B");
  absent(migration, /alter table (?!private\.repair_attachments\b)\S+/i, "3B");
  assert.deepEqual(
    functions.filter((fn) => fn.replaced).map((fn) => fn.qualified),
    REPLACED,
  );
  absent(migration, /(insert into|update|delete from|alter table)\s+public\./i, "3B");
});

test("the attachment table is private, RLS-protected and granted to no client role", () => {
  assert.deepEqual(
    [...migration.matchAll(/create table (\w+\.\w+)/g)].map((m) => m[1]),
    ["private.repair_attachments"],
  );
  assert.match(migration, /alter table private\.repair_attachments enable row level security/);
  assert.match(
    migration,
    /revoke all on table private\.repair_attachments from public, anon, authenticated, service_role;/,
  );
  absent(migration, /grant [^;]* on (table )?[^;]*private\.repair_attachments/i, "table grant");
});

test("the bucket is private, size-limited and type-limited", () => {
  const bucket = migration.match(/insert into storage\.buckets[\s\S]*?;/)?.[0] ?? "";
  assert.match(bucket, /'repair-private',\s*'repair-private',\s*false,\s*52428800,/);
  assert.match(bucket, /set public = false/);
  for (const forbidden of ["image/svg", "text/", "application/octet-stream", "*"]) {
    assert.ok(!bucket.includes(forbidden), `${forbidden} must not be allowed`);
  }
});

test("storage gets SELECT and INSERT policies only, for authenticated, scoped to the bucket", () => {
  const policies = [
    ...migration.matchAll(
      /create policy (\w+)\s+on storage\.objects for (\w+) to (\w+)\s+(using|with check) \(([^;]*)\);/g,
    ),
  ];
  assert.deepEqual(
    policies.map(([, , command, role]) => [command, role]),
    [
      ["select", "authenticated"],
      ["insert", "authenticated"],
    ],
  );
  for (const [, name, , , , predicate] of policies) {
    assert.match(
      predicate,
      /^bucket_id = 'repair-private' and private\.care_can_\w+_attachment_object\(name\)\)?$/,
      name,
    );
  }
  absent(migration, /for (update|delete|all) to/i, "storage write policy");
});

test("every 3B function pins search_path and is revoked from PUBLIC", () => {
  assert.equal(functions.length, 17);
  const revoked = new Set(privilegeList("revoke", "public"));
  for (const fn of functions) {
    assert.ok(fn.searchPath, `${fn.qualified} must set search_path = ''`);
    assert.ok(revoked.has(fn.qualified), `${fn.qualified} not revoked from public`);
  }
  absent(migration, /grant [^;]* to [^;]*\banon\b/i, "anon grant");
});

test("public entry points are invoker wrappers; the customer path is service-role only", () => {
  const toAuthenticated = new Set(privilegeList("grant", "authenticated"));
  const toService = new Set(privilegeList("grant", "service_role"));
  for (const fn of functions.filter((f) => f.schema === "public")) {
    if (fn.name === "care_customer_attachment_internal") {
      assert.equal(fn.definer, true);
      assert.ok(toService.has(fn.qualified));
      assert.ok(!toAuthenticated.has(fn.qualified), "customers never call it directly");
      continue;
    }
    assert.equal(fn.definer, false, `${fn.qualified} must be SECURITY INVOKER`);
    assert.ok(toAuthenticated.has(fn.qualified), `${fn.qualified} callable by staff`);
  }
  for (const fn of POLICY_HELPERS) assert.ok(toAuthenticated.has(fn), `${fn} used by a policy`);
  for (const fn of [
    ...REPLACED,
    "private.care_attachment_guard",
    "private.care_attachment_mime_types",
    "private.care_attachment_max_bytes",
    "private.care_attachment_extension",
  ]) {
    assert.ok(!toAuthenticated.has(fn), `${fn} must stay ungranted`);
  }
  assert.equal(toService.size, 1, "only the customer path goes to service_role");
});

test("version checks are null-safe and payloads use the strict readers", () => {
  absent(migration, /version\s*(<>|!=)\s*p_expected_version/i, "null-unsafe version check");
  assert.equal([...migration.matchAll(/version is distinct from p_expected_version/g)].length, 2);
  absent(
    migration,
    /->>?\s*'[^']+'\s*(,\s*''\s*)?\)\s*::\s*(uuid|boolean|bool|int|integer|bigint|smallint|numeric|date|timestamptz|timestamp)\b/i,
    "raw JSON cast",
  );
});

test("the server chooses the object name; the client's file name is metadata only", () => {
  assert.match(
    migration,
    /'repairs\/' \|\| p_repair_id::text \|\| '\/' \|\| v_id::text \|\| '\.' \|\| private\.care_attachment_extension\(v_mime\)/,
  );
  absent(
    definition(migration, "private.care_prepare_attachment_impl"),
    /storage_path'/,
    "client path",
  );
});

test("attachments are never deleted and keep their identity", () => {
  assert.match(
    migration,
    /before update or delete on private\.repair_attachments\s+for each row execute function private\.care_attachment_guard\(\)/,
  );
  assert.match(
    migration,
    /before truncate on private\.repair_attachments\s+for each statement execute function private\.care_forbid_mutation\(\)/,
  );
});

test("the owner view never exposes the path, file name or uploader", () => {
  const owner = definition(migration, "private.care_owner_repair_json");
  const files = owner.slice(owner.indexOf("'attachments'"));
  for (const column of [
    "storage_path",
    "file_name",
    "uploaded_by",
    "archive_reason",
    "to_jsonb(f)",
  ]) {
    assert.ok(!files.includes(column), `owner attachments expose ${column}`);
  }
  assert.match(files, /f\.visibility = 'customer'/);
  absent(definition(migration, "private.care_owner_repair_json"), /internal_notes/, "owner view");
});

test("the rollback drops every 3B object without CASCADE and keeps stored files", () => {
  absent(rollback, /\bcascade\b/i, "rollback");
  assert.match(rollback, /drop table if exists private\.repair_attachments;/);
  for (const fn of created) {
    assert.match(rollback, new RegExp(`drop function if exists ${fn.qualified}\\(`), fn.qualified);
  }
  for (const policy of ["care_repair_files_staff_read", "care_repair_files_staff_insert"]) {
    assert.match(rollback, new RegExp(`drop policy if exists ${policy} on storage\\.objects;`));
  }
  absent(rollback, /delete from storage\.objects/i, "rollback deletes files");
  assert.match(
    rollback,
    /if not exists \(select 1 from storage\.objects where bucket_id = 'repair-private'\) then/,
  );
  absent(rollback, /user_roles|store_|drop table if exists public\./, "rollback");
});

test("the rollback restores the Phase 3A repair views word for word", () => {
  for (const fn of REPLACED) {
    assert.equal(definition(rollback, fn), definition(phase3a, fn), fn);
    assert.notEqual(definition(migration, fn), definition(phase3a, fn), `${fn} changes in 3B`);
    absent(definition(rollback, fn), /repair_attachments/, fn);
  }
});

test("the 3A rollback says to undo 3B first", () => {
  assert.match(phase3aRollback, /run 20261220200000_care_phase3b\.down\.sql first/);
});
