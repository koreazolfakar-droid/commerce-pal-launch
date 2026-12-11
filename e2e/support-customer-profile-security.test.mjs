import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");

test("support customer profile RPC is staff-only and bounded", async () => {
  const sql = await read("supabase/migrations/20261129150000_support_customer_profiles.sql");
  assert.match(sql, /auth\\.uid\\(\\) is null or not private\\.is_dashboard_staff\\(\\)/);
  assert.match(sql, /cardinality\\(p_customer_ids\\)[\\s\\S]*?> 50/);
  assert.match(sql, /language plpgsql stable security definer set search_path = pg_catalog, pg_temp/);
  assert.match(sql, /language sql stable security invoker set search_path = pg_catalog, pg_temp/);
  assert.match(sql, /revoke all on function private\\.support_customer_profiles_impl\\(uuid\\[\\]\\) from public, anon, authenticated/);
  assert.match(sql, /revoke all on function public\\.support_customer_profiles\\(uuid\\[\\]\\) from public, anon/);
  assert.match(sql, /grant execute on function public\\.support_customer_profiles\\(uuid\\[\\]\\) to authenticated/);
});

test("profile order totals are derived only from the exact authenticated account identity", async () => {
  const sql = await read("supabase/migrations/20261129150000_support_customer_profiles.sql");
  const orderCount = sql.match(/\\(\\s*select count\\(\\*\\)\\s*from public\\.store_orders[\\s\\S]*?\\)/i)?.[0] ?? "";
  assert.match(orderCount, /customer_user_id\\s*=\\s*u\\.id/i);
  assert.doesNotMatch(orderCount, /phone/i);
  assert.match(sql, /where u\\.id = any\\(p_customer_ids\\)/);
  assert.match(sql, /exists \\(select 1 from public\\.store_support_messages m where m\\.customer_id = u\\.id\\)/);
});

test("dashboard profile lookup deduplicates and caps requested identities before the RPC", async () => {
  const [api, page] = await Promise.all([
    read("src/lib/supportChat.ts"),
    read("src/dashboard/pages/SupportMessagesPage.tsx"),
  ]);
  assert.match(api, /looseSupabase\\.rpc\\("support_customer_profiles", \\{ p_customer_ids: \\[\\.\\.\\.new Set\\(ids\\)\\]\\.slice\\(0, 50\\) \\}\\)/);
  assert.match(api, /if \\(!ids\\.length\\) return \\[\\]/);
  assert.match(page, /loadSupportCustomerProfiles\\(ids\\)/);
  assert.match(page, /profile\\?\\.order_count/);
});
