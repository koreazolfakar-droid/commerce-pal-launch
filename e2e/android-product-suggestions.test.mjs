import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const native = "android/app/src/main/kotlin/store/spacecallapp/app/";
const detail = read(native + "AndroidProductActivity.kt");
const ui = read(native + "ProductSuggestionsContent.kt");
const data = read(native + "ProductSuggestions.kt");
const catalog = read("android/app/src/main/java/store/spacecallapp/app/NativeCatalog.java");

test("native product suggestions appear after product information and use public scoped live catalog rows", () => {
  assert.match(detail, /ProductInformationCard\(product\.handle[\s\S]*ProductSuggestionsContent\(detail/);
  assert.match(data, /suggestionRows\("category_id", category\.id/);
  assert.match(data, /suggestionRows\("brand_id", it, 0, 9\)/);
  assert.match(catalog, /JSONArray suggestionRows[\s\S]*appendQueryParameter\("status", "eq.active"\)[\s\S]*appendQueryParameter\(scope, "eq\." \+ id\)/);
  assert.match(detail, /it\.optBoolean\("is_visible"\)/);
  assert.match(ui, /withContext\(Dispatchers\.IO\) \{ ProductSuggestionRepository\.load/);
});

test("native cards and regional headings route to real product, category and brand screens", () => {
  const web = read("src/components/product/ProductSuggestions.tsx");
  const links = read(native + "StorefrontScreenChrome.kt");
  for (const heading of ["You may also like", "Alternatives in this category", "منتجات قد تعجبك", "بدائل من الفئة نفسها"]) {
    assert.ok(ui.includes(heading) && web.includes(heading));
  }
  assert.match(ui, /chunked\(columns\.columns\)/);
  assert.match(ui, /open\(product\.handle\)/);
  assert.match(detail, /openProduct = links::product, openBrand = links::brand/);
  assert.match(links, /fun product\(handle: String\)[\s\S]*AndroidProductActivity::class\.java/);
  assert.doesNotMatch(ui, /WebView|ACTION_VIEW/);
});
