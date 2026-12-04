import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const java = name => readFileSync(new URL(`../android/app/src/main/java/store/spacecallapp/app/${name}.java`, import.meta.url), "utf8");

test("stock and price facets use the same catalog card data and complete scoped pages", () => {
  const state = java("NativeStoreActivity"), data = java("NativeCatalog");
  assert.match(state, /requestedFacets\.active\(\)[\s\S]*catalog.filteredCatalog\(requestedCategories, requestedBrands, requestedCollection, requestedSort, requestedFacets\)/);
  assert.match(state, /output.putString\("minShopPrice"/);
  assert.match(state, /shopFacets = chosen;\s*reloadShopSelection\(\)/);
  assert.match(state, /private void reloadShopSelection\(\) \{\s*resetFeed\(\);\s*render\(\);\s*fetchPage\(\)/);
  assert.match(data, /ShopPriceOrder.readComplete\(/);
  assert.match(data, /removeIf\(product -> !facets.matches\(product\)\)/);
  assert.match(java("ShopFacets"), /inStockOnly && !product.available/);
  assert.match(java("ShopFacets"), /product.price.compareTo/);
});
