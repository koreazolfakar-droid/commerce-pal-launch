import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("every order screen opens chat with that order attached", async () => {
  const [context, help, list, detail, account, thread, api] = await Promise.all(
    [
      "src/components/support/SupportChatContext.tsx",
      "src/components/support/OrderHelpCard.tsx",
      "src/routes/my-orders.tsx",
      "src/routes/my-orders_.$orderId.tsx",
      "src/components/customer-account/AccountHome.tsx",
      "src/components/support/SupportThread.tsx",
      "src/lib/supportChat.ts",
    ].map(read),
  );
  // A product question and an order question never travel together.
  assert.match(
    context,
    /askOrder: value => \{ setProduct\(null\); setOrder\(value\); setOpen\(true\); \}/,
  );
  assert.match(help, /data-testid="order-help-chat"/);
  assert.match(help, /onClick=\{\(\) => chat\.askOrder\(order\)\}/);
  // WhatsApp starts with the order number so nobody has to type it.
  assert.match(help, /whatsappUrl\(message\)/);
  assert.match(help, /الطلب رقم #\$\{order\.number\}/);
  assert.match(detail, /<OrderHelpCard/);
  assert.match(list, /data-testid="order-card-help"/);
  assert.match(list, /chat\.askOrder\(/);
  assert.match(account, /data-testid="account-current-order-help"/);
  assert.match(account, /chat\?\.askOrder\(\{/);
  // The order reference is sent as text, inside the same length budget as the message.
  assert.match(api, /export function orderInquiryPrefix\(orderNumber: string, ar: boolean\)/);
  assert.match(api, /"رقم الطلب: "/);
  assert.match(thread, /data-testid="support-order-draft"/);
  assert.match(thread, /data-testid="support-order-chooser"|<SupportOrderChooser/);
});

test("chat header speaks plainly and keeps tools out of the way", async () => {
  const [thread, launcher, picker] = await Promise.all(
    [
      "src/components/support/SupportThread.tsx",
      "src/components/support/SupportChatLauncher.tsx",
      "src/components/support/SupportPurchasedPicker.tsx",
    ].map(read),
  );
  // Connection state stays for screen readers and only shows when something is wrong.
  assert.match(thread, /data-testid="support-thread-sync"/);
  assert.match(thread, /data-state=\{syncState\}/);
  // Support hours come from the CMS only; nothing is invented when they are unset.
  assert.match(launcher, /cmsLocalizedSetting\(cms, "support_hours", language\)/);
  assert.match(launcher, /data-testid="support-header-subtitle"/);
  // Customers read order statuses in words, never raw database values.
  assert.match(picker, /customerStatusLabel\(candidate\.status, ar\)/);
});

test("new replies show on the header, the Account tab and the account help card", async () => {
  const [hook, inbox, nav, account, topBar, launcher] = await Promise.all(
    [
      "src/components/support/useSupportUnread.ts",
      "src/components/support/HeaderInboxButton.tsx",
      "src/components/BottomNav.tsx",
      "src/components/customer-account/AccountHome.tsx",
      "src/components/MobileTopBar.tsx",
      "src/components/support/SupportChatLauncher.tsx",
    ].map(read),
  );
  assert.match(hook, /rpc\("support_customer_unread"\)/);
  // Before the database function is deployed the storefront shows nothing, not an error.
  assert.match(hook, /error\.code === "PGRST202"\) return 0/);
  assert.match(hook, /refetchIntervalInBackground: false/);
  assert.match(inbox, /data-testid="header-support-unread"/);
  assert.match(topBar, /<HeaderInboxButton/);
  assert.match(nav, /data-testid="bottom-nav-account-dot"/);
  assert.match(nav, /copy\.newMessage\(unreadMessages\)/);
  assert.match(account, /data-testid="account-support-unread"/);
  // Closing the chat re-reads the count so the dot clears right away.
  assert.match(launcher, /invalidateQueries\(\{ queryKey: supportUnreadKey\(/);
});

test("account page puts help beside the orders and fixes the small things", async () => {
  const home = await read("src/components/customer-account/AccountHome.tsx");
  assert.match(home, /data-testid="account-help"/);
  // Help comes before the recently viewed strip, not at the bottom of the list.
  assert.ok(home.indexOf('data-testid="account-help"') < home.indexOf("account-recent-heading"));
  // WhatsApp is an icon button, never the raw phone number.
  assert.doesNotMatch(home, /WHATSAPP_NUMBER/);
  assert.match(home, /data-testid="account-whatsapp"/);
  // The first recent product lines up with the page edge, and titles really clamp to two lines.
  assert.match(home, /snap-x scroll-px-4/);
  assert.doesNotMatch(home, /line-clamp-2 block/);
  assert.match(home, /formatPrice\(productPrice\(product\), productCurrency\(product\)\)/);
  // Section headings follow the page h1 without skipping a level.
  assert.match(home, /<h2 id=\{id\}/);
  assert.doesNotMatch(home, /<h3/);
  // Privacy and terms are full-size rows, and the build stamp reads as a date.
  assert.match(home, /to="\/privacy" onNavigate=\{onClose\}/);
  assert.match(home, /to="\/terms" onNavigate=\{onClose\}/);
  assert.match(home, /function versionDate\(version: string\)/);
});

test("customer unread migration is additive and only callable by signed-in customers", async () => {
  const sql = await read("supabase/migrations/20261213190000_support_customer_unread.sql");
  assert.doesNotMatch(sql, /\b(drop|alter|truncate|delete|update|insert)\b/i);
  assert.match(sql, /create function private\.support_customer_unread\(\)/);
  assert.match(sql, /security definer/);
  assert.match(sql, /set search_path = pg_catalog, pg_temp/);
  assert.match(sql, /auth\.jwt\(\)->>'is_anonymous'/);
  assert.match(
    sql,
    /revoke all on function public\.support_customer_unread\(\) from public, anon;/,
  );
  assert.match(
    sql,
    /grant execute on function public\.support_customer_unread\(\) to authenticated;/,
  );
  assert.doesNotMatch(sql, /grant execute on function [^;]*to [^;]*anon/);
});
