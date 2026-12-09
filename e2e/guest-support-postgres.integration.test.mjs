import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const migrationRoot = new URL("../supabase/migrations/", import.meta.url);
const migrationNames = [
  "20261207200000_guest_support_isolated_cases.sql",
  "20261208160000_guest_support_verified_case_claim.sql",
  "20261208170000_guest_support_claimed_owner_access.sql",
  "20261208180000_guest_support_claimed_owner_reply.sql",
  "20261209024700_guest_support_moderation_after_claim.sql",
  "20261209140000_guest_support_claim_generic_cross_account_denial.sql",
];

test("guest claim and post-claim moderation execute against isolated PostgreSQL", async (t) => {
  const db = new PGlite();
  t.after(async () => db.close());

  // Minimal Supabase-compatible fixture. Crypto functions are deterministic test
  // doubles only; production encryption is exercised by the deployed pgcrypto/Vault stack.
  await db.exec(`
    create schema auth;
    create schema private;
    create schema extensions;
    create role anon;
    create role authenticated;
    create role service_role;
    create table auth.users (
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz
    );
    create unique index auth_users_email_lower_unique on auth.users(lower(email)) where email is not null;
    create table private.guest_support_cases (
      id uuid primary key,
      support_id text unique not null,
      session_token_hash bytea not null,
      session_expires_at timestamptz not null,
      status text not null,
      contact_ciphertext bytea not null,
      created_at timestamptz not null default now(),
      approved_at timestamptz,
      moderated_by uuid,
      moderated_at timestamptz,
      linked_user_id uuid,
      linked_at timestamptz,
      constraint guest_case_link_requires_approved
        check (linked_user_id is null or (status='approved' and linked_at is not null))
    );
    create table private.guest_support_messages (
      id uuid primary key default gen_random_uuid(),
      case_id uuid not null references private.guest_support_cases(id) on delete cascade,
      sender text not null check (sender in ('guest','support')),
      body_ciphertext bytea not null,
      created_at timestamptz not null default now()
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.user_id', true), '')::uuid $$;
    create function auth.role() returns text language sql stable as
      $$ select coalesce(nullif(current_setting('test.role', true), ''), 'anon') $$;
    create function private.is_dashboard_staff() returns boolean
      language sql stable as $$ select coalesce(current_setting('test.staff', true), 'false')='true' $$;
    create function private.guest_support_key() returns text
      language sql immutable as $$ select 'isolated-test-key' $$;
    create function extensions.digest(text, text) returns bytea
      language sql immutable as $$ select convert_to($1, 'UTF8') $$;
    create function extensions.pgp_sym_decrypt(bytea, text) returns text
      language sql immutable as $$ select convert_from($1, 'UTF8') $$;
    create function extensions.pgp_sym_encrypt(text, text, text default null) returns bytea
      language sql immutable as $$ select convert_to($1, 'UTF8') $$;
  `);

  for (const name of migrationNames) {
    const sql = await readFile(new URL(name, migrationRoot), "utf8");
    if (name === "20261207200000_guest_support_isolated_cases.sql") {
      // Execute the production moderation RPC definition against the isolated fixture;
      // the migration itself also provisions Vault, which is intentionally not emulated here.
      const moderation = sql.match(/create or replace function public\.moderate_guest_support_case\([\s\S]*?\$\$;/i);
      assert.ok(moderation, "production moderation RPC definition must exist");
      await db.exec(moderation[0]);
      continue;
    }
    await db.exec(sql);
  }

  const userId = "11111111-1111-4111-8111-111111111111";
  const caseId = "22222222-2222-4222-8222-222222222222";
  const supportId = "SC-ABCDEFG123";
  const token = "T".repeat(64);
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())",
    [userId, "verified@example.com"],
  );
  await db.query(
    `insert into private.guest_support_cases
      (id,support_id,session_token_hash,session_expires_at,status,contact_ciphertext,approved_at)
     values ($1,$2,convert_to($3,'UTF8'),now()+interval '2 hours','approved',
       convert_to($4,'UTF8'),now())`,
    [caseId, supportId, token, JSON.stringify({ email: "verified@example.com" })],
  );

  await db.query("select set_config('test.user_id',$1,false)", [userId]);
  // A UUID alone must never authorize a claim; the PostgREST role must be authenticated.
  await db.query("select set_config('test.role','anon',false)");
  await assert.rejects(
    db.query("select public.claim_guest_support_case($1,$2)", [supportId, token]),
    /guest claim denied/,
  );
  await db.query("select set_config('test.role','authenticated',false)");

  const claimed = await db.query(
    "select public.claim_guest_support_case($1,$2) as result",
    [supportId, token],
  );
  assert.equal(claimed.rows[0].result.claimed, true);

  const linked = await db.query(
    "select linked_user_id, linked_at from private.guest_support_cases where id=$1",
    [caseId],
  );
  assert.equal(linked.rows[0].linked_user_id, userId);
  assert.ok(linked.rows[0].linked_at);

  // The rightful owner may safely retry after a lost response; the RPC must
  // return an idempotent success without creating a second ownership transition.
  const ownerRetry = await db.query(
    "select public.claim_guest_support_case($1,$2) as result",
    [supportId, token],
  );
  assert.equal(ownerRetry.rows[0].result.claimed, true);
  assert.equal(ownerRetry.rows[0].result.already_linked, true);

  // Unknown identifiers and cross-account replays must expose the same denial.
  await assert.rejects(
    db.query("select public.claim_guest_support_case($1,$2)", ["SC-UNKNOWN123", token]),
    /guest claim denied/,
  );

  // A second verified account with the same email and a valid replayed guest
  // secret must receive the same generic denial, not learn that the case is
  // already linked to another user. The row lock serializes this claim path.
  // Model a legitimate email change by the original owner, after which a
  // different verified account may acquire the released address.
  await db.query("update auth.users set email=$2 where id=$1", [userId, "changed@example.com"]);
  const secondUserId = "99999999-9999-4999-8999-999999999999";
  await db.query(
    "insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())",
    [secondUserId, "verified@example.com"],
  );
  await db.query("select set_config('test.user_id',$1,false)", [secondUserId]);
  await assert.rejects(
    db.query("select public.claim_guest_support_case($1,$2)", [supportId, token]),
    /guest claim denied/,
  );
  await db.query("select set_config('test.user_id',$1,false)", [userId]);

  // Moderation after claim must commit, retain the ownership audit link,
  // and revoke the former owner's message access.
  await db.query("select set_config('test.staff','true',false)");
  await db.query("select public.moderate_guest_support_case($1,'block')", [caseId]);

  const blocked = await db.query(
    "select status, linked_user_id, linked_at from private.guest_support_cases where id=$1",
    [caseId],
  );
  assert.equal(blocked.rows[0].status, "blocked");
  assert.equal(blocked.rows[0].linked_user_id, userId);
  assert.ok(blocked.rows[0].linked_at);

  await assert.rejects(
    db.query("select public.get_my_claimed_guest_support_case($1)", [supportId]),
  );
  await assert.rejects(
    db.query("select public.send_my_claimed_guest_support_message($1,$2)", [supportId, "blocked reply"]),
  );
});

test("claim rejects an unverified account email", async (t) => {
  const db = new PGlite();
  t.after(async () => db.close());
  await db.exec(`
    create schema auth; create schema private; create schema extensions;
    create role anon; create role authenticated; create role service_role;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create table private.guest_support_cases(
      id uuid primary key,support_id text unique not null,session_token_hash bytea not null,
      session_expires_at timestamptz not null,status text not null,contact_ciphertext bytea not null,
      linked_user_id uuid,linked_at timestamptz
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.user_id',true),'')::uuid $$;
    create function auth.role() returns text language sql stable as
      $$ select coalesce(nullif(current_setting('test.role',true),''),'anon') $$;
    create function private.guest_support_key() returns text language sql immutable as $$ select 'test' $$;
    create function extensions.digest(text,text) returns bytea language sql immutable as $$ select convert_to($1,'UTF8') $$;
    create function extensions.pgp_sym_decrypt(bytea,text) returns text language sql immutable as $$ select convert_from($1,'UTF8') $$;
  `);
  const sql = await readFile(new URL(migrationNames[1], migrationRoot), "utf8");
  // Execute only the claim RPC portion: the first test exercises the complete migration set.
  const claimSql = sql.slice(sql.indexOf("create or replace function public.claim_guest_support_case"));
  await db.exec(claimSql);
  const userId = "33333333-3333-4333-8333-333333333333";
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,null)", [userId,"verified@example.com"]);
  await db.query("insert into private.guest_support_cases values($1,$2,convert_to($3,'UTF8'),now()+interval '1 hour','approved',convert_to($4,'UTF8'),null,null)",
    ["44444444-4444-4444-8444-444444444444","SC-ZYXWVUT987","S".repeat(64),JSON.stringify({email:"verified@example.com"})]);
  await db.query("select set_config('test.user_id',$1,false)", [userId]);
  await db.query("select set_config('test.role','authenticated',false)");
  await assert.rejects(
    db.query("select public.claim_guest_support_case($1,$2)", ["SC-ZYXWVUT987","S".repeat(64)]),
    /verified account email required/,
  );
});


test("claim rejects wrong session secrets, expired sessions, and verified-email mismatches", async (t) => {
  const db = new PGlite();
  t.after(async () => db.close());
  await db.exec(`
    create schema auth; create schema private; create schema extensions;
    create role anon; create role authenticated; create role service_role;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
    create table private.guest_support_cases(
      id uuid primary key,support_id text unique not null,session_token_hash bytea not null,
      session_expires_at timestamptz not null,status text not null,contact_ciphertext bytea not null,
      linked_user_id uuid,linked_at timestamptz
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.user_id',true),'')::uuid $$;
    create function auth.role() returns text language sql stable as
      $$ select coalesce(nullif(current_setting('test.role',true),''),'anon') $$;
    create function private.guest_support_key() returns text language sql immutable as $$ select 'test' $$;
    create function extensions.digest(text,text) returns bytea language sql immutable as $$ select convert_to($1,'UTF8') $$;
    create function extensions.pgp_sym_decrypt(bytea,text) returns text language sql immutable as $$ select convert_from($1,'UTF8') $$;
  `);
  const sql = await readFile(new URL(migrationNames[1], migrationRoot), "utf8");
  const claimSql = sql.slice(sql.indexOf("create or replace function public.claim_guest_support_case"));
  await db.exec(claimSql);
  const userId = "55555555-5555-4555-8555-555555555555";
  await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())", [userId,"verified@example.com"]);
  const cases = [
    ["66666666-6666-4666-8666-666666666666","SC-WRONGKEY01","C".repeat(64),"verified@example.com", false],
    ["77777777-7777-4777-8777-777777777777","SC-EXPIRED001","E".repeat(64),"verified@example.com", true],
    ["88888888-8888-4888-8888-888888888888","SC-MISMATCH01","M".repeat(64),"other@example.com", false],
  ];
  for (const [id,supportId,token,email,expired] of cases) {
    await db.query(
      `insert into private.guest_support_cases
        (id,support_id,session_token_hash,session_expires_at,status,contact_ciphertext)
       values($1,$2,convert_to($3,'UTF8'),case when $5 then now()-interval '1 hour' else now()+interval '1 hour' end,'approved',convert_to($4,'UTF8'))`,
      [id,supportId,token,JSON.stringify({email}),expired],
    );
  }
  await db.query("select set_config('test.user_id',$1,false)", [userId]);
  await db.query("select set_config('test.role','authenticated',false)");
  await assert.rejects(db.query("select public.claim_guest_support_case($1,$2)", ["SC-WRONGKEY01","W".repeat(64)]));
  await assert.rejects(db.query("select public.claim_guest_support_case($1,$2)", ["SC-EXPIRED001","E".repeat(64)]), /guest claim denied/);
  await assert.rejects(db.query("select public.claim_guest_support_case($1,$2)", ["SC-MISMATCH01","M".repeat(64)]), /guest claim denied/);
});
