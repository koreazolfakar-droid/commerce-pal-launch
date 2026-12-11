import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const route = await readFile(new URL("../src/routes/guest-support.tsx", import.meta.url), "utf8");
const intake = await readFile(new URL("../supabase/functions/guest-support-intake/index.ts", import.meta.url), "utf8");

test("guest bearer secret is never persisted and is cleared when the guest session is disconnected", () => {
  assert.match(route, /sessionStorage\.setItem\(STORAGE_KEY, JSON\.stringify\(\{\s*supportId: value\.supportId,\s*expiresAt: value\.expiresAt,\s*claimed: value\.claimed === true\s*\}\)\)/);
  assert.doesNotMatch(route, /sessionStorage\.setItem\(STORAGE_KEY,[^\n]*sessionToken/);
  assert.match(route, /const disconnect = \\(\\) => \\{[\\s\\S]*setSessionToken\\(""\\)/);
  assert.match(route, /setSessionToken\(""\)/);
});

test("secret disclosure and clipboard access require an explicit reveal action", () => {
  assert.match(route, /const \[showSessionSecret, setShowSessionSecret\] = useState\(false\)/);
  assert.match(route, /showSessionSecret \? <code[\s\S]*sessionToken/);
  assert.match(route, /showSessionSecret && <button[\s\S]*navigator\.clipboard\.writeText\(sessionToken\)/);
  assert.match(route, /showSessionSecret \? "إخفاء المفتاح" : "إظهار المفتاح"/);
});

test("intake creates independent high-entropy public and private credentials", () => {
  assert.match(intake, /const supportId="SC-"/);
  assert.match(intake, /const tokenBytes=new Uint8Array\(32\)/);
  assert.match(intake, /crypto\.getRandomValues\(tokenBytes\)/);
  assert.match(intake, /p_token_hash:await sha256\(sessionToken\)/);
  assert.match(intake, /"Cache-Control":"no-store"/);
  assert.match(intake, /"Referrer-Policy":"no-referrer"/);
});
