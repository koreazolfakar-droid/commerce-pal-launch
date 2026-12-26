import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const safeUrl = await readFile(new URL("../src/lib/safeUrl.ts", import.meta.url), "utf8");
const cmsControls = await readFile(
  new URL("../src/components/CmsStoreControls.tsx", import.meta.url),
  "utf8",
);
const brandDirectory = await readFile(
  new URL("../src/lib/brandDirectory.ts", import.meta.url),
  "utf8",
);
const brandData = await readFile(
  new URL("../src/dashboard/data/brands.ts", import.meta.url),
  "utf8",
);
const heroScene = await readFile(
  new URL("../src/components/HeroScene.tsx", import.meta.url),
  "utf8",
);
const heroBannersPage = await readFile(
  new URL("../src/dashboard/pages/HeroBannersPage.tsx", import.meta.url),
  "utf8",
);
const homeRoute = await readFile(new URL("../src/routes/index.tsx", import.meta.url), "utf8");
const navigationData = await readFile(
  new URL("../src/dashboard/data/navigation.ts", import.meta.url),
  "utf8",
);

test("storefront URL allowlist rejects executable and credential-bearing destinations", () => {
  assert.match(safeUrl, /parsed\.protocol !== "https:" && parsed\.protocol !== "http:"/);
  assert.match(safeUrl, /parsed\.username \|\| parsed\.password/);
  assert.match(safeUrl, /raw\.startsWith\("\/"\) && !raw\.startsWith\("\/\/"\)/);
  assert.doesNotMatch(safeUrl, /javascript:|data:/i);
});

test("CMS navigation and brand links are revalidated at the rendering boundary", () => {
  assert.match(cmsControls, /safeStoreHref\(item\.href\)/);
  assert.match(brandDirectory, /safeStoreHref\(override\?\.href\)/);
  assert.match(brandDirectory, /safeStoreHref\(brand\.href\)/);
});

test("dashboard saves reject unsafe navigation and brand destinations", () => {
  assert.match(navigationData, /const safe = safeStoreHref\(href\)/);
  assert.match(brandData, /const safeWebsite = rawWebsite \? safeStoreHref\(rawWebsite\) : null/);
  assert.match(brandData, /Brand website must be a site path/);
});

test("hero custom URLs use safeStoreHref on the storefront and in the dashboard (N-02)", () => {
  assert.match(heroScene, /import \{ safeStoreHref \} from "@\/lib\/safeUrl"/);
  assert.match(heroScene, /if \(type === "url"\) return safeStoreHref\(value\) \?\? undefined;/);
  assert.doesNotMatch(heroScene, /\/\^\\\/\(\?!\\\/\)\//, "HeroScene must not keep its own leading-slash regex");
  assert.match(heroBannersPage, /import \{ safeStoreHref \} from "@\/lib\/safeUrl"/);
  const validator = heroBannersPage.match(/function isSafeHeroCustomUrl\(value: string\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(validator, /const href = safeStoreHref\(value\);/);
  assert.match(validator, /return href !== null && !href\.startsWith\("#"\);/);
  assert.doesNotMatch(validator, /\/\^\\\/\(\?!\\\/\)\//);
});

test("home CMS section buttons revalidate links with safeStoreHref and stay https-only", () => {
  const helper = homeRoute.match(/function safeCmsHref\(value: unknown\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(homeRoute, /import \{ safeStoreHref \} from "@\/lib\/safeUrl"/);
  assert.match(helper, /const href = safeStoreHref\(value\);/);
  assert.match(helper, /href\.startsWith\("https:\/\/"\)/);
  assert.doesNotMatch(helper, /value\.trim\(\)/, "safeCmsHref must not pass raw '/'-prefixed values such as //host or /\\host");
});
