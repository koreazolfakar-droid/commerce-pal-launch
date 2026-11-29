import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { readFile } from "node:fs/promises";
const source = await readFile(new URL("../src/lib/homeDeals.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { readDealsConfig, dealsVisible } = await import("data:text/javascript," + encodeURIComponent(compiled));
test("existing storefront defaults to automatic compact deals", () => {
  const c = readDealsConfig(undefined);
  assert.equal(c.manual, false);
  assert.equal(c.layout, "grid");
  assert.equal(dealsVisible(c, "2026-11-29"), true);
});
test("manual configuration keeps unique valid IDs in order and respects schedule", () => {
  const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const c = readDealsConfig({ dealsSource: "manual", dealsProductIds: [b, a, b, "invalid"], dealsStartDate: "2026-11-29", dealsEndDate: "2026-12-01" });
  assert.deepEqual(c.ids, [b, a]);
  assert.equal(c.manual, true);
  assert.equal(dealsVisible(c, "2026-11-28"), false);
  assert.equal(dealsVisible(c, "2026-12-01"), true);
  assert.equal(dealsVisible(c, "2026-12-02"), false);
  assert.equal(dealsVisible(readDealsConfig({ dealsEnabled: false }), "2026-11-29"), false);
  assert.equal(readDealsConfig({ dealsEndDate: "2026-02-30" }).endDate, "");
});
