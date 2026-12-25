import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("storefront type scale loads last in the store layout", async () => {
  const layout = await read("src/components/StoreLayout.tsx");
  assert.match(layout, /import "\.\.\/store-brand\.css";\nimport "\.\.\/store-type-scale\.css";/);
});

test("root shell marks the dashboard and the store apart", async () => {
  const root = await read("src/routes/__root.tsx");
  assert.match(root, /<html lang="en" data-surface=\{surface\} suppressHydrationWarning>/);
  assert.match(root, /startsWith\("\/dashboard\/"\)\s*\?\s*"dashboard"\s*:\s*"store"/);
});

test("storefront type scale is scoped to the store and keeps safe sizes", async () => {
  const css = strip(await read("src/store-type-scale.css"));
  const rules = css
    .split("}")
    .map((rule) => rule.trim())
    .filter(Boolean);
  for (const rule of rules) assert.match(rule, /^html\[data-surface="store"\]/, rule.slice(0, 60));

  // 16px inputs stop iOS from zooming the page; 12px stays the smallest size.
  assert.doesNotMatch(css, /--text-base:/);
  assert.doesNotMatch(css, /--text-xs:/);

  // Only weights that IBM Plex ships as real faces, so no faked bold.
  for (const [, weight] of css.matchAll(/--(?:font-)?weight-[a-z]+:\s*(\d+)/g))
    assert.ok(["400", "500", "600", "700"].includes(weight), `weight ${weight}`);

  for (const [, value] of css.matchAll(/--text-[a-z0-9]+:\s*([\d.]+)rem/g))
    assert.ok(Number(value) * 16 >= 12, `font-size ${value}rem`);
});

test("storefront headings use the shared weight tokens, not fixed heavy weights", async () => {
  for (const file of [
    "src/design-consistency.css",
    "src/storefront-refresh.css",
    "src/ui-overhaul.css",
    "src/components/product/product-suggestions.css",
  ]) {
    const css = strip(await read(file));
    for (const [, weight] of css.matchAll(/font-weight:\s*(\d+)/g))
      assert.ok(Number(weight) <= 600, `${file}: font-weight ${weight}`);
  }
});
