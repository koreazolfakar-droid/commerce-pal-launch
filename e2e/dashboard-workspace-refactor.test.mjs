import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function loadHelper(name) {
  const source = await readFile(new URL(`../src/dashboard/lib/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
}

const { buildCategoryProductCounts, filterAndSortCategories } = await loadHelper("categoryWorkspace");
const { integerOrZero, isPurchaseOrderOverdue, money, purchaseOrderProgress, usuallyLateSuppliers } =
  await loadHelper("receivingWorkspace");

const phones = {
  id: "phones", name: "Phones", slug: "phones", description: "Mobile devices",
  active: true, featured: true, order: 2, createdAt: "2026-01-01",
};
const accessories = {
  id: "accessories", name: "Accessories", slug: "accessories", description: "Cases",
  active: false, featured: false, order: 1, updatedAt: "2026-02-01",
};

test("category counts use exact assigned IDs, including orphan IDs without reassigning them", () => {
  const counts = buildCategoryProductCounts([
    { categoryId: "phones" }, { categoryId: "phones" }, { categoryId: "accessories" },
    { categoryId: "orphan" }, { categoryId: null }, { categoryId: "" },
  ]);
  assert.equal(counts.get("phones"), 2);
  assert.equal(counts.get("accessories"), 1);
  assert.equal(counts.get("orphan"), 1);
  assert.equal(counts.get(""), 1);
  assert.equal(counts.has(null), false);
  assert.equal(buildCategoryProductCounts([]).size, 0);
});

test("category search, visibility filters and all sort modes retain existing behavior", () => {
  const categories = [phones, accessories];
  const counts = new Map([["phones", 2], ["accessories", 1]]);
  const select = (query = "", status = "all", homepage = "all", sort = "order") =>
    filterAndSortCategories(categories, counts, query, status, homepage, sort).map((row) => row.id);
  assert.deepEqual(select("  MOBILE "), ["phones"]);
  assert.deepEqual(select("accessories"), ["accessories"]);
  assert.deepEqual(select("missing"), []);
  assert.deepEqual(select("", "active", "featured"), ["phones"]);
  assert.deepEqual(select("", "inactive", "not-featured"), ["accessories"]);
  assert.deepEqual(select("", "active", "not-featured"), []);
  assert.deepEqual(select(), ["accessories", "phones"]);
  assert.deepEqual(select("", "all", "all", "name"), ["accessories", "phones"]);
  assert.deepEqual(select("", "all", "all", "products"), ["phones", "accessories"]);
  assert.deepEqual(select("", "all", "all", "updated"), ["accessories", "phones"]);
  assert.deepEqual(categories, [phones, accessories]);
  assert.deepEqual(filterAndSortCategories([], counts, "", "all", "all", "order"), []);
  assert.deepEqual(filterAndSortCategories(categories, new Map(), "", "all", "all", "products"), categories);
});

test("receiving quantity conversion preserves whole nonnegative quantities and rejects invalid input", () => {
  for (const [value, expected] of [["", 0], ["0", 0], ["12", 12], [" 3 ", 3]]) {
    assert.equal(integerOrZero(value), expected);
  }
  for (const invalid of ["-1", "1.5", "NaN", "Infinity", "9007199254740992"]) {
    assert.ok(Number.isNaN(integerOrZero(invalid)));
  }
});

test("receiving progress preserves rounding, zero-order behavior and overage cap", () => {
  assert.equal(purchaseOrderProgress({ expectedUnits: 3, receivedUnits: 2 }), 67);
  assert.equal(purchaseOrderProgress({ expectedUnits: 0, receivedUnits: 3 }), 0);
  assert.equal(purchaseOrderProgress({ expectedUnits: 10, receivedUnits: 12 }), 100);
  assert.equal(purchaseOrderProgress({ expectedUnits: 10, receivedUnits: 0 }), 0);
  assert.equal(purchaseOrderProgress({ expectedUnits: 10, receivedUnits: 10 }), 100);
});

test("receiving currency formatting preserves the original locale and currency", () => {
  assert.equal(money(1234.5), "$1,234.50");
  assert.equal(money(0), "$0.00");
  assert.equal(money(19.25, "EUR"), new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR" }).format(19.25));
});

test("late orders and late suppliers come from real dates only", () => {
  const due = "2026-01-10T00:00:00Z";
  for (const [status, late] of [
    ["ordered", true], ["partially_received", true], ["received", false], ["closed", false],
    ["cancelled", false], ["rejected", false],
  ]) assert.equal(isPurchaseOrderOverdue({ status, expectedAt: due }), late, status);
  assert.equal(isPurchaseOrderOverdue({ status: "ordered", expectedAt: null }), false);

  const orders = (supplier, done) => [
    ...Array.from({ length: done }, (_, index) => ({
      id: `${supplier}-${index}`, supplierId: supplier, supplierName: supplier, status: "received", expectedAt: due,
    })),
    { id: `${supplier}-open`, supplierId: supplier, supplierName: supplier, status: "ordered", expectedAt: due },
  ];
  const all = [...orders("slow", 3), ...orders("new", 2), ...orders("good", 3)];
  const receipts = all.filter((po) => po.status === "received").map((po) => ({
    purchaseOrderId: po.id, status: "approved",
    receivedAt: po.supplierId === "good" ? "2026-01-09T00:00:00Z" : "2026-01-12T00:00:00Z",
  }));
  assert.deepEqual(usuallyLateSuppliers(all, receipts), ["slow"], "two late orders are not a habit yet");
});
