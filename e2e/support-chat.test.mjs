import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
test("support messages enforce ownership, staff authorization and immutable timestamps", async () => {
  const sql = await read("supabase/migrations/20261129140000_store_support_chat.sql");
  assert.match(sql, /enable row level security/);
  assert.match(sql, /revoke all on table public.store_support_messages from public, anon, authenticated/);
  assert.match(sql, /grant insert \(customer_id, sender, body\)/);
  assert.match(sql, /auth.uid\(\)\) = customer_id/);
  assert.match(sql, /sender = 'support' and \(select private.is_dashboard_staff\(\)\)/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /interval '24 hours'/);
  assert.doesNotMatch(sql, /security definer/i);
  assert.doesNotMatch(sql, /grant (update|delete)/i);
});
test("storefront support is private and dashboard messages resolve to a live inbox", async () => {
  const [layout, launcher, route, thread] = await Promise.all([read("src/components/StoreLayout.tsx"),read("src/components/support/SupportChatLauncher.tsx"),read("src/dashboard/config/routes.tsx"),read("src/components/support/SupportThread.tsx")]);
  assert.match(layout, /<SupportChatLauncher/);
  assert.match(launcher, /!user \?/);
  assert.match(route, /id: "messages",[\s\S]*?page: supportMessagesPage/);
  assert.match(thread, /refetchInterval: page === 0 \? 5000 : false/);
  assert.doesNotMatch(thread, /dangerouslySetInnerHTML/);
});
