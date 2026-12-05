import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("Home shelves expose a separate, accessible quick-add action with no automatic variant selection", () => {
  const home = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/ComposeStoreHomeActivity.kt", "utf8");
  const variants = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/ProductVariants.kt", "utf8");
  const smoke = readFileSync("android/parity/smoke.sh", "utf8");
  assert.equal([...home.matchAll(/onQuickAdd = ::quickAdd/g)].length, 3);
  assert.match(home, /BrandShowcaseRail\(showcase, repository, arabic, dark, reserved, pendingQuickAdd, ::quickAdd/);
  assert.match(home, /enabled = purchasable && pendingQuickAdd == null, busy = adding,[\s\S]*onClick = \{ onQuickAdd\(product\) \}/);
  assert.match(home, /modifier\.size\(48\.dp\)\.clip\(CircleShape\)\.clickable/);
  assert.match(home, /onBrowse\("product", product\.handle, ""\)/);
  assert.match(variants, /variants\.singleOrNull\(\)/);
  assert.match(variants, /it\.price\.compareTo\(shownPrice\) == 0/);
  assert.match(smoke, /check-home-quick-add\.py/);
});
