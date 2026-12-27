// Pictures of the shopping path for a pull request: a product page, the cart,
// checkout and an Arabic search, on phone and desktop, in Arabic and English,
// against the live catalogue (read only: items go into a local cart, no order
// is placed and nobody signs in).
// Usage: node e2e/checkout-screenshots.mjs <base-url> <out-dir>
// It only takes pictures; it asserts nothing, because live data changes.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [baseURL = "http://127.0.0.1:4173", outDir = "/tmp/checkout-shots"] = process.argv.slice(2);
const cases = [
  { name: "phone-ar", width: 390, height: 844, lang: "ar", mobile: true },
  { name: "phone-en", width: 390, height: 844, lang: "en", mobile: true },
  { name: "desktop-ar", width: 1440, height: 1000, lang: "ar", mobile: false },
  { name: "desktop-en", width: 1440, height: 1000, lang: "en", mobile: false },
  { name: "phone-en-dark", width: 390, height: 844, lang: "en", mobile: true, theme: "dark" },
];
const products = [
  { key: "cable", handle: "anker-322-usb-c-to-usb-c-nylon-cable-60w-6ft" },
  { key: "iphone", handle: "apple-iphone-18-pro-max" },
  { key: "iphone16e", handle: "apple-iphone-16e" },
];

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1_500);
}

async function shot(page, name, fullPage = false) {
  await page.screenshot({ path: join(outDir, `${name}.jpg`), type: "jpeg", quality: 70, fullPage });
}

try {
  for (const item of cases) {
    const context = await browser.newContext({
      viewport: { width: item.width, height: item.height },
      deviceScaleFactor: 1,
      isMobile: item.mobile,
      hasTouch: item.mobile,
    });
    await context.addInitScript(
      ([language, theme]) => {
        localStorage.setItem("space-cell-language", language);
        localStorage.setItem("space-cell:theme", theme);
      },
      [item.lang, item.theme ?? "light"],
    );
    const page = await context.newPage();

    for (const product of products) {
      try {
        await page.goto(new URL(`/product/${product.handle}`, baseURL).href, {
          waitUntil: "domcontentloaded",
        });
        const buyBox = page.locator('[data-testid="product-buy-box"]');
        await buyBox.waitFor({ state: "visible", timeout: 45_000 });
        await settle(page);
        await shot(page, `${item.name}-product-${product.key}`);
        // The buy box on its own: colour name, price, delivery line.
        await buyBox.screenshot({
          path: join(outDir, `${item.name}-product-${product.key}-buybox.jpg`),
          type: "jpeg",
          quality: 70,
        });
        // The new layout names the button; the old one had it first in the row.
        const named = page.locator('[data-testid="product-add-to-cart"]');
        const add = (await named.count())
          ? named
          : page.locator('[data-testid="product-purchase-actions"] button').first();
        if (await add.isEnabled().catch(() => false)) {
          await add.click();
          await page.waitForTimeout(1_200);
          // The buttons once the item is in the cart.
          await buyBox.screenshot({
            path: join(outDir, `${item.name}-product-${product.key}-buybox-added.jpg`),
            type: "jpeg",
            quality: 70,
          });
          // Where minus at one removes the item: the buttons after it, then add it back.
          const remove = page.locator(
            '[data-testid="product-quantity"] button[aria-label="Remove item"], [data-testid="product-quantity"] button[aria-label="إزالة المنتج"]',
          );
          if (await remove.count()) {
            await remove.first().click();
            await page.waitForTimeout(1_200);
            await buyBox.screenshot({
              path: join(outDir, `${item.name}-product-${product.key}-buybox-removed.jpg`),
              type: "jpeg",
              quality: 70,
            });
            await named.click();
            await page.waitForTimeout(1_200);
          }
        }
        if (item.mobile) {
          // Scrolled past the buttons: the quick-buy bar, where the page has one.
          await page.locator('[data-testid="product-information"]').scrollIntoViewIfNeeded();
          await page.mouse.wheel(0, 400);
          await page.waitForTimeout(600);
          await shot(page, `${item.name}-product-${product.key}-scrolled`);
        }
      } catch (error) {
        console.warn(`${item.name} ${product.key}: ${error.message}`);
      }
    }

    for (const [label, path, full] of [
      ["cart", "/cart", true],
      ["checkout", "/checkout", true],
      ["search-iphone", "/search?q=" + encodeURIComponent("ايفون"), false],
    ]) {
      try {
        await page.goto(new URL(path, baseURL).href, { waitUntil: "domcontentloaded" });
        await page.locator("main").first().waitFor({ state: "visible", timeout: 45_000 });
        await settle(page);
        await shot(page, `${item.name}-${label}`, full);
      } catch (error) {
        console.warn(`${item.name} ${label}: ${error.message}`);
      }
    }
    await context.close();
  }
} finally {
  await browser.close();
}
console.log("checkout screenshots done");
