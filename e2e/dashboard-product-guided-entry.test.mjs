import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const [form, review, preview] = await Promise.all([
  read("../src/dashboard/pages/ProductFormPage.tsx"),
  read("../src/dashboard/components/products/ProductPublishReview.tsx"),
  read("../src/dashboard/components/products/ProductCreatePreview.tsx"),
]);

test("collapsed publish review offers a direct route to the first real blocker", () => {
  assert.match(review, /!expanded && result\.blockers\.length > 0/);
  assert.match(review, /onClick=\{\(\) => onJump\(result\.blockers\[0\]\)\}/);
  assert.match(review, /!expanded && result\.canPublish/);
  assert.match(review, /disabled=\{busy \|\| !result\.canPublish\}/);
});

test("field navigation opens nested translations and supports the Arabic description", () => {
  assert.match(form, /querySelector<HTMLInputElement \| HTMLTextAreaElement>/);
  assert.match(form, /ancestor instanceof HTMLDetailsElement\) ancestor\.open = true/);
  assert.match(form, /field && !field\.disabled \? field : target/);
  assert.match(form, /data-product-field="descriptionAr"/);
  assert.match(form, /id="product-descriptionAr-error"/);
});

test("price and stock sit in the essentials card, beside the photos, before every optional section", () => {
  const commerce = form.slice(form.indexOf("const commercePanels = ("), form.indexOf("  return (\n    <div className={`dashboard-product-editor"));
  assert.ok(commerce.indexOf('id="product-pricing"') > 0, "pricing lives in the shared commerce block");
  assert.ok(commerce.indexOf('id="product-inventory"') > commerce.indexOf('id="product-pricing"'), "inventory follows pricing");
  const essentials = form.slice(form.indexOf('<section className="pf-essentials"'), form.indexOf("</section>", form.indexOf('<section className="pf-essentials"')));
  const order = ['id="product-information"', "{commercePanels}", 'id="product-media"', 't("Description")'];
  let previous = -1;
  for (const id of order) {
    const position = essentials.indexOf(id);
    assert.ok(position > previous, id);
    previous = position;
  }
  assert.equal(form.split("{commercePanels}").length - 1, 1, "price and stock render once, on every screen size");
  const aside = form.slice(form.indexOf('<aside className="dashboard-product-aside'));
  assert.ok(aside.indexOf("{publishReview}") < aside.indexOf("<ProductCreatePreview"), "readiness leads the rail");
  assert.equal(aside.indexOf('id="product-organization"'), -1, "organization moved to the sections column");
});

test("optional sections follow the essentials card, with SEO and settings last", () => {
  assert.match(form, /const stackedLayout = useMediaQuery\("\(max-width: 1279px\)"\);/);
  const essentialsEnd = form.indexOf("</section>", form.indexOf('<section className="pf-essentials"'));
  const main = form.indexOf('<div className="dashboard-product-main');
  assert.ok(main > essentialsEnd, "the sections column starts after the card");
  const ids = ['id="product-kind"', 'id="product-specifications"', 'id="product-organization"', 'id="product-seo"', 'id="product-publishing"'];
  let previous = main;
  for (const id of ids) {
    const position = form.indexOf(id, main);
    assert.ok(position > previous, id);
    previous = position;
  }
});

test("review and settings sections appear only once the product exists", () => {
  assert.match(form, /\.\.\.\(id \? \[\{ id: "product-publishing"/);
  assert.match(form, /\.\.\.\(id && showSection\("shipping"\) \? \[\{ id: "product-shipping"/);
  assert.match(form, /\.\.\.\(id \? \[\{ id: "product-advanced"/);
  assert.match(form, /\{id \? \(\n\s+<Panel\n\s+id="product-publishing"/);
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
