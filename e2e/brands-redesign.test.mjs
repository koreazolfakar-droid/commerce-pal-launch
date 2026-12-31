import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Brands page uses the dedicated sc-brand stylesheet on shared catalog tokens", async () => {
  const [page, css] = await Promise.all([
    read("src/dashboard/pages/BrandsPage.tsx"),
    read("src/dashboard/styles/brands.css"),
  ]);

  assert.match(page, /import "@\/dashboard\/styles\/brands\.css"/);
  assert.match(page, /className="sc-catalog sc-brand/);
  assert.match(css, /\.dashboard-theme-scope \.sc-brand \{/);
  assert.match(css, /--brand-line: var\(--color-border\)/);
  assert.match(css, /--brand-ink: var\(--color-foreground\)/);
  assert.match(css, /--brand-quiet: var\(--color-muted-foreground\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});

test("master-detail workspace keeps the list sticky on wide screens and stacked on narrow ones", async () => {
  const [page, css] = await Promise.all([
    read("src/dashboard/pages/BrandsPage.tsx"),
    read("src/dashboard/styles/brands.css"),
  ]);

  assert.match(page, /className="sc-brand-workspace"/);
  assert.match(page, /className="sc-brand-list-panel"/);
  assert.match(page, /className="sc-brand-details"/);
  assert.match(css, /grid-template-columns: minmax\(0, 0\.7fr\) minmax\(0, 1fr\)/);
  assert.match(css, /position: sticky/);
  assert.match(css, /inset-block-start: 6\.5rem/);
});

test("selected brand header exposes Edit Brand as the primary action and keeps Delete guarded", async () => {
  const page = await read("src/dashboard/pages/BrandsPage.tsx");

  assert.match(page, /sc-brand-head-actions/);
  assert.match(page, /onClick=\{\(\) => openEdit\(selected\)\}/);
  assert.match(page, /className="sc-catalog-button is-primary"/);
  assert.match(page, /\{t\("Edit Brand"\)\}/);
  assert.match(page, /requestDelete\(selected\)/);
  assert.match(page, /className="sc-catalog-button is-danger"/);
});

test("brand preview and panels use neutral surfaces instead of violet accents", async () => {
  const [preview, insights, relationships] = await Promise.all([
    read("src/dashboard/components/brands/BrandPreview.tsx"),
    read("src/dashboard/components/brands/BrandWorkspaceInsights.tsx"),
    read("src/dashboard/components/brands/BrandRelationshipPanel.tsx"),
  ]);

  for (const source of [preview, insights, relationships]) {
    assert.doesNotMatch(source, /violet-|indigo-|shadow-\[0_8px_24px/);
    assert.match(source, /sc-brand-panel/);
  }
  assert.match(preview, /sc-catalog-status/);
  assert.match(preview, /id="brand-homepage-preview"/);
});

test("every preserved Brands workflow still exists after the redesign", async () => {
  const page = await read("src/dashboard/pages/BrandsPage.tsx");

  // Header actions and reorder mode
  assert.match(page, /startReorder/);
  assert.match(page, /Save Order/);
  assert.match(page, /openCreate/);
  // Tabs, toolbar, import/export
  assert.match(page, /ListStatusTabs/);
  assert.match(page, /BrandToolbar/);
  assert.match(page, /BrandImportDialog/);
  assert.match(page, /downloadBrandsCsv/);
  // Alerts and sales panels
  assert.match(page, /BrandCatalogAlerts/);
  assert.match(page, /BrandSalesPanel/);
  // Details column panels
  assert.match(page, /BrandRelationshipPanel key=\{selected\.id\}/);
  assert.match(page, /BrandWorkspaceInsights/);
  assert.match(page, /id="brand-products"/);
  assert.match(page, /visibleProducts\.map/);
  assert.match(page, /BrandPreview/);
  // Dialogs
  assert.match(page, /<BrandForm/);
  assert.match(page, /<BrandAssignmentDialog/);
  assert.match(page, /aria-busy=\{deleting\}/);
  // Product row actions
  assert.match(page, /View Product/);
  assert.match(page, /Move to Brand/);
  assert.match(page, /Remove from Brand/);
});
