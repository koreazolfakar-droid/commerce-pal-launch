import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("bottom navigation has one stylesheet and no global overrides", async () => {
  const [nav, css, ...globals] = await Promise.all([
    read("src/components/BottomNav.tsx"),
    read("src/components/bottom-nav.css"),
    read("src/styles.css"),
    read("src/ui-overhaul.css"),
    read("src/design-consistency.css"),
    read("src/storefront-refresh.css"),
  ]);
  assert.match(nav, /import "\.\/bottom-nav\.css";/);
  for (const sheet of globals) {
    assert.doesNotMatch(sheet, /\[data-testid="bottom-nav"\]/);
  }
  assert.doesNotMatch(css, /!important/);
  // Quiet chrome: no blur, no drop shadow on the bar, a thin top indicator for the current tab.
  assert.doesNotMatch(css, /backdrop-filter/);
  assert.match(css, /\.bottom-nav__item::before[\s\S]*?height: 2px/);
  // Badge placement follows reading direction.
  assert.match(css, /\.bottom-nav__count[\s\S]*?inset-inline-end/);
  assert.doesNotMatch(css, /\bright:|\bleft:/);
});

test("bottom navigation order and data are real and cheap", async () => {
  const nav = await read("src/components/BottomNav.tsx");
  const order = [...nav.matchAll(/id: "(home|shop|cart|orders|account)",\s*to:/g)].map(
    (match) => match[1],
  );
  assert.deepEqual(order, ["home", "shop", "cart", "orders", "account"]);
  // The order dot only reads history another page already loaded; the nav never fetches it.
  assert.match(nav, /queryKey: \["my-orders"\],\s*queryFn: skipToken/);
  assert.doesNotMatch(nav, /loadMyOrders/);
  // Counts are announced, not only drawn.
  assert.match(nav, /copy\.cartItems\(cartCount\)/);
  assert.match(nav, /aria-current=\{active \? "page" : undefined\}/);
  // The CMS can still rename tabs or hide the bar.
  assert.match(nav, /localizeNavigationItem\(item, language\)/);
  assert.match(nav, /every\(\(item\) => !item\.is_visible\)\) return null/);
});

test("support chat stays reachable on mobile without a nav slot", async () => {
  const [account, info] = await Promise.all([
    read("src/components/customer-account/AccountHome.tsx"),
    read("src/components/InfoPage.tsx"),
  ]);
  // Account → Chat with us, and the Help/Contact pages next to WhatsApp.
  assert.match(account, /data-testid="account-support-chat"/);
  assert.match(info, /data-testid="contact-support-chat"/);
  assert.match(info, /if \(!chat\?\.ready\) return null;/);
  assert.match(info, /<ContactChatButton language=\{language\} \/>/);
});
