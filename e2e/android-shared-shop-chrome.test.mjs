import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const main = "../android/app/src/main/";
const read = path => readFileSync(new URL(main + path, import.meta.url), "utf8");
const java = read("java/store/spacecallapp/app/NativeStoreActivity.java");
const kt = path => read("kotlin/store/spacecallapp/app/" + path + ".kt");
test("native shop wraps the existing catalogue body in the shared storefront chrome", () => {
  assert.match(java, /ShopChrome\.mount\(/);
  assert.doesNotMatch(java, /PopupMenu|storefront_wordmark/);
  const chrome = kt("ShopChrome");
  assert.match(chrome, /StorefrontScreenChrome\(/);
  assert.match(chrome, /AndroidView\(/);
  assert.doesNotMatch(chrome, /WebView/);
});
test("shop body follows the site's color and type tokens rather than bespoke colors", () => {
  assert.match(java, /StorefrontColors\.lightBackground/);
  assert.match(java, /R\.font\.cairo_storefront/);
  assert.match(java, /R\.font\.plus_jakarta_storefront/);
});
