import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const web = readFileSync("src/components/SearchOverlay.tsx", "utf8");
const native = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/StoreSearchOverlay.kt", "utf8");
const smoke = readFileSync("android/parity/smoke.sh", "utf8");

test("the native search panel matches mobile action placement and localized entry points", () => {
  for (const copy of ["Search products", "Close search", "View all results", "البحث عن المنتجات", "إغلاق البحث", "عرض كل النتائج"]) {
    assert.ok(native.includes(copy) && web.includes(copy), copy);
  }
  const listStart = native.indexOf("LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false)");
  const footer = native.indexOf("Button(onClick = ::submit, modifier", listStart);
  assert.ok(listStart > 0 && footer > listStart);
  const list = native.slice(listStart, footer);
  for (const state of ["popular", "loading", "retry", "empty", "collections", "products"]) {
    assert.ok(list.includes('item("' + state + '")'));
  }
  assert.match(native, /statusBarsPadding\(\)\.imePadding\(\)\.navigationBarsPadding\(\)/);
  assert.match(native.slice(footer), /heightIn\(min = 44.dp\)/);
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
  assert.match(native, /weight[(]1f[)].heightIn[(]min = 48.dp[)].focusRequester/);
  assert.match(native, /decorationBox = [{] inner ->/);
  assert.match(native, /padding[(]start = 12.dp[)]/);
  assert.match(native, /if [(]index > 0[)] HorizontalDivider/);
  assert.match(native, /Button[(]onClick = ::submit.*heightIn[(]min = 48.dp[)]/);
  assert.match(native, /Text[(]l[(]"Clear", "مسح"[)]/);
  assert.match(native, /IconButton[(]onClick = dismiss/);
});

test("emulator captures the actual keyboard boundary before tapping the product", () => {
  const guard = smoke.indexOf("check-search-overlay-ime.py");
  const capture = smoke.indexOf("native-search-live-result 'content-desc=");
  const tap = smoke.indexOf('tap_owned_node "$output/native-search-live-result-ui.xml"');
  assert.ok(capture >= 0 && capture < guard && guard < tap);
});
