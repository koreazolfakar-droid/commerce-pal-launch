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

test("homepage cards fit their rail responsively with space to wrap longer names and a clear price", () => {
  assert.match(web("styles.css"), /clamp\(9\.75rem, 44cqw, 13rem\)/);
  const source = native();
  assert.match(source, /maxWidth \* 0\.44f/);
  assert.match(source, /minLines = 2, maxLines = 3/);
  assert.match(source, /hasDiscounts/);
  assert.match(source, /discountPercent\(\)/);
  assert.doesNotMatch(source, /ShopPhoto\(product\.photos\.firstOrNull\(\), repository, Modifier\.fillMaxWidth\(\)\.height\(106\.dp\)\)/);
});

test("Home cards preserve distinct image actions and share the listing hierarchy with Wishlist", () => {
  const source = native();
  const market = source.slice(source.indexOf("private fun ProductRail("), source.indexOf("internal fun HomeProductCopy("));
  assert.match(market, /ic_store_heart_filled/);
  assert.match(market, /ic_store_eye/);
  assert.match(market, /SOLD OUT/);
  assert.match(market, /product\.variantSummary/);
  assert.match(market, /product\.brand[\s\S]+product\.price[\s\S]+product\.displayTitle\(ar\)[\s\S]+product\.variantSummary/);
  assert.match(market, /color = colors\.onSurface, style = type\.bodyLarge, fontWeight = FontWeight.Bold/);
  assert.match(market, /ic_store_plus/);
  assert.match(market, /diameter = 38/);
  assert.match(source, /The latest additions to Space Call/);
  assert.match(source, /\/shop\?sort=newest/);
});

test("quick preview has the shared purchase action, a visible close control and full stock status", () => {
  const preview = native().split("private fun HomeQuickPreview(")[1].split("internal fun HomeProductCopy(")[0];
  assert.match(preview, /IconButton\([^;]+Close preview/);
  assert.match(preview, /StorefrontPrimaryAction\([^;]+onClick = add, enabled = canAdd/);
  assert.match(preview, /product\.available[^;]+In stock[^;]+Out of stock/);
});
