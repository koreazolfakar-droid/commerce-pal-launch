import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/dashboard/lib/brandWorkspace.ts", import.meta.url), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const { parseBrandCsv, prepareBrandImport, csvCell, moveBrand, getBrandHealth } = await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));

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
