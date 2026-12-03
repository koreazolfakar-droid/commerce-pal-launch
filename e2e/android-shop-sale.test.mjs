import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const java = name => readFileSync(new URL(`../android/app/src/main/java/store/spacecallapp/app/${name}.java`, import.meta.url), "utf8");

test("Sale and Biggest discount share the real price and compare-at from the same catalog card", () => {
  assert.equal(java("ShopSortMode").includes('Discount("discount", "")'), true, "discount sort is missing");
  assert.match(java("ShopFacets"), /onSaleOnly && product.discountPercent\(\) == null/);
  assert.match(java("NativeStoreActivity"), /boolean discounted = product.discountPercent\(\) != null/);
  assert.match(java("NativeCatalog"), /ShopPriceOrder.orderByDiscount\(items\)/);
  assert.match(java("NativeStoreActivity"), /requestedFacets.active\(\) \|\| requestedSort == ShopSortMode.Discount/);
});
