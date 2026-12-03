import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/smartBundles.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { rankCompatibleAccessories } = await import("data:text/javascript," + encodeURIComponent(compiled));

function item(id, categorySlug, specs, price = "20") {
  return { node: { id, categorySlug, availableForSale: true,
    priceRange: { minVariantPrice: { amount: price, currencyCode: "USD" } },
    specificationGroups: [{ title: "", rows: Object.entries(specs).map(([label, value]) => ({ label, value })) }],
    variants: { edges: [{ node: { id: id + "-v", availableForSale: true, trackInventory: true, stockQuantity: 3,
      price: { amount: price, currencyCode: "USD" }, selectedOptions: [] } }] },
  } };
}
const phone = () => item("phone", "smartphone", { "Charging port": "USB-C", "Wired charging": "25W", "Charging protocols": "PD/PPS" });
const charger = (id = "charger", overrides = {}, price = "20") => item(id, "charger", { "Output port": "USB-C", "Output power": "30W", "Protocols": "PD", ...overrides }, price);
const cable = () => item("cable", "cable", { "First connector": "USB-C", "Second connector": "USB-C", "Maximum charging power": "60W" });

test("matches a verified charger and USB-C cable and ranks by price", () => {
  assert.deepEqual(rankCompatibleAccessories(phone(), [charger(), cable(), charger("cheap", {}, "10")]).map(x => x.product.node.id), ["cheap", "cable", "charger"]);
});
test("rejects unknown ports, wattage, unsupported protocols, and contradictory specs", () => {
  const conflicting = charger("conflict");
  conflicting.node.specificationGroups[0].rows.push({ label: "Output port", value: "USB-A" });
  assert.deepEqual(rankCompatibleAccessories(phone(), [
    charger("a", { "Output port": "USB-A" }), charger("b", { "Output power": "10W" }),
    charger("c", { "Protocols": "QC" }), charger("d", { "Protocols": "No PD" }),
    conflicting, charger("e", { "Output power": "" }),
  ]), []);
});
test("missing device specs or non-device categories fail closed", () => {
  const unknown = phone();
  unknown.node.specificationGroups = [];
  assert.deepEqual(rankCompatibleAccessories(unknown, [charger()]), []);
  unknown.node.categorySlug = "headphones";
  assert.deepEqual(rankCompatibleAccessories(unknown, [charger()]), []);
});
test("excludes unavailable, tracked zero-stock, currency mismatch and ambiguous variants", () => {
  const sold = charger("sold"); sold.node.variants.edges[0].node.stockQuantity = 0;
  const unavailable = charger("off"); unavailable.node.availableForSale = false;
  const currency = charger("eur"); currency.node.variants.edges[0].node.price.currencyCode = "EUR";
  const mixed = charger("mixed"); mixed.node.variants.edges.push(mixed.node.variants.edges[0]);
  assert.deepEqual(rankCompatibleAccessories(phone(), [sold, unavailable, currency, mixed]), []);
});
