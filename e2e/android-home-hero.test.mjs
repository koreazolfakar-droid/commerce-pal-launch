import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const kt = name => readFileSync(new URL(`../android/app/src/main/kotlin/store/spacecallapp/app/${name}.kt`, import.meta.url), "utf8");

test("the fallback has separate mobile geometry and only published artwork-only CMS slides open a native action", () => {
  const ui = kt("StorefrontChromeUi");
  assert.match(ui, /HomeHeroPolicy.fallbackHeight\(LocalConfiguration.current.screenWidthDp\)/);
  assert.match(ui, /aspectRatio\(16f \/ 9f\)/);
  assert.match(ui, /campaign.artworkAction\(arabic\)/);
  assert.match(ui, /onClickLabel = if \(arabic\) "تصفّح المنتجات" else "Shop products"/);
  assert.match(ui, /onAction\(artworkAction\)/);
  assert.match(kt("StorefrontChrome"), /HomeHeroPolicy.artworkAction/);
});
