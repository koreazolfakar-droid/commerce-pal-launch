import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const code = name => readFileSync(new URL("../android/app/src/main/" + name, import.meta.url), "utf8");
const kt = name => code("kotlin/store/spacecallapp/app/" + name + ".kt");
const model = kt("StorefrontHomeModel");
const home = kt("ComposeStoreHomeActivity");
const catalog = code("java/store/spacecallapp/app/NativeCatalog.java");

test("home loads best sellers and newest independently from the shop's first page", () => {
  assert.match(model, /catalog\.homeBestsellers\(/);
  assert.match(model, /catalog\.homeNewest\(/);
  assert.match(catalog, /appendQueryParameter\("best_seller", "eq.true"\)/);
  assert.match(catalog, /created_at.desc,sort_order.asc,id.asc/);
});

test("home renders configured deals and live branded artwork instead of inferred brand counts", () => {
  assert.match(home, /ManagedBrandRail\(/);
  assert.match(home, /state\.sections\.deals/);
  assert.match(kt("StorefrontChrome"), /optJSONArray\("brands"\)/);
  assert.match(kt("StorefrontChrome"), /dealsProductIds/);
});
