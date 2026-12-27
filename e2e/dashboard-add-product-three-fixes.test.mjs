import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const readinessSource = await read("../src/dashboard/lib/productPublishReadiness.ts");
const { buildProductPublishReadiness } = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      ts.transpileModule(readinessSource, {
        fileName: "productPublishReadiness.ts",
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText,
    ).toString("base64")
);
const form = await read("../src/dashboard/pages/ProductFormPage.tsx");
const picker = await read("../src/dashboard/components/products/ProductTypePicker.tsx");
const categories = await read("../src/dashboard/data/categories.ts");
const css = await read("../src/dashboard/workspace.css");
const editorCss = await read("../src/dashboard/styles/product-form.css");

const draft = (overrides = {}) => ({
  validationErrors: {}, invalidSpecifications: [],
  isNew: true, hasPublishImage: true, hasAnyImage: true,
  description: "Verified description", brandId: "brand", categoryId: "category",
  sku: "SKU", barcode: "GTIN", seoTitle: "Title", seoDescription: "Description", stock: "3",
  specificationFields: 0, filledSpecifications: 0,
  ...overrides,
});

test("a hidden category is a tip, never a publish blocker", () => {
  const hidden = buildProductPublishReadiness(draft({ categoryHidden: true }));
  assert.equal(hidden.canPublish, true);
  assert.ok(hidden.recommendations.some((tip) => tip.id === "category-hidden"));
  const visible = buildProductPublishReadiness(draft({ categoryHidden: false }));
  assert.ok(!visible.recommendations.some((tip) => tip.id === "category-hidden"));
  // No category chosen: only the existing "choose a category" tip.
  const none = buildProductPublishReadiness(draft({ categoryId: "", categoryHidden: true }));
  assert.ok(!none.recommendations.some((tip) => tip.id === "category-hidden"));
  // The checks count is unchanged by the new tip.
  assert.equal(hidden.checksTotal, visible.checksTotal);
});

test("the form passes the hidden state of the chosen category to the review", () => {
  assert.match(form, /categoryHidden: selectedCategory\?\.active === false/);
});

test("'fields added' toasts only show when the category really got fields", () => {
  // Services (Alfa, internet, streaming) have no ready-made fields, so the
  // category never changes and no success message may claim it did.
  const pick = form.slice(form.indexOf("const pickProductType"), form.indexOf("const applyAiPatch"));
  assert.match(pick, /const added = await prepareCategoryFields\(category\.id, type\);/);
  assert.match(pick, /if \(added\?\.sections\.length\) \{\s*toast\.success\(/);
  const manual = form.slice(form.indexOf("const prepareSelectedCategoryFields"), form.indexOf("const pickProductType"));
  assert.match(manual, /if \(added\?\.sections\.length\) \{\s*toast\.success\(/);
});

test("the type picker warns about a hidden category and offers to show it", () => {
  assert.match(picker, /data-testid="product-type-hidden-category"/);
  assert.match(picker, /const hidden = selectedCategory\?\.active === false;/);
  assert.match(picker, /\{selectedCategory && hidden \? \(/);
  assert.match(picker, /onShowCategory\?: \(\) => void/);
  assert.match(picker, /Show it in the store/);
  // The quiet "(hidden from storefront)" suffix is replaced by the warning.
  assert.ok(!picker.includes("(hidden from storefront)"));
  assert.match(form, /onShowCategory=\{\(\) => void showSelectedCategoryInStore\(\)\}/);
});

test("showing a category in the store changes only its visibility", () => {
  const fn = categories.slice(categories.indexOf("export async function showDashboardCategoryInStore"));
  assert.match(fn, /await requireDashboardStaff\(\);/);
  assert.match(fn, /if \(current\.active\) return current;/);
  // A slug the category RPC would rewrite is never saved from here.
  assert.match(fn, /normalizeCategorySlug\(current\.slug\) !== current\.slug/);
  assert.match(fn, /updateDashboardCategory\(\{ \.\.\.current, active: true \}\)/);
});

test("the new-product Draft status is a small pill beside the title", () => {
  assert.match(form, /data-testid="product-new-status"/);
  assert.match(form, /rounded-full border border-amber-500\/30 bg-amber-500\/10 px-2\.5 py-0\.5 text-xs/);
  // No full-height Draft block in the header actions any more.
  assert.ok(!form.includes('inline-flex min-h-11 items-center rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 text-xs font-semibold'));
});

test("on phones the header actions sit in a row and the save bar is thin", () => {
  const phone = css.slice(css.indexOf("@media (max-width: 767px)"));
  assert.match(phone, /dashboard-editor-header > div:last-child \{[^}]*flex-direction: row;[^}]*flex-wrap: wrap;/);
  assert.match(phone, /\[data-testid="product-new-secondary-actions"\] \{\s*display: contents;/);
  // The save buttons stay on one row; a long label wraps inside its button.
  assert.match(editorCss, /\.pf-savebar-actions \{\s+display: flex;/);
  assert.doesNotMatch(editorCss, /\.pf-savebar-actions \{[^}]*flex-wrap/);
  assert.match(editorCss, /@media \(max-height: 480px\) and \(max-width: 1023px\) \{\s+\.dashboard-theme-scope \.pf-editor \.pf-savebar \{/);
});
