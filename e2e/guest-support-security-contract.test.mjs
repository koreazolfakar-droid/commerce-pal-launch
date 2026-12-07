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
