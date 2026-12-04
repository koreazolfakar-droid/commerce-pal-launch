import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const src = 'android/app/src/main/';
const shop = readFileSync(src + 'java/store/spacecallapp/app/NativeStoreActivity.java', 'utf8');

test('selected chips clear only their own filter and reload the currently scoped feed', () => {
  for (const group of ['shopCategoryIds', 'shopBrandIds', 'shopCollectionIds'])
    assert.match(shop, new RegExp(group + '\\.remove\\(id\\)'));
  assert.match(shop, /shopFacets = shopFacets.withoutAvailability\(\)/);
  assert.match(shop, /shopFacets = shopFacets.withoutPrice\(\)/);
  assert.match(shop, /void reloadShopSelection\(\) \{\s*resetFeed\(\);\s*render\(\);\s*fetchPage\(\)/);
  assert.match(shop, /addShopSort\(\);\s*addShopChips\(\);/);
});

test('chips wrap, follow language direction and expose a native remove action', () => {
  const ui = readFileSync(src + 'kotlin/store/spacecallapp/app/ActiveShopChips.kt','utf8');
  assert.match(ui, /FlowRow\(/);
  assert.match(ui, /LocalLayoutDirection provides if \(ar\) LayoutDirection.Rtl else LayoutDirection.Ltr/);
  assert.match(ui, /contentDescription = removeLabel/);
  assert.match(ui, /onClick = \{ chip.remove.run\(\) \}/);
});
