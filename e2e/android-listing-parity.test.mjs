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
  assert.match(listing, /product\.discountPercent\(\) != null/);
  assert.match(listing, /Paint\.STRIKE_THRU_TEXT_FLAG/);
  assert.match(listing, /BuildConfig\.DEBUG && product\.available/);
  assert.match(listing, /catalog-product:/);
});

const catalog = readFileSync(new URL("../android/app/src/main/java/store/spacecallapp/app/NativeCatalog.java", import.meta.url), "utf8");
const facets = () => readFileSync(new URL("../android/app/src/main/java/store/spacecallapp/app/ShopCategoryFacets.java", import.meta.url), "utf8");

test("quick categories are real active catalogue facets and use the site's priority order", () => {
  assert.match(listing, /catalog\.shopCategories\(\)/);
  assert.match(catalog, /activeFacetCounts\("category_id", facets\.keySet\(\)\)/);
  assert.match(catalog, /appendQueryParameter\("select", column\)/);
  assert.match(catalog, /appendQueryParameter\("offset", Integer\.toString\(offset\)\)/);
  const taxonomy = readFileSync(new URL("../src/lib/taxonomy.ts", import.meta.url), "utf8");
  const slugs = [...taxonomy.split("export const CATEGORY_DEFINITIONS")[1].split("const BRAND_KEYWORDS")[0].matchAll(/slug: "([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual([...facets().split("SITE_CATEGORY_ORDER =")[1].split(";")[0].matchAll(/"([^"]+)"/g)].map(m => m[1]), slugs);
});

test("native chips preserve selection and refresh the paginated server query, not just loaded cards", () => {
  assert.match(listing, /out(?:put)?\.putStringArrayList\("shopCategoryIds",/);
  assert.match(listing, /new ArrayList<>\(shopCategoryIds\)/);
  assert.match(listing, /catalog\.list\(offset, requestedCategories,/);
  assert.match(catalog, /appendQueryParameter\("category_id", categoryFilter\)/);
  assert.match(facets(), /new StringJoiner\(",", "in\.\(", "\)"\)/);
});
