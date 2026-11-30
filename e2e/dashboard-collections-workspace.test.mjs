import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [list, detail, data] = await Promise.all([
  read("src/dashboard/pages/CollectionsPage.tsx"),
  read("src/dashboard/pages/CollectionDetailPage.tsx"),
  read("src/dashboard/data/collections.ts"),
]);

test("collections list uses compact wrapping layout with theme tokens and retains management actions", () => {
  assert.match(list, /flex min-w-0 flex-wrap items-center gap-x-3/);
  assert.doesNotMatch(list, /lg:grid-cols-\[64px/);
  for (const action of ["New collection", "Add products", "Move up", "Move down", "Edit collection", "Delete"]) assert.ok(list.includes(action));
  assert.match(list, /border-border bg-card/);
  assert.match(list, /loading="lazy"/);
  assert.match(list, /t\("Arabic title"\)/);
});

test("quality filters have explicit definitions and are cleared with search and status", () => {
  assert.match(list, /item\.productCount !== 0/);
  assert.match(list, /collectionHealth\(item\) === 100/);
  assert.match(list, /item\.seoTitle\.trim\(\)/);
  assert.match(list, /setQuality\("all"\)/);
  assert.match(list, /quality !== "all"/);
  assert.match(list, /encodeURIComponent\(item\.handle\)/);
});

test("membership reads page deterministically and never silently drop unavailable member rows", () => {
  assert.match(data, /const COLLECTION_PAGE_SIZE = 100/);
  assert.match(data, /start \+ COLLECTION_PAGE_SIZE - 1/);
  assert.match(data, /page\.length < COLLECTION_PAGE_SIZE/);
  assert.match(data, /\.order\("collection_id"\)\.order\("product_id"\)\.range\(start, end\)/);
  assert.match(data, /\.order\("sort_order", \{ ascending: true \}\)\.order\("product_id"\)\.range\(start, end\)/);
  assert.match(data, /productIds\.slice\(start, start \+ COLLECTION_PAGE_SIZE\)/);
  assert.match(data, /if \(!product\) throw new Error/);
});

test("product selection uses existing save transaction and keeps selection when a mutation fails", () => {
  assert.match(detail, /void saveProducts\(\[\.\.\.collection\.products, \.\.\.\.selectedAvailable\]\)/);
  assert.match(detail, /setSelectedProducts\(\(current\) => current\.filter\(\(id\) => !memberIds\.has\(id\)\)\)/);
  assert.match(detail, /matchingAvailable\.slice\(0, availableLimit\)/);
  assert.match(detail, /setAvailableLimit\(\(current\) => current \+ 40\)/);
  assert.match(detail, /stockFilter === "in-stock"/);
  assert.match(detail, /void saveProducts\(collection\.products\.filter/);
});
