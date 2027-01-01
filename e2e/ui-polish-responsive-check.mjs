import { createStorefrontPage } from "./helpers/storefront-fixture-fetch.mjs";
import { runQuickViewChecks } from "./quick-view-check.mjs";
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const engineName = process.env.UI_ENGINE ?? "chromium";
const suite = process.env.UI_SUITE ?? "all";
const routeGroup = process.env.UI_ROUTE_GROUP ?? "all";

const launchers = { chromium, firefox, webkit };
const launcher = launchers[engineName];
assert.ok(launcher, `Unsupported browser engine: ${engineName}`);

const responsiveCases = [
  { width: 280, height: 653, lang: "en", theme: "light" },
  { width: 320, height: 700, lang: "en", theme: "light" },
  { width: 360, height: 780, lang: "en", theme: "light" },
  { width: 375, height: 812, lang: "en", theme: "light" },
  { width: 390, height: 844, lang: "en", theme: "light" },
  { width: 412, height: 915, lang: "en", theme: "light" },
  { width: 430, height: 932, lang: "en", theme: "light" },
  { width: 540, height: 960, lang: "en", theme: "light" },
  { width: 768, height: 1024, lang: "en", theme: "light" },
  { width: 1024, height: 768, lang: "en", theme: "light" },
  { width: 1440, height: 1000, lang: "en", theme: "light" },
  { width: 1920, height: 1080, lang: "en", theme: "light" },
  { width: 320, height: 700, lang: "ar", theme: "dark" },
  { width: 390, height: 844, lang: "ar", theme: "dark" },
  { width: 540, height: 960, lang: "ar", theme: "dark" },
  { width: 768, height: 1024, lang: "ar", theme: "dark" },
  { width: 1440, height: 1000, lang: "ar", theme: "dark" },
];

const supplementalCases = [
  { width: 390, height: 844, lang: "en", theme: "light" },
  { width: 390, height: 844, lang: "ar", theme: "dark" },
  { width: 1440, height: 1000, lang: "en", theme: "light" },
];

const routeGroups = {
  catalog: ["/", "/shop", "/search", "/categories", "/brands"],
  commerce: ["/cart", "/wishlist", "/compare"],
  product: ["/shop"],
  all: ["/", "/shop", "/search", "/cart", "/wishlist", "/compare", "/categories", "/brands"],
};

async function configure(page, lang, theme) {
  await page.addInitScript(
    ({ language, selectedTheme }) => {
      localStorage.setItem("space-cell-language", language);
      localStorage.setItem("space-cell:theme", selectedTheme);
    },
    { language: lang, selectedTheme: theme },
  );
}

async function assertViewportHealth(page, label, requireProductCard = false) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyWidth: document.body.getBoundingClientRect().width,
  }));

  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 1,
    `${label}: horizontal overflow ${metrics.scrollWidth}px > ${metrics.innerWidth}px`,
  );
  assert.ok(metrics.bodyWidth <= metrics.innerWidth + 1, `${label}: body exceeds viewport`);

  const main = page.locator("main").first();
  if (await main.count()) {
    const mainBox = await main.boundingBox();
    if (mainBox) {
      assert.ok(mainBox.x >= -1, `${label}: main starts outside viewport`);
      assert.ok(
        mainBox.x + mainBox.width <= metrics.innerWidth + 1,
        `${label}: main extends outside viewport`,
      );
    }
  }

  const headerControls = page.locator("header.sticky > div:first-child :is(button,a):visible");
  const controlCount = Math.min(await headerControls.count(), 14);
  for (let index = 0; index < controlCount; index += 1) {
    const box = await headerControls.nth(index).boundingBox();
    if (!box) continue;
    assert.ok(box.x >= -1, `${label}: header control ${index} starts outside viewport`);
    assert.ok(
      box.x + box.width <= metrics.innerWidth + 1,
      `${label}: header control ${index} exceeds viewport`,
    );
  }

  const card = page
    .locator('[data-testid="product-card"]:visible, .product-list-card:visible')
    .first();
  if (requireProductCard) await card.waitFor({ state: "visible", timeout: 10000 });
  if (!(await card.count())) {
    assert.ok(!requireProductCard, `${label}: expected a visible product card`);
    return;
  }

  const cardBox = await card.boundingBox();
  assert.ok(cardBox, `${label}: visible product card has no layout box`);
  assert.ok((cardBox?.width ?? 0) >= 72, `${label}: product card collapsed too narrow`);

  const title = card.locator(".product-card-title").first();
  if (await title.count()) {
    const titleMetrics = await title.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
      height: element.getBoundingClientRect().height,
    }));
    assert.ok(
      titleMetrics.scrollWidth <= titleMetrics.clientWidth + 2 ||
        titleMetrics.height > titleMetrics.lineHeight,
      `${label}: product title clips instead of wrapping`,
    );
  }

  const primary = card
    .locator(
      ".product-card-primary-action:visible, button[aria-label^='Add '][aria-label$=' to bag']:visible",
    )
    .first();
  if (await primary.count()) {
    const buttonBox = await primary.boundingBox();
    assert.ok(buttonBox, `${label}: primary product action has no layout box`);
    assert.ok((buttonBox?.height ?? 0) >= 36, `${label}: primary product action is too short`);
    assert.ok(
      (buttonBox?.x ?? 0) >= (cardBox?.x ?? 0) - 1 &&
        (buttonBox?.x ?? 0) + (buttonBox?.width ?? 0) <=
          (cardBox?.x ?? 0) + (cardBox?.width ?? 0) + 1,
      `${label}: primary product action escapes its card`,
    );
  }
}

async function assertDocumentMode(page, testCase, route) {
  const expectedDir = testCase.lang === "ar" ? "rtl" : "ltr";
  assert.equal(
    await page.locator("html").getAttribute("dir"),
    expectedDir,
    `${engineName} ${testCase.width}px ${route}: direction mismatch`,
  );
  assert.equal(
    await page.locator("html").getAttribute("data-theme"),
    testCase.theme,
    `${engineName} ${testCase.width}px ${route}: theme mismatch`,
  );
}

async function runResponsive(browser) {
  const cases = engineName === "chromium" ? responsiveCases : supplementalCases;

  for (const testCase of cases) {
    const page = await createStorefrontPage(browser, {
      viewport: { width: testCase.width, height: testCase.height },
    });
    await configure(page, testCase.lang, testCase.theme);
    const routes = engineName === "chromium" ? ["/", "/shop"] : ["/", "/shop", "/cart"];
    for (const route of routes) {
      const response = await page.goto(`${baseURL}${route}`, { waitUntil: "load" });
      assert.ok(response && response.status() < 400, `${engineName} ${route}: failed to load`);
      await page.waitForTimeout(180);
      await assertDocumentMode(page, testCase, route);
      if (route === "/shop" || route === "/") {
        await page
          .locator('[data-testid="product-card"]:visible, .product-list-card:visible')
          .first()
          .waitFor({ state: "visible", timeout: engineName === "webkit" ? 10000 : 5000 });
      }
      await assertViewportHealth(
        page,
        `${engineName} ${testCase.width}px ${testCase.lang}/${testCase.theme} ${route}`,
        route === "/shop" || route === "/",
      );
      if (route === "/") {
        const spacing = await page.locator(".home-page").evaluate((home) => {
          const blocks = Array.from(home.children)
            .filter((block) => getComputedStyle(block).display !== "none")
            .map((block) => block.getBoundingClientRect())
            .filter((box) => box.height > 0);
          return blocks.slice(1).map((box, index) => box.top - blocks[index].bottom);
        });
        assert.ok(
          spacing.every((gap) => gap >= -1 && gap <= 100),
          `${engineName} ${testCase.width}px: unexpected homepage section spacing ${spacing.join(", ")}`,
        );
      }
    }

    await page.close();
  }

  console.log(`PASS ${engineName}: responsive LTR/RTL light/dark checks`);
}

async function runProbe(browser) {
  const page = await createStorefrontPage(browser, { viewport: { width: 390, height: 844 } });
  await configure(page, "en", "light");
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const routes =
    routeGroup === "pageerrors-home"
      ? ["/"]
      : routeGroup === "pageerrors-cart"
        ? ["/cart"]
        : ["/", "/cart"];

  for (const route of routes) {
    const response = await page.goto(`${baseURL}${route}`, { waitUntil: "load" });
    assert.ok(response && response.status() < 400, `${engineName} ${route}: navigation failed`);

    if (routeGroup === "navigation" || routeGroup.startsWith("pageerrors-")) continue;

    if (routeGroup === "overflow") {
      const metrics = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        bodyWidth: document.body.getBoundingClientRect().width,
      }));
      assert.ok(
        metrics.scrollWidth <= metrics.innerWidth + 1,
        `${engineName} ${route}: document overflow ${metrics.scrollWidth}px > ${metrics.innerWidth}px`,
      );
      assert.ok(
        metrics.bodyWidth <= metrics.innerWidth + 1,
        `${engineName} ${route}: body exceeds viewport`,
      );
      continue;
    }

    if (routeGroup === "main") {
      const main = page.locator("main").first();
      if (await main.count()) {
        const box = await main.boundingBox();
        assert.ok(box, `${engineName} ${route}: main has no layout box`);
        assert.ok((box?.x ?? -2) >= -1, `${engineName} ${route}: main starts outside viewport`);
        assert.ok(
          (box?.x ?? 0) + (box?.width ?? 0) <= 391,
          `${engineName} ${route}: main extends outside viewport`,
        );
      }
      continue;
    }

    if (routeGroup === "header") {
      const controls = page.locator("header.sticky > div:first-child :is(button,a):visible");
      const count = Math.min(await controls.count(), 14);
      for (let index = 0; index < count; index += 1) {
        const box = await controls.nth(index).boundingBox();
        if (!box) continue;
        assert.ok(box.x >= -1, `${engineName} ${route}: header control ${index} starts outside`);
        assert.ok(
          box.x + box.width <= 391,
          `${engineName} ${route}: header control ${index} exceeds viewport`,
        );
      }
    }
  }

  if (routeGroup.startsWith("pageerrors-")) {
    assert.deepEqual(
      pageErrors,
      [],
      `${engineName} page errors detected: ${pageErrors.join(" | ")}`,
    );
  }

  await page.close();
  console.log(`PASS ${engineName}: ${routeGroup} probe`);
}

async function runShopProbe(browser) {
  for (const testCase of supplementalCases) {
    const page = await createStorefrontPage(browser, {
      viewport: { width: testCase.width, height: testCase.height },
    });
    await configure(page, testCase.lang, testCase.theme);

    const response = await page.goto(`${baseURL}/shop`, { waitUntil: "load" });
    assert.ok(response && response.status() < 400, `${engineName} /shop: failed to load`);
    await assertDocumentMode(page, testCase, "/shop");

    const card = page
      .locator('[data-testid="product-card"]:visible, .product-list-card:visible')
      .first();
    await card.waitFor({ state: "visible", timeout: 10000 });
    await assertViewportHealth(
      page,
      `${engineName} ${testCase.width}px ${testCase.lang}/${testCase.theme} /shop`,
      true,
    );
    await page.close();
  }

  console.log(`PASS ${engineName}: shop product-card probe`);
}

async function runModeProbe(browser) {
  const cases = routeGroup.startsWith("overflow-mobile-en")
    ? [supplementalCases[0]]
    : routeGroup === "overflow-mobile-ar"
      ? [supplementalCases[1]]
      : routeGroup === "overflow-desktop-en"
        ? [supplementalCases[2]]
        : supplementalCases;

  for (const testCase of cases) {
    const page = await createStorefrontPage(browser, {
      viewport: { width: testCase.width, height: testCase.height },
    });
    await configure(page, testCase.lang, testCase.theme);

    const response = await page.goto(`${baseURL}/`, { waitUntil: "load" });
    assert.ok(response && response.status() < 400, `${engineName} /: failed to load`);

    if (routeGroup.endsWith("no-ticker")) {
      await page.addStyleTag({
        content: '[data-testid="homepage-promo-ticker"] { display: none !important; }',
      });
    }

    const isolationStyles = {
      "overflow-mobile-en-no-chrome":
        '.mobile-top-bar, .mobile-top-bar + div, [data-testid="bottom-nav"] { display: none !important; }',
      "overflow-mobile-en-no-hero":
        '[data-testid="homepage-promo-ticker"], [data-testid="home-hero"] { display: none !important; }',
      "overflow-mobile-en-no-navigation-sections":
        '[data-testid="category-section"], [data-testid="top-brands"] { display: none !important; }',
      "overflow-mobile-en-no-deferred":
        '[data-testid="best-sellers"], [data-testid="deals-section"], [data-testid="new-items"], [data-testid="brand-showcases"], [data-testid="benefits-bar"], [data-testid="trust-benefits-rail"], section[aria-labelledby="recently-viewed"], section[aria-labelledby="why-shop"] { display: none !important; }',
      "overflow-mobile-en-no-hero-content":
        '[data-testid="home-hero-content"] { display: none !important; }',
      "overflow-mobile-en-no-hero-dots":
        '[data-testid="home-hero-dots"] { display: none !important; }',
      "overflow-mobile-en-static-hero-parts":
        ".hero-scene[data-free] .hero-scene-part { position: static !important; inset: auto !important; transform: none !important; }",
      "overflow-mobile-en-no-hero-buttons": ".hero-scene-buttons-row { display: none !important; }",
      "overflow-mobile-en-no-hero-container": ".hero-scene { container-type: normal !important; }",
      "overflow-mobile-en-contain-hero": ".hero-scene { contain: layout paint !important; }",
      "overflow-mobile-en-hide-hero-scene": ".hero-scene { display: none !important; }",
    };

    const isolationStyle = isolationStyles[routeGroup];
    if (isolationStyle) {
      await page.addStyleTag({ content: isolationStyle });
    }

    const overflowOnly = routeGroup === "overflow" || routeGroup.startsWith("overflow-");

    if (!overflowOnly) {
      await assertDocumentMode(page, testCase, "/");
    }

    if (routeGroup !== "document") {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      assert.equal(
        overflow,
        false,
        `${engineName} ${testCase.width}px ${testCase.lang}/${testCase.theme}: overflow`,
      );
    }
    await page.close();
  }

  console.log(`PASS ${engineName}: mode and RTL probe`);
}

async function runRoutes(browser) {
  const routes = routeGroups[routeGroup] ?? routeGroups.all;
  const page = await createStorefrontPage(browser, { viewport: { width: 390, height: 844 } });
  await configure(page, "en", "light");
  for (const route of routes) {
    const response = await page.goto(`${baseURL}${route}`, { waitUntil: "load" });
    assert.ok(response && response.status() < 400, `${engineName} ${route}: failed route smoke`);
    await page.waitForTimeout(140);
    await assertViewportHealth(page, `${engineName} critical route ${route}`);
  }

  if (routeGroup === "catalog" || routeGroup === "product" || routeGroup === "all") {
    const shopResponse = await page.goto(`${baseURL}/shop`, { waitUntil: "load" });
    assert.ok(
      shopResponse && shopResponse.status() < 400,
      `${engineName} /shop: failed product discovery`,
    );
    const productLink = page.locator('a[href^="/product/"]:visible').first();
    await productLink.waitFor({ state: "visible", timeout: 10000 });
    const href = await productLink.getAttribute("href");
    assert.ok(href?.startsWith("/product/"), `${engineName}: no live product detail link found`);

    const productResponse = await page.goto(`${baseURL}${href}`, { waitUntil: "load" });
    assert.ok(
      productResponse && productResponse.status() < 400,
      `${engineName} ${href}: failed live product detail smoke`,
    );
    await page.waitForTimeout(140);
    await assertViewportHealth(page, `${engineName} live product route ${href}`);

    if (routeGroup === "product") {
      const productCases = [
        { width: 320, height: 700 },
        { width: 390, height: 844 },
        { width: 430, height: 932 },
      ];

      for (const testCase of productCases) {
        await page.setViewportSize(testCase);
        const responsiveProduct = await page.goto(`${baseURL}${href}`, { waitUntil: "load" });
        assert.ok(
          responsiveProduct && responsiveProduct.status() < 400,
          `${engineName} ${testCase.width}px ${href}: failed product load`,
        );
        await page.waitForTimeout(140);
        await assertViewportHealth(
          page,
          `${engineName} ${testCase.width}px live product route ${href}`,
        );

        const bottomNav = page.getByTestId("bottom-nav");
        await bottomNav.waitFor({ state: "visible", timeout: 5000 });
        const navBox = await bottomNav.boundingBox();
        assert.ok(navBox, `${engineName} ${testCase.width}px: navigation has no box`);
        assert.equal(await page.getByTestId("product-purchase-bar").count(), 0,
          `${engineName} ${testCase.width}px: product page shows a redundant purchase bar`);
        assert.ok(Math.abs(navBox.y + navBox.height - testCase.height) <= 1,
          `${engineName} ${testCase.width}px: mobile navigation must sit at the viewport bottom`);
      }
    }
  }

  await page.close();
  console.log(`PASS ${engineName}: ${routeGroup} route smoke checks`);
}

async function checkBrandNavigation(browser) {
  for (const width of [412, 1280]) {
    const page = await createStorefrontPage(browser, {
      viewport: { width, height: 900 },
      hasTouch: width === 412,
    });
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    try {
      await page.goto(`${baseURL}/brands`, { waitUntil: "networkidle" });
      const link = page.locator('main a[href="/brand/samsung"]');
      await link.waitFor({ state: "visible", timeout: 8000 });
      const documents = [];
      page.on("request", (request) => {
        if (request.resourceType() === "document") documents.push(request.url());
      });
      // The brand's own products, and for a small brand those of other brands
      // in the same category: one read each, none repeated on a second visit.
      const reads = [];
      const ownReads = () => reads.filter((ids) => ids.includes("fixture-product-1,"));
      await page.route("**/rest/v1/store_products?*", async (route) => {
        const query = new URL(route.request().url()).searchParams;
        if (query.has("id") && query.get("select")?.includes("images:store_product_images")) {
          reads.push(query.get("id"));
          await held;
        }
        await route.fallback();
      });
      const activate = () => width === 412 ? link.tap() : link.click();
      await activate();
      // Hold the data response instead of depending on runner or network speed.
      await page.locator("main [aria-busy=true]").waitFor({ state: "visible", timeout: 5000 });
      assert.equal(await page.locator('[role="progressbar"]').count() > 0, true);
      release();
      const heading = page.locator("main h1").filter({ hasText: /Samsung/i });
      await heading.waitFor({ state: "visible", timeout: 8000 });
      const related = page.getByTestId("brand-related");
      await related.waitFor({ state: "visible", timeout: 8000 });
      assert.equal(ownReads().length, 1);
      assert.equal(reads.length, 2);
      await page.goBack();
      await link.waitFor({ state: "visible", timeout: 8000 });
      await activate();
      await heading.waitFor({ state: "visible", timeout: 8000 });
      await related.waitFor({ state: "visible", timeout: 8000 });
      assert.equal(reads.length, 2, "returning to the same brand should reuse its products");
      assert.deepEqual(documents, [], "brand navigation must stay in the same document");
      console.log(`PASS brand navigation ${width}px, two visits, ${reads.length} scoped reads`);
    } finally {
      release();
      await page.close();
    }
  }
}

// The server already sent the first products: they stay on screen, with the
// real store count, however long the browser takes to read the catalogue.
async function checkShopKeepsProducts(browser) {
  const page = await createStorefrontPage(browser, { viewport: { width: 390, height: 844 } });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  try {
    await page.route("**/rest/v1/store_products?*", async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto(`${baseURL}/shop`, { waitUntil: "domcontentloaded" });
    const state = () =>
      page.evaluate(() => ({
        cards: document.querySelectorAll("main article").length,
        all: document.querySelector('[data-testid="catalog-quick-bar"] [aria-pressed="true"]')?.getAttribute("aria-label"),
        top: Math.round(document.querySelector("main article")?.getBoundingClientRect().top ?? -1),
      }));
    const first = await state();
    assert.ok(first.cards > 0, "the server sends the first products");
    await page.getByTestId("shop-catalog-load-state").waitFor({ state: "visible", timeout: 8000 });
    for (let i = 0; i < 20; i++) {
      assert.deepEqual(await state(), first, "products must not vanish or move while loading");
      await page.waitForTimeout(100);
    }
    release();
    await page.getByTestId("shop-catalog-load-state").waitFor({ state: "detached", timeout: 8000 });
    const last = await state();
    assert.equal(last.all, first.all, "the store count is right from the first paint");
    assert.equal(last.top, first.top, "the list must not jump when loading ends");
    console.log("PASS shop keeps its products while the catalogue loads");
  } finally {
    release();
    await page.close();
  }
}

// A choice outside the strip is scrolled into it, in both directions.
async function checkQuickStrip(browser) {
  for (const language of ["en", "ar"]) {
    const page = await createStorefrontPage(browser, { viewport: { width: 320, height: 700 } });
    try {
      await page.addInitScript((value) => localStorage.setItem("space-cell-language", value), language);
      await page.goto(`${baseURL}/shop`, { waitUntil: "networkidle" });
      const strip = page.locator('[data-testid="catalog-quick-bar"] [role="group"]');
      const inside = () =>
        strip.evaluate((el) => {
          const item = el.querySelector('[aria-pressed="true"]').getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return item.left >= box.left - 1 && item.right <= box.right + 1;
        });
      assert.equal(await strip.evaluate((el) => el.scrollWidth > el.clientWidth), true);
      const start = language === "ar" ? "right" : "left";
      const end = language === "ar" ? "left" : "right";
      assert.equal(await strip.getAttribute(`data-more-${end}`), "");
      assert.equal(await strip.getAttribute(`data-more-${start}`), null);
      // Twice each way: the router puts a strip that was moved back in its old place.
      for (const index of [-1, 1, -1]) {
        const label = await strip
          .getByRole("button")
          .nth(index)
          .evaluate((el) => (el.click(), el.getAttribute("aria-label")));
        await page.waitForTimeout(900);
        assert.equal(await inside(), true, `${language}: the tapped choice ${label} is in view`);
      }
      await page.reload({ waitUntil: "networkidle" });
      assert.equal(await inside(), true, `${language}: a shared link shows its choice`);
      assert.equal(await strip.getAttribute(`data-more-${start}`), "");
    } finally {
      await page.close();
    }
  }
  console.log("PASS quick strip keeps the choice in view, en and ar");
}

const browser = await launcher.launch({ headless: true });
try {
  if (suite === "all" && engineName === "chromium" && process.env.SPACE_CALL_VISUAL_FIXTURES !== "0") {
    await checkBrandNavigation(browser);
  }
  if (suite === "lists" || suite === "all") await checkShopKeepsProducts(browser);
  if (suite === "lists" || suite === "all") await checkQuickStrip(browser);
  if (suite === "all") await runQuickViewChecks(browser, baseURL);
  if (suite === "all") {
    const loadingPage = await createStorefrontPage(browser, {
      viewport: { width: 390, height: 844 },
    });
    await loadingPage.goto(`${baseURL}/`, { waitUntil: "load" });
    await loadingPage.locator(".store-layout").evaluate((layout) => {
      const placeholder = document.createElement("div");
      placeholder.className = "shimmer";
      placeholder.dataset.testid = "motion-check";
      layout.appendChild(placeholder);
    });
    const animation = () =>
      loadingPage
        .locator('[data-testid="motion-check"]')
        .evaluate((element) => getComputedStyle(element, "::after").animationName);
    await loadingPage.emulateMedia({ reducedMotion: "no-preference" });
    assert.equal(await animation(), "shimmer", "loading shimmer should animate normally");
    await loadingPage.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await animation(), "none", "loading shimmer must respect reduced motion");
    await loadingPage.close();
  }
  if (suite === "responsive" || suite === "all") await runResponsive(browser);
  if (suite === "probe") await runProbe(browser);
  if (suite === "shop") await runShopProbe(browser);
  if (suite === "mode") await runModeProbe(browser);
  if (engineName === "chromium" && (suite === "routes" || suite === "all")) {
    await runRoutes(browser);
  }
} finally {
  await browser.close();
}
