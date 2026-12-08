import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const claim = await readFile(new URL("../supabase/migrations/20261208160000_guest_support_verified_case_claim.sql", import.meta.url), "utf8");

test("guest case claim requires authenticated identity and server-confirmed email", () => {
  assert.match(claim, /auth\.uid\(\) is null or auth\.role\(\) <> 'authenticated'/);
  assert.match(claim, /u\.email_confirmed_at/);
  assert.match(claim, /v_confirmed_at is null/);
  assert.match(claim, /lower\(coalesce\(v_contact ->> 'email', ''\)\) <> v_user_email/);
});

test("guest case claim also requires the independent unexpired session secret and approval", () => {
  assert.match(claim, /v_case\.status <> 'approved'/);
  assert.match(claim, /v_case\.session_expires_at <= now\(\)/);
  assert.match(claim, /v_case\.session_token_hash <> extensions\.digest\(p_session_token, 'sha256'\)/);
  assert.match(claim, /for update/);
});

test("claim is atomic, idempotent for the same account, and rejects cross-account ownership", () => {
  assert.match(claim, /v_case\.linked_user_id = v_user_id/);
  assert.match(claim, /already linked to another account/);
  assert.match(claim, /where id = v_case\.id\s+and linked_user_id is null/);
  assert.match(claim, /errcode = '40001'/);
});

test("claim does not infer ownership of orders, addresses or profile data", () => {
  assert.match(claim, /Orders and saved addresses are intentionally NOT claimed/);
  assert.doesNotMatch(claim, /update public\.store_orders/i);
  assert.doesNotMatch(claim, /insert into public\.store_customer_addresses/i);
  assert.doesNotMatch(claim, /update public\.store_customer_profiles/i);
});

test("claim RPC is unavailable to anonymous and public roles", () => {
  assert.match(claim, /revoke all on function public\.claim_guest_support_case\(text, text\) from public, anon/);
  assert.match(claim, /grant execute on function public\.claim_guest_support_case\(text, text\) to authenticated/);
});

const ownerAccess = await readFile(new URL("../supabase/migrations/20261208170000_guest_support_claimed_owner_access.sql", import.meta.url), "utf8");
const ownerReply = await readFile(new URL("../supabase/migrations/20261208180000_guest_support_claimed_owner_reply.sql", import.meta.url), "utf8");

test("claim revokes the old guest credential path and exposes messages only to the linked owner", () => {
  assert.match(ownerAccess, /linked_user_id\\s*=\\s*auth\\.uid\\(\\)/);
  assert.match(ownerAccess, /linked_user_id\\s*=\\s*auth\\.uid\\(\\)/);
  assert.match(ownerAccess, /get_my_claimed_guest_support_case/);
  assert.match(ownerAccess, /grant execute on function public\.get_my_claimed_guest_support_case\(text\) to authenticated/);
  assert.match(ownerReply, /linked_user_id\\s*=\\s*auth\\.uid\\(\\)/);
  assert.match(ownerReply, /grant execute on function public\.send_my_claimed_guest_support_message\(text,text\) to authenticated/);
  assert.match(ownerAccess, /revoke all on function public\.send_guest_support_message\(text,text,text\) from public,authenticated/);
});
