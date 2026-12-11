import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../supabase/migrations/20261209024700_guest_support_moderation_after_claim.sql", import.meta.url), "utf8");
const ownerAccess = await readFile(new URL("../supabase/migrations/20261208170000_guest_support_claimed_owner_access.sql", import.meta.url), "utf8");
const ownerReply = await readFile(new URL("../supabase/migrations/20261208180000_guest_support_claimed_owner_reply.sql", import.meta.url), "utf8");

test("staff moderation can block a claimed case without violating the ownership audit constraint", () => {
  assert.match(migration, /drop constraint if exists guest_case_link_requires_approved/i);
  assert.match(migration, /check \(linked_user_id is null or linked_at is not null\)/i);
});

test("blocked claimed cases remain inaccessible to the former owner", () => {
  assert.match(ownerAccess, /c\.status<>'approved'/);
  assert.match(ownerReply, /c\.status<>'approved'/);
});
