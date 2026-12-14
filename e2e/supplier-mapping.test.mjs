import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(
  new URL("../src/dashboard/lib/supplierMapping.ts", import.meta.url),
  "utf8",
);
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const lib = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

const link = (overrides) => ({
  id: overrides.id,
  supplierId: "s1",
  productId: "p1",
  variantId: null,
  supplierSku: null,
  supplierProductName: null,
  unitCost: 10,
  currency: "USD",
  minOrderQuantity: 1,
  leadTimeDays: null,
  isPreferred: false,
  isActive: true,
  notes: null,
  updatedAt: "",
  ...overrides,
});

test("links for a variant: exact links first, then whole-product links from other suppliers", () => {
  const links = [
    link({ id: "a", supplierId: "s1", variantId: null, unitCost: 9 }),
    link({ id: "b", supplierId: "s2", variantId: "v1", unitCost: 12 }),
    link({ id: "c", supplierId: "s1", variantId: "v1", unitCost: 11, isPreferred: true }),
    link({ id: "d", supplierId: "s3", productId: "p2" }),
  ];
  assert.deepEqual(
    lib.linksForTarget(links, { productId: "p1", variantId: "v1" }).map((l) => l.id),
    ["c", "b"],
  );
  assert.deepEqual(
    lib.linksForTarget(links, { productId: "p1", variantId: "v2" }).map((l) => l.id),
    ["a"],
  );
  assert.deepEqual(
    lib.linksForTarget(links, { productId: "p1", variantId: null }).map((l) => l.id),
    ["a"],
  );
});

test("preferred supplier: exact preferred wins, product-level preferred is the fallback, paused links never count", () => {
  const links = [
    link({ id: "a", supplierId: "s1", isPreferred: true }),
    link({ id: "b", supplierId: "s2", variantId: "v1", isPreferred: true }),
  ];
  assert.equal(lib.preferredLink(links, { productId: "p1", variantId: "v1" }).id, "b");
  assert.equal(lib.preferredLink(links, { productId: "p1", variantId: "v2" }).id, "a");
  assert.equal(
    lib.preferredLink([link({ id: "x", isPreferred: true, isActive: false })], {
      productId: "p1",
      variantId: null,
    }),
    null,
  );
});

test("purchase line prefill fills cost only in the same currency and raises quantity to the minimum order", () => {
  const links = [link({ id: "a", supplierSku: "AB-1", unitCost: 7.5, minOrderQuantity: 6 })];
  assert.deepEqual(
    lib.purchaseLinePrefill(links, "s1", { productId: "p1", variantId: null }, "usd"),
    {
      unitCost: "7.50",
      expectedQuantity: "6",
      supplierSku: "AB-1",
      currencyMismatch: false,
    },
  );
  const lbp = lib.purchaseLinePrefill(links, "s1", { productId: "p1", variantId: null }, "LBP");
  assert.equal(lbp.unitCost, null);
  assert.equal(lbp.currencyMismatch, true);
  assert.equal(
    lib.purchaseLinePrefill(links, "other", { productId: "p1", variantId: null }, "USD"),
    null,
  );
  assert.equal(
    lib.purchaseLinePrefill(links, "", { productId: "p1", variantId: null }, "USD"),
    null,
  );
});

test("line prefill never overwrites typed values, but replaces its own when the product changes", () => {
  const prefill = {
    unitCost: "7.50",
    expectedQuantity: "6",
    supplierSku: null,
    currencyMismatch: false,
  };
  const first = lib.applyLinePrefill(
    { id: "l", expectedQuantity: "1", unitCost: "0" },
    prefill,
    undefined,
  );
  assert.deepEqual(first.line, { id: "l", expectedQuantity: "6", unitCost: "7.50" });

  // User typed a cost: kept.
  const typed = lib.applyLinePrefill(
    { id: "l", expectedQuantity: "6", unitCost: "8" },
    prefill,
    first.autofill,
  );
  assert.equal(typed.line.unitCost, "8");

  // Product switched to one with no link: our values are cleared back to the defaults.
  const cleared = lib.applyLinePrefill(first.line, null, first.autofill);
  assert.deepEqual(cleared.line, { id: "l", expectedQuantity: "1", unitCost: "0" });

  // Nothing to change returns the same object (no re-render loop).
  const same = { id: "l", expectedQuantity: "3", unitCost: "4" };
  assert.equal(lib.applyLinePrefill(same, null, undefined).line, same);
});

test("coverage counts products with a supplier, without one, and without a preferred supplier", () => {
  const targets = [
    { productId: "p1", variantId: null },
    { productId: "p2", variantId: null },
    { productId: "p3", variantId: null },
  ];
  const links = [
    link({ id: "a", productId: "p1", isPreferred: true }),
    link({ id: "b", productId: "p2", supplierId: "s2" }),
    link({ id: "c", productId: "p3", isActive: false }),
  ];
  assert.deepEqual(lib.mappingCoverage(targets, links), {
    total: 3,
    mapped: 2,
    unmapped: 1,
    withoutPreferred: 1,
    suppliersUsed: 2,
  });
});

test("margin and draft validation", () => {
  assert.equal(lib.marginPercent(100, 75), 25);
  assert.equal(lib.marginPercent(0, 5), null);
  assert.equal(lib.marginPercent(null, 5), null);
  const draft = lib.blankLinkDraft({ productId: "p1", supplierId: "s1" });
  assert.deepEqual(lib.validateLinkDraft(draft), {});
  assert.ok(lib.validateLinkDraft({ ...draft, supplierId: "" }).supplierId);
  assert.ok(lib.validateLinkDraft({ ...draft, unitCost: "-1" }).unitCost);
  assert.ok(lib.validateLinkDraft({ ...draft, minOrderQuantity: "1.5" }).minOrderQuantity);
  assert.ok(lib.validateLinkDraft({ ...draft, leadTimeDays: "400" }).leadTimeDays);
  assert.ok(lib.validateLinkDraft({ ...draft, currency: "US" }).currency);
  const row = lib.draftToRow({
    ...draft,
    unitCost: "3.456",
    supplierSku: "  X1 ",
    currency: "lbp",
    isPreferred: true,
    isActive: false,
  });
  assert.equal(row.unit_cost, 3.46);
  assert.equal(row.supplier_sku, "X1");
  assert.equal(row.currency, "LBP");
  assert.equal(row.is_preferred, false, "a paused link can't be preferred");
  const back = lib.linkToDraft(
    lib.rowToLink({
      id: "z",
      supplier_id: "s1",
      product_id: "p1",
      variant_id: null,
      unit_cost: "5",
      currency: "USD",
      min_order_quantity: 2,
      lead_time_days: null,
      is_preferred: true,
      is_active: true,
    }),
  );
  assert.equal(back.unitCost, "5.00");
  assert.equal(back.minOrderQuantity, "2");
});

test("options linked to a supplier: exact variants, and whole-product links only when unambiguous", () => {
  const options = [
    { key: "p1", productId: "p1", variantId: null },
    { key: "v1", productId: "p2", variantId: "v1" },
    { key: "v2", productId: "p2", variantId: "v2" },
    { key: "v3", productId: "p3", variantId: "v3" },
  ];
  const links = [
    link({ id: "a", productId: "p1" }),
    link({ id: "b", productId: "p2", variantId: null }),
    link({ id: "c", productId: "p3", variantId: "v3", isPreferred: true }),
    link({ id: "d", productId: "p2", variantId: "v2", supplierId: "s2" }),
  ];
  assert.deepEqual(
    lib.optionsLinkedToSupplier(links, "s1", options).map((o) => o.key),
    ["v3", "p1"],
  );
  assert.deepEqual(
    lib.optionsLinkedToSupplier(links, "s2", options).map((o) => o.key),
    ["v2"],
  );
});

test("database errors become plain messages", () => {
  assert.match(
    lib.mappingErrorMessage(
      'duplicate key value violates unique constraint "store_supplier_products_unique_link"',
    ),
    /already linked/,
  );
  assert.match(lib.mappingErrorMessage("variant_not_in_product"), /another product/);
  assert.equal(lib.mappingErrorMessage("other"), "other");
});
