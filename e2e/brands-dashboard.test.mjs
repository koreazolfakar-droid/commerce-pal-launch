import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function moduleFunctions(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);
}

const {
  buildBrandProductIndex,
  csvCell,
  filterAndSortBrands,
  moveBrand,
  parseBrandCsv,
  prepareBrandImport,
  summarizeBrandInventoryCosts,
} = await moduleFunctions("../src/dashboard/lib/brandWorkspace.ts");

const brand = (overrides = {}) => ({
  id: "brand-1",
  name: "Apple",
  slug: "apple",
  description: "Phones and computers",
  active: true,
  featured: false,
  order: 1,
  ...overrides,
});

test("CSV parser preserves quoted commas, quotes, CRLF and Arabic text", () => {
  assert.deepEqual(parseBrandCsv('Name,Slug,Description\r\n"Apple, Inc.",apple,"He said ""hello"""\r\n"سامسونج",samsung,"هواتف"'), [
    ["Name", "Slug", "Description"],
    ["Apple, Inc.", "apple", 'He said "hello"'],
    ["سامسونج", "samsung", "هواتف"],
  ]);
});

test("CSV parser rejects malformed quoting and oversized input", () => {
  assert.throws(() => parseBrandCsv('Name,Slug\n"Apple,apple'), /Unclosed quoted/);
  assert.throws(() => parseBrandCsv("x".repeat(250_001)), /too large/);
});

test("brand import rejects duplicate existing and within-file names or slugs", () => {
  assert.throws(
    () => prepareBrandImport("Name,Slug\nApple,apple", [brand()]),
    /duplicate brand name or slug/i,
  );
  assert.throws(
    () => prepareBrandImport("Name,Slug\nApple,apple\nSamsung,apple", []),
    /duplicate brand name or slug/i,
  );
});

test("brand import creates hidden brands and enforces field limits", () => {
  const [created] = prepareBrandImport("Name,Slug,Description\nSamsung,samsung,Phones", [brand()]);
  assert.equal(created.active, false);
  assert.equal(created.featured, false);
  assert.equal(created.order, 2);
  const tooLong = "x".repeat(5001);
  assert.throws(
    () => prepareBrandImport("Name,Slug,Description\nSamsung,samsung," + tooLong, []),
    /metadata is too long/i,
  );
});

test("CSV export neutralizes spreadsheet formulas", () => {
  assert.equal(csvCell("=1+1"), '"\'=1+1"');
  assert.equal(csvCell("سامسونج"), '"سامسونج"');
});

test("brand product index and filters search product names, SKUs and categories", () => {
  const brands = [brand(), brand({ id: "brand-2", name: "Samsung", slug: "samsung", order: 2, active: false, featured: true })];
  const index = buildBrandProductIndex([
    { brandId: "brand-1", name: "iPhone 17", sku: "IP17", category: "Phones" },
    { brandId: "brand-2", name: "Galaxy S", sku: "GS", category: "Phones" },
    { brandId: null, name: "Other", sku: "", category: "" },
  ]);
  assert.equal(index.get("brand-1").count, 1);
  assert.deepEqual(
    filterAndSortBrands(brands, index, "IP17", "all", "all", "order").map((item) => item.id),
    ["brand-1"],
  );
  assert.deepEqual(
    filterAndSortBrands(brands, index, "", "inactive", "featured", "name").map((item) => item.id),
    ["brand-2"],
  );
});

test("reordering moves one brand without mutating the original list", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const next = moveBrand(items, "c", "a");
  assert.deepEqual(next.map((item) => item.id), ["c", "a", "b"]);
  assert.deepEqual(items.map((item) => item.id), ["a", "b", "c"]);
  assert.equal(moveBrand(items, "missing", "a"), items);
});

test("inventory cost summary excludes invalid and uncosted stock from valuation", () => {
  assert.deepEqual(
    summarizeBrandInventoryCosts([
      { stock_quantity: 3, average_cost: 10 },
      { stock_quantity: 2, average_cost: 0 },
      { stock_quantity: -1, average_cost: 5 },
      { stock_quantity: 1, average_cost: Number.NaN },
    ]),
    { stocked: 3, costed: 1, value: 30 },
  );
});

test("brand logo editor uses the full logo canvas and storefront marks are easier to read", async () => {
  const [editor, dashboardMark, homepage, directory] = await Promise.all([
    readFile(new URL("../src/dashboard/components/SmartImageEditor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/dashboard/components/brands/BrandMark.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/components/TopBrands.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/routes/brands.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(editor, /logo: \[1200, 1200\]/);
  assert.match(editor, /const initialPadding = preset === "square"/);
  assert.doesNotMatch(editor, /preset === "logo" \? 10/);
  assert.match(dashboardMark, /max-h-\[68%\] max-w-\[96%\]/);
  assert.match(dashboardMark, /max-h-\[86%\] max-w-\[86%\]/);
  assert.match(homepage, /const BRAND_LOGO_SIZE = 34/);
  assert.match(homepage, /group flex h-16 shrink-0/);
  assert.match(directory, /size=\{56\}/);
});
