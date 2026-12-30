import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/dashboard/lib/brandWorkspace.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { parseBrandCsv, prepareBrandImport, csvCell, moveBrand, getBrandHealth, summarizeBrandInventoryCosts, buildBrandProductIndex, filterAndSortBrands } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

const apple = { id: "a", name: "Apple", slug: "apple", active: true, featured: true, order: 2, description: "Phones" };

test("CSV handles BOM, commas, line breaks and escaped quotes", () => {
  assert.deepEqual(parseBrandCsv('\uFEFFName,Slug,Description\r\n"A, Inc",a,"line 1\nline ""2"""\r\n'), [["Name", "Slug", "Description"], ["A, Inc", "a", 'line 1\nline "2"']]);
  assert.throws(() => parseBrandCsv('name,slug\n"broken'), /Unclosed/);
  assert.throws(() => parseBrandCsv('name,slug\n"x"z,x'), /Invalid/);
});
test("CSV exports neutralize spreadsheet formulas and quote text", () => {
  for (const value of ["=SUM(1)", "  +1", "@cmd", "-1", "\tfoo"]) assert.equal(csvCell(value)[1], "'");
  assert.equal(csvCell('A "quote"'), '"A ""quote"""');
});
test("import creates hidden brands and rejects existing or repeated names and slugs", () => {
  const result = prepareBrandImport("Name,Slug,Description,Active\nAnker,anker,Chargers,true", [apple]);
  assert.equal(result[0].active, false);
  assert.equal(result[0].featured, false);
  assert.equal(result[0].order, 3);
  assert.equal(result[0].id, "");
  assert.throws(() => prepareBrandImport("Name,Slug\nAPPLE,other", [apple]), /duplicate/);
  assert.throws(() => prepareBrandImport("Name,Slug\nA,apple", [apple]), /duplicate/);
  assert.throws(() => prepareBrandImport("Name,Slug\nA,a\nB,a", []), /duplicate/);
  assert.throws(() => prepareBrandImport("Name,Slug\nA,bad slug", []), /invalid/);
});
test("drag reorder preserves every record and rejects unknown IDs", () => {
  const a = [{id:"a"}, {id:"b"}, {id:"c"}];
  assert.deepEqual(moveBrand(a,"a","c").map(x=>x.id), ["b","c","a"]);
  assert.deepEqual(moveBrand(a,"c","a").map(x=>x.id), ["c","a","b"]);
  assert.equal(moveBrand(a,"x","a"), a);
  assert.deepEqual(a.map(x=>x.id), ["a","b","c"]);
});
test("brand health never invents SEO or assigned product data", () => {
  assert.equal(getBrandHealth(apple,0).filter(x=>x.complete).length, 1);
  assert.equal(getBrandHealth({...apple, logo:"url", coverImage:"url", seoTitle:"Title", seoDescription:"Desc"},2).every(x=>x.complete), true);
});

test("stock value uses positive known average costs and reports incomplete coverage", () => {
  assert.deepEqual(summarizeBrandInventoryCosts([
    { stock_quantity: 3, average_cost: 120 },
    { stock_quantity: 2, average_cost: 0 },
    { stock_quantity: 4, average_cost: 25 },
    { stock_quantity: 0, average_cost: 500 },
    { stock_quantity: -1, average_cost: 200 },
  ]), { stocked: 3, costed: 2, value: 460 });
  assert.deepEqual(summarizeBrandInventoryCosts([]), { stocked: 0, costed: 0, value: 0 });
});
test("relationship tools preserve existing collection memberships and use confirmed purchasing history", async () => {
  const data = await readFile(new URL("../src/dashboard/data/brandRelationships.ts", import.meta.url), "utf8");
  const page = await readFile(new URL("../src/dashboard/pages/BrandsPage.tsx", import.meta.url), "utf8");
  assert.match(data, /eq\("brand_id", brandId\)/);
  assert.match(data, /isActive: false, isFeatured: false/);
  assert.match(data, /saveDashboardCollectionProducts\(collection.id, ids\)/);
  assert.match(data, /assigned: false as const/);
  assert.match(data, /store_purchase_order_items/);
  assert.match(data, /store_suppliers/);
  assert.match(page, /<BrandRelationshipPanel\s+key=\{selected.id\}/);
  assert.match(page, /Brand quick actions/);
});

test("brand product indexing supports case-insensitive product search and counts assigned products", () => {
  const products = [
    { brandId: "a", name: "iPhone", sku: "ABC", category: "Phones" },
    { brandId: "a", name: "iPad", sku: "DEF", category: "Tablets" },
    { brandId: "b", name: "Galaxy", sku: "XYZ", category: "Phones" },
    { brandId: null, name: "Unknown", sku: "", category: "" },
  ];
  const index = buildBrandProductIndex(products);
  assert.equal(index.size, 2);
  assert.deepEqual(index.get("a"), { count: 2, terms: ["iphone abc phones", "ipad def tablets"] });
  const samsung = { ...apple, id: "b", name: "Samsung", slug: "samsung", description: "", active: false, featured: false, order: 1 };
  const brands = [apple, samsung];
  const filter = (query, status = "all", homepage = "all", sort = "order") =>
    filterAndSortBrands(brands, index, query, status, homepage, sort).map((brand) => brand.id);
  assert.deepEqual(filter("  dEf "), ["a"]);
  assert.deepEqual(filter("GALAXY"), ["b"]);
  assert.deepEqual(filter("samsung"), ["b"]);
  assert.deepEqual(filter("phones", "active", "featured"), ["a"]);
  assert.deepEqual(filter("", "inactive", "not-featured"), ["b"]);
  assert.deepEqual(filter("missing"), []);
  assert.deepEqual(filter(""), ["b", "a"]);
  assert.deepEqual(filter("", "all", "all", "products"), ["a", "b"]);
  assert.deepEqual(filter("", "all", "all", "name"), ["a", "b"]);
  assert.deepEqual(brands.map((brand) => brand.id), ["a", "b"]);
  const dated = [{ ...apple, createdAt: "2026-01-01" }, { ...samsung, updatedAt: "2026-02-01" }];
  assert.deepEqual(filterAndSortBrands(dated, index, "", "all", "all", "updated").map((brand) => brand.id), ["b", "a"]);
  assert.deepEqual(filterAndSortBrands([], index, "", "all", "all", "order"), []);
});
