import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
test("product snapshots are server-derived, encrypted and protected by existing authorization and rate limits", async () => {
  const sql = await read("supabase/migrations/20261129160000_support_product_context.sql");
  assert.match(sql, /p\.status = 'active'/);
  assert.match(sql, /sv\.product_id = p\.id and sv\.is_active/);
  assert.match(sql, /p_variant_id is null or v\.id = p_variant_id/);
  assert.match(sql, /auth\.uid\(\) is distinct from p_customer_id/);
  assert.match(sql, /p_sender = 'support' and not private\.is_dashboard_staff\(\)/);
  assert.match(sql, /pg_advisory_xact_lock/);
  assert.match(sql, /interval '24 hours'/);
  assert.match(sql, /pgp_sym_encrypt\(snapshot::text, private\.store_support_key\(\), 'cipher-algo=aes256/);
  assert.match(sql, /context_ciphertext bytea/);
  assert.match(sql, /read_store_support_messages_impl\(p_customer_id, p_offset\)/);
  assert.match(sql, /revoke all on function public\.send_store_support_product\(uuid,text,text,uuid,uuid\) from public, anon/);
});
test("product selection stays inside chat, draft chips do not send, and both thread views render cards", async () => {
  const [route, card, compact, launcher, thread, api, inbox] = await Promise.all(["src/routes/product.$handle.tsx", "src/components/ProductCard.tsx", "src/components/CompactProductCard.tsx", "src/components/support/SupportChatLauncher.tsx", "src/components/support/SupportThread.tsx", "src/lib/supportChat.ts", "src/dashboard/pages/SupportMessagesPage.tsx"].map(read));
  for (const source of [route, card, compact]) assert.doesNotMatch(source, /AskProductButton/);
  assert.match(thread, /support-purchased-toggle/);
  assert.match(thread, /support-catalog-toggle/);
  assert.match(thread, /sendSupportPurchasedInquiry\(customerId, purchasePrefix \+ replyPrefix \+ draft, purchased\.item\.productId, purchased\.item\.variantId\)/);
  const [picker, chooser] = await Promise.all(["src/components/support/SupportPurchasedPicker.tsx", "src/components/support/SupportOrderChooser.tsx"].map(read));
  // One cached order list feeds both the purchased-item picker and the order chooser.
  assert.match(chooser, /loadMyOrders\(100, true\)/);
  assert.match(picker, /useSupportOrderSummaries\(viewerId/);
  assert.match(picker, /loadMyOrderItems\(order!\.orderId\)/);
  assert.match(picker, /\["support-my-order-items", viewerId, order\?\.orderId\]/);
  assert.match(picker, /onClick=\{\(\) => onSelect\(/);
  // Only an unavailable product is retried as text, never an unclear failure.
  assert.match(api, /if \(!productUnavailable\(error[^)]*\)\) throw error/);
  assert.match(api, /error\?\.code === "22023" && error\.message\.includes\("Product or variant unavailable"\)/);
  const orderApi = await read("supabase/functions/customer-orders/index.ts");
  assert.match(orderApi, /\.eq\("customer_user_id", user\.id\)/);
  const [provider, button, layout] = await Promise.all(["src/components/support/SupportChatContext.tsx", "src/components/support/AskProductButton.tsx", "src/components/StoreLayout.tsx"].map(read));
  assert.match(provider, /askProduct: value => \{ setOrder\(null\); setProduct\(value\); setOpen\(true\); \}/);
  assert.match(button, /disabled=\{!chat\?\.ready\}/);
  assert.match(button, /chat\?\.askProduct\(supportProductPreview\(product, variant\)\)/);
  assert.match(layout, /<SupportChatProvider/);
  assert.match(launcher, /const \{ ready, open, setOpen, product, setProduct, order, setOrder \} = chat/);
  assert.doesNotMatch(api, /dispatchEvent\(/);
  assert.match(thread, /onClick=\{\(\) => insertText\(question\)\}/);
  assert.match(thread, /message\.product_context/);
  assert.match(api, /p_product_id: product\.product_id, p_variant_id: product\.variant_id/);
  assert.match(api, /rpc\("send_store_support_message"/);
  assert.match(inbox, /support-current-product/);
});

test("support order selection is explicit and list loading avoids fetching all order details", async () => {
  const [picker, api, edge] = await Promise.all(["src/components/support/SupportPurchasedPicker.tsx", "src/lib/customerAccount.ts", "supabase/functions/customer-orders/index.ts"].map(read));
  assert.match(picker, /orders\.find\(candidate => candidate\.orderId === chosenOrder\);/);
  assert.doesNotMatch(picker, /\?\? orders\[0\]/);
  assert.doesNotMatch(picker, /order\.status !== "cancelled"/);
  assert.match(picker, /support-order-choice/);
  assert.match(picker, /Change order/);
  assert.match(api, /summary_only: true/);
  assert.match(edge, /const summaryOnly = body\.summary_only === true/);
  assert.ok(edge.indexOf("if (summaryOnly) return json") < edge.indexOf("const historyByOrder"));
  assert.match(edge, /\.eq\("customer_user_id", user\.id\)/);
});
