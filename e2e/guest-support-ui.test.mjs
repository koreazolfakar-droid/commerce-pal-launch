import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const route = await readFile(new URL("../src/routes/guest-support.tsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261208001500_guest_support_session_and_staff_inbox.sql", import.meta.url), "utf8");

test("guest UI stores only the public case ID and requires manual secret re-entry", () => {
  assert.match(route, /sessionStorage/);
  assert.doesNotMatch(route, /localStorage/);
  assert.match(route, /minLength=\\{?40\\}?/);
  assert.match(route, /if \(!token \|\| !client\.current\) return/);
  assert.match(route, /get_guest_support_session/);
  assert.match(route, /نسخ مفتاح الجلسة/);
  assert.match(route, /navigator\.clipboard\.writeText\(sessionToken\)/);
});

test("guest UI requires a server-verified Turnstile token before intake", () => {
  assert.match(route, /VITE_TURNSTILE_SITE_KEY/);
  assert.match(route, /!captchaToken/);
  assert.match(route, /guest-support-intake/);
  assert.match(route, /turnstile\/v0\/api\.js/);
});

test("guest UI does not render composer until server reports approved", () => {
  assert.match(route, /status === "approved" \?/);
  assert.match(route, /send_guest_support_message/);
  assert.match(migration, /c\.status<>'approved'/);
  assert.match(migration, /where id=p_case_id and status='approved'/);
});


test("guest Turnstile uses a local structural type and does not redeclare the shared Window API", () => {
  assert.match(route, /type GuestTurnstileApi/);
  assert.match(route, /getGuestTurnstile/);
  assert.doesNotMatch(route, /declare global\\s*\\{\\s*interface Window/);
});

const claimMigration = await readFile(new URL("../supabase/migrations/20261208160000_guest_support_verified_case_claim.sql", import.meta.url), "utf8");

test("guest UI offers a verified signed-in account to claim only the approved support conversation", () => {
  assert.match(route, /supabase\.auth\.getUser\(\)/);
  assert.match(route, /user\?\.email_confirmed_at/);
  assert.match(route, /claim_guest_support_case/);
  assert.match(route, /status === "approved" && verifiedAccountEmail/);
  assert.match(route, /لا تُنقل الطلبيات أو عناوين التوصيل/);
  assert.match(claimMigration, /email_confirmed_at/);
  assert.match(claimMigration, /session_token_hash <> extensions\.digest/);
});

test("guest verified-email refresh is deferred outside Supabase auth callbacks", () => {
  const callback = route.match(/onAuthStateChange\(\(\) => \{([\s\S]*?)\n    \}\);/);
  assert.ok(callback, "auth state listener must remain registered");
  assert.match(callback[1], /window\.setTimeout\(/);
  assert.match(callback[1], /void syncVerifiedEmail\(\)/);
  assert.doesNotMatch(callback[1], /getUser\(\)/);
  assert.match(route, /authSyncTimer !== undefined\) window\.clearTimeout\(authSyncTimer\)/);
});
