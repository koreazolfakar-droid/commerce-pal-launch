import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const code = name => readFileSync(new URL("../android/app/src/main/java/store/spacecallapp/app/" + name + ".java", import.meta.url), "utf8");
test("brand facets come from published CMS and count the complete active index", () => {
  assert.match(code("NativeCatalog"), /publicCms\(\)\.optJSONArray\("brands"\)/);
  assert.match(code("NativeCatalog"), /activeFacetCounts\("brand_id", facets\.keySet\(\)\)/);
  assert.match(code("ShopFacetControl"), /Set<String> chosenBrands = new LinkedHashSet<>\(currentBrands\)/);
});
test("selected brand UUIDs are sent to the server across all paging and sort paths", () => {
  const activity = code("NativeStoreActivity");
  assert.match(code("NativeCatalog"), /appendQueryParameter\("brand_id", brandFilter\)/);
  assert.match(activity, /output\.putStringArrayList\("shopBrandIds"/);
  for (const method of ["list","priceOrdered","filteredCatalog"]) {
    assert.match(activity, new RegExp("catalog\\." + method + "\\([^;]+requestedBrands"));
  }
});
