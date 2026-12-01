import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function loadHelper(path) {
  const source = await readFile(new URL(`../src/dashboard/${path}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
}
const { paginationItems } = await loadHelper("components/inventory/inventoryPagination");
const { filterCollections, moveCollection, slugify } = await loadHelper("lib/collectionWorkspace");
const { money, formatDate } = await loadHelper("lib/orderWorkspace");

test("inventory pagination preserves all small pages and both large-list ellipses", () => {
  assert.deepEqual(paginationItems(1, 0), []);
  assert.deepEqual(paginationItems(1, 1), [1]);
  assert.deepEqual(paginationItems(4, 7), [1,2,3,4,5,6,7]);
  assert.deepEqual(paginationItems(1, 12), [1,2,3,4,5,"ellipsis-end",12]);
  assert.deepEqual(paginationItems(6, 12), [1,"ellipsis-start",5,6,7,"ellipsis-end",12]);
  assert.deepEqual(paginationItems(12, 12), [1,"ellipsis-start",8,9,10,11,12]);
});
test("inventory pagination retains first, current and last pages without duplicates", () => {
  for (let total = 1; total <= 100; total++) {
    for (let current = 1; current <= total; current++) {
      const items = paginationItems(current, total);
      const pages = items.filter(item => typeof item === "number");
      assert.equal(pages[0], 1);
      assert.equal(pages.at(-1), total);
      assert.ok(pages.includes(current));
      assert.equal(new Set(items).size, items.length);
      assert.deepEqual(pages, [...pages].sort((a,b) => a-b));
    }
  }
});
const rows = [
  { id:"b", title:"Beta", titleAr:"بيتا", handle:"beta", sortOrder:2, isActive:false, isFeatured:true },
  { id:"a", title:"Alpha", titleAr:"ألفا", handle:"summer", sortOrder:0, isActive:true, isFeatured:false },
  { id:"c", title:"Gamma", titleAr:"غاما", handle:"gamma", sortOrder:2, isActive:true, isFeatured:true },
];
test("collection search and status filters preserve source order and bilingual matching", () => {
  const ids = (search,filter) => filterCollections(rows,search,filter).map(row=>row.id);
  assert.deepEqual(ids("", "all"), ["b","a","c"]);
  assert.deepEqual(ids("  SUMMER ", "all"), ["a"]);
  assert.deepEqual(ids("بيتا", "featured"), ["b"]);
  assert.deepEqual(ids("", "active"), ["a","c"]);
  assert.deepEqual(ids("", "draft"), ["b"]);
  assert.deepEqual(ids("", "featured"), ["b","c"]);
  assert.deepEqual(ids("beta", "active"), []);
});
test("collection reorder is deterministic, bounded and never mutates rollback snapshot", () => {
  const snapshot = JSON.stringify(rows);
  const moved = moveCollection(rows,"b",-1);
  assert.deepEqual(moved.map(row=>[row.id,row.sortOrder]), [["b",0],["a",1],["c",2]]);
  assert.deepEqual(moveCollection(rows,"b",1).map(row=>row.id), ["a","c","b"]);
  assert.equal(moveCollection(rows,"a",-1), null);
  assert.equal(moveCollection(rows,"c",1), null);
  assert.equal(moveCollection(rows,"unknown",1), null);
  assert.equal(moveCollection([],"unknown",1), null);
  assert.equal(JSON.stringify(rows), snapshot);
});
test("collection handle normalization preserves existing ASCII and empty-handle rules", () => {
  assert.equal(slugify("  Summer Offers!  "), "summer-offers");
  assert.equal(slugify("A__B"), "a-b");
  assert.equal(slugify("عروض"), "");
  assert.equal(slugify(""), "");
});
test("order currency and date presentation remain locale-compatible", () => {
  assert.equal(money({total:12.5,currency:"USD"}), "$12.50");
  assert.equal(money({total:12.5,currency:""}), "$12.50");
  assert.equal(money({total:12.5,currency:"EUR"}), "€12.50");
  const timestamp = "2026-12-01T12:34:56Z";
  assert.equal(formatDate(timestamp), new Date(timestamp).toLocaleString([], {
    month:"short",day:"numeric",year:"numeric",hour:"2-digit",minute:"2-digit",
  }));
});
