// Static guards for the Care attachment verification and quarantine migration
// and its rollback. Behaviour, including the real Storage API, is tested in
// e2e/care/care-attachment-verification.stack.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const stripComments = (sql) => sql.replace(/--[^\n]*/g, "");

const migration = stripComments(
  await read("supabase/migrations/20261220210000_care_attachment_verification.sql"),
);
const rollbackText = await read(
  "supabase/rollbacks/20261220210000_care_attachment_verification.down.sql",
);
const rollback = stripComments(rollbackText);
const phase3b = stripComments(
  await read("supabase/migrations/20261220200000_care_phase3b_attachments.sql"),
);
const phase3bRollback = await read("supabase/rollbacks/20261220200000_care_phase3b.down.sql");

const REPLACED = [
  "private.care_can_read_attachment_object",
  "private.care_prepare_attachment_impl",
  "private.care_confirm_attachment_impl",
  "private.care_set_attachment_visibility_impl",
  "public.care_customer_attachment_internal",
  "private.care_owner_repair_json",
];
const SERVICE_ONLY = [
  "public.care_record_attachment_verification",
  "public.care_reject_attachment_upload",
  "public.care_attachments_awaiting_scan",
  "public.care_record_attachment_scan",
];

/** The body of a function definition, from its name to the closing $$. */
function body(sql, qualified) {
  const [schema, name] = qualified.split(".");
  const match = sql.match(
    new RegExp(`create (?:or replace )?function ${schema}\\.${name}\\(([\\s\\S]*?)\\n\\$\\$;`),
  );
  assert.ok(match, `${qualified} defined`);
  return match[1];
}

test("the migration is additive: it creates, alters and replaces, never drops", () => {
  assert.doesNotMatch(migration, /\bdrop\s+(table|function|policy|trigger|column|bucket)\b/i);
  assert.doesNotMatch(migration, /\bcascade\b/i);
  assert.doesNotMatch(migration, /\bdelete\s+from\b|\btruncate\b/i);
});

test("it refuses to run over confirmed files that were never byte-checked", () => {
  assert.match(
    migration,
    /if exists \(select 1 from private\.repair_attachments where confirmed_at is not null\) then\s+raise exception/,
  );
});

test("confirmation requires a verification of the exact stored size", () => {
  assert.match(
    body(migration, "private.care_confirm_attachment_impl"),
    /v_row\.verified_at is null or v_row\.verified_size_bytes is distinct from v_size[\s\S]*care_attachment_not_verified/,
  );
  assert.match(migration, /check \(confirmed_at is null or verified_at is not null\)/);
});

test("customers get only clean files; nothing starts shared; sharing needs a clean scan", () => {
  assert.match(
    body(migration, "private.care_owner_repair_json"),
    /f\.visibility = 'customer'\s+and f\.scan_status = 'clean'/,
  );
  assert.match(
    body(migration, "public.care_customer_attachment_internal"),
    /a\.visibility = 'customer'\s+and a\.scan_status = 'clean'/,
  );
  assert.match(
    body(migration, "private.care_prepare_attachment_impl"),
    /if v_visibility = 'customer' then\s+raise exception using errcode = '55000', message = 'care_attachment_not_scanned'/,
  );
  assert.match(
    body(migration, "private.care_set_attachment_visibility_impl"),
    /p_visibility = 'customer' and v_row\.scan_status <> 'clean'/,
  );
  assert.match(migration, /scan_status text not null default 'pending'/);
});

test("staff read a stored object only once confirmed, or their own upload", () => {
  assert.match(
    body(migration, "private.care_can_read_attachment_object"),
    /a\.confirmed_at is not null or a\.uploaded_by = \(select auth\.uid\(\)\)/,
  );
});

test("verification, rejection and scan results are service-role only", () => {
  for (const name of SERVICE_ONLY) {
    const signature = name.replace(".", "\\.");
    assert.match(
      migration,
      new RegExp(
        `revoke all on function[\\s\\S]*${signature}\\([^)]*\\)[\\s\\S]*from public, anon, authenticated, service_role;`,
      ),
      name,
    );
  }
  const grants = migration
    .split(";")
    .filter((statement) => /grant execute on function/.test(statement));
  const grantToService = grants.filter((g) => /\sto service_role\s*$/.test(g)).join("\n");
  const grantToAuthenticated = grants.filter((g) => /\sto authenticated\s*$/.test(g)).join("\n");
  for (const name of SERVICE_ONLY) {
    assert.ok(grantToService.includes(name), `${name} granted to service_role`);
    assert.ok(!grantToAuthenticated.includes(name), `${name} not granted to authenticated`);
  }
});

test("every new function pins search_path", () => {
  for (const match of migration.matchAll(
    /create (?:or replace )?function (\w+\.\w+)\(([\s\S]*?)\nas \$\$/g,
  )) {
    assert.match(match[2], /set search_path = ''/, match[1]);
  }
});

test("the rollback restores the Phase 3B functions word for word", () => {
  for (const name of REPLACED) {
    assert.equal(body(rollback, name), body(phase3b, name), name);
  }
});

test("the rollback drops what the migration added, without CASCADE, and warns about sharing", () => {
  assert.doesNotMatch(rollback, /\bcascade\b/i);
  for (const name of [
    ...SERVICE_ONLY,
    "public.care_attachment_upload_target",
    "private.care_attachment_upload_target_impl",
    "private.care_attachment_verification_guard",
  ]) {
    assert.match(
      rollback,
      new RegExp(`drop function if exists ${name.replace(".", "\\.")}\\(`),
      name,
    );
  }
  for (const column of [
    "verified_at",
    "verified_size_bytes",
    "verified_sha256",
    "scan_status",
    "scanned_at",
    "scan_engine",
    "scan_signature",
  ]) {
    assert.match(rollback, new RegExp(`drop column if exists ${column}\\b`), column);
  }
  assert.match(rollbackText, /no longer quarantined/);
});

test("the 3B rollback says to undo this migration first", () => {
  assert.match(phase3bRollback, /20261220210000_care_attachment_verification\.down\.sql/);
});
