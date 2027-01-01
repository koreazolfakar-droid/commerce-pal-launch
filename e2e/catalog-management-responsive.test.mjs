import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("brand and category rows share one row and one set of actions", async () => {
  const [row, brands, categories, css] = await Promise.all([
    read("src/dashboard/components/catalog/CatalogRow.tsx"),
    read("src/dashboard/components/brands/BrandList.tsx"),
    read("src/dashboard/components/categories/CategoryList.tsx"),
    read("src/dashboard/styles/categories-brands.css"),
  ]);

  for (const list of [brands, categories]) {
    assert.match(list, /<CatalogRow\s/);
    assert.match(list, /useRecordActions\(\)/);
    for (const action of [
      "onEdit",
      "onViewProducts",
      "onAddProduct",
      "onToggleFeatured",
      "onToggleActive",
      "onDuplicate",
      "onDelete",
    ])
      assert.match(list, new RegExp(`${action}: \\(\\) =>`));
  }
  assert.match(row, /aria-current=\{selected \? "true" : undefined\}/);
  assert.match(brands, /view === "grid" \? "cb-cards" : "cb-rows"/);
  assert.match(brands, /aria-label=\{t\("Add product to"\)/);
  assert.match(brands, /Assign Products/);
  assert.match(
    css,
    /\.cb-cards \{\s*display: grid;\s*grid-template-columns: repeat\(auto-fill, minmax\(min\(200px, 100%\), 1fr\)\)/,
  );
  // Phones: a row high enough for a finger.
  assert.match(css, /max-width: 1023px[\s\S]*\.cb-row-open \{\s*gap: 12px;\s*min-height: 64px/);
});

test("both pages keep the list beside the open record, and one at a time on phones", async () => {
  const [brands, categories, record, products, css] = await Promise.all([
    read("src/dashboard/pages/BrandsPage.tsx"),
    read("src/dashboard/pages/CategoriesPage.tsx"),
    read("src/dashboard/components/catalog/useCatalogRecord.ts"),
    read("src/dashboard/components/catalog/CatalogProducts.tsx"),
    read("src/dashboard/styles/categories-brands.css"),
  ]);

  assert.match(css, /min-width: 1024px[\s\S]*grid-template-columns: 300px minmax\(0, 1fr\)/);
  assert.match(css, /min-width: 1240px[\s\S]*grid-template-columns: 340px minmax\(0, 1fr\)/);
  assert.match(css, /\.cb-split\[data-open\] > \.cb-master \{\s*display: none/);
  assert.match(record, /const single = !beside \|\| grid/);
  assert.match(record, /window\.history\.back\(\)/);

  for (const page of [brands, categories]) {
    assert.match(page, /useCatalogRecord\(\s*view === "grid"/);
    assert.match(page, /className="cb-split"/);
    assert.match(page, /requestDelete\(selected\)/);
    assert.match(page, /aria-busy=\{deleting\}/);
    assert.match(page, /<CatalogProducts\s/);
    assert.match(page, /tab === "products" \?/);
  }
  assert.match(brands, /id="brand-list"/);
  assert.match(brands, /id="brand-details"/);
  assert.match(brands, /Back to brands/);
  assert.match(brands, /<BrandRelationshipPanel/);
  assert.match(brands, /Assign Products/);
  assert.match(brands, /Delete Brand/);
  assert.match(categories, /id="category-list"/);
  assert.match(categories, /id="category-details"/);
  assert.match(categories, /Back to categories/);
  assert.match(categories, /Delete Category/);
  assert.match(products, /visibleProducts = products\.slice/);
  assert.match(products, /visibleProducts\.map/);
});

test("catalog editors and brand marks stay visually consistent across viewports", async () => {
  const [brandMark, brandForm, categoryForm, shell, css] = await Promise.all([
    read("src/dashboard/components/brands/BrandMark.tsx"),
    read("src/dashboard/components/brands/BrandForm.tsx"),
    read("src/dashboard/components/categories/CategoryForm.tsx"),
    read("src/dashboard/components/catalog/CatalogFormDialog.tsx"),
    read("src/dashboard/styles/categories-brands.css"),
  ]);

  assert.match(brandMark, /className="h-\[96%\] w-\[96%\] object-contain"/);
  assert.match(brandMark, /failedLogo !== logo/);
  assert.ok(brandMark.includes(".split(/\\s+/)"), "brand initials must split on whitespace");
  assert.match(brandMark, /onError=\{\(\) => setFailedLogo\(logo\)\}/);

  // One form for both: the body scrolls between a fixed head and the save buttons.
  for (const form of [brandForm, categoryForm]) assert.match(form, /<CatalogFormDialog\s/);
  assert.match(shell, /className="cb-form-body"[\s\S]*className="sc-dialog-foot"/);
  assert.match(css, /\.cb-form-body \{[^}]*overflow-y: auto/);
  assert.match(css, /max-width: 1023px[\s\S]*\.cb-form-dialog \{[^}]*height: 100dvh/);

  assert.match(categoryForm, /slug: draft\.slug \|\| draft\.name \|\| "category"/);
});

test("brand editor and action menus use theme tokens and accessible controls", async () => {
  const [form, shell, toggle, menu, menuKeys, list, page, css] = await Promise.all([
    read("src/dashboard/components/brands/BrandForm.tsx"),
    read("src/dashboard/components/catalog/CatalogFormDialog.tsx"),
    read("src/dashboard/components/catalog/CatalogSwitch.tsx"),
    read("src/dashboard/components/page/MoreMenu.tsx"),
    read("src/dashboard/hooks/useLayerKeys.ts"),
    read("src/dashboard/components/brands/BrandList.tsx"),
    read("src/dashboard/pages/BrandsPage.tsx"),
    read("src/dashboard/styles/categories-brands.css"),
  ]);
  assert.match(form, /<CatalogSwitch\s/);
  assert.match(toggle, /role="switch"/);
  assert.match(toggle, /aria-checked=\{checked\}/);
  assert.match(shell, /role="dialog"[\s\S]*aria-modal="true"/);
  assert.match(shell, /useDashboardModal\(requestClose, !covered\)/);
  assert.match(css, /\.cb-form-section \{[^}]*border: 1px solid var\(--color-border\)/);
  for (const source of [form, shell, toggle, list, page])
    assert.doesNotMatch(source, /slate-|indigo-|font-black|#[0-9a-f]{6}/i);
  assert.match(menu, /onKeyDown/);
  // Escape is read before an open dialog sees it, so it closes the menu alone.
  assert.match(menu, /useLayerKeys\(open, root, close/);
  assert.match(menuKeys, /event.key !== "Escape"[\s\S]*stopImmediatePropagation[\s\S]*onEscape/);
  assert.match(menuKeys, /window.addEventListener\("keydown", press, true\)/);
  assert.match(list, /await onBulkUpdate\(checkedIds, patch\)/);
  assert.match(
    page,
    /filteredBrands\.find\(\(brand\) => brand\.id === record\.item\) \?\? filteredBrands\[0\]/,
  );
  assert.match(page, /return saved.length === ids.length/);
});
