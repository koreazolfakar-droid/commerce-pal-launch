import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { createServer } from "vite";

import { products } from "./catalog-fixture.mjs";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "@": new URL("../src", import.meta.url).pathname } },
  esbuild: { jsx: "automatic" },
});
test.after(() => server.close());

const { otherBrands, relatedProductIds } = await server.ssrLoadModule("/src/lib/brandDiscovery.ts");
const { discountBadge } = await server.ssrLoadModule("/src/lib/productPricing.ts");
const { CatalogView } = await server.ssrLoadModule("/src/components/CatalogView.tsx");
const { CompactProductCard } = await server.ssrLoadModule("/src/components/CompactProductCard.tsx");
const { BrandDiscovery } = await server.ssrLoadModule("/src/components/BrandDiscovery.tsx");
const { useDisplayCollections } = await server.ssrLoadModule("/src/hooks/useDisplayCollections.ts");

const router = createRouter({
  routeTree: createRootRoute(),
  history: createMemoryHistory(),
});
const render = (node, client = new QueryClient()) => {
  try {
    return renderToStaticMarkup(
      h(QueryClientProvider, { client }, h(RouterContextProvider, { router }, node)),
    );
  } finally {
    // Cached queries keep a timer that would hold the test process open.
    client.clear();
  }
};

const member = (id, brandSlug, ...categorySlugs) => ({ node: { id }, brandSlug, categorySlugs });
const members = [
  member("hp-1", "hp", "laptops"),
  member("lenovo-1", "lenovo", "laptops"),
  member("samsung-1", "samsung", "smartphones"),
  member("dell-1", "dell", "laptops"),
  member("plain-1", undefined, "laptops"),
];

test("more products come from the same category and from other brands", () => {
  assert.deepEqual(relatedProductIds(members, "hp", "laptops"), ["lenovo-1", "dell-1", "plain-1"]);
  assert.deepEqual(relatedProductIds(members, "samsung", "smartphones"), []);
  assert.deepEqual(relatedProductIds(null, "hp", "laptops"), []);
});

test("other brands start with those that sell the same category", () => {
  const brands = [
    { slug: "samsung", label: "Samsung", count: 16 },
    { slug: "lenovo", label: "Lenovo", count: 8 },
    { slug: "hp", label: "HP", count: 1 },
    { slug: "dell", label: "Dell", count: 1 },
  ];
  const slugs = (cms = []) =>
    otherBrands({ brands, members }, cms, "hp", "laptops").map(({ slug }) => slug);
  assert.deepEqual(slugs(), ["lenovo", "dell", "samsung"]);
  // A brand whose products have no category still gets the best stocked ones.
  assert.deepEqual(
    otherBrands({ brands, members }, [], "hp", undefined).map(({ slug }) => slug),
    ["samsung", "lenovo", "dell"],
  );
  // Brands hidden in the dashboard, and brands without products, are not offered.
  assert.deepEqual(
    slugs([
      { slug: "dell", name: "Dell", is_visible: false, sort_order: 0 },
      { slug: "sony", name: "Sony", is_visible: true, sort_order: 0 },
    ]),
    ["lenovo", "samsung"],
  );
});

test("a discount under five percent gets no badge", () => {
  assert.deepEqual([null, 1, 4, 5, 20].map(discountBadge), [null, null, null, 5, 20]);
});

const priced = (price, compareAt) => {
  const product = structuredClone(products[0]);
  for (const { node } of product.node.variants.edges) {
    node.price = { amount: String(price), currencyCode: "USD" };
    node.compareAtPrice = { amount: String(compareAt), currencyCode: "USD" };
  }
  return product;
};

test("a small saving keeps the old price on the card, without the badge", () => {
  for (const look of [{ borderless: true }, { market: true }, {}]) {
    const small = render(h(CompactProductCard, { product: priced(1899, 1910), ...look }));
    assert.doesNotMatch(small, /-1%/);
    assert.match(small, /\$1,910\.00/);
    assert.match(render(h(CompactProductCard, { product: priced(900, 1000), ...look })), /-10%/);
  }
});

const view = (patch) =>
  render(
    h(CatalogView, {
      title: "HP products",
      products: [products[0]],
      total: 1,
      filters: {},
      facets: {},
      priceMin: 0,
      priceMax: 1000,
      currency: "USD",
      onChange() {},
      onReset() {},
      quickRow: { kind: "category", options: [] },
      ...patch,
    }),
  );

test("a page with a single product shows it wide, with a named add button", () => {
  const html = view();
  assert.match(html, /data-testid="single-product-card"/);
  assert.match(html, /<button[^>]*>(?:<svg.*?<\/svg>)?Add to cart<\/button>/);
  assert.doesNotMatch(
    view({ products: products.slice(0, 2), total: 2 }),
    /data-testid="single-product-card"/,
  );
  // One match left after filtering is a result list, not a one-product page.
  assert.doesNotMatch(view({ total: 8, filters: { min: 5 } }), /single-product-card/);
});

test("each option keeps its own direction, so 1 TB reads right in Arabic", () => {
  const product = structuredClone(products[0]);
  for (const { node } of product.node.variants.edges)
    node.selectedOptions = [
      { name: "Color", value: "Silver" },
      { name: "Storage", value: "1TB" },
    ];
  assert.match(view({ products: [product] }), /<bdi>Silver<\/bdi> • <bdi>1 ?TB<\/bdi>/);
});

test("a sold out single product cannot be added", () => {
  const product = structuredClone(products[0]);
  product.node.availableForSale = false;
  for (const { node } of product.node.variants.edges) node.availableForSale = false;
  assert.match(view({ products: [product] }), /<button[^>]*disabled=""[^>]*>Sold out<\/button>/);
});

test("a single product with nothing to buy does not claim to be in stock", () => {
  const product = structuredClone(products[0]);
  product.node.availableForSale = true;
  product.node.variants.edges = [];
  const html = view({ products: [product] });
  assert.doesNotMatch(html, /In stock/);
  assert.match(html, /<button[^>]*disabled=""[^>]*>Sold out<\/button>/);
});

test("collections wait for the browser, so the first paint matches the server", () => {
  const client = new QueryClient();
  client.setQueryData(
    ["supabase", "collections"],
    [{ id: "1", handle: "gifts", title: "Gifts", description: "" }],
  );
  const Probe = () => h("p", null, JSON.stringify(useDisplayCollections()));
  assert.equal(render(h(Probe), client), "<p>[]</p>");
});

test("the next steps of a brand page also wait for the browser", () => {
  const client = new QueryClient();
  client.setQueryData(["supabase", "navigation-facets"], {
    categories: [],
    brands: [{ slug: "lenovo", label: "Lenovo", count: 8 }],
    members,
  });
  const category = { slug: "laptops", label: "Laptops", count: 1 };
  assert.equal(
    render(h(BrandDiscovery, { brandSlug: "hp", category, showRelated: true }), client),
    "",
  );
});

test("every brand page leads to other brands, whatever its size", async () => {
  const page = await readFile(new URL("../src/routes/brand.$slug.tsx", import.meta.url), "utf8");
  // Only the "More in" rail depends on the size of the brand.
  assert.match(page, /<BrandDiscovery[^>]*showRelated=\{small\}/);
  assert.doesNotMatch(page, /small &&[^}]*<BrandDiscovery/);
});

test("a brand page has one category row: its own, not the store rail", async () => {
  const layout = await readFile(
    new URL("../src/components/StoreLayout.tsx", import.meta.url),
    "utf8",
  );
  const browse = layout.match(/const onBrowsePage =[^;]+;/)?.[0] ?? "";
  assert.match(browse, /\/category\//);
  assert.doesNotMatch(browse, /"\/brand\/"/);
});
