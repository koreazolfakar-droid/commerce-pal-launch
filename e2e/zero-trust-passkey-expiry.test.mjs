import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
const edge = await readFile(new URL("../supabase/functions/dashboard-passkey-stepup/index.ts", import.meta.url), "utf8");

test("passkey ticket expiry and fresh proof are rechecked after upstream lookups", () => {
  const lookup = edge.lastIndexOf("await admin.auth.admin.passkey.listPasskeys");
  const clock = edge.indexOf("const consumeNow = Date.now()");
  const consume = edge.indexOf(".update({ consumed_at: consumedAt })");
  assert.ok(lookup >= 0 && lookup < clock && clock < consume);
  const gate = edge.slice(clock, consume);
  assert.match(gate, /ticketExpiry <= consumeNow/);
  assert.match(gate, /hasFreshPasskeyAmr\(passkeyClaims, ticketCreatedMs, consumeNow\)/);
  assert.match(gate, /consumeNow - latestUsedMs > PASSWORD_STAGE_WINDOW_MS/);
  assert.match(gate, /new Date\(consumeNow\)\.toISOString\(\)/);
});
test("ticket consumption conditionally matches ownership, session, expiry and unused state", () => {
  const mutation = edge.slice(edge.indexOf(".update({ consumed_at: consumedAt })"), edge.indexOf("if (consumeError)"));
  assert.match(mutation, /\.eq\("id", ticket\.id\)/);
  assert.match(mutation, /\.eq\("user_id", mainUser\.id\)/);
  assert.match(mutation, /\.eq\("password_session_id", sessionId\)/);
  assert.match(mutation, /\.gt\("expires_at", consumedAt\)/);
  assert.match(mutation, /\.is\("consumed_at", null\)/);
});
test("passkey deletion rechecks fresh TOTP immediately before mutation", () => {
  const gate = edge.indexOf("if (!hasFreshTotpAmr(claims, Date.now()))");
  const lookup = edge.indexOf("const ownsPasskey");
  const mutation = edge.indexOf("await admin.auth.admin.passkey.deletePasskey");
  assert.ok(lookup >= 0 && lookup < gate && gate < mutation);
});
