import assert from "node:assert/strict";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

process.env.SPACE_CALL_VISUAL_FIXTURES = "1";
const fixtures = await import("./helpers/storefront-fixture-fetch.mjs");
const { default: handler } = await import("../dist/server/index.mjs");
const root = resolve(fileURLToPath(new URL("../dist", import.meta.url)));
const clientRoot = resolve(root, "client");
const mime = {
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon",
};
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host}`);
    const file = resolve(clientRoot, `.${decodeURIComponent(url.pathname)}`);
    if (file.startsWith(`${clientRoot}${sep}`) && existsSync(file) && statSync(file).isFile()) {
      res.writeHead(200, {
        "Content-Type": mime[extname(file)] || "application/octet-stream",
        "Cache-Control": "public, max-age=31536000, immutable",
      });
      createReadStream(file).pipe(res);
      return;
    }
    const request = new Request(url, {
      method: req.method,
      headers: req.headers,
      ...(req.method === "GET" || req.method === "HEAD" ? {} : { body: req, duplex: "half" }),
    });
    const response = await handler.fetch(
      request,
      {},
      { waitUntil() {}, passThroughOnException() {} },
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (!response.body) return res.end();
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(Buffer.from(value))) await new Promise((doneWriting) => res.once("drain", doneWriting));
    }
    res.end();
  } catch (error) {
    console.error("stale-hero browser harness failed", error);
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("harness error");
  }
});

const imageSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><rect width="1200" height="600" fill="#4267a1"/></svg>';
const slides = (id, version, sortOrder = 0) => ({
  id,
  title: `Hero ${id}`,
  title_en: `Hero ${id}`,
  title_ar: "",
  subtitle: "",
  subtitle_en: "",
  subtitle_ar: "",
  eyebrow_en: "",
  eyebrow_ar: "",
  image_url: `https://rtwyankpxtffqqrasyzw.supabase.co/storage/v1/object/public/cms-media/hero/${id}-desktop.svg?hero_v=${version}`,
  mobile_image_url: `https://rtwyankpxtffqqrasyzw.supabase.co/storage/v1/object/public/cms-media/hero/${id}-mobile.svg?hero_v=${version}`,
  image_alt_en: `Hero ${id}`,
  image_alt_ar: "",
  mobile_image_alt_en: `Hero ${id} mobile`,
  mobile_image_alt_ar: "",
  button_label: "",
  button_label_en: "",
  button_label_ar: "",
  target_type: "none",
  target_value: null,
  secondary_button_label_en: "",
  secondary_button_label_ar: "",
  secondary_target_type: "none",
  secondary_target_value: null,
  sort_order: sortOrder,
  content_alignment: "start",
  overlay_opacity: 0,
  button_style: "primary",
  secondary_button_style: "secondary",
  content_theme: "light",
  open_in_new_tab: false,
  secondary_open_in_new_tab: false,
  visual_config: {},
});

const listening = new Promise((resolveListening) => server.listen(0, "127.0.0.1", resolveListening));
await listening;
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}`;
let browser = null;

async function installApiFixtures(page) {
  await page.route(/https:\/\/[^/]+\.supabase\.co\/.*/, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/storage/v1/object/public/cms-media/")) {
      return route.fulfill({ status: 200, contentType: "image/svg+xml", body: imageSvg });
    }
    const fixture = fixtures.fixtureResponse(route.request().url(), {
      method: route.request().method(),
      headers: route.request().headers(),
    });
    if (fixture) {
      return route.fulfill({
        status: fixture.status,
        headers: Object.fromEntries(fixture.headers),
        body: await fixture.text(),
      });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });
}

async function rawHome() {
  const response = await fetch(`${baseUrl}/`);
  assert.equal(response.status, 200);
  return response.text();
}

async function newPage(viewport) {
  const page = await browser.newPage({ viewport });
  await installApiFixtures(page);
  await page.addInitScript(() => {
    window.__legacyHeroMutations = [];
    const inspect = (node) => {
      if (!(node instanceof Element)) return;
      const images = node.matches("img") ? [node] : [...node.querySelectorAll("img")];
      for (const image of images) {
        const source = image.getAttribute("src") || "";
        if (source.includes("hero/current-desktop") || source.includes("hero/current-mobile")) {
          window.__legacyHeroMutations.push(source);
        }
      }
    };
    new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") inspect(record.target);
        for (const node of record.addedNodes) inspect(node);
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["src"] });
  });
  return page;
}

if (!existsSync(chromium.executablePath())) {
  try {
    const stale = slides("ci-stale", "old");
    const current = slides("ci-current", "current");
    fixtures.setCmsHeroFixtures({ current: [current], snapshot: [stale] });
    let html = await rawHome();
    assert.match(html, /data-hero-id="ci-current"/);
    assert.match(html, /hero_v=current/);
    assert.doesNotMatch(html, /data-hero-id="ci-stale"/);

    fixtures.setCmsHeroFixtures({ current: [], snapshot: [stale] });
    html = await rawHome();
    assert.match(html, /data-hero-state="empty"/);
    assert.doesNotMatch(html, /data-hero-id="ci-stale"/);
    assert.doesNotMatch(html, /ci-stale-(?:desktop|mobile)\.svg/);

    fixtures.setCmsHeroFixtures({ current: [], snapshot: [stale], status: 503 });
    html = await rawHome();
    assert.match(html, /data-hero-state="error"/);
    assert.doesNotMatch(html, /data-hero-id=/);
    console.log("PASS SSR-only fallback: current, stale-snapshot deletion and failed-read states verified");
  } finally {
    server.closeAllConnections?.();
    await new Promise((done) => server.close(done));
  }
  console.log("SKIP Playwright interaction cases: Chromium is not installed on this runner");
  process.exit(0);
}

browser = await chromium.launch({ headless: true });

try {
  // A stale full-CMS snapshot is intentionally returned to the client while the
  // dedicated hero endpoint returns authoritative data.
  const deleted = slides("deleted-last", "old");
  fixtures.setCmsHeroFixtures({ current: [deleted], snapshot: [deleted] });
  let html = await rawHome();
  assert.match(html, /data-hero-id="deleted-last"/);
  assert.match(html, /hero_v=old/);

  fixtures.setCmsHeroFixtures({ current: [], snapshot: [deleted] });
  html = await rawHome();
  assert.match(html, /data-hero-state="empty"/);
  assert.doesNotMatch(html, /data-hero-id="deleted-last"/);
  assert.doesNotMatch(html, /deleted-last-(?:desktop|mobile)\.svg/);

  const page = await newPage({ width: 390, height: 844 });
  await page.goto(baseUrl, { waitUntil: "load" });
  await page.waitForTimeout(350);
  const hero = page.locator('[data-testid="home-hero"]');
  assert.equal(await hero.getAttribute("data-hero-state"), "empty");
  assert.equal(await hero.locator("img").count(), 0);
  assert.deepEqual(await page.evaluate(() => window.__legacyHeroMutations), []);
  await page.close();
  console.log("PASS deleted last hero: hard refresh returns confirmed empty without stale SSR/hydration image");

  const active = slides("active", "v1", 0);
  const remaining = slides("remaining", "r1", 1);
  fixtures.setCmsHeroFixtures({ current: [active, remaining], snapshot: [active, remaining] });
  const activePage = await newPage({ width: 1440, height: 900 });
  await activePage.goto(baseUrl, { waitUntil: "load" });
  assert.equal(await activePage.locator('[data-testid="home-hero"]').getAttribute("data-hero-id"), "active");
  fixtures.setCmsHeroFixtures({ current: [remaining], snapshot: [active, remaining] });
  const refreshed = await activePage.reload({ waitUntil: "load" });
  assert.equal(refreshed.status(), 200);
  await activePage.waitForTimeout(350);
  assert.equal(await activePage.locator('[data-testid="home-hero"]').getAttribute("data-hero-id"), "remaining");
  assert.ok((await activePage.locator('[data-testid="home-hero"] img').getAttribute("src")).includes("remaining-desktop.svg"));
  assert.equal(await activePage.locator('[data-testid="home-hero"][data-hero-id="active"]').count(), 0);
  await activePage.close();
  console.log("PASS active hero deletion: remaining published slide becomes current after hard refresh");

  const replacedV1 = slides("replace-me", "v1");
  const replacedV2 = slides("replace-me", "v2");
  fixtures.setCmsHeroFixtures({ current: [replacedV2], snapshot: [replacedV1] });
  const replacementPage = await newPage({ width: 1440, height: 900 });
  const replacementHtml = await rawHome();
  assert.match(replacementHtml, /hero_v=v2/);
  assert.doesNotMatch(replacementHtml, /hero_v=v1/);
  await replacementPage.goto(baseUrl, { waitUntil: "load" });
  await replacementPage.waitForTimeout(250);
  const replacementImage = replacementPage.locator('[data-testid="home-hero"] img');
  assert.ok((await replacementImage.getAttribute("src")).includes("hero_v=v2"));
  assert.equal(await replacementPage.locator('[data-testid="home-hero"]').getAttribute("data-hero-id"), "replace-me");
  await replacementPage.close();
  console.log("PASS image replacement: new cache version is used despite a stale general CMS snapshot");

  const responsive = slides("responsive", "r3");
  fixtures.setCmsHeroFixtures({ current: [responsive], snapshot: [] });
  for (const testCase of [
    { name: "desktop", viewport: { width: 1440, height: 900 }, file: "responsive-desktop.svg", media: "(min-width: 640px)" },
    { name: "mobile", viewport: { width: 390, height: 844 }, file: "responsive-mobile.svg", media: "(max-width: 639px)" },
  ]) {
    const responsivePage = await newPage(testCase.viewport);
    await responsivePage.goto(baseUrl, { waitUntil: "load" });
    const image = responsivePage.locator('[data-testid="home-hero"] img');
    await image.waitFor({ state: "visible" });
    await image.evaluate((node) => node.decode());
    const imageData = await image.evaluate((node) => ({ currentSrc: node.currentSrc, priority: node.fetchPriority }));
    assert.ok(imageData.currentSrc.includes(testCase.file), `${testCase.name}: incorrect responsive hero asset`);
    assert.equal(imageData.priority, "high");
    const preloads = await responsivePage.locator('link[rel="preload"][as="image"]').evaluateAll((links) =>
      links.map((link) => ({ href: link.href, media: link.media })),
    );
    assert.equal(preloads.length, 2, `${testCase.name}: expected only current mobile/desktop preloads`);
    assert.ok(preloads.some((item) => item.media === testCase.media && item.href.includes(testCase.file)));
    assert.ok(preloads.every((item) => item.href.includes("hero_v=r3")));
    await responsivePage.close();
    console.log(`PASS ${testCase.name}: correct versioned hero and prioritized responsive preload`);
  }

  fixtures.setCmsHeroFixtures({ current: [], snapshot: [], status: 503 });
  const failedHtml = await rawHome();
  assert.match(failedHtml, /data-hero-state="error"/);
  assert.doesNotMatch(failedHtml, /data-hero-id=/);
  assert.doesNotMatch(failedHtml, /hero\/current-(?:desktop|mobile)/);
  console.log("PASS failed CMS read: error state is distinct from confirmed empty and shows no old image");

  const requests = fixtures.getCmsHeroRequestLog();
  assert.ok(requests.length >= 9, `expected multiple fresh SSR hero requests; saw ${requests.length}`);
  assert.ok(requests.every((request) => request.request && request.cacheControl === "no-cache"));
  assert.equal(new Set(requests.map((request) => request.request)).size, requests.length);
  console.log(`PASS freshness contract: ${requests.length} SSR hero reads had unique request IDs and no-cache headers`);
} finally {
  await browser.close();
  server.closeAllConnections?.();
  await new Promise((done) => server.close(done));
}
process.exit(0);
