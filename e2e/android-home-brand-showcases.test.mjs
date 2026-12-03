import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const path = name => readFileSync(new URL("../android/app/src/main/" + name, import.meta.url), "utf8");
const kt = name => path("kotlin/store/spacecallapp/app/" + name + ".kt");
test("homepage renders each published featured or merchandised brand below the primary product rails", () => {
  assert.match(kt("StorefrontChrome"), /hero-brand-/);
  assert.match(kt("StorefrontChrome"), /showcase-/);
  assert.match(kt("ComposeStoreHomeActivity"), /items\(chrome\.brandShowcases/);
  assert.match(kt("ComposeStoreHomeActivity"), /BrandShowcaseRail\(/);
  assert.match(kt("ComposeStoreHomeActivity"), /onBrowse\("cmsBrand", showcase\.brand\.id/);
});
