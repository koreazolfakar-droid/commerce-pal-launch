import { products } from "./catalog-fixture.mjs";
import { createStorefrontPage } from "./helpers/storefront-fixture-fetch.mjs";
import assert from "node:assert/strict";
import { chromium } from "@playwright/test";

const baseURL = process.env.E2E_BASE_URL ?? "http://127.0.0.1:4173";
const cases = [
  { width: 320, height: 568 },
  { width: 360, height: 740 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 430, height: 932 },
  { width: 768, height: 1024 },
];
const expectedIds = ["home", "shop", "cart", "orders", "account"];

const browser = await chromium.launch({ headless: true });

async function waitForNav(page) {
  const nav = page.locator('[data-testid="bottom-nav"]');
  await nav.waitFor({ state: "visible" });
  return nav;
}

async function assertActive(page, id) {
  // Routes like /shop finish loading their catalog in the browser and remount the
  // page shell once, so read every item's state in a single synchronous pass.
  const handle = await page.waitForFunction((activeId) => {
    const nodes = [...document.querySelectorAll('[data-testid="bottom-nav"] [data-nav-id]')];
    const snapshot = nodes.map((element) => ({
      id: element.getAttribute("data-nav-id"),
      active: element.getAttribute("data-active"),
      current: element.getAttribute("aria-current"),
      color: getComputedStyle(element).color,
    }));
    const ready = snapshot.some((entry) => entry.id === activeId && entry.active === "true");
    return ready && snapshot.every((entry) => entry.color) ? snapshot : null;
  }, id);
  const items = await handle.jsonValue();
  const item = items.find((candidate) => candidate.id === id);
  assert.ok(item, `${id} should be in the bottom navigation`);
  assert.equal(item.active, "true", `${id} should be active`);
  assert.equal(item.current, "page", `${id} should expose aria-current`);
  assert.ok(item.color, `${id} should have a computed colour`);

  for (const candidate of items) {
    if (candidate.id === id) continue;
    assert.equal(
      candidate.active,
      "false",
      `${candidate.id} should not be active while ${id} is active`,
    );
    assert.equal(
      candidate.current,
      null,
      `${candidate.id} should not expose aria-current while ${id} is active`,
    );
    assert.notEqual(
      candidate.color,
      item.color,
      `${candidate.id} should not look active while ${id} is active`,
    );
  }
}

try {
  for (const testCase of cases) {
    const page = await createStorefrontPage(browser, { viewport: testCase });
    await page.goto(baseURL, { waitUntil: "load" });
    await page.waitForTimeout(250);

    const nav = await waitForNav(page);
    const navMetrics = await nav.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
      };
    });

    assert.ok(navMetrics.left >= -1, `${testCase.width}px: nav starts outside viewport`);
    assert.ok(
      navMetrics.right <= navMetrics.viewportWidth + 1,
      `${testCase.width}px: nav exceeds viewport`,
    );
    assert.ok(
      Math.abs(navMetrics.bottom - navMetrics.viewportHeight) <= 1,
      `${testCase.width}px: nav is not fixed to the viewport bottom`,
    );
    assert.ok(
      navMetrics.scrollWidth <= navMetrics.viewportWidth,
      `${testCase.width}px: horizontal overflow detected`,
    );

    const brand = page.getByTestId("mobile-brand");
    const brandBox = await brand.boundingBox();
    assert.ok(brandBox, `${testCase.width}px: mobile brand is missing`);
    const brandCenter = brandBox.x + brandBox.width / 2;
    assert.ok(
      Math.abs(brandCenter - navMetrics.viewportWidth / 2) <= 2,
      `${testCase.width}px: mobile brand is not visually centered`,
    );

    const items = nav.locator("[data-nav-id]");
    assert.equal(await items.count(), 5, `${testCase.width}px: expected five navigation items`);

    for (let index = 0; index < expectedIds.length; index += 1) {
      const item = items.nth(index);
      assert.equal(
        await item.getAttribute("data-nav-id"),
        expectedIds[index],
        `${testCase.width}px: navigation order changed`,
      );
      const box = await item.boundingBox();
      assert.ok(box, `${testCase.width}px: missing touch target for ${expectedIds[index]}`);
      assert.ok(box.width >= 44, `${testCase.width}px: ${expectedIds[index]} target is too narrow`);
      assert.ok(box.height >= 44, `${testCase.width}px: ${expectedIds[index]} target is too short`);
      assert.ok(
        (await item.getAttribute("aria-label"))?.trim(),
        `${testCase.width}px: ${expectedIds[index]} is missing aria-label`,
      );
    }

    await assertActive(page, "home");
    console.log(`PASS ${testCase.width}px: layout, touch targets, active state and overflow`);
    await page.close();
  }

  const routingPage = await createStorefrontPage(browser, {
    viewport: { width: 390, height: 844 },
  });
  await routingPage.goto(`${baseURL}/my-orders`, { waitUntil: "load" });
  await waitForNav(routingPage);
  await assertActive(routingPage, "orders");
  await routingPage.reload({ waitUntil: "load" });
  await assertActive(routingPage, "orders");

  await routingPage.goto(`${baseURL}/cart`, { waitUntil: "load" });
  await assertActive(routingPage, "cart");

  await routingPage.goto(`${baseURL}/shop`, { waitUntil: "load" });
  await assertActive(routingPage, "shop");
  await routingPage.goto(`${baseURL}/categories`, { waitUntil: "load" });
  await assertActive(routingPage, "shop");
  await routingPage.goto(`${baseURL}/account`, { waitUntil: "load" });
  await assertActive(routingPage, "account");

  // Search stays in the top bar and chat lives under Account, so neither repeats here.
  for (const id of ["search", "chat"]) {
    assert.equal(
      await routingPage.locator(`[data-testid="bottom-nav"] [data-nav-id="${id}"]`).count(),
      0,
      `bottom navigation should not include ${id}`,
    );
  }
  assert.equal(
    await routingPage.getByTestId("support-chat-launcher").isVisible(),
    false,
    "the floating chat launcher should be hidden while the bottom navigation is shown",
  );

  // The current tab is marked by a short top indicator, not a boxed pill.
  const indicator = await routingPage
    .locator('[data-testid="bottom-nav"] [data-nav-id="account"]')
    .evaluate((element) => {
      const before = getComputedStyle(element, "::before");
      const icon = getComputedStyle(element.querySelector(".bottom-nav__icon"));
      return {
        transform: before.transform,
        height: before.height,
        iconBackground: icon.backgroundColor,
        iconShadow: icon.boxShadow,
      };
    });
  assert.equal(indicator.height, "2px", "active indicator should be a thin bar");
  assert.notEqual(indicator.transform, "matrix(0, 0, 0, 1, 0, 0)", "active indicator is hidden");
  assert.equal(
    indicator.iconBackground,
    "rgba(0, 0, 0, 0)",
    "active icon should not sit in a pill",
  );
  assert.equal(indicator.iconShadow, "none", "active icon should not have a shadow");

  await routingPage.goto(baseURL, { waitUntil: "load" });
  await routingPage.locator('[data-testid="bottom-nav"] [data-nav-id="home"]').click();
  await routingPage.waitForURL(`${baseURL}/`);
  await routingPage.evaluate(() => window.scrollTo(0, 500));
  await routingPage.locator('[data-testid="bottom-nav"] [data-nav-id="home"]').click();
  await routingPage.waitForFunction(() => window.scrollY === 0, undefined, { timeout: 3000 });
  assert.equal(
    await routingPage.evaluate(() => window.scrollY),
    0,
    "tapping Home while already home should return to the top",
  );

  await routingPage.evaluate(() => document.documentElement.classList.add("dark"));
  const darkBackground = await routingPage
    .locator('[data-testid="bottom-nav"]')
    .evaluate((element) => getComputedStyle(element).backgroundColor);
  assert.notEqual(darkBackground, "rgba(0, 0, 0, 0)", "dark mode nav background is transparent");
  await routingPage.close();

  const badgePage = await createStorefrontPage(browser, { viewport: { width: 360, height: 740 } });
  const badgeItems = products.slice(0, 6).map((product) => {
    const variant = product.node.variants.edges[0].node;
    return {
      lineId: null,
      product,
      variantId: variant.id,
      variantTitle: variant.title,
      price: variant.price,
      quantity: 20,
      selectedOptions: variant.selectedOptions,
    };
  });
  await badgePage.addInitScript((items) => {
    localStorage.setItem("space-call-cart", JSON.stringify({ state: { items }, version: 0 }));
  }, badgeItems);
  await badgePage.goto(baseURL, { waitUntil: "load" });
  const badge = badgePage.locator('[data-testid="bottom-nav-cart-badge"]');
  await badge.waitFor({ state: "visible" });
  assert.equal((await badge.textContent())?.trim(), "99+", "cart badge should cap counts at 99+");
  assert.match(
    (await badgePage.locator('[data-nav-id="cart"]').getAttribute("aria-label")) ?? "",
    /120 items/,
    "cart tab should announce how many items are in the cart",
  );
  await badgePage.close();

  const rtlPage = await createStorefrontPage(browser, { viewport: { width: 360, height: 740 } });
  await rtlPage.addInitScript(() => localStorage.setItem("space-cell-language", "ar"));
  await rtlPage.goto(baseURL, { waitUntil: "load" });
  await waitForNav(rtlPage);
  const rtlOverflow = await rtlPage.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  assert.equal(rtlOverflow, false, "Arabic/RTL bottom navigation causes horizontal overflow");
  const rtlOrder = await rtlPage
    .locator('[data-testid="bottom-nav"] [data-nav-id]')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().left));
  assert.ok(
    rtlOrder.every((left, index) => index === 0 || left < rtlOrder[index - 1]),
    "Arabic navigation should run right-to-left (Home on the right)",
  );
  await rtlPage.close();

  console.log("PASS routing, refresh/back, shop/account, cart badge, dark mode and RTL checks");
} finally {
  await browser.close();
}
