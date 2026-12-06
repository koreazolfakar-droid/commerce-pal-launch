import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const java = name => readFileSync(new URL(`../android/app/src/main/java/store/spacecallapp/app/${name}.java`,import.meta.url),'utf8');
const web = readFileSync(new URL('../src/components/ProductViewToggle.tsx',import.meta.url),'utf8');

test('Shop preserves its catalogue when switching density and keeps readable cards at larger text sizes', () => {
  assert.match(web, /onChange\("dense"\)[\s\S]*onChange\("grid"\)/);
  const shop = java('NativeStoreActivity');
  assert.ok(shop.includes('R.drawable.ic_shop_three_columns'), 'missing the native three-column control');
  assert.match(shop, /ShopColumnMode\.fromKey/);
  assert.match(shop, /putString\(SHOP_COLUMNS, mode.key\)/);
  const handler = shop.split('private void selectShopColumns')[1].split('private void loadShopCategories')[0];
  assert.match(handler, /showResults\(\)/);
  assert.doesNotMatch(handler, /fetchPage|resetFeed/);
  assert.match(shop, /int columns = SHOP.equals\(screen\) && canShowDenseGrid\(\) \? shopColumns.columns : 2/);
  assert.match(shop, /i \+= columns/);
  assert.match(shop, /config.screenWidthDp >= 360 && config.fontScale <= 1.15f/);
  const toolbar = shop.split('private void addShopSort()')[1].split('private void addShopChips()')[0];
  assert.match(toolbar, /if \(canShowDenseGrid\(\)\) \{[\s\S]*?twoColumnButton = [\s\S]*?controls\.addView\(chooser, chooserSize\)/);
});

test('square catalog image preserves AppCompat support for native drawable tinting', () => {
  assert.match(java('NativeStoreActivity'), /new AppCompatImageView\(this\) \{\s*@Override protected void onMeasure/);
});
