import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

import { products } from "./catalog-fixture.mjs";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "@": new URL("../src", import.meta.url).pathname } },
  esbuild: { jsx: "automatic" },
});
test.after(() => server.close());

const { nextQuickBrand, quickBrandOptions } = await server.ssrLoadModule("/src/lib/quickBrands.ts");
const { buildCatalogIndex } = await server.ssrLoadModule("/src/lib/taxonomy.ts");
const { CatalogQuickBar } = await server.ssrLoadModule("/src/components/CatalogQuickBar.tsx");
const { CatalogView } = await server.ssrLoadModule("/src/components/CatalogView.tsx");

const phones = products.filter(({ node }) => node.productType === "Smartphone");
const index = buildCatalogIndex(phones);
const cmsBrand = (patch) => ({ is_visible: true, sort_order: 0, ...patch });
const summary = (brands) => brands.map(({ slug, count }) => [slug, count]);

test("brands are counted from the products of the section, best stocked first", () => {
  assert.deepEqual(summary(quickBrandOptions(phones, index, [])), [
    ["apple", 2],
    ["samsung", 2],
    ["poco", 1],
    ["xiaomi", 1],
  ]);
});

test("the dashboard logo and its adjustments are used", () => {
  const [apple] = quickBrandOptions(phones, index, [
    cmsBrand({
      slug: "apple",
      name: "Apple",
      logo_url: "https://cdn.example/apple.webp",
      logo_scale: 1.2,
    }),
  ]);
  assert.equal(apple.image, "https://cdn.example/apple.webp");
  assert.equal(apple.logoScale, 1.2);
});

test("a dashboard brand with nothing in the section is not offered", () => {
  const brands = quickBrandOptions(phones, index, [cmsBrand({ slug: "sony", name: "Sony" })]);
  assert.equal(
    brands.some(({ slug }) => slug === "sony"),
    false,
  );
});

test("a tap shows one brand, a tap on another switches, a second tap clears", () => {
  assert.deepEqual(nextQuickBrand(undefined, "apple"), ["apple"]);
  assert.deepEqual(nextQuickBrand(["apple"], "samsung"), ["samsung"]);
  assert.equal(nextQuickBrand(["apple"], "apple"), undefined);
});

test("a tap on one of several brands picked in the filter panel removes only that one", () => {
  assert.deepEqual(nextQuickBrand(["apple", "samsung"], "apple"), ["samsung"]);
});

const render = (patch = {}) =>
  renderToStaticMarkup(
    h(CatalogQuickBar, {
      brands: quickBrandOptions(phones, index, []),
      total: phones.length,
      selected: undefined,
      sort: undefined,
      viewMode: "grid",
      filterTrigger: h("button", { type: "button" }, "filter"),
      onBrandChange() {},
      onSortChange() {},
      onViewModeChange() {},
      ...patch,
    }),
  );
const pressed = (html) =>
  [...html.matchAll(/<button[^>]*aria-pressed="true"[^>]*>/g)].map(
    ([tag]) => /aria-label="([^"]*)"/.exec(tag)?.[1],
  );

test("the bar offers All and every brand with its count", () => {
  const html = render();
  for (const name of ["All, 6 products", "Apple, 2 products", "POCO, 1 product"])
    assert.ok(html.includes(`aria-label="${name}"`), name);
  assert.deepEqual(pressed(html), ["All, 6 products"]);
});

test("the chosen brand is the pressed one", () => {
  assert.deepEqual(pressed(render({ selected: ["samsung"] })), ["Samsung, 2 products"]);
});

test("a section with one brand shows its product count instead of a lone All", () => {
  const html = render({ brands: quickBrandOptions(phones, index, []).slice(0, 1), total: 2 });
  assert.deepEqual(pressed(html), []);
  assert.ok(!html.includes('aria-label="All'));
  assert.ok(html.includes("2 products"));
});

test("the sort button names the current order", () => {
  assert.ok(render().includes('aria-label="Sort: Featured"'));
  assert.ok(render({ sort: "price-asc" }).includes('aria-label="Sort: Price: low to high"'));
});

const renderView = (filters, patch = {}) =>
  renderToStaticMarkup(
    h(CatalogView, {
      title: "Phones",
      products: [],
      total: phones.length,
      filters,
      facets: { brands: index.brands },
      priceMin: 0,
      priceMax: 1000,
      currency: "USD",
      onChange() {},
      onReset() {},
      quickBrands: quickBrandOptions(phones, index, []),
      ...patch,
    }),
  );
const activeFilters = (html) => /<div data-testid="active-filters" class="([^"]*)"/.exec(html)?.[1];

test("a chosen brand is not repeated under the bar on phones", () => {
  assert.match(activeFilters(renderView({ brand: ["apple"] })), /(^| )hidden( |$)/);
  assert.doesNotMatch(
    activeFilters(renderView({ brand: ["apple"], min: 500 })),
    /(^| )hidden( |$)/,
  );
});

test("a brand in the link that the section does not have stays removable", () => {
  assert.doesNotMatch(activeFilters(renderView({ brand: ["sony"] })), /(^| )hidden( |$)/);
});

test("pages without section brands keep the category chips and the toolbar", () => {
  const html = renderView({}, { quickBrands: undefined });
  assert.ok(!html.includes("catalog-quick-bar"));
  assert.match(html, /aria-pressed="true"[^>]*>All</);
});

test("an empty section shows no controls", () => {
  const html = renderView({}, { quickBrands: [], total: 0 });
  assert.ok(!html.includes("catalog-quick-bar"));
  assert.doesNotMatch(html, /aria-pressed="true"[^>]*>All</);
});
