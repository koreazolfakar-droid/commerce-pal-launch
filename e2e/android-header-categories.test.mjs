import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
const path = 'android/app/src/main/kotlin/store/spacecallapp/app/';
const read = name => readFileSync(path + name + '.kt', 'utf8');

test('mobile categories are scoped to routed screens without duplicating the Home or all-products rails', () => {
  const shared = read('StorefrontScreenChrome');
  assert.match(shared, /showCategoryNav: Boolean = false/);
  assert.match(shared, /if \(showCategoryNav\)[\s\S]*HeaderCategoryNav\(ar, dark, activeCategoryId, onBrowse, links::category\)/);
  assert.match(read('StoreDirectoryActivity'), /showCategoryNav = true/);
  assert.match(read('AndroidWishlistActivity'), /showCategoryNav = true/);
  assert.match(read('ShopChrome'), /showCategoryNav = showCategoryNav/);
  const shop = readFileSync('android/app/src/main/java/store/spacecallapp/app/NativeStoreActivity.java','utf8');
  assert.match(shop, /SHOP.equals\(screen\) && scopedCatalog\(\), cmsCategory/);
  assert.doesNotMatch(read('ComposeStoreHomeActivity'), /HeaderCategoryNav|showCategoryNav = true/);
  assert.doesNotMatch(read('AndroidProductActivity'), /showCategoryNav = true/);
});

test('the header row uses a public live source and routes selections by validated category id', () => {
  const ui = read('HeaderCategoryNav');
  assert.match(ui, /NativeCatalog\(\).homeCategories\(false\)/);
  assert.match(ui, /LazyRow\(/);
  assert.match(ui, /selected = item.id == activeCategoryId/);
  assert.match(ui, /onCategory\(item.id, label\)/);
  assert.match(read('StorefrontScreenChrome'), /fun category\(id: String, label: String\) \{\s*if \(!NativeCatalog.validCategoryId\(id\)\) return/);
});

test('category pills use the storefront CMS brand and site surface without another CMS request', () => {
  const ui = read('HeaderCategoryNav');
  assert.match(ui, /StoreBottomNavState\.config\.collectAsStateWithLifecycle\(\)/);
  assert.match(ui, /StorefrontBrand\.colors\(storefront\.brandColor, dark\)/);
  assert.match(ui, /if \(selected\) activeFill else colors\.surfaceVariant/);
  assert.match(ui, /if \(selected\) activeText else colors\.onSurfaceVariant/);
  assert.doesNotMatch(ui, /\.publicCms\(/);
  assert.match(ui, /heightIn\(min = 44\.dp\)[\s\S]*\.selectable\(/);
  assert.match(read('StoreBottomNavConfig'), /StorefrontBrand\.normalize\(settings\?\.opt\("brand_color"\)\)/);
});

test('header category artwork starts at the top of its accessible target and preserves measured mobile dimensions', () => {
  const ui = read('HeaderCategoryNav');
  assert.match(ui, /val HeaderCategoryPillHeight = 36\.dp/);
  assert.match(ui, /contentPadding = PaddingValues\(start = 4\.dp, end = 14\.dp\)/);
  assert.match(ui, /height\(HeaderCategoryPillHeight\)\.background\(/);
  assert.match(ui, /heightIn\(min = 44\.dp\)[\s\S]*\.selectable\([\s\S]*contentAlignment = Alignment\.TopCenter/);
  assert.match(ui, /Row\(Modifier\.heightIn\(min = HeaderCategoryPillHeight\)/);
});

test('category pill outlines use the mobile stylesheet border in both selection states', () => {
  const css = readFileSync('src/ui-overhaul.css','utf8');
  assert.match(css, /lg:hidden"\] nav > a \{[^}]*border-color: color-mix\(in oklab, var\(--color-border\) 80%, transparent\)/);
  const ui = read('HeaderCategoryNav');
  assert.match(ui, /\.border\(1\.dp, colors\.outline\.copy\(alpha = \.80f\), CircleShape\)/);
  assert.doesNotMatch(ui, /\.border\(1\.dp, if \(selected\)/);
});
