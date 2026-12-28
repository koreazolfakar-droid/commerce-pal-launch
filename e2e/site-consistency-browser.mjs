// Production-preview layout regression. Fixtures intercept reads and never write
// to the live shop. Geometry checks are direction-independent and use actual DOM.
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";
import { createStorefrontPage } from "./helpers/storefront-fixture-fetch.mjs";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const base = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const executablePath = process.env.SPACE_CALL_CHROMIUM_EXECUTABLE;
const browser = await chromium.launch({
  headless: true,
  ...(executablePath ? { executablePath } : {}),
});
const cases = [
  { width: 320, height: 780, lang: "ar", theme: "light" },
  { width: 390, height: 844, lang: "en", theme: "light" },
  { width: 412, height: 915, lang: "ar", theme: "dark" },
  { width: 768, height: 1024, lang: "en", theme: "dark" },
  { width: 1280, height: 900, lang: "ar", theme: "light" },
  { width: 1440, height: 900, lang: "en", theme: "dark" },
];

async function checkFits(locator, label, parent) {
  const bounds = await parent.boundingBox();
  assert.ok(bounds, label + ": missing containing row");
  for (const control of await locator.all()) {
    if (!(await control.isVisible())) continue;
    const box = await control.boundingBox();
    assert.ok(box, label + ": missing control box");
    assert.ok(
      box.x >= bounds.x - 1 && box.x + box.width <= bounds.x + bounds.width + 1,
      label + ": control escapes row",
    );
    assert.ok(
      box.y >= bounds.y - 2 && box.y + box.height <= bounds.y + bounds.height + 2,
      label + ": control escapes row vertically",
    );
  }
}

try {
  for (const { width, height, lang, theme } of cases) {
    const page = await createStorefrontPage(browser, { viewport: { width, height } });
    await page.addInitScript(
      ({ lang, theme }) => {
        localStorage.setItem("space-cell-language", lang);
        localStorage.setItem("space-cell:theme", theme);
      },
      { lang, theme },
    );
    for (const route of [
      "/",
      "/shop",
      "/categories",
      "/brands",
      "/collections",
      "/cart",
      "/checkout",
      "/product/fixture-phone-1",
      "/wishlist",
      "/help",
      "/repairs",
    ]) {
      await page.goto(base + route, { waitUntil: "load" });
      const main = page.locator(".store-layout > main");
      await main.waitFor();
      const nav = width < 1024 ? page.locator(".bottom-nav") : page.locator(".store-header-row");
      await nav.waitFor();
      // The nav localizes once hydration is complete (SSR initially uses English).
      if (width < 1024)
        await page.waitForFunction(
          ({ lang }) =>
            document.querySelector(".bottom-nav")?.getAttribute("aria-label") ===
            (lang === "ar" ? "التنقل الرئيسي" : "Main navigation"),
          { lang },
        );
      await page.waitForFunction(
        ({ lang, theme }) =>
          document.documentElement.dir === (lang === "ar" ? "rtl" : "ltr") &&
          document.documentElement.classList.contains("dark") === (theme === "dark"),
        { lang, theme },
      );
      await page.evaluate(() => document.fonts.ready);
      const label = `${width}px ${lang} ${theme} ${route}`;
      const metrics = await page.evaluate(() => {
        const frame = document.querySelector(
          ".store-layout > main > :is(.store-page-shell, .catalog-page, .home-page, .section-shell)",
        );
        return {
          width: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          gutter: frame && parseFloat(getComputedStyle(frame).paddingInlineStart),
          dir: document.documentElement.dir,
          dark: document.documentElement.classList.contains("dark"),
          mainCount: document.querySelectorAll("main").length,
          strokeWidths: [
            ...document.querySelectorAll(".store-layout :is(header, .bottom-nav) svg.lucide"),
          ]
            .filter((e) => e.getBoundingClientRect().width > 0)
            .map((e) => getComputedStyle(e).strokeWidth),
        };
      });
      assert.ok(metrics.scrollWidth <= width + 1, label + ": horizontal overflow");
      assert.equal(metrics.mainCount, 1, label + ": one main landmark");
      assert.equal(metrics.dir, lang === "ar" ? "rtl" : "ltr", label + ": direction");
      assert.equal(metrics.dark, theme === "dark", label + ": theme");
      assert.equal(metrics.gutter, width >= 768 ? 24 : 16, label + ": shared page gutter");
      assert.ok(
        metrics.strokeWidths.every((value) => parseFloat(value) === 1.5),
        label + ": inconsistent header/icon stroke",
      );
      if (route === "/") {
        // Below-the-fold home sections intentionally use content-visibility.
        // Scroll the real rail into the viewport before measuring its children.
        const rails = page.locator(".home-rail-section:has(> .home-section-header > a)");
        await rails.first().waitFor();
        for (const rail of await rails.all()) {
          await rail.scrollIntoViewIfNeeded();
          const header = rail.locator(":scope > .home-section-header");
          await header.waitFor();
          await checkFits(header.locator("h2, a"), label, header);
          const link = await header.locator("a").boundingBox();
          assert.ok(link && link.height >= 44, label + ": home rail touch target");
        }
      }
      if (route === "/shop") {
        const toolbar = page.locator(".catalog-action-row");
        await checkFits(toolbar.locator("button, select"), label, toolbar);
        const sort = await toolbar.locator("select").boundingBox();
        assert.ok(sort.height >= 44, label + ": sort touch target");
        const cards = page.locator(".catalog-card-footer");
        assert.ok(await cards.count(), label + ": missing catalog");
        for (const card of await cards.all()) await checkFits(card.locator("button"), label, card);
      }
    }
    await page.close();
    console.log(`PASS storefront ${width}px ${lang} ${theme} (11 routes)`);
  }
} finally {
  await browser.close();
}

// Exercise authenticated, fixture-backed dashboard pages, including the list
// filter row which used to hide controls off-screen on narrow phones.
const dashboard = await createDashboardBrowser();
try {
  const page = await dashboard.context.newPage();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 850 });
    for (const route of ["/dashboard/products", "/dashboard/customers", "/dashboard/orders"]) {
      await page.goto(base + route, { waitUntil: "load" });
      await page.locator(".dashboard-main h1").first().waitFor({ timeout: 30000 });
      const label = `dashboard ${width}px ${route}`;
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        true,
        label + ": page overflow",
      );
      if (route === "/dashboard/products") {
        const create = page.getByRole("button", { name: "Add product", exact: true });
        assert.equal(await create.count(), 1, label + ": duplicate create action");
        await checkFits(create, label, page.locator(".dashboard-page-actions"));
      }
      const filters = page.locator(".sc-list-filters").first();
      if (await filters.count()) await checkFits(filters.locator("select, button"), label, filters);
    }
    console.log(`PASS dashboard ${width}px (3 list routes)`);
  }
} finally {
  await dashboard.browser.close();
}
