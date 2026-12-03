import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const java = name => readFileSync(new URL(`../android/app/src/main/java/store/spacecallapp/app/${name}.java`, import.meta.url), "utf8");

test("catalog prices and compare-at amounts come from the same selected active variant", () => {
  const c = java("NativeCatalog");
  assert.match(c, /store_product_variants\(price,compare_at_price,is_active/);
  assert.match(c, /variants.add\(new CatalogCardPrice.Variant/);
  assert.match(c, /CatalogCardPrice.pick\(/);
  assert.match(c, /quote.price\(\),\s*quote.compareAt\(\)/);
});

test("price order requires a bounded complete scoped feed before changing the visible order", () => {
  const c = java("NativeCatalog"), a = java("NativeStoreActivity"), reader = java("ShopPriceOrder");
  assert.match(c, /Page priceOrdered\(List<String> categories/);
  assert.match(c, /list\(offset, categories, brandId, collectionId, ShopSortMode.Featured\)/);
  assert.match(a, /requestedSort.isPrice\(\)[\s\S]*catalog.priceOrdered\(requestedCategories, requestedBrand, requestedCollection, requestedSort\)/);
  assert.match(reader, /if \(!page.hasMore\)/);
  assert.match(reader, /throw new IOException\("Price sort catalog exceeds its page limit"\)/);
});
