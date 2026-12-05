import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const native = () => readFileSync(new URL("../android/app/src/main/kotlin/store/spacecallapp/app/ComposeStoreHomeActivity.kt", import.meta.url), "utf8");
const web = path => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("home rail has a square, uncropped media stage with no inset secondary frame, like the storefront", () => {
  assert.match(web("components/ProductImage.tsx"), /aspect-square[\s\S]*object-contain/);
  const source = native();
  assert.ok(source.includes("Modifier.fillMaxWidth().aspectRatio(1f)"), "homepage card still uses its short media slot");
  assert.match(source, /shape = RectangleShape/);
  assert.match(source, /crop = false/);
});

test("homepage cards fit their rail responsively with two full-height title lines and a stable price row", () => {
  assert.match(web("styles.css"), /clamp\(9\.75rem, 44cqw, 13rem\)/);
  const source = native();
  assert.match(source, /maxWidth \* 0\.44f/);
  assert.match(source, /minLines = 2, maxLines = 2/);
  assert.match(source, /hasDiscounts/);
  assert.match(source, /discountPercent\(\)/);
  assert.doesNotMatch(source, /ShopPhoto\(product\.photos\.firstOrNull\(\), repository, Modifier\.fillMaxWidth\(\)\.height\(106\.dp\)\)/);
});

test("Home market cards mirror the site footer, separate image actions and same-variant copy", () => {
  const source = native();
  const market = source.slice(source.indexOf("private fun ProductRail("), source.indexOf("internal fun HomeProductCopy("));
  assert.match(market, /ic_store_heart_filled/);
  assert.match(market, /ic_store_eye/);
  assert.match(market, /SOLD OUT/);
  assert.match(market, /product\.variantSummary[\s\S]*?HomePriceLine\(product, ar\)/);
  assert.match(market, /private fun HomePriceLine[\s\S]*?FlowRow[\s\S]*?fontWeight = FontWeight\.Bold/);
  assert.match(market, /ic_store_plus/);
  assert.match(market, /diameter = 38/);
  assert.match(source, /The latest additions to Space Call/);
  assert.match(source, /\/shop\?sort=newest/);
});
