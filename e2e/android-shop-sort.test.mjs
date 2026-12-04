import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const java = name => readFileSync(new URL(`../android/app/src/main/java/store/spacecallapp/app/${name}.java`, import.meta.url), "utf8");

test("shop sort is allowlisted, server-side across pages, and preserved without retaining stale results", () => {
  assert.match(java("ShopSortMode"), /Newest\("newest", "created_at.desc,sort_order.asc,id.asc"\)/);
  assert.match(java("NativeCatalog"), /appendQueryParameter\("order", mode.order\)/);
  const shop = java("NativeStoreActivity");
  assert.match(shop, /putString\("shopSort", sortMode.key\)/);
  assert.match(shop, /ShopSortMode\.fromKey\(state.getString\("shopSort"\)\)/);
  assert.match(shop, /sortMode = chosen;\s*resetFeed\(\)/);
  assert.match(shop, /catalog.list\(offset, requestedCategories, requestedBrands, requestedCollection, requestedSort\)/);
  assert.match(shop, /generation != catalogGeneration/);
});
