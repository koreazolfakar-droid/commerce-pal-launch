import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = file => readFileSync(file, "utf8");
test("native Home scrolls the header and search rows while bottom navigation stays fixed", () => {
  const root = "android/app/src/main/kotlin/store/spacecallapp/app";
  const source = read(`${root}/ComposeStoreHomeActivity.kt`);
  assert.doesNotMatch(source, /topBar = \{/);
  assert.match(source, /item\(key = "home-header-and-search"\)[\s\S]*?StoreHeader\([\s\S]*?inHomeFeed = true/);
  assert.match(source, /bottomBar = \{[\s\S]*?StoreBottomNav\([\s\S]*?searchOpen = true/);
  assert.match(source, /LazyColumn\([\s\S]*?item\(key = "home-header-and-search"\)[\s\S]*?StoreSearchRows\([\s\S]*?inHomeFeed = true/);
  const web = read("src/components/MobileTopBar.tsx");
  assert.match(web, /mobile-top-bar sticky[\s\S]*?<\/header>[\s\S]*?mobile-header-location/);
  const nav = read(`${root}/StorefrontChromeUi.kt`);
  assert.match(nav, /val iconShape = RoundedCornerShape\(12\.dp\)/);
  assert.match(nav, /Modifier\.size\(50\.dp, 32\.dp\)\.then\(activeStyle\)/);
});
