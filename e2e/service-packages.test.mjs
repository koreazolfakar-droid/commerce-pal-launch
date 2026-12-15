import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const source = await read("../src/lib/servicePackages.ts");
const { outputText, diagnostics } = ts.transpileModule(source, {
  fileName: "servicePackages.ts",
  reportDiagnostics: true,
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
assert.equal(diagnostics?.length ?? 0, 0);
// Only type imports may remain in the shared module, so both bundles can use it.
assert.doesNotMatch(outputText, /^import /m);
const packages = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const draft = (overrides = {}) => ({
  key: overrides.key ?? `k-${Math.random()}`,
  label: "30 Days + $1 Credit",
  group: "",
  price: "3.34",
  compareAt: "",
  available: true,
  imageUrl: "",
  ...overrides,
});

const variant = (overrides = {}) => ({
  id: "v1",
  title: "Default",
  sku: "",
  barcode: "",
  price: 10,
  compareAt: null,
  stock: 0,
  trackInventory: false,
  allowBackorder: false,
  options: {},
  imageUrl: "",
  sortOrder: 0,
  isActive: true,
  ...overrides,
});

test("prices accept Arabic digits and reject ambiguous input", () => {
  assert.equal(packages.parsePackagePrice("3.34"), 3.34);
  assert.equal(packages.parsePackagePrice("٣٫٣٤"), 3.34);
  assert.equal(packages.parsePackagePrice("۱۰"), 10);
  assert.equal(packages.parsePackagePrice("$11.33"), 11.33);
  assert.equal(packages.parsePackagePrice("1,000"), null);
  assert.equal(packages.parsePackagePrice("3.345"), null);
  assert.equal(packages.parsePackagePrice("-3"), null);
  assert.equal(packages.parsePackagePrice("abc"), null);
});

test("validation explains every broken package field", () => {
  assert.deepEqual(packages.validateServicePackages([]).listIssue, "empty");
  const rows = [
    draft({ key: "a" }),
    draft({ key: "b", label: "  30 days  +  $1 credit " }),
    draft({ key: "c", label: "", price: "" }),
    draft({ key: "d", label: "Gold", price: "0" }),
    draft({ key: "e", label: "Silver", compareAt: "3" }),
    draft({ key: "f", label: "Bronze", compareAt: "x" }),
    draft({ key: "g", label: "x".repeat(121) }),
  ];
  const { valid, issues } = packages.validateServicePackages(rows);
  assert.equal(valid, false);
  const codes = issues.map(({ key, field, code }) => `${key}.${field}.${code}`);
  assert.deepEqual(codes, [
    "b.label.duplicate",
    "c.label.required",
    "c.price.required",
    "d.price.invalid",
    "e.compareAt.compare_at_not_higher",
    "f.compareAt.invalid",
    "g.label.too_long",
  ]);
  // The same line under two different tabs is two packages.
  assert.equal(
    packages.validateServicePackages([draft({ group: "Prepaid" }), draft({ group: "Airtime" })]).valid,
    true,
  );
  const tooMany = Array.from({ length: packages.SERVICE_PACKAGE_LIMIT + 1 }, (_, index) =>
    draft({ label: `Package ${index}` }),
  );
  assert.equal(packages.validateServicePackages(tooMany).listIssue, "too_many");
});

test("starting price prefers available packages", () => {
  assert.equal(
    packages.servicePackageStartingPrice([
      draft({ price: "2", available: false }),
      draft({ price: "5" }),
      draft({ price: "4.44" }),
    ]),
    4.44,
  );
  assert.equal(packages.servicePackageStartingPrice([draft({ price: "2", available: false })]), 2);
  assert.equal(packages.servicePackageStartingPrice([draft({ price: "" })]), null);
});

test("the first save turns the default variant into the first package", () => {
  const plan = packages.planServicePackageSync(
    [variant({ id: "default", sku: "ALFA-1", stock: 4, options: { color: "Red" } })],
    [
      draft({ key: "first", group: "Prepaid", compareAt: "3.5", imageUrl: "https://cdn/x.webp" }),
      draft({ key: "second", label: "10 Days + $3.79 Credits", price: "4.44", available: false }),
    ],
  );
  assert.deepEqual(plan.deactivate, []);
  assert.deepEqual(plan.updates, [
    {
      key: "first",
      id: "default",
      input: {
        title: "Prepaid · 30 Days + $1 Credit",
        sku: "ALFA-1",
        barcode: "",
        price: 3.34,
        compareAt: 3.5,
        stock: 4,
        trackInventory: false,
        allowBackorder: false,
        options: { Group: "Prepaid", Package: "30 Days + $1 Credit" },
        imageUrl: "https://cdn/x.webp",
        sortOrder: 0,
        isActive: true,
      },
    },
  ]);
  assert.equal(plan.creates.length, 1);
  assert.deepEqual(plan.creates[0].input, {
    title: "10 Days + $3.79 Credits",
    sku: "",
    barcode: "",
    price: 4.44,
    compareAt: null,
    stock: 0,
    trackInventory: true,
    allowBackorder: false,
    options: { Package: "10 Days + $3.79 Credits" },
    imageUrl: "",
    sortOrder: 10,
    isActive: true,
  });
});

test("later saves update, reorder and deactivate without deleting", () => {
  const existing = [
    variant({ id: "a", options: { Package: "A" }, sortOrder: 0 }),
    variant({ id: "b", options: { Package: "B" }, sortOrder: 10 }),
    variant({ id: "old", options: { Package: "Old" }, isActive: false }),
    variant({ id: "hw", options: { color: "Blue" }, sortOrder: 20 }),
  ];
  const plan = packages.planServicePackageSync(existing, [
    draft({ key: "b", variantId: "b", label: "B" }),
    draft({ key: "new", label: "C" }),
  ]);
  // "hw" is a leftover non-package row, so the new package reuses it.
  assert.deepEqual(
    plan.updates.map(({ id, input }) => [id, input.options.Package, input.sortOrder]),
    [
      ["b", "B", 0],
      ["hw", "C", 10],
    ],
  );
  assert.deepEqual(plan.creates, []);
  assert.deepEqual(
    plan.deactivate.map(({ id, input }) => [id, input.isActive, input.options]),
    [["a", false, { Package: "A" }]],
  );
});

test("the editor reads only active package rows, in order", () => {
  const drafts = packages.servicePackagesFromVariants([
    variant({ id: "2", options: { package: " Gold ", GROUP: "Airtime" }, sortOrder: 10, price: 5, compareAt: 6 }),
    variant({ id: "1", options: { Package: "Silver" }, sortOrder: 0, trackInventory: true, stock: 0 }),
    variant({ id: "3", options: { Package: "Gone" }, isActive: false }),
    variant({ id: "4", options: { color: "Red" } }),
  ]);
  assert.deepEqual(
    drafts.map(({ variantId, label, group, price, compareAt, available }) => [
      variantId,
      label,
      group,
      price,
      compareAt,
      available,
    ]),
    [
      ["1", "Silver", "", "10", "", false],
      ["2", "Gold", "Airtime", "5", "6", true],
    ],
  );
});

test("the storefront groups packages into tabs only when every variant is a package", () => {
  const node = (variants) => ({ variants: { edges: variants.map((v) => ({ node: v })) } });
  const storeVariant = (id, options) => ({
    id,
    title: id,
    price: { amount: "1", currencyCode: "USD" },
    availableForSale: true,
    selectedOptions: options,
  });
  const groups = packages.storefrontServicePackages(
    node([
      storeVariant("1", [{ name: "Group", value: "Prepaid" }, { name: "Package", value: "A" }]),
      storeVariant("2", [{ name: "Group", value: "Airtime" }, { name: "Package", value: "B" }]),
      storeVariant("3", [{ name: "Group", value: "Prepaid" }, { name: "Package", value: "C" }, { name: "Condition", value: "New" }]),
    ]),
  );
  assert.deepEqual(
    groups.map((group) => [group.name, group.packages.map((entry) => entry.variant.id)]),
    [
      ["Prepaid", ["1", "3"]],
      ["Airtime", ["2"]],
    ],
  );
  assert.equal(
    packages.storefrontServicePackages(
      node([storeVariant("1", [{ name: "Package", value: "A" }]), storeVariant("2", [{ name: "Color", value: "Red" }])]),
    ),
    null,
  );
  assert.equal(packages.storefrontServicePackages(node([])), null);
});
