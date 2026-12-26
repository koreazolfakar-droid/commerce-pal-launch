import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "@": new URL("../src", import.meta.url).pathname } },
});
test.after(() => server.close());

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const load = () => server.ssrLoadModule("/src/lib/productCardOptions.ts");
const variant = (patch = {}) => ({
  id: "v1",
  title: "Black",
  price: { amount: "9", currencyCode: "USD" },
  availableForSale: true,
  trackInventory: true,
  allowBackorder: false,
  stockQuantity: 3,
  selectedOptions: [],
  ...patch,
});

test("card colours read in the shopper's language and keep the stored value", async () => {
  const { productCardOptions, productCardSummary } = await load();
  const options = [
    { name: "Storage", value: "256" },
    { name: "Color", value: "Black" },
  ];
  const ar = productCardOptions(options, "ar");
  assert.equal(productCardSummary(ar), "256GB • أسود");
  assert.equal(ar[1].value, "Black", "the stored value never changes");
  assert.equal(ar[1].swatch, "#111214");
  assert.equal(ar[0].swatch, null);
  assert.equal(productCardSummary(productCardOptions(options, "en")), "256GB • Black");
  // Marketing names fall back to the plain colour inside them, then to the stored text.
  assert.equal(
    productCardOptions([{ name: "Color", value: "Cosmic Orange" }], "ar")[0].text,
    "برتقالي",
  );
  assert.equal(
    productCardOptions([{ name: "Color", value: "Titanium Silver" }], "ar")[0].text,
    "فضي",
  );
  assert.equal(
    productCardOptions([{ name: "Color", value: "Black Titanium" }], "ar")[0].text,
    "تيتانيوم أسود",
  );
  assert.equal(productCardOptions([{ name: "Color", value: "Glacier" }], "ar")[0].text, "Glacier");
  // A colour typed in Arabic reads as its preset: spelled right in Arabic, English on the English store.
  assert.equal(productCardOptions([{ name: "color", value: "اسود" }], "ar")[0].text, "أسود");
  assert.equal(productCardOptions([{ name: "color", value: "اسود" }], "en")[0].text, "Black");
  assert.equal(productCardOptions([{ name: "color", value: "سماوي فاتح" }], "en")[0].text, "سماوي فاتح");
  assert.equal(
    productCardOptions([{ name: "Color", value: "Cosmic Orange" }], "en")[0].text,
    "Cosmic Orange",
  );
  // Placeholder variants print nothing.
  assert.deepEqual(productCardOptions([{ name: "Title", value: "Default" }], "en"), []);
  assert.deepEqual(productCardOptions([{ name: "Title", value: "Default Title" }], "ar"), []);
});

test("low stock follows the product page rule and only real stock counts", async () => {
  const { productLowStockCount } = await load();
  assert.equal(productLowStockCount(variant()), 3);
  assert.equal(productLowStockCount(variant({ stockQuantity: 1 })), 1);
  assert.equal(productLowStockCount(variant({ stockQuantity: 5 })), 5);
  assert.equal(productLowStockCount(variant({ stockQuantity: 6 })), null);
  assert.equal(productLowStockCount(variant({ stockQuantity: 0, availableForSale: false })), null);
  assert.equal(productLowStockCount(variant({ trackInventory: false })), null);
  assert.equal(productLowStockCount(variant({ allowBackorder: true })), null);
  assert.equal(productLowStockCount(variant({ stockQuantity: undefined })), null);
  assert.equal(productLowStockCount(undefined), null);
});

test("new means created by staff within the last 30 days", async () => {
  const { isNewProduct } = await load();
  const now = Date.parse("2026-12-25T12:00:00Z");
  assert.equal(isNewProduct("2026-12-20T10:00:00Z", now), true);
  assert.equal(isNewProduct("2026-11-26T12:00:01Z", now), true);
  assert.equal(isNewProduct("2026-11-25T12:00:00Z", now), false);
  assert.equal(isNewProduct("2027-01-01T00:00:00Z", now), false);
  assert.equal(isNewProduct(undefined, now), false);
  assert.equal(isNewProduct("not a date", now), false);
});

test("home cards cut names at their own end and show real labels only", async () => {
  const [card, css, showcase] = await Promise.all([
    read("src/components/CompactProductCard.tsx"),
    read("src/storefront-refresh.css"),
    read("src/components/BrandShowcaseSections.tsx"),
  ]);
  const market = card.slice(card.indexOf("if (market) {"));
  assert.match(market, /<h3\s+dir="auto"\s+className="product-card-title line-clamp-2/);
  assert.doesNotMatch(market, /<bdi>\{displayTitle\}<\/bdi>/);
  // Right-aligning an English name on the Arabic page hides Chrome's "…" past the
  // card edge, so names keep the alignment of their own language.
  assert.doesNotMatch(css, /\.product-card-title\[dir="auto"\]/);
  // Corner label: a saving first, then "new"; nothing on a sold out card.
  assert.match(market, /!inStock\s*\? null\s*: discount !== null/);
  assert.match(market, /isNewProduct\(node\.createdAt\)/);
  assert.match(market, /productLowStockCount\(variant\)/);
  assert.match(market, /data-card-swatch/);
  // A shorter photo stage keeps each home section closer to half a phone screen.
  assert.match(market, /aspect-\[5\/4\] !bg-\(--home-card-stage\)/);
  // The section link says what it does.
  assert.match(showcase, /"عرض الكل" : "View all"/);
});
