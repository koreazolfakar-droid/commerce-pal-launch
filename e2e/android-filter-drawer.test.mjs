import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const java = name => readFileSync(new URL(`../android/app/src/main/java/store/spacecallapp/app/${name}.java`,import.meta.url),'utf8');

test('filters use a full-height logical-start panel instead of a centered alert', () => {
  const source = java('ShopFacetControl');
  assert.ok(source.includes('new Dialog('), 'still opens a centered system alert');
  assert.match(source, /Gravity\.START/);
  assert.match(source, /0\.88f/);
  assert.match(source, /MATCH_PARENT/);
  assert.match(source, /LAYOUT_DIRECTION_RTL/);
  assert.match(source, /new ScrollView/);
  assert.match(source, /Close filters/);
});

test('the drawer covers all populated categories while the quick rail stays at six', () => {
  assert.match(java('NativeCatalog'), /return ShopCategoryFacets\.fullList\(facets, counts\)/);
  assert.match(java('NativeStoreActivity'), /shopCategories\.subList\(0, Math\.min\(ShopCategoryFacets\.QUICK_LIMIT, shopCategories\.size\(\)\)\)/);
  assert.match(java('NativeStoreActivity'), /shopCategoryIds\.addAll\(chosenCategories\)/);
});
