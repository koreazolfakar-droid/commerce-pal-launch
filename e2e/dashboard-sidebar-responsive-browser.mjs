import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const { browser, context } = await createDashboardBrowser();
const page = await context.newPage();

const firstLogo = origin + "/__dashboard-brand-fixture/first.svg";
const secondLogo = origin + "/__dashboard-brand-fixture/second.svg";
let configuredLogo = firstLogo;
await page.route("**/functions/v1/public-cms*", (route) =>
  route.fulfill({ json: { settings: { logo_url: configuredLogo } } }),
);
await page.route("**/__dashboard-brand-fixture/*.svg", (route) =>
  route.fulfill({
    contentType: "image/svg+xml",
    body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="12" fill="#2563eb"/></svg>',
  }),
);

async function assertLogo(src, selector = "#dashboard-sidebar-navigation .dashboard-brand-image") {
  const logo = page.locator(selector);
  await logo.waitFor({ state: "visible" });
  await page.waitForFunction(
    ({ selector, expected }) => {
      const images = [...document.querySelectorAll(selector)];
      return images.length > 0 && images.every((image) =>
        image.getAttribute("src") === expected && image.complete && image.naturalWidth > 0,
      );
    },
    { selector, expected: src },
  );
  assert.equal(await logo.evaluate((image) => getComputedStyle(image).objectFit), "contain");
}

// Wide screens have no top bar: the brand and search sit at the top of the
// sidebar. Below 1024px the top bar shows the logo, the page and search.
async function assertHeaderBrand(src) {
  const wide = (page.viewportSize()?.width ?? 0) >= 1024;
  if (wide) {
    await assertLogo(src, "#dashboard-sidebar-navigation .dashboard-brand-row .dashboard-brand-image");
    const search = page.locator(".dashboard-sidebar-search");
    assert.ok(await search.isVisible(), "search stays visible");
    assert.ok((await search.boundingBox()).width >= 40, "search stays touchable");
    return;
  }
  await assertLogo(src, ".dashboard-header .dashboard-brand-image");
  const header = page.locator(".dashboard-header");
  assert.ok(await header.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), "header overflows");
  const search = header.locator('button[aria-label="Search workspace"]');
  assert.ok(await search.isVisible(), "search stays visible");
  const box = await search.boundingBox();
  assert.ok(box.width >= 44 && box.height >= 44, "search stays touchable (44px)");
}

try {
  for (const width of [1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(origin + "/dashboard");
    const sidebar = page.locator("#dashboard-sidebar-navigation.sidebar-polished");
    await sidebar.waitFor({ state: "visible" });
    await assertLogo(firstLogo);
    await assertHeaderBrand(firstLogo);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector(".dashboard-theme-scope");
      const nav = document.querySelector(".dashboard-sidebar.sidebar-polished");
      const main = document.querySelector(".dashboard-desktop-content").getBoundingClientRect();
      const rect = nav.getBoundingClientRect();
      return {
        width: rect.width, contentWidth: main.width, viewport: window.innerWidth,
        scrollOverflow: nav.scrollWidth > nav.clientWidth + 1,
        columns: getComputedStyle(shell).gridTemplateColumns,
      };
    });
    const limit = 245;
    assert.ok(metrics.width >= 200 && metrics.width <= limit,
      "sidebar too wide at " + width + "px: " + metrics.width);
    assert.ok(metrics.contentWidth > width * 0.62,
      "main content squeezed at " + width + "px: " + metrics.contentWidth);
    assert.equal(metrics.scrollOverflow, false, "sidebar overflows at " + width + "px");
    assert.ok(metrics.columns.split(/\s+/).length >= 2, "integrated grid missing at " + width);
    const active = sidebar.locator('[aria-current="page"]');
    await active.first().waitFor();
    assert.ok(await active.count() >= 1, "current route not visible at " + width);

    if (width === 1280) {
      await sidebar.getByRole("button", { name: "Collapse navigation" }).click();
      assert.equal(await page.locator(".dashboard-theme-scope").getAttribute("data-sidebar-collapsed"), "true");
      assert.ok(Math.abs((await sidebar.boundingBox()).width - 64) <= 2, "compact rail width");
      await page.reload();
      await sidebar.waitFor({ state: "visible" });
      assert.equal(await page.locator(".dashboard-theme-scope").getAttribute("data-sidebar-collapsed"), "true",
        "compact preference persists after reload");
      assert.equal(await sidebar.getByRole("button", { name: "Users" }).count(), 0,
        "editor role must never gain admin-only navigation in compact mode");
      await sidebar.getByRole("button", { name: "Expand navigation" }).click();
      assert.notEqual(await page.locator(".dashboard-theme-scope").getAttribute("data-sidebar-collapsed"), "true");
    }

    // Inventory and other long pages scroll the document. The sidebar must
    // stay pinned to the viewport instead of leaving an empty white column.
    const scrolled = await page.evaluate(async () => {
      const shell = document.querySelector(".dashboard-theme-scope");
      if (!shell) throw new Error("Dashboard shell not mounted");
      // Force a tall page at the shell level: a child page may use its own
      // content scroller or Suspense container and not increase body height.
      const originalMinHeight = shell.style.minHeight;
      shell.style.minHeight = "2600px";
      window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const bounds = document.querySelector("#dashboard-sidebar-navigation").getBoundingClientRect();
      const result = {
        scrollY: window.scrollY,
        shellTop: shell.getBoundingClientRect().top,
        shellScrollY: shell.scrollTop,
        shellHeight: shell.getBoundingClientRect().height,
        documentHeight: document.documentElement.scrollHeight,
        top: bounds.top,
        bottom: bounds.bottom,
        height: bounds.height,
        viewportHeight: window.innerHeight,
        horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
      shell.style.minHeight = originalMinHeight;
      window.scrollTo({ top: 0, behavior: "instant" });
      return result;
    });
    assert.ok(scrolled.scrollY >= 300, "long document must scroll at " + width + "px: " + JSON.stringify(scrolled));
    assert.ok(Math.abs(scrolled.top) <= 2,
      "sidebar scrolled away with the document at " + width + "px: " + JSON.stringify(scrolled));
    assert.ok(scrolled.bottom >= scrolled.viewportHeight - 2,
      "sidebar ends above the bottom of the screen at " + width + "px: " + JSON.stringify(scrolled));
    assert.equal(scrolled.horizontalOverflow, false, "horizontal overflow after scrolling at " + width);
  }

  // Phones, tablets and phones in "desktop site" mode (~980px) all use the
  // bottom bar plus a drawer opened from "More".
  for (const width of [320, 390, 820, 980]) {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(origin + "/dashboard");
    const sidebar = page.locator("#dashboard-sidebar-navigation.sidebar-polished");
    await assertHeaderBrand(firstLogo);
    // The drawer opens from "More" in the bottom bar.
    await page.getByRole("button", { name: "More", exact: true }).click();
    assert.equal(await sidebar.getAttribute("role"), "dialog");
    await assertLogo(firstLogo);
    const metrics = await sidebar.evaluate(el => ({
      width: el.getBoundingClientRect().width,
      left: el.getBoundingClientRect().left,
      right: el.getBoundingClientRect().right,
      scrollOverflow: el.scrollWidth > el.clientWidth + 1,
    }));
    assert.ok(metrics.width <= Math.min(width * 0.88 + 2, 322), "drawer too wide at " + width);
    assert.ok(metrics.left >= -1 && metrics.right <= width + 1);
    assert.equal(metrics.scrollOverflow, false, "mobile sidebar overflows at " + width);
    // Groups show their first items; "+N" opens the rest.
    const groups = sidebar.locator(".dashboard-sidebar-more");
    const expanded = await groups.first().getAttribute("aria-expanded");
    await groups.first().click();
    assert.notEqual(await groups.first().getAttribute("aria-expanded"), expanded);
    await groups.first().click();
    const messages = sidebar.getByRole("button", { name: "Messages", exact: true });
    assert.equal(await messages.count(), 1, "drawer contains one inbox destination");
    await messages.click();
    await page.waitForURL(url => url.pathname === "/dashboard/messages");
    await page.goto(origin + "/dashboard");
    await page.getByRole("button", { name: "More", exact: true }).click();
    await sidebar.getByRole("button", { name: "All products", exact: true }).click();
    await page.waitForURL(url => url.pathname === "/dashboard/products");
    assert.equal(await sidebar.getAttribute("role"), null, "drawer should close");
  }
  // The same refresh event is dispatched when the settings page saves branding.
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(origin + "/dashboard");
  await page.getByRole("button", { name: "More", exact: true }).click();
  await assertLogo(firstLogo);
  configuredLogo = secondLogo;
  await page.evaluate(() => window.dispatchEvent(new Event("space-call:storefront-refresh")));
  await assertLogo(secondLogo);
  await assertHeaderBrand(secondLogo);
  configuredLogo = origin + "/__dashboard-brand-broken.svg";
  await page.route("**/__dashboard-brand-broken.svg", (route) => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event("space-call:storefront-refresh")));
  await assertLogo("/logo.svg");
  await assertHeaderBrand("/logo.svg");
  configuredLogo = "";
  await page.evaluate(() => window.dispatchEvent(new Event("space-call:storefront-refresh")));
  await assertLogo("/logo.svg");
  await assertHeaderBrand("/logo.svg");

  console.log(JSON.stringify({ passed: [
    "configured logo in desktop and mobile header and sidebar, refreshed logo, broken logo fallback",
    "compact desktop sidebar", "drawer navigation at 320, 390, 820 and 980",
    "navigation groups", "products route", "active route", "persistent compact desktop rail", "full-height sticky navigation during long-page scrolling",
  ] }));
} finally {
  await browser.close();
}
