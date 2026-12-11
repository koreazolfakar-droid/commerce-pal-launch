import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const page = await readFile(new URL("../src/dashboard/pages/GuestSupportInboxPage.tsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../supabase/migrations/20261208130000_guest_support_staff_message_reader.sql", import.meta.url), "utf8");
test("guest inbox UI uses only staff moderation and message RPCs", () => {
  assert.match(page, /list_guest_support_cases/);
  assert.match(page, /moderate_guest_support_case/);
  assert.match(page, /reply_guest_support_case/);
  assert.match(page, /get_guest_support_case_messages/);
  assert.doesNotMatch(page, /from\(["']guest_support_(cases|messages)["']\)/);
});
test("staff message reader enforces step-up, approved status and bounded decryption", () => {
  assert.match(migration, /not private\.is_dashboard_staff\(\)/);
  assert.match(migration, /case_status<>'approved'/);
  assert.match(migration, /limit greatest\(1,least\(coalesce\(p_limit,100\),100\)\)/);
  assert.match(migration, /pgp_sym_decrypt/);
  assert.match(migration, /revoke all on function public\.get_guest_support_case_messages\(uuid,integer\) from public,anon/);
});
