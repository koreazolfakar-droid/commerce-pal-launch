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
});

test("delivered order additions are locked even if a customer requested the item before delivery", async()=>{
 const [sql,ui,dashboard]=await Promise.all([read("supabase/migrations/20261129211000_support_order_final_state_lock.sql"),read("src/components/support/SupportOrderAddition.tsx"),read("src/dashboard/pages/OrderDetailPage.tsx")]);
 assert.match(sql,/ord\.status in \('delivered','done','cancelled'\)/);
 assert.match(sql,/where id=p_order_id and customer_user_id=p_customer_id for update/);
 assert.match(sql,/then 'expired' else a\.status end as status/);
 assert.match(sql,/o\.version=a\.order_version and o\.total=a\.previous_total/);
 assert.match(ui,/row\.status==="pending" && row\.order_status==="new" && row\.payment_status==="unpaid"/);
 assert.match(ui,/support-addition-locked/);
 assert.match(dashboard,/const isOrderLocked = \["delivered", "done", "cancelled"\]/);
 assert.match(dashboard,/dashboard-order-locked/);
 assert.match(dashboard,/order\.paymentStatus === "unpaid" && !isOrderLocked/);
});
