import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const kt = name => readFileSync(new URL(`../android/app/src/main/kotlin/store/spacecallapp/app/${name}.kt`, import.meta.url), "utf8");

test("bottom tabs use the public CMS data, localized defaults and a stable route identity", () => {
  assert.match(kt("StorefrontChromeUi"), /StoreBottomNavState.config.collectAsStateWithLifecycle\(\)/);
  assert.match(kt("StorefrontChromeUi"), /val active = item.tab == selectedTab/);
  assert.match(kt("StorefrontChromeUi"), /item.tab == StoreNavTab.Bag && cartCount/);
  assert.match(kt("StorefrontHomeModel"), /StoreBottomNavState.publish\(it\)/);
  assert.match(kt("StoreBottomNavConfig"), /Bag\("\/cart", "Cart", "السلة"\)/);
  assert.match(kt("StoreBottomNavConfig"), /Shop\("\/shop", "Shop", "المتجر"\)/);
  assert.match(kt("StoreBottomNavConfig"), /Account\("\/account", "My account", "حسابي"\)/);
  assert.match(kt("StorefrontDrawer"), /DrawerLink\(l\("My orders", "طلباتي"\)/);
  assert.match(kt("StorefrontScreenChrome"), /prefetchCms = true/);
});
