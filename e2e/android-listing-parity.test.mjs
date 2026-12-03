import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const listing = readFileSync(new URL("../android/app/src/main/java/store/spacecallapp/app/NativeStoreActivity.java", import.meta.url), "utf8");
const shop = readFileSync(new URL("../src/routes/shop.tsx", import.meta.url), "utf8");

test("native storefront carries the website's mobile product listing text", () => {
  for (const expected of ["Shop all products", "تصفّح كل المنتجات", "Browse Space Call phones, tablets, audio, wearables and accessories available for shoppers in Lebanon."]) {
    assert.ok(shop.includes(expected));
    assert.ok(listing.includes(expected));
  }
});

test("listing uses a native retry rather than a storefront browser fallback", () => {
  const loadState = listing.split("private void addLoadState()")[1].split("private void fetchPageIfSearching()")[0];
  assert.match(loadState, /this::fetchPage/);
  assert.doesNotMatch(loadState, /web\(/);
});

test("product cards guard discount display and expose a debug-only selector for actual stock", () => {
  assert.match(listing, /product\.compare\.compareTo\(product\.price\) > 0/);
  assert.match(listing, /Paint\.STRIKE_THRU_TEXT_FLAG/);
  assert.match(listing, /BuildConfig\.DEBUG && product\.available/);
  assert.match(listing, /catalog-product:/);
});
