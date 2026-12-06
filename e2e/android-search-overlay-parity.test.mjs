import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const web = readFileSync("src/components/SearchOverlay.tsx", "utf8");
const native = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/StoreSearchOverlay.kt", "utf8");
const shared = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/StorefrontControls.kt", "utf8");
const shop = readFileSync("android/app/src/main/java/store/spacecallapp/app/NativeStoreActivity.java", "utf8");
const smoke = readFileSync("android/parity/smoke.sh", "utf8");

test("the full-screen native search keeps localized actions above the keyboard", () => {
  for (const copy of ["Search products", "Close search", "View all results", "البحث عن المنتجات", "إغلاق البحث", "عرض كل النتائج"]) {
    assert.ok(native.includes(copy) && web.includes(copy), copy);
  }
  const listStart = native.indexOf("LazyColumn(Modifier.fillMaxWidth().weight(1f)");
  const footer = native.indexOf('StorefrontPrimaryAction(l("View all results"', listStart);
  assert.ok(listStart > 0 && footer > listStart);
  const list = native.slice(listStart, footer);
  for (const state of ["recent", "popular", "loading", "retry", "empty", "collections", "products"]) {
    assert.ok(list.includes('item("' + state + '")'));
  }
  assert.match(native, /statusBarsPadding\(\)\.imePadding\(\)\.navigationBarsPadding\(\)/);
  assert.match(shared, /val minTouch = 48\.dp/);
  assert.match(shared, /modifier = modifier\.heightIn\(min = StorefrontLayout\.minTouch\)/);
});

test("real emulator search requires a live card and opens that same product natively", () => {
  assert.match(smoke, /adb shell input text Honor%sWatch%s4/);
  assert.ok(smoke.indexOf("native-search-opened-product") < smoke.indexOf("honor-watch-suggestion-card"),
    "the search journey should produce its own evidence before recommendations");
  assert.match(smoke, /search-suggestion:honor-watch-4/);
  assert.match(smoke, /capture_native_destination AndroidProductActivity native-search-opened-product.*product-detail:honor-watch-4/);
});


test("search field and result separators follow the mobile overlay without reducing action targets", () => {
  assert.match(web, /items-center gap-2.*role="search"/);
  assert.match(web, /className="divide-y"/);
  assert.match(native, /Arrangement.spacedBy[(]8.dp[)]/);
  assert.match(native, /BasicTextField[(]value = text/);
  assert.match(native, /weight[(]1f[)].heightIn[(]min = StorefrontLayout\.minTouch[)].focusRequester/);
  assert.match(native, /decorationBox = [{] inner ->/);
  assert.match(native, /padding[(]start = 12.dp[)]/);
  assert.match(native, /if [(]index > 0[)] HorizontalDivider/);
  assert.match(native, /StorefrontPrimaryAction\(l\("View all results", "عرض كل النتائج"\), onClick = ::submit/);
  assert.match(native, /Text[(]l[(]"Clear", "مسح"[)]/);
  assert.match(native, /IconButton[(]onClick = dismiss/);
});

test("emulator captures the actual keyboard boundary before tapping the product", () => {
  const guard = smoke.indexOf("check-search-overlay-ime.py");
  const capture = smoke.indexOf("native-search-live-result 'content-desc=");
  const tap = smoke.indexOf('tap_owned_node "$output/native-search-live-result-ui.xml"');
  assert.ok(capture >= 0 && capture < guard && guard < tap);
});


test("large type gives the sort label the remaining toolbar width and rechecks keyboard geometry", () => {
  const toolbar = shop.split("private void addShopSort()")[1].split("private void addShopChips()")[0];
  assert.match(toolbar, /controls\.addView\(sort, new LinearLayout\.LayoutParams\(0, -2, 1f\)\)/);
  assert.doesNotMatch(toolbar, /sort\.set(?:SingleLine|MaxLines|Ellipsize)/);
  assert.match(toolbar, /if \(canShowDenseGrid\(\)\) \{[\s\S]*?controls\.addView\(chooser, chooserSize\)/);
  const enlarged = smoke.slice(smoke.indexOf("search_font="));
  assert.match(enlarged, /font_scale 1\.3[\s\S]*?check-search-overlay-ime\.py.*native-search-large-result-ui\.xml/);
  assert.match(enlarged, /capture_native_destination AndroidProductActivity native-search-large-opened.*product-detail:honor-watch-4/);
});
