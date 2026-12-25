import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = () => readFile(new URL("../src/components/TopBrands.tsx", import.meta.url), "utf8");

test("Top Brands uses carded logos on the shared rail rhythm with a clear centered emphasis", async () => {
  const topBrands = await source();

  assert.match(topBrands, /Math\.min\(104, Math\.max\(88, 80 \+ compactLength \* 2\)\)/);
  // Cycle padding is half the gap at every breakpoint so the infinite seam is invisible.
  assert.match(topBrands, /gap-3 px-1\.5 sm:gap-4 sm:px-2 lg:gap-5 lg:px-2\.5/);
  assert.match(topBrands, /h-14[\s\S]*rounded-xl border bg-white[\s\S]*sm:h-16/);
  assert.match(topBrands, /className="home-rail-section min-w-0/);
  assert.doesNotMatch(topBrands, /-mt-2|-mb-4|!mb-0/);
  assert.match(topBrands, /const isHighlighted = isActive \|\| \(!activeSlug && isFeatured\)/);
  assert.match(topBrands, /data-brand-highlighted=\{isHighlighted \? "true" : undefined\}/);
  assert.match(topBrands, /scale-\[1\.06\] opacity-100/);
  assert.match(topBrands, /isHighlighted \? "border-primary\/30" : "border-border\/45"/);
  assert.match(topBrands, /opacity-\[0\.78\] sm:opacity-\[0\.84\]/);
  assert.match(topBrands, /const BRAND_LOGO_SIZE = 28;/);
  assert.match(topBrands, /size=\{BRAND_LOGO_SIZE\}/);
});

test("category and brand rails share one measured header rhythm", async () => {
  const css = await readFile(new URL("../src/storefront-refresh.css", import.meta.url), "utf8");
  const categories = await readFile(
    new URL("../src/components/HomeCategorySection.tsx", import.meta.url),
    "utf8",
  );

  assert.match(categories, /className="home-rail-section overflow-hidden"/);
  assert.match(
    css,
    /\.home-rail-section > \.home-section-header, \.sc-section-head\) \{\s*align-items: center;\s*margin-block-end: 0\.5rem;/,
  );
  assert.match(
    css,
    /\.home-rail-section > \.home-section-header > a, \.sc-section-head \.sc-view-all\) \{\s*margin-block: 0;/,
  );
});
