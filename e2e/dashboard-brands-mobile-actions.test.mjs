import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("category and brand rows open the dashboard's shared, keyboard-ready menu", async () => {
  const [menu, menuKeys, row, brands, categories, products, css] = await Promise.all([
    read("src/dashboard/components/page/MoreMenu.tsx"),
    read("src/dashboard/hooks/useLayerKeys.ts"),
    read("src/dashboard/components/catalog/CatalogRow.tsx"),
    read("src/dashboard/components/brands/BrandList.tsx"),
    read("src/dashboard/components/categories/CategoryList.tsx"),
    read("src/dashboard/components/catalog/CatalogProducts.tsx"),
    read("src/dashboard/styles/pages.css"),
  ]);

  assert.match(menu, /role="menu"/);
  assert.match(menu, /role="menuitem"/);
  assert.match(menu, /aria-haspopup="menu"/);
  assert.match(menu, /useLayerKeys\(open, root, close/);
  assert.match(menuKeys, /event.key !== "Escape"[\s\S]*onEscape/);
  assert.match(menu, /event.key === "ArrowDown"/);
  // Never wider than the phone, and its entries stay big enough for a finger.
  assert.match(css, /max-width: min\(20rem, calc\(100vw - 2rem\)\)/);
  assert.match(css, /:is\(\.sc-btn\.sc-btn\.sc-btn, \.sc-more-item\) \{\s*min-height: 44px/);

  assert.match(row, /<MoreMenu/);
  assert.match(products, /<MoreMenu/);
  assert.match(brands, /<CatalogRow\s/);
  assert.match(categories, /<CatalogRow\s/);
});

test("only an admin can delete a category or a brand", async () => {
  const [row, brands, categories] = await Promise.all([
    read("src/dashboard/components/catalog/CatalogRow.tsx"),
    read("src/dashboard/pages/BrandsPage.tsx"),
    read("src/dashboard/pages/CategoriesPage.tsx"),
  ]);
  assert.match(row, /disabled: !canDelete/);
  assert.match(row, /Only an admin can delete this\./);
  for (const page of [brands, categories]) {
    assert.match(page, /const canDelete = role === "admin"/);
    assert.match(page, /!canDelete\) return/);
  }
});
