import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../src/lib/dealsSelection.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { addDealProduct, moveDealProduct, dealProductStatus, matchesDealSearch, calculateDealPrice } = await import("data:text/javascript," + encodeURIComponent(compiled));
test("manual deals add multiple items, avoid duplicates and cap at ten", () => {
  assert.deepEqual(addDealProduct(["a"], "b"), ["a", "b"]);
  assert.deepEqual(addDealProduct(["a"], "a"), ["a"]);
  assert.equal(addDealProduct(Array.from({length: 10}, (_, i) => String(i)), "more").length, 10);
  assert.deepEqual(moveDealProduct(["a", "b"], 1, -1), ["b", "a"]);
  assert.deepEqual(moveDealProduct(["a", "b"], 0, -1), ["a", "b"]);
});
test("regular-price active products can be selected without implying a discount", () => {
  assert.equal(dealProductStatus({ status: "Active", price: 10, compareAt: null }), "needs-discount");
  assert.equal(dealProductStatus({ status: "Active", price: 10, compareAt: 15 }), "discounted");
  assert.equal(dealProductStatus({ status: "Draft", price: 10, compareAt: 15 }), "unavailable");
  assert.equal(dealProductStatus(), "missing");
});
test("deals manager loads independently from the featured editor and Add items changes source", async () => {
  const [builder, ui] = await Promise.all([
    readFile(new URL("../src/dashboard/pages/HomepageBuilder.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/dashboard/components/DealsManager.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(builder, /dealsOpen \|\|/);
  assert.match(builder, /<DealsManager/);
  assert.match(ui, /"Add items"/);
  assert.match(ui, /dealsSource: "manual"/);
  assert.match(ui, /!discountedOnly \|\|/);
});

test("search matches Sony regardless of case, punctuation and word order", () => {
  const product = { name: "PlayStation 5 Pro", brand: "Sony", category: "Gaming", sku: "PS5-PRO", barcode: "123", handle: "sony-playstation-5-pro" };
  assert.equal(matchesDealSearch(product, "SONY"), true);
  assert.equal(matchesDealSearch(product, "pro sony"), true);
  assert.equal(matchesDealSearch(product, "PS5-PRO"), true);
  assert.equal(matchesDealSearch(product, "Samsung"), false);
});

test("percentage discount rounds to cents and does not compound", () => {
  assert.deepEqual(calculateDealPrice(11.99, null, 10), {original: 11.99, price: 10.79, savings: 1.2});
  assert.deepEqual(calculateDealPrice(26, null, 15), {original: 26, price: 22.1, savings: 3.9});
  assert.deepEqual(calculateDealPrice(90, 100, 20), {original: 100, price: 80, savings: 20});
  for (const invalid of [0, -10, 100, Infinity, NaN]) assert.equal(calculateDealPrice(10, null, invalid), null);
  assert.equal(calculateDealPrice(0.01, null, 99), null);
});
test("inline deals pricing updates only price columns and guards against stale writes", async () => {
  const [ui, data] = await Promise.all([readFile(new URL("../src/dashboard/components/DealsManager.tsx", import.meta.url), "utf8"), readFile(new URL("../src/dashboard/data/dealPricing.ts", import.meta.url), "utf8")]);
  assert.match(ui, /<DealPriceEditor/);
  assert.doesNotMatch(ui, /Set discount in product editor/);
  assert.match(data, /await requireStaff\(\)/);
  assert.match(data, /\.update\(\{ price: next.price, compare_at_price: next.original \}\)/);
  assert.match(data, /\.eq\("updated_at", variant.updatedAt\)/);
});

test("manager explains why an empty manual deals section is hidden", async () => {
  const ui = await readFile(new URL("../src/dashboard/components/DealsManager.tsx", import.meta.url), "utf8");
  assert.match(ui, /data-testid="deals-publish-readiness"/);
  assert.match(ui, /selectedDiscounted === 0/);
  assert.match(ui, /Hidden: no selected product has a catalog discount/);
});
