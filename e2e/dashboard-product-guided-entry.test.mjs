import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [form, review, strip, descriptions, preview] = await Promise.all([
  read("../src/dashboard/pages/ProductFormPage.tsx"),
  read("../src/dashboard/components/products/ProductPublishReview.tsx"),
  read("../src/dashboard/components/products/ProductReviewStrip.tsx"),
  read("../src/dashboard/components/products/ProductDescriptionFields.tsx"),
  read("../src/dashboard/components/products/ProductCreatePreview.tsx"),
]);

test("the closed review strip offers a direct route to the first real blocker", () => {
  assert.match(strip, /const next = result\.blockers\[0\];/);
  assert.match(strip, /onClick=\{\(\) => onJumpToIssue\(next\)\}/);
  assert.match(review, /onClick=\{\(\) => onJump\(result\.blockers\[0\]\)\}/);
  assert.match(review, /disabled=\{busy \|\| !result\.canPublish\}/);
});

test("field navigation opens the right description tab and supports the Arabic description", () => {
  assert.match(form, /querySelector<HTMLInputElement \| HTMLTextAreaElement>/);
  assert.match(form, /ancestor instanceof HTMLDetailsElement\) ancestor\.open = true/);
  assert.match(form, /field && !field\.disabled \? field : target/);
  assert.match(form, /showFieldTab\(issue\.fieldKey\)/);
  assert.match(form, /showFieldTab\(firstField\)/);
  assert.match(descriptions, /data-product-field="descriptionAr"/);
  assert.match(descriptions, /id="product-descriptionAr-error"/);
});

const between = (from, to) => {
  const start = form.indexOf(`className="${from}"`);
  const end = to.startsWith("<") ? form.indexOf(to, start) : form.indexOf(`className="${to}"`);
  assert.ok(start > 0 && end > start, from);
  return form.slice(start, end);
};
const mainColumn = between("pf-column pf-column-main", "pf-column pf-column-side");
const detailSections = between("pf-card pf-group pf-group-details", "pf-column pf-column-side");
const sideColumn = between("pf-column pf-column-side", "</fieldset>");
const listingSections = between("pf-card pf-group pf-group-listing", "</fieldset>");
const inOrder = (source, ids) => {
  let previous = -1;
  for (const id of ids) {
    const position = source.indexOf(id);
    assert.ok(position > previous, id);
    previous = position;
  }
};

test("photos and basic information lead the main column; price, stock and payment lead the side one", () => {
  inOrder(mainColumn, ['id="product-media"', 'id="product-information"', "<ProductDescriptionFields", "pf-group-details"]);
  inOrder(sideColumn, ["{commercePanels}", 'id="product-publishing"', "pf-group-listing"]);
  assert.ok(form.indexOf('id="product-pricing"') > 0);
  assert.ok(form.indexOf('id="product-inventory"') > form.indexOf('id="product-pricing"'), "inventory follows pricing");
  assert.ok(form.indexOf('data-testid="store-payment-methods"') > form.indexOf('id="product-inventory"'), "payment follows inventory");
  assert.equal(form.split("{commercePanels}").length - 1, 1, "price and stock render once, on every screen size");
  const commerce = form.slice(form.indexOf("const commercePanels = "), form.indexOf('data-testid="store-payment-methods"'));
  assert.doesNotMatch(commerce, /\{typeField\}/, "the type is not repeated beside stock");
  const information = form.slice(form.indexOf('id="product-information"'), form.indexOf("<ProductDescriptionFields"));
  inOrder(information, ['label={t("Title")}', "{typeField}", 'label={t("Brand")}', 'label={t("Category")}']);
  assert.equal(form.split("{typeField}").length - 1, 1, "one type field, right after the name");
});

test("the save bar ends the form, after every section and outside the columns", () => {
  assert.ok(form.indexOf("<ProductSaveBar>") > form.indexOf("</fieldset>"));
  assert.ok(!mainColumn.includes("<ProductSaveBar>") && !sideColumn.includes("<ProductSaveBar>"));
});

test("every advanced section is kept, grouped by what it describes", () => {
  inOrder(detailSections, [
    'id="product-kind"', 'id="product-specifications"', 'id="product-measurements"', "<ProductMeasurementsRow",
    'id="product-variants"', 'id="product-condition"', 'id="product-warranty"',
  ]);
  inOrder(listingSections, [
    'id="product-collections"', 'id="product-organization"', 'id="product-seo"', 'id="product-shipping"', 'id="product-advanced"',
  ]);
});

test("a save error inside a folded section opens it first", () => {
  assert.match(form, /const section = field\?\.closest\("details"\);\s+if \(section\) section\.open = true;\s+field\?\.focus\(\)/);
  assert.match(form, /if \(target instanceof HTMLDetailsElement\) target\.open = true;\s+return target;/);
  assert.equal(form.split('revealSection("product-variants")').length - 1, 2);
  assert.match(form, /revealSection\("product-kind"\)/);
});

test("review and settings sections appear only once the product exists", () => {
  assert.match(form, /\.\.\.\(id \? \[\{ id: "product-publishing"/);
  assert.match(form, /\.\.\.\(id && showSection\("shipping"\) \? \[\{ id: "product-shipping"/);
  assert.match(form, /\.\.\.\(id \? \[\{ id: "product-advanced"/);
  assert.match(form, /\{id \? \(\n\s+<div className="pf-card pf-group">\n\s+<Panel\n\s+id="product-publishing"/);
  assert.doesNotMatch(form, /Save the product to view its permanent handle/);
});

test("section progress reflects actual field values and variant-managed inventory", () => {
  assert.match(form, /complete: variantLocked \|\| \(form\.stock\.trim\(\) !== "" && !validateProductDraft\(form\)\.errors\.stock\)/);
  // Services are priced per package, so their product-level pricing is always complete.
  assert.match(form, /complete: variantLocked \|\| servicePackagesMode \|\| \(!validateProductDraft\(form\)\.errors\.price && !validateProductDraft\(form\)\.errors\.compareAt\)/);
  assert.match(form, /specificationKeys\(specificationTemplate\)\.some\(\(key\) => Boolean\(specifications\[key\]\?\.trim\(\)\)\)/);
});

test("preview rejects invalid numerical values and uses dashboard theme tokens", () => {
  assert.match(preview, /Number\.isFinite\(compareValue\)/);
  assert.match(preview, /Number\.isInteger\(stockValue\)/);
  assert.match(preview, /!validStock \? "—"/);
  assert.match(preview, /border-border bg-card/);
  assert.match(preview, /dark:text-emerald-300/);
});
