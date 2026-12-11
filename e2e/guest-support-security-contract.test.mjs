import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261207200000_guest_support_isolated_cases.sql", import.meta.url), "utf8");
const intake = await readFile(new URL("../supabase/functions/guest-support-intake/index.ts", import.meta.url), "utf8");
const config = await readFile(new URL("../supabase/config.toml", import.meta.url), "utf8");

test("guest identities remain separate from auth.users and registered chat", () => {
  assert.match(migration, /create table if not exists private\.guest_support_cases/);
  assert.match(migration, /create table if not exists private\.guest_support_messages/);
  assert.match(migration, /revoke all on private\.guest_support_cases, private\.guest_support_messages from public, anon, authenticated/);
  assert.doesNotMatch(migration, /insert into public\.store_support_messages/);
});

test("guest messaging is impossible until approval and valid session proof", () => {
  assert.match(migration, /c\.status<>'approved'/);
  assert.match(migration, /c\.session_expires_at<=now\(\)/);
  assert.match(migration, /c\.session_token_hash<>extensions\.digest\(p_session_token,'sha256'\)/);
  assert.match(migration, /if auth\.uid\(\) is not null/);
});

test("moderation uses the canonical MFA-aware staff gate without bypassing passkey step-up", () => {
  assert.match(migration, /not private\.is_dashboard_staff\(\)/);
  assert.match(migration, /session-bound passkey step-up/);
  assert.doesNotMatch(migration, /auth\.jwt\(\)->>'aal','aal1'\)<>\s*'aal2'/);
});

test("public intake validates Turnstile server-side and applies IP throttling", () => {
  assert.match(intake, /challenges\.cloudflare\.com\/turnstile\/v0\/siteverify/);
  assert.match(intake, /consume_edge_rate_limit/);
  assert.match(intake, /Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type"/);
  assert.match(intake, /guest-support:intake:/);
  assert.match(intake, /crypto\.getRandomValues/);
  assert.match(intake, /sessionToken/);
  assert.match(config, /\[functions\.guest-support-intake\][\s\S]*?verify_jwt = false/);
});

const sessionAndInbox = await readFile(new URL("../supabase/migrations/20261208001500_guest_support_session_and_staff_inbox.sql", import.meta.url), "utf8");

test("guest session reads require the unexpired independent secret and never expose pending/rejected/blocked cases", () => {
  assert.match(sessionAndInbox, /p_session_token is null or length\(p_session_token\)<40/);
  assert.match(sessionAndInbox, /c\.session_expires_at<=now\(\)/);
  assert.match(sessionAndInbox, /c\.status<>'approved'/);
  assert.match(sessionAndInbox, /grant execute on function public\.get_guest_support_session\(text,text\) to anon/);
  assert.match(sessionAndInbox, /order by created_at desc,id desc\s+limit 100/);
});

test("staff inbox and replies are restricted to the canonical step-up gate", () => {
  assert.match(sessionAndInbox, /public\.list_guest_support_cases/);
  assert.match(sessionAndInbox, /public\.reply_guest_support_case/);
  assert.equal((sessionAndInbox.match(/not private\.is_dashboard_staff\(\)/g) || []).length, 2);
  assert.match(sessionAndInbox, /where id=p_case_id and status='approved'/);
  assert.match(sessionAndInbox, /grant execute on function public\.list_guest_support_cases\(integer\) to authenticated/);
  assert.match(sessionAndInbox, /grant execute on function public\.reply_guest_support_case\(uuid,text\) to authenticated/);
});

test("staff inbox retains rejected, blocked and expired cases for audit", () => {
  assert.match(sessionAndInbox, /Include rejected\/blocked\/expired cases for staff audit/);
  assert.doesNotMatch(sessionAndInbox, /where status in \('pending','approved'\)/);
});


const statusOnlyMigration = await readFile(new URL("../supabase/migrations/20261208110000_guest_support_status_without_chat.sql", import.meta.url), "utf8");
test("guest can poll moderation status with session proof but cannot read message bodies before approval", () => {
  assert.match(statusOnlyMigration, /c\.session_token_hash<>extensions\.digest\(p_session_token,'sha256'\)/);
  assert.match(statusOnlyMigration, /visible_status := case[\s\S]*when c\.session_expires_at<=now\(\) then 'expired'/);
  assert.match(statusOnlyMigration, /if visible_status='approved' then[\s\S]*pgp_sym_decrypt/);
  assert.match(statusOnlyMigration, /'messages',msgs/);
  assert.match(statusOnlyMigration, /grant execute on function public\.get_guest_support_session\(text,text\) to anon/);
});

const guestRoute = await readFile(new URL("../src/routes/guest-support.tsx", import.meta.url), "utf8");
test("guest bearer session secrets are memory-only and never restored from Web Storage", () => {
  assert.match(guestRoute, /sessionStorage\.setItem\(STORAGE_KEY, JSON\.stringify\(\{ supportId: value\.supportId, expiresAt: value\.expiresAt, claimed: value\.claimed === true \}\)\)/);
  assert.doesNotMatch(guestRoute, /sessionStorage\.setItem\(STORAGE_KEY, JSON\.stringify\(value\)\)/);
  assert.match(guestRoute, /setSessionToken\(""\)/);
  assert.match(guestRoute, /Never restore a bearer credential from browser storage/);
});
