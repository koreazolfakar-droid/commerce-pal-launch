import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [form, css, measurementSource, catalog] = await Promise.all([
  read("../src/dashboard/pages/ProductFormPage.tsx"),
  read("../src/dashboard/styles/product-form.css"),
  read("../src/dashboard/lib/productMeasurements.ts"),
  read("../src/dashboard/data/catalog.ts"),
]);
const { MAX_CUSTOM_SPECS, readMeasurement, writeCustomMeasurement } = await import(
  "data:text/javascript;base64," + Buffer.from(ts.transpileModule(measurementSource, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText).toString("base64")
);

test("weight goes to the category's own field when it has one, otherwise to a custom row", () => {
  assert.deepEqual(readMeasurement("weight", new Set(["weight"]), { weight: "162" }, []),
    { value: "162", customIndex: -1, full: false });
  const rows = writeCustomMeasurement("weight", "162 g", []);
  assert.deepEqual(rows, [{ name: "Weight", value: "162 g" }]);
  assert.equal(readMeasurement("weight", new Set(), {}, rows).value, "162 g");
});

test("weight typed before the category is chosen stays visible and editable after it", () => {
  const rows = writeCustomMeasurement("weight", "162 g", [{ name: "Box", value: "Sealed" }]);
  assert.deepEqual(readMeasurement("weight", new Set(["weight"]), {}, rows),
    { value: "162 g", customIndex: 1, full: false });
  assert.equal(writeCustomMeasurement("weight", "170 g", rows)[1].value, "170 g");
});

test("emptying a measurement removes its row and leaves the others alone", () => {
  const rows = [{ name: "Box", value: "Sealed" }, { name: "الأبعاد", value: "147 × 70" }];
  assert.deepEqual(writeCustomMeasurement("dimensions", "", rows), [{ name: "Box", value: "Sealed" }]);
  assert.deepEqual(rows.length, 2, "the given rows are not changed");
});

test("a full list of custom specifications blocks a new measurement instead of losing it", () => {
  const rows = Array.from({ length: MAX_CUSTOM_SPECS }, (_, index) => ({ name: `S${index}`, value: "x" }));
  assert.equal(readMeasurement("weight", new Set(), {}, rows).full, true);
  assert.equal(writeCustomMeasurement("weight", "1 g", rows), rows);
  assert.equal(readMeasurement("weight", new Set(["weight"]), {}, rows).full, false, "a category field needs no row");
});

test("refreshing the lists never touches what was typed", () => {
  const refresh = form.slice(form.indexOf("const refreshLists = "), form.indexOf("const jumpToPublishIssue = "));
  assert.match(refresh, /setBrands\(/);
  assert.match(refresh, /setCategories\(/);
  assert.match(refresh, /setCollections\(/);
  assert.doesNotMatch(refresh, /setForm|setSpecifications|setCatalogDetails|setCollectionIds|setPendingImages|setLoadRevision/);
});

test("payment shows the store's real methods and offers nothing to edit", () => {
  const start = form.indexOf('data-testid="store-payment-methods"');
  assert.ok(start > 0);
  const payment = form.slice(start, form.indexOf("</ul>", start));
  assert.match(payment, /Cash on delivery/);
  assert.match(payment, /Whish/);
  assert.doesNotMatch(payment, /<input|<select|onChange/);
});

test("fields the store cannot save are not shown", () => {
  assert.doesNotMatch(form, /Schedule publish|scheduledAt|Publish date|unitOfMeasure/i);
});

test("two columns start at 1200px; below that the columns dissolve into one ordered list", () => {
  assert.match(css, /\.pf-column \{\s+display: contents;/);
  assert.match(css, /@media \(min-width: 1200px\) \{\s+\.dashboard-theme-scope \.pf-editor \.pf-essentials \{\s+display: grid;/);
  assert.match(css, /\.pf-column > \.pf-group-details \{\s+order: 1;/);
  assert.match(css, /\.pf-column-side > :is\(\.pf-tools, \.pf-payment\) \{\s+order: 2;/);
});

test("fields share a row only above 600px", () => {
  const pairs = css.indexOf("One field on each row by default");
  const wide = css.indexOf("@media (min-width: 601px)", pairs);
  assert.ok(pairs > 0 && wide > pairs);
  assert.match(css.slice(pairs, wide), /grid-template-columns: minmax\(0, 1fr\);/);
  assert.doesNotMatch(css.slice(pairs, wide), /auto-fit|repeat\(/);
});

test("status counts are counted without loading products", () => {
  assert.match(catalog, /loadDashboardProductStatusCounts[\s\S]*?\{ count: "exact", head: true \}/);
});
