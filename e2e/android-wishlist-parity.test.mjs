import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const ui = read("android/app/src/main/kotlin/store/spacecallapp/app/AndroidWishlistActivity.kt");
const website = read("src/routes/wishlist.tsx");
const smoke = read("android/parity/smoke.sh");

test("empty wishlist mirrors the website's headings and decorative outlined heart", () => {
  assert.match(website, /<Heart aria-hidden/);
  assert.match(ui, /R\.drawable\.ic_store_heart[\s\S]*?contentDescription = null/);
  assert.match(ui, /قائمتك المفضلة فارغة/);
  assert.match(ui, /colors\.surfaceVariant/);
  assert.match(ui, /semantics \{ heading\(\) \}/);
});

test("wishlist exposes the native support entry and Shop navigation is exercised", () => {
  assert.match(ui, /StorefrontScreenChrome\([^\n]+showChat = true/);
  assert.match(ui, /Button\(onClick = shop/);
  assert.match(smoke, /tap_owned_node "\$output\/wishlist-ui\.xml" 'Browse products'/);
  assert.match(smoke, /capture_native_destination NativeStoreActivity wishlist-shop 'catalog-product:/);
});
