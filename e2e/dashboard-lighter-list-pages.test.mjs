import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("orders and products show each status count once, in the tabs", async () => {
  const [orders, products, tabs, stages] = await Promise.all([
    read("src/dashboard/pages/OrdersPage.tsx"),
    read("src/dashboard/pages/ProductsPage.tsx"),
    read("src/dashboard/components/layout/ListStatusTabs.tsx"),
    read("src/dashboard/components/page/StageStrip.tsx"),
  ]);
  assert.match(orders, /<StageStrip/);
  assert.doesNotMatch(orders, /<StatCard/);
  assert.match(products, /<ListStatusTabs<StatusFilter>/);
  assert.doesNotMatch(products, /dashboard-catalog-metrics/);
  // Low stock keeps its count, next to the stock filter that uses it.
  assert.match(products, /\{t\("Low stock"\)\}[\s\S]{0,80}lowStock/);
  // Tabs keep the pressed state that tests and screen readers rely on.
  assert.match(tabs, /aria-pressed=\{active\}/);
  assert.match(stages, /aria-pressed=\{value === all\.value\}/);
  assert.match(stages, /aria-pressed=\{value === stage\.value\}/);
  // Item counts read as words, not "unit s".
  assert.doesNotMatch(orders, /"s"\}/);
  assert.match(orders, /t\(order\.itemCount === 1 \? "unit" : "units"\)/);
});

test("list page styles load last and keep text at 12px or larger", async () => {
  const [app, css] = await Promise.all([
    read("src/dashboard/App.tsx"),
    read("src/dashboard/list-pages.css"),
  ]);
  assert.match(app, /import "@\/dashboard\/pro\.css";\nimport "@\/dashboard\/list-pages\.css";/);
  for (const [, value] of css.matchAll(/font-size:\s*([\d.]+)rem/g))
    assert.ok(Number(value) >= 0.75, `font-size ${value}rem is under 12px`);
  assert.match(css, /\[dir="rtl"\] \.dashboard-theme-scope select\.sc-list-control/);
  assert.match(css, /prefers-reduced-motion: reduce/);
});
