import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("brand and category rows share the same responsive action surface", async () => {
  const [actions, brands, categories] = await Promise.all([
    read("src/dashboard/components/CatalogRowActions.tsx"),
    read("src/dashboard/components/brands/BrandList.tsx"),
    read("src/dashboard/components/categories/CategoryList.tsx"),
  ]);

  assert.match(actions, /bottom-\[calc\(4\.75rem\+env\(safe-area-inset-bottom\)\)\]/);
  assert.match(actions, /z-\[60\]/);
  assert.match(actions, /lg:absolute/);
  assert.match(actions, /lg:top-11/);
  assert.match(actions, /aria-haspopup="menu"/);

  assert.match(brands, /CatalogRowActions/);
  assert.match(categories, /CatalogRowActions/);
  assert.match(brands, /view === "list" && !reorderMode/);
  assert.match(brands, /aria-pressed=\{view === value\}/);
  assert.match(brands, /grid-cols-1 gap-3 @min-\[360px\]:grid-cols-2 @min-\[660px\]:grid-cols-3 @min-\[900px\]:grid-cols-4/);
  assert.match(brands, /min-h-\[140px\]/);
  assert.match(brands, /aria-label=\{t\("Add product to"/);
  assert.match(brands, /Assign Products/);
  assert.match(categories, /min-h-\[72px\]/);
  assert.match(categories, /size-11 shrink-0/);
});

test("Brands use adaptive master-detail layout while Categories retain their existing navigation", async () => {
  const [brands, categories, brandsCss] = await Promise.all([
    read("src/dashboard/pages/BrandsPage.tsx"),
    read("src/dashboard/pages/CategoriesPage.tsx"),
    read("src/dashboard/styles/brands.css"),
  ]);

  // The Brands workspace grid now lives in brands.css (sc-brand-workspace),
  // sticky list panel on wide screens, stacked below xl.
  assert.match(brands, /className="sc-brand-workspace"/);
  assert.match(brandsCss, /grid-template-columns: minmax\(0, 0\.7fr\) minmax\(0, 1fr\)/);
  assert.match(brandsCss, /position: sticky/);
  assert.doesNotMatch(brands, /lg:sticky lg:top-\[6\.5rem\]/);
  assert.match(brands, /id="brand-list"/);
  assert.match(brands, /id="brand-details"/);
  assert.match(brands, /Back to brands/);
  assert.match(brands, /visibleProducts\.map/);
  assert.match(brands, /brand-relationships-details/);
  assert.match(brands, /Assign Products/);
  assert.match(brands, /Delete Brand/);
  assert.match(brands, /requestDelete\(selected\)/);
  assert.match(brands, /aria-busy=\{deleting\}/);

  assert.match(categories, /lg:grid-cols-\[320px_minmax\(0,1fr\)\]/);
  assert.match(categories, /xl:grid-cols-\[340px_minmax\(0,1fr\)\]/);
  assert.match(categories, /lg:sticky lg:top-\[6\.5rem\]/);
  assert.match(categories, /window\.innerWidth < 1024/);
  assert.match(categories, /id="category-list"/);
  assert.match(categories, /id="category-details"/);
  assert.match(categories, /Back to categories/);
  assert.match(categories, /selected\.image/);
  assert.match(categories, /CategoryGlyph slug=\{selected\.slug\}/);
});


test("catalog editors and brand marks stay visually consistent across viewports", async () => {
  const [brandMark, brandForm, categoryForm] = await Promise.all([
    read("src/dashboard/components/brands/BrandMark.tsx"),
    read("src/dashboard/components/brands/BrandForm.tsx"),
    read("src/dashboard/components/categories/CategoryForm.tsx"),
  ]);

  assert.match(brandMark, /className="h-\[96%\] w-\[96%\] object-contain"/);
  assert.match(brandMark, /failedLogo !== logo/);
  assert.ok(brandMark.includes(".split(/\\s+/)"), "brand initials must split on whitespace");
  assert.match(brandMark, /onError=\{\(\) => setFailedLogo\(logo\)\}/);

  for (const form of [brandForm, categoryForm]) {
    assert.match(form, /sticky bottom-0 grid grid-cols-2 gap-2/);
    assert.match(form, /sm:flex sm:justify-end/);
    assert.match(form, /w-full.*sm:w-auto/);
  }

  assert.match(categoryForm, /CategoryGlyph slug=\{draft\.slug \|\| draft\.name \|\| "category"\}/);
});

test("brand editor and action menus use theme tokens and accessible controls", async () => {
  const [form, actions, list, page] = await Promise.all([
    read("src/dashboard/components/brands/BrandForm.tsx"),
    read("src/dashboard/components/CatalogRowActions.tsx"),
    read("src/dashboard/components/brands/BrandList.tsx"),
    read("src/dashboard/pages/BrandsPage.tsx"),
  ]);
  assert.match(form, /role="switch"/);
  assert.match(form, /aria-checked=\{checked\}/);
  assert.match(form, /bg-card\/95/);
  assert.match(actions, /onKeyDown/);
  assert.match(actions, /event.key === "Escape"/);
  assert.match(list, /await onBulkUpdate\?\.\(checkedIds, patch\)/);
  assert.match(page, /const selected = listBrands\.find/);
  assert.match(page, /visibleProducts = assignedProducts\.slice/);
  assert.match(page, /return saved.length === ids.length/);
});
