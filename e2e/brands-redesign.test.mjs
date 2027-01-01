import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const brands = () =>
  Promise.all(
    [
      "pages/BrandsPage.tsx",
      "components/brands/BrandRelationshipPanel.tsx",
      "components/brands/BrandWorkspaceInsights.tsx",
      "components/catalog/CatalogProducts.tsx",
      "components/catalog/CatalogRow.tsx",
    ].map((path) => read(`src/dashboard/${path}`)),
  );

test("Brands shares one stylesheet with Categories, on the dashboard's own colours", async () => {
  const [page, css] = await Promise.all([
    read("src/dashboard/pages/BrandsPage.tsx"),
    read("src/dashboard/styles/categories-brands.css"),
  ]);

  assert.match(page, /import "@\/dashboard\/styles\/categories-brands\.css"/);
  assert.match(css, /var\(--color-border\)/);
  assert.match(css, /var\(--color-muted-foreground\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("the open brand offers editing, and deleting only after a question", async () => {
  const [page] = await brands();

  assert.match(page, /openEdit\(selected\)/);
  assert.match(page, /"Edit & SEO"/);
  assert.match(page, /requestDelete\(selected\)/);
  assert.match(page, /aria-busy=\{deleting\}/);
});

test("brand panels use neutral surfaces instead of violet accents", async () => {
  for (const source of await brands())
    assert.doesNotMatch(source, /violet-|indigo-|shadow-\[0_8px_24px/);
});

test("every preserved Brands workflow still exists after the redesign", async () => {
  const [page, , , products, row] = await brands();

  // Header actions and reorder mode
  assert.match(page, /startReorder/);
  assert.match(page, /Save Order/);
  assert.match(page, /openCreate/);
  // Tabs, toolbar, import/export
  assert.match(page, /ListStatusTabs/);
  assert.match(page, /<CatalogTools/);
  assert.match(page, /BrandImportDialog/);
  assert.match(page, /downloadBrandsCsv/);
  // Alerts and sales panels
  assert.match(page, /icon: TriangleAlert/);
  assert.match(page, /BrandSalesPanel/);
  // The open brand
  assert.match(page, /<BrandRelationshipPanel/);
  assert.match(page, /BrandWorkspaceInsights/);
  assert.match(page, /id="brand-products"/);
  assert.match(products, /visibleProducts\.map/);
  assert.match(page, /brand-homepage-preview/);
  // Dialogs
  assert.match(page, /<BrandForm/);
  assert.match(page, /<AssignProductsDialog/);
  // Product row actions
  assert.match(row, /View Product/);
  assert.match(page, /Move to Brand/);
  assert.match(page, /Remove from Brand/);
});
