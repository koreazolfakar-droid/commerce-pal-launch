import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function load(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}

const { leavesStore, productConflictFields, productSaveActions, productSaveState } = await load(
  "../src/dashboard/lib/productEditorSafety.ts",
);
const { friendlyProductSaveError } = await load("../src/dashboard/lib/productSaveErrors.ts");

test("a new product and a draft offer save draft and publish", () => {
  const draft = { secondary: "save-draft", primary: "publish", canHide: false };
  assert.deepEqual(productSaveActions(null, "Draft"), draft);
  assert.deepEqual(productSaveActions("Draft", "Draft"), draft);
});

test("a published product offers only save, with hide kept apart", () => {
  assert.deepEqual(productSaveActions("Active", "Active"), {
    secondary: null,
    primary: "save",
    canHide: true,
  });
});

test("an archived product can be saved as it is or published again", () => {
  assert.deepEqual(productSaveActions("Archived", "Archived"), {
    secondary: "save",
    primary: "publish",
    canHide: false,
  });
});

test("a status picked in the status field is applied by one save button", () => {
  assert.deepEqual(productSaveActions("Draft", "Archived"), {
    secondary: null,
    primary: "save",
    canHide: false,
  });
  assert.deepEqual(productSaveActions("Active", "Draft"), {
    secondary: null,
    primary: "save",
    canHide: true,
  });
});

test("only taking a published product out of the store needs a confirmation", () => {
  assert.equal(leavesStore("Active", "Draft"), true);
  assert.equal(leavesStore("Active", "Archived"), true);
  assert.equal(leavesStore("Active", "Active"), false);
  assert.equal(leavesStore("Draft", "Archived"), false);
  assert.equal(leavesStore(null, "Draft"), false);
});

test("the save state is always exactly one of five", () => {
  const base = { saving: false, failed: false, dirty: false, savedAt: null };
  assert.equal(productSaveState(base), "not-saved");
  assert.equal(productSaveState({ ...base, dirty: true }), "unsaved");
  assert.equal(productSaveState({ ...base, savedAt: "2026-12-27T10:00:00Z" }), "saved");
  assert.equal(
    productSaveState({ ...base, savedAt: "2026-12-27T10:00:00Z", dirty: true }),
    "unsaved",
    "an edit after a save is unsaved",
  );
  assert.equal(
    productSaveState({ saving: true, failed: true, dirty: true, savedAt: null }),
    "saving",
  );
  assert.equal(productSaveState({ ...base, failed: true, dirty: true }), "error");
});

const product = {
  id: "p",
  handle: "phone",
  name: "Phone",
  description: "Text",
  brand: "B",
  brandId: "b1",
  category: "Phones",
  categoryId: "c1",
  price: 100,
  compareAt: null,
  stock: 5,
  status: "Active",
  sku: "S",
  barcode: "",
  image: "https://x/1.webp",
  seoTitle: "",
  seoDescription: "",
  specifications: { ram: "8 GB", chip: "A" },
  variantCount: 1,
  organization: { productType: "Phone", tags: ["a", "b"], titleAr: "", descriptionAr: "" },
  catalogDetails: { condition: "new", warranty: { type: "none" } },
  expectedCost: null,
  serialTracking: false,
  updatedAt: "1",
  productKind: "phone",
  attributes: { color: "Black" },
};
const conflicts = (theirs, known = product, collections = [["c"], ["c"]]) =>
  productConflictFields(known, { ...known, ...theirs }, ...collections);

test("the same product is never a conflict, however it is written", () => {
  assert.deepEqual(conflicts({}), []);
  assert.deepEqual(conflicts({ updatedAt: "2" }), [], "a sale moves updated_at without an edit");
  assert.deepEqual(
    conflicts({ stock: 4 }),
    [],
    "stock has its own check and is kept by the server",
  );
  assert.deepEqual(
    conflicts({
      name: "Phone ",
      specifications: { chip: "A", ram: "8 GB" },
      organization: { productType: "Phone", tags: ["b", "a"], titleAr: "", descriptionAr: "" },
      catalogDetails: { warranty: { type: "none" }, condition: "new", canonicalPath: "" },
      brand: "Renamed brand",
    }),
    [],
  );
  assert.deepEqual(
    conflicts({}, product, [
      ["c", "d"],
      ["d", "c"],
    ]),
    [],
  );
});

test("every edit another person can make is reported by field", () => {
  const cases = {
    title: { name: "Other" },
    description: { description: "Other" },
    status: { status: "Draft" },
    price: { price: 90 },
    compareAt: { compareAt: 120 },
    sku: { sku: "T" },
    barcode: { barcode: "1" },
    image: { image: "https://x/2.webp" },
    brand: { brandId: null },
    category: { categoryId: "c2" },
    seo: { seoTitle: "SEO" },
    link: { handle: "other" },
    specifications: { specifications: { ram: "12 GB" } },
    translations: { organization: { ...product.organization, titleAr: "هاتف" } },
    organization: { organization: { ...product.organization, tags: ["a"] } },
    details: { catalogDetails: { condition: "used" } },
    cost: { expectedCost: 80 },
    serialTracking: { serialTracking: true },
    typeFields: { attributes: { color: "Blue" } },
  };
  for (const [field, theirs] of Object.entries(cases))
    assert.deepEqual(conflicts(theirs), [field], field);
  assert.deepEqual(conflicts({}, product, [["c"], []]), ["collections"]);
});

test("prices of a product with several variants are not the editor's to compare", () => {
  const known = { ...product, variantCount: 3 };
  assert.deepEqual(conflicts({ price: 1, compareAt: 2, sku: "x", barcode: "y" }, known), []);
});

test("a serial stock refusal says both numbers and points to receiving", () => {
  const raw =
    "Saving product failed: serialized stock must match received devices and cannot be backordered";
  const known = friendlyProductSaveError(raw, false, undefined, { stock: 16, devices: 2 });
  assert.equal(known.link, "receiving");
  assert.match(known.message, /16/);
  assert.match(known.message, /\b2\b/);
  assert.doesNotMatch(known.message, /serialized|backorder/);
  const unknown = friendlyProductSaveError(raw, true, undefined, { stock: 16, devices: null });
  assert.equal(unknown.link, "receiving");
  assert.match(unknown.message, /الاستلام/);
  assert.doesNotMatch(unknown.message, /null|undefined/);
});

test("turning serial tracking off with devices in stock is explained", () => {
  const error = friendlyProductSaveError(
    "Saving product failed: serial tracking cannot be disabled with stock or an assigned unit",
    false,
  );
  assert.match(error.message, /in stock/i);
  assert.doesNotMatch(error.message, /assigned unit/);
});
