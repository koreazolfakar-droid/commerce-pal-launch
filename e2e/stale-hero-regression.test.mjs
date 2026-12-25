import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const [cms, edge, dashboard, hero, scene, home, browser] = await Promise.all([
  read("src/lib/cms.ts"),
  read("supabase/functions/public-cms/index.ts"),
  read("src/dashboard/data/hero.ts"),
  read("src/components/HomeHero.tsx"),
  read("src/components/HeroScene.tsx"),
  read("src/routes/index.tsx"),
  read("e2e/stale-hero-regression-browser.mjs"),
]);

const heroBranch = edge.slice(edge.indexOf('if (scope === "hero")'), edge.indexOf("// Use select(\"*\")"));

test("deleting the last published hero resolves to confirmed empty and never a previous image", () => {
  assert.match(browser, /deleted last hero: hard refresh/);
  assert.match(heroBranch, /JSON\.stringify\(\{ heroSlides \}\)/);
  assert.match(cms, /slides\.length \? \{ status: "success", slides \} : \{ status: "empty", slides: \[\] \}/);
  assert.match(hero, /heroStatus/);
  assert.doesNotMatch(hero, /CRITICAL_HERO|current-desktop|current-mobile/);
  assert.match(hero, /data-testid="home-hero-state-panel"/);
});

test("deleting the active slide leaves remaining published slides available in sort order", () => {
  assert.match(browser, /active hero deletion/);
  assert.match(heroBranch, /\.order\("sort_order"\)/);
  assert.match(heroBranch, /\.order\("created_at"\)/);
  assert.doesNotMatch(heroBranch, /\.limit\(1\)/);
  assert.match(hero, /cmsHeroSlides\s*\.filter/);
  assert.match(home, /currentHero =/);
});

test("replacing a desktop or mobile image yields a new cache-keyed URL", () => {
  assert.match(browser, /image replacement/);
  assert.match(edge, /versionedImageUrl\(row\.image_url, version\)/);
  assert.match(edge, /versionedImageUrl\(row\.mobile_image_url, version\)/);
  assert.match(edge, /url\.searchParams\.set\("hero_v", version\)/);
  assert.match(dashboard, /crypto\.randomUUID\(\)/);
  assert.match(dashboard, /upsert: false/);
});

test("stale CMS responses cannot restore a deleted hero and failed reads are not treated as empty", () => {
  assert.match(browser, /stale general CMS snapshot/);
  assert.match(cms, /searchParams\.set\("request", requestId\)/);
  assert.match(cms, /"Cache-Control": "no-cache"/);
  assert.match(edge, /private, no-store, max-age=0, must-revalidate/);
  assert.match(cms, /status: "error", slides: \[\]/);
  assert.match(cms, /status: "empty", slides: \[\]/);
});

test("dashboard writes cannot silently publish partially synchronized or out-of-order aliases", () => {
  assert.doesNotMatch(dashboard, /sync-current-hero|syncStorefrontCriticalHero/);
  assert.match(dashboard, /rpc\(\s*"update_cms_hero_slide_v3"/);
  assert.match(dashboard, /rpc\(\s*"delete_cms_hero_slide"/);
  assert.match(dashboard, /throwIfError\(error, "Updating hero slide failed"\)/);
  assert.match(dashboard, /throwIfError\(error, "Deleting hero slide failed"\)/);
  assert.match(dashboard, /upsert: false/);
});

test("SSR preloads only the valid current desktop/mobile assets and does not flash a fallback", () => {
  assert.match(browser, /responsive preload/);
  assert.match(home, /loader: async/);
  assert.match(home, /loaderData\?\.heroState\.status === "success"/);
  assert.match(home, /media: "\(max-width: 639px\)"/);
  assert.match(home, /media: "\(min-width: 640px\)"/);
  assert.match(home, /fetchPriority: "high"/);
  assert.match(hero, /status: "loading"/);
  assert.match(hero, /data-hero-state=\{heroStatus\}/);
  assert.doesNotMatch(hero, /CRITICAL_HERO|<picture/);
  assert.match(scene, /slide\.mobile_image_url/);
  assert.match(scene, /fetchPriority=\{priority \? "high" : "auto"\}/);
});
