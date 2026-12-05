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
  assert.match(shop, /\(SHOP\.equals\(screen\) \? shopColumns : ShopColumnMode\.Grid\)\s*\.columnsFor\(config\.screenWidthDp, config\.fontScale\)/);
  assert.match(shop, /i \+= columns/);
  assert.match(java('ShopColumnMode'), /screenWidthDp >= 360 && fontScale <= 1\.15f/);
  assert.match(shop, /chooser.setVisibility\(canShowDenseGrid\(\) \? View.VISIBLE : View.GONE\)/);
});

test('native search and catalog use scalable shared typography and leave the main price free to wrap', () => {
  const shop = java('NativeStoreActivity');
  assert.match(shop, /body\.setPadding\(dp\(StorefrontLayout\.GUTTER_DP\)/);
  assert.match(shop, /search\.setTextSize\(StorefrontTypography\.BODY_SP\)/);
  assert.match(shop, /search\.setMinHeight\(dp\(StorefrontLayout\.MIN_TOUCH_DP\)\)/);
  assert.match(shop, /TextView currentPrice = label\(price\(product\),[^;]+StorefrontTypography\.PRICE_SP/);
  assert.match(shop, /TextView name = label\(product\.displayTitle\(arabic\),[^;]+StorefrontTypography\.CARD_TITLE_SP/);
});

test('square catalog image preserves AppCompat support for native drawable tinting', () => {
  assert.match(java('NativeStoreActivity'), /new AppCompatImageView\(this\) \{\s*@Override protected void onMeasure/);
});
