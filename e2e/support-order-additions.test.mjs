import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
test("chat order amendments require owner consent and staff approval and preserve the order stock lifecycle", async () => {
  const sql = await read("supabase/migrations/20261129210000_support_order_additions.sql");
  assert.match(sql,/revoke all on private\.support_order_additions from public, anon, authenticated/);
  assert.match(sql,/where id=p_order_id and customer_user_id=p_customer_id for update/);
  assert.match(sql,/p_action<>'request' and not staff/);
  assert.match(sql,/ord\.status<>'new' or ord\.payment_status<>'unpaid'/);
  assert.match(sql,/ord\.version<>req\.order_version/);
  assert.match(sql,/catalog\.price is distinct from p_expected_price/);
  assert.match(sql,/ord\.total is distinct from p_expected_total/);
  assert.match(sql,/req\.status<>'pending'/);
  assert.match(sql,/update public\.store_orders set subtotal=subtotal\+delta,total=result_total,version=version\+1/);
  assert.match(sql,/support_item_added/);
  assert.doesNotMatch(sql,/update public\.store_product_variants/);
  assert.doesNotMatch(sql,/insert into public\.store_inventory_movements/);
});
test("add item is explicit, order-specific and does not use the ordinary send button",async()=>{
  const [ui,thread] = await Promise.all([read("src/components/support/SupportOrderAddition.tsx"),read("src/components/support/SupportThread.tsx")]);
  assert.match(ui,/support-add-item-toggle/);
  assert.match(ui,/support-add-item-order/);
  assert.match(ui,/p_expected_total: selected\.total/);
  assert.match(ui,/requestId\.current \?\?= crypto\.randomUUID/);
  assert.match(ui,/staff && canSend && row\.status==="pending"/);
  assert.match(ui,/support-add-item-confirm/);
  assert.match(thread,/<SupportAddItemComposer/);
  assert.match(thread,/<SupportOrderAdditionCards/);
  assert.match(ui,/result\.id !== requestId\.current/);
  assert.match(ui,/client\.setQueryData<SupportOrderAddition\[\]>\(key/);
  assert.match(ui,/max-h-\[min\(30dvh,15rem\)\]/);
  assert.doesNotMatch(thread,/page === 0 && !historySearchOpen && <SupportOrderAdditionCards/);
});

test("resolved additions remain visible separately from pending actions and refresh profile data",async()=>{
  const [ui,profile] = await Promise.all([read("src/components/support/SupportOrderAddition.tsx"),read("src/dashboard/pages/SupportMessagesPage.tsx")]);
  assert.match(ui,/filter\(row => row.status === "pending"\)/);
  assert.match(ui,/pending\.slice\(0,visibleCount\)/);
  assert.match(ui,/resolved\.slice\(0,1\)/);
  assert.match(ui,/Approved ✓/);
  assert.match(ui,/if \(!pending\.length && !resolved\.length\) return null/);
  assert.match(ui,/setConfirm\(null\);setShowResolved\(true\);void refresh\(\)\.catch/);
  assert.match(ui,/known\.test\(reason\)/);
  assert.match(ui,/client\.setQueryData<SupportOrderAddition\[\]>/);
  assert.match(ui,/\["support-account-order-detail", viewerId, customerId\]/);
  assert.match(ui,/\["support-account-orders", viewerId, customerId\]/);
  assert.match(profile,/row.order_id === order.id && row.status === "approved"/);
  assert.match(profile,/row.variant_id === item.variantId/);
  assert.match(profile,/support-order-item-added/);
  assert.match(profile,/support-order-added-history/);
});


test("pending addition cards are expandable and confirmation is scoped to the active conversation",async()=>{
  const ui = await read("src/components/support/SupportOrderAddition.tsx");
  assert.match(ui,/pending\.length > visibleCount/);
  assert.match(ui,/setVisibleCount\(count => count \+ 5\)/);
  assert.match(ui,/confirm\?\.viewerId === viewerId && confirm\?\.customerId === customerId/);
  assert.match(ui,/pending\.some\(row => row\.id === activeConfirm\.id\)/);
  assert.match(ui,/query\.isError && !query\.data/);
});
