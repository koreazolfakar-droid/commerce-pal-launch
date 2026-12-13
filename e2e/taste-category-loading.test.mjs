import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("home categories use their own geometry-matched loading placeholder", () => {
  const index = read("src/routes/index.tsx");
  assert.match(index, /key: "categories"[\s\S]*?<HomeCategorySkeleton \/>[\s\S]*?key: "brands"/);
  assert.match(index, /key: "brands"[\s\S]*?<BrandRailSkeleton \/>/);
});

test("initial and managed category placeholders share the same item shape", () => {
  const skeleton = read("src/components/LoadingSkeletons.tsx");
  const category = read("src/components/HomeCategorySection.tsx");
  assert.match(skeleton, /export function HomeCategorySkeletonItems/);
  assert.match(skeleton, /export function HomeCategorySkeleton/);
  assert.match(skeleton, /category-home-rail/);
  // The placeholder must reuse the live rail geometry exactly, so loading never shifts layout.
  const itemWidth = category.match(/category-home-item group flex (w-\[[\d.]+rem\])/)?.[1];
  const mediaSize = category.match(
    /category-home-media relative grid (h-\[[\d.]+rem\] w-\[[\d.]+rem\])/,
  )?.[1];
  const railGap = category.match(/category-home-rail flex snap-x snap-proximity (gap-\d+)/)?.[1];
  assert.ok(itemWidth && mediaSize && railGap, "live category rail geometry is readable");
  assert.ok(skeleton.includes(`flex ${itemWidth} shrink-0`), `skeleton item uses ${itemWidth}`);
  assert.ok(skeleton.includes(`shimmer ${mediaSize}`), `skeleton media uses ${mediaSize}`);
  assert.ok(skeleton.includes(`snap-proximity ${railGap} `), `skeleton rail uses ${railGap}`);
  assert.match(category, /managedCategoriesPending\s*\? <HomeCategorySkeletonItems \/>/);
});
