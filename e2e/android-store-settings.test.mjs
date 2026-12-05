import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const root = "android/app/src/main/kotlin/store/spacecallapp/app/";
const code = f => readFileSync(root + f, "utf8");

test("Home drops the store footer and duplicated benefit banners, with Settings available from the native drawer", () => {
  const home = code("ComposeStoreHomeActivity.kt");
  assert.doesNotMatch(home, /HomeStoreFooter|HomeBenefits|Why shop with Space Call/);
  assert.match(home, /onSettings = links::settings/);
  assert.match(code("StorefrontDrawer.kt"), /DrawerPreferences\(ar, dark[\s\S]*?l\("Settings", "الإعدادات"\)/);
  assert.match(code("StorefrontScreenChrome.kt"), /start\(StoreSettingsActivity::class.java/);
  assert.match(readFileSync("android/app/src/main/AndroidManifest.xml", "utf8"),
    /android:name="\.StoreSettingsActivity"\s+android:exported="false"/);
});

test("native settings keeps all the previous links, service perks, and localized groups", () => {
  const settings = code("StoreSettingsActivity.kt");
  for (const page of ["Shipping", "Warranty", "Returns", "Faq", "Help", "Contact", "About", "Privacy", "Terms"])
    assert.match(settings, new RegExp("InfoPage\\." + page));
  for (const dir of ["Categories", "Brands", "Collections"])
    assert.match(settings, new RegExp("Directory\\." + dir));
  assert.match(settings, /links::shop/);
  assert.match(settings, /SettingsRow\(l\("Secure payment", "دفع آمن"\)/);
  assert.match(settings, /LayoutDirection\.Rtl/);
});
