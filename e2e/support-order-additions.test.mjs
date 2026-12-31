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
  assert.match(ui,/price: product\.price, total: selected\.total/);
  assert.match(ui,/requestId\.current \?\?= crypto\.randomUUID/);
  assert.match(ui,/staff && canSend && row\.status==="pending"/);
  assert.match(ui,/support-add-item-confirm/);
  assert.match(thread,/<SupportAddItemComposer/);
  assert.match(thread,/<SupportOrderAdditionCards/);
  assert.match(ui,/result\.id !== requestId\.current/);
  assert.match(ui,/client\.setQueryData<SupportOrderAddition\[\]>\(key/);
  assert.match(ui,/max-w-\[min\(85%,24rem\)\]/);
  assert.doesNotMatch(thread,/page === 0 && !historySearchOpen && <SupportOrderAdditionCards/);
  assert.match(thread,/linkedAdditions.get\(message.id\)/);
  assert.match(thread,/rows=\{\[linkedAddition\]\} inline/);
});

test("resolved additions remain visible separately from pending actions and refresh profile data",async()=>{
  const [ui,profile] = await Promise.all([read("src/components/support/SupportOrderAddition.tsx"),read("src/dashboard/pages/SupportMessagesPage.tsx")]);
  assert.match(ui,/filter\(row => row.status === "pending"\)/);
  assert.match(ui,/pending\.slice\(0,visibleCount\)/);
  assert.match(ui,/inline \? resolved : \[\]/);
  assert.match(ui,/Approved ✓/);
  assert.match(ui,/if \(!pending\.length && !resolved\.length\) return null/);
  assert.match(ui,/setConfirm\(null\);void refresh\(\)\.catch/);
  assert.match(ui,/support_order_additions_for_orders/);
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
  assert.match(ui,/support_order_additions_for_messages/);
});

test("message links are server-generated, scoped to the customer and bounded by message IDs",async()=>{
  const sql=await read("supabase/migrations/20261130160000_support_order_message_links.sql");
  assert.match(sql,/request_message_id uuid unique references public.store_support_messages/);
  assert.match(sql,/update private.support_order_additions set request_message_id=linked_message where id=p_id/);
  assert.match(sql,/update private.support_order_additions set decision_message_id=linked_message where id=req.id/);
  assert.match(sql,/a.customer_id=p_customer_id and \(a.request_message_id=any\(p_message_ids\) or a.decision_message_id=any\(p_message_ids\)\)/);
  assert.match(sql,/cardinality\(p_message_ids\)>500/);
  assert.match(sql,/auth.uid\(\)=p_customer_id/);
  assert.match(sql,/ord.version<>req.order_version/);
});

test("historical product cards expose explicit customer consent and staff invitation, not implicit approval",async()=>{
 const [ui,thread]=await Promise.all([read("src/components/support/SupportOrderAddition.tsx"),read("src/components/support/SupportThread.tsx")]);
 assert.match(thread,/support-message-add-item/);
 assert.match(thread,/support-invite-add-item/);
 assert.match(thread,/prepareAdditionInvitation/);
 assert.match(ui,/fetchProductByHandle\(product.handle\)/);
 assert.match(ui,/edge.node.id===product.variant_id/);
 assert.match(ui,/changeSupportOrderAddition<[^>]+>\(viewerId, "request"/);
});

test("confirmed unpaid amendments reserve only added units after consent and approval",async()=>{
 const sql=await read("supabase/migrations/20261130180000_support_confirmed_order_additions.sql");
 assert.match(sql,/ord.status not in \('new','confirmed'\) or ord.payment_status<>'unpaid'/);
 assert.match(sql,/o.status in \('new','confirmed'\) and o.payment_status='unpaid'/);
 assert.match(sql,/customer_user_id=p_customer_id for update/);
 assert.match(sql,/ord.version<>req.order_version/);
 assert.match(sql,/req.status<>'pending'/);
 assert.match(sql,/if ord.status='confirmed' and catalog.track_inventory then/);
 assert.match(sql,/stock_quantity=stock_quantity-p_quantity/);
 assert.match(sql,/'sale',-p_quantity,'order',ord.id::text/);
 assert.match(sql,/update private.support_order_additions set status='approved'/);
 assert.ok(sql.indexOf("return jsonb_build_object('id',p_id,'status','pending')")<sql.indexOf("stock_quantity=stock_quantity-p_quantity"));
});

test("expiry projection derives stale pending state from the authoritative order without mutating request rows", async () => {
  const sql = await read("supabase/migrations/20261209192000_support_order_addition_expiry_projection.sql");
  assert.match(sql, /case when a\.status='pending' and \(o\.status not in \('new','confirmed'\) or o\.payment_status<>'unpaid' or o\.version<>a\.order_version or o\.total<>a\.previous_total\) then 'expired' else a\.status end as status/);
  assert.match(sql, /o\.status in \('new','confirmed'\) and o\.payment_status='unpaid'/);
  assert.match(sql, /ord\.status not in \('new','confirmed'\) or ord\.payment_status<>'unpaid'/);
  assert.match(sql, /ord\.version<>req\.order_version or ord\.total<>req\.previous_total/);
  assert.doesNotMatch(sql, /update private\.support_order_additions set status='expired'/);
});

test("confirmed unpaid approvals reserve only incremental stock and preserve atomic order updates", async () => {
  const sql = await read("supabase/migrations/20261209192000_support_order_addition_expiry_projection.sql");
  assert.match(sql, /if ord\.status='confirmed' and catalog\.track_inventory then/);
  assert.match(sql, /stock_quantity=stock_quantity-p_quantity/);
  assert.match(sql, /values\(catalog\.product_id,p_variant_id,'sale',-p_quantity,'order',ord\.id::text/);
  assert.match(sql, /where id=p_variant_id and stock_quantity>=p_quantity/);
  assert.match(sql, /for update of v/);
  assert.match(sql, /where id=p_order_id and customer_user_id=p_customer_id for update/);
  assert.match(sql, /update public\.store_orders set subtotal=subtotal\+delta,total=result_total,version=version\+1/);
  assert.match(sql, /support_item_added/);
});


test("idempotent request replay projects stale pending additions as expired without mutating commerce state", async () => {
  const sql = await read("supabase/migrations/20261214111500_support_order_addition_expiry_replay.sql");
  const replay = sql.slice(
    sql.indexOf("-- Replay must report the current effective state"),
    sql.indexOf("elsif p_action<>'request' then", sql.indexOf("-- Replay must report the current effective state")),
  );
  assert.match(replay, /select \* into ord from public\.store_orders/);
  assert.match(replay, /req\.status='pending' and \([\s\S]*not found[\s\S]*\) then 'expired'/);
  assert.match(replay, /req\.status='pending'/);
  assert.match(replay, /ord\.status not in \('new','confirmed'\)/);
  assert.match(replay, /ord\.payment_status<>'unpaid'/);
  assert.match(replay, /ord\.version<>req\.order_version/);
  assert.match(replay, /ord\.total<>req\.previous_total/);
  assert.match(replay, /jsonb_build_object\('id',req\.id,'status',replay_status\)/);
  assert.doesNotMatch(replay, /\b(update|insert|delete)\s+/i);
  assert.match(sql, /return jsonb_build_object\('id',req\.id,'status',req\.status,'new_total',req\.new_total\)/);
});
