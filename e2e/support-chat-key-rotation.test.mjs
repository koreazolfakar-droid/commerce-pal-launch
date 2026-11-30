import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sql = await readFile(new URL("../docs/support-chat-key-rotation-candidate.sql", import.meta.url), "utf8");

test("rotation retains old secrets, provisions new random keys and blocks legacy media deployments", () => {
  assert.match(sql, /to_regclass\('private\.store_support_media'\) is not null/);
  assert.match(sql, /vault\.create_secret\(encode\(extensions\.gen_random_bytes\(32\)/);
  assert.match(sql, /where singleton for update/);
  assert.doesNotMatch(sql, /(?:delete from|update|truncate)\s+vault\.secrets/i);
  assert.match(sql, /alter column key_version drop default/);
  assert.match(sql, /do \$\$ begin perform private\.rotate_store_support_key\(\); end; \$\$/);
});

test("message and product writers select and persist the same explicit key version", () => {
  assert.equal((sql.match(/active_version := private\.store_support_active_key_version\(\)/g) || []).length, 2);
  assert.equal((sql.match(/encryption_key := private\.store_support_key\(active_version\)/g) || []).length, 2);
  assert.match(sql, /sender, body_ciphertext, key_version\)/);
  assert.match(sql, /sender, body_ciphertext, context_ciphertext, key_version\)/);
  assert.equal((sql.match(/disable-mdc=0'\), active_version\);/g) || []).length, 2);
  assert.match(sql, /pgp_sym_encrypt\(snapshot::text, encryption_key/);
  assert.match(sql, /auth\.uid\(\) is distinct from p_customer_id/);
  assert.match(sql, /p_sender = 'support' and not private\.is_dashboard_staff\(\)/);
});

test("all history, inbox and product reads use the stored key version", () => {
  assert.match(sql, /pgp_sym_decrypt\(m\.body_ciphertext, private\.store_support_key\(m\.key_version\)\)/);
  assert.match(sql, /pgp_sym_decrypt\(latest\.body_ciphertext, private\.store_support_key\(latest\.key_version\)\)/);
  assert.match(sql, /pgp_sym_decrypt\(m\.context_ciphertext, private\.store_support_key\(m\.key_version\)\)/);
  assert.match(sql, /s\.body_ciphertext, s\.key_version, s\.created_at/);
  assert.match(sql, /m\.body_ciphertext, m\.key_version, m\.created_at/);
});

test("key helpers and maintenance are private; legacy rekey is bounded and atomic", () => {
  for (const signature of ["store_support_key(integer)", "store_support_active_key_version()", "rotate_store_support_key()", "rekey_store_support_messages(integer)"]) {
    assert.ok(sql.includes("revoke all on function private." + signature + " from public, anon, authenticated, service_role"));
  }
  assert.doesNotMatch(sql, /create (?:or replace )?function public\./i);
  assert.match(sql, /p_limit not between 1 and 500/);
  assert.match(sql, /where key_version < target_version/);
  assert.match(sql, /for update skip locked/);
  assert.match(sql, /key_version = target_version/);
  assert.match(sql, /get diagnostics changed = row_count/);
});


test("enhanced inbox previews and search use per-row keys regardless of migration order", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261130052130_support_inbox_key_version_compatibility.sql", import.meta.url), "utf8");
  for (const source of [migration, sql.slice(sql.indexOf("do $inbox_patch$"), sql.indexOf("$inbox_patch$;", sql.indexOf("do $inbox_patch$")) + "$inbox_patch$;".length)]) {
    assert.match(source, /to_regprocedure\('private\.store_support_key\(integer\)'\) is not null/);
    assert.match(source, /to_regprocedure\('private\.support_inbox_v2_impl\(integer,text,text\)'\) is not null/);
    assert.match(source, /m\.context_ciphertext,m\.key_version/);
    assert.match(source, /pgp_sym_decrypt\(m\.body_ciphertext,private\.store_support_key\(m\.key_version\)\)/);
    assert.match(source, /pgp_sym_decrypt\(m\.context_ciphertext,private\.store_support_key\(m\.key_version\)\)/);
    assert.match(source, /pgp_sym_decrypt\(c\.body_ciphertext,private\.store_support_key\(c\.key_version\)\)/);
    assert.match(source, /auth\.uid\(\) is null or not private\.is_dashboard_staff\(\)/);
    assert.doesNotMatch(source, /private\.store_support_key\(\)/);
  }
});


test("rotation rollout embeds the exact migration SQL, preserving dollar quotes", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261130052130_support_inbox_key_version_compatibility.sql", import.meta.url), "utf8");
  const block = source => source.match(/do \$inbox_patch\$[\s\S]*?\$inbox_patch\$;/)?.[0];
  const expected = block(migration);
  assert.ok(expected);
  assert.equal(block(sql), expected);
  assert.match(expected, /as \$\$\n/);
  assert.match(expected, /\n\$\$;\n\$definition\$;/);
});
