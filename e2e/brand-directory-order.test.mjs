import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false },
  resolve: { alias: { "@": new URL("../src", import.meta.url).pathname } },
});
test.after(() => server.close());
const { brandCountLabel, brandsForDirectory } = await server.ssrLoadModule(
  "/src/lib/brandDirectory.ts",
);

const brand = (label, count, patch = {}) => ({
  slug: label.toLowerCase(),
  label,
  count,
  ...patch,
});
const labels = (brands) => brands.map((item) => item.label);

test("the brands page lists the best stocked brands first", () => {
  assert.deepEqual(
    labels(brandsForDirectory([brand("WiWU", 1), brand("Samsung", 16), brand("Anker", 21)])),
    ["Anker", "Samsung", "WiWU"],
  );
});

test("brands with the same number of products keep their dashboard order", () => {
  assert.deepEqual(
    labels(brandsForDirectory([brand("Vention", 1), brand("DELL", 1), brand("Apple", 13)])),
    ["Apple", "Vention", "DELL"],
  );
});

test("a brand without products is hidden", () => {
  assert.deepEqual(labels(brandsForDirectory([brand("OPPO", 0), brand("Sony", 2)])), ["Sony"]);
});

test("a brand without products stays when the dashboard links it to a campaign page", () => {
  assert.deepEqual(
    labels(brandsForDirectory([brand("OPPO", 0, { href: "/collections/oppo" }), brand("Sony", 2)])),
    ["Sony", "OPPO"],
  );
});

test("ordering the page leaves the shared brand list untouched", () => {
  const brands = [brand("WiWU", 1), brand("Anker", 21)];
  brandsForDirectory(brands);
  assert.deepEqual(labels(brands), ["WiWU", "Anker"]);
});

test("the product count reads naturally in English", () => {
  assert.equal(brandCountLabel(1, "en"), "1 product");
  assert.equal(brandCountLabel(21, "en"), "21 products");
});

test("the product count follows Arabic plural rules", () => {
  assert.equal(brandCountLabel(1, "ar"), "منتج واحد");
  assert.equal(brandCountLabel(2, "ar"), "منتجان");
  assert.equal(brandCountLabel(6, "ar"), "6 منتجات");
  assert.equal(brandCountLabel(21, "ar"), "21 منتجاً");
  assert.equal(brandCountLabel(100, "ar"), "100 منتج");
});
