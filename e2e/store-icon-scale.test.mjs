import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("storefront icon scale loads right after the type scale", async () => {
  const layout = await read("src/components/StoreLayout.tsx");
  assert.match(
    layout,
    /import "\.\.\/store-type-scale\.css";\nimport "\.\.\/store-icon-scale\.css";/,
  );
});

test("storefront icon scale is scoped to the store and draws one line weight", async () => {
  const css = strip(await read("src/store-icon-scale.css"));
  const rules = css
    .split("}")
    .map((rule) => rule.trim())
    .filter(Boolean);
  for (const rule of rules) assert.match(rule, /^html\[data-surface="store"\]/, rule.slice(0, 60));
  assert.match(css, /svg\.lucide \{\s*stroke-width: 1\.5;/);
  assert.match(css, /vector-effect: non-scaling-stroke;/);
});

test("the add disc and the brand arrow disc share one 28px size", async () => {
  const [card, brands] = await Promise.all([
    read("src/components/CompactProductCard.tsx"),
    read("src/components/BrandShowcaseSections.tsx"),
  ]);
  assert.match(card, /grid size-7 place-items-center rounded-full bg-primary/);
  assert.match(card, /before:inset-2 before:-z-10 before:rounded-full before:bg-primary/);
  assert.match(brands, /grid size-7 place-items-center rounded-full bg-secondary/);
  // The buttons around the discs stay 44px to tap.
  assert.match(card, /z-20 grid size-11 place-items-center rounded-full/);
  assert.match(brands, /grid size-11 shrink-0 place-items-center rounded-full/);
});

test("the quick view disc is 28px with a 14px eye, inside a 44px button", async () => {
  const quick = await read("src/components/product/QuickViewButton.tsx");
  assert.match(quick, /grid h-11 w-11 place-items-center rounded-full/);
  assert.match(quick, /pointer-events-none grid h-7 w-7 place-items-center/);
  assert.match(quick, /<Eye aria-hidden className="!h-3\.5 !w-3\.5"/);
});
