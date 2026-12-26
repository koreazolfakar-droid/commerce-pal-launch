// Pictures of the home page brand sections for a pull request: phone and
// desktop, Arabic and English, against the live catalogue (read only).
// Usage: node e2e/home-shelf-screenshots.mjs <base-url> <out-dir>
// It only takes pictures and measures; it asserts nothing, because live data changes.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const [baseURL = "http://127.0.0.1:4173", outDir = "/tmp/home-shelf-shots"] = process.argv.slice(2);
const cases = [
  { name: "phone-ar", width: 390, height: 844, lang: "ar", mobile: true },
  { name: "phone-en", width: 390, height: 844, lang: "en", mobile: true },
  { name: "desktop-ar", width: 1440, height: 1000, lang: "ar", mobile: false },
  { name: "desktop-en", width: 1440, height: 1000, lang: "en", mobile: false },
];

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
const metrics = {};
try {
  for (const item of cases) {
    const context = await browser.newContext({
      viewport: { width: item.width, height: item.height },
      deviceScaleFactor: 2,
      isMobile: item.mobile,
      hasTouch: item.mobile,
    });
    await context.addInitScript((language) => {
      localStorage.setItem("space-cell-language", language);
      localStorage.setItem("space-cell:theme", "light");
    }, item.lang);
    const page = await context.newPage();
    await page.goto(new URL("/", baseURL).href, { waitUntil: "domcontentloaded" });
    const shelves = page.locator('[data-testid="brand-showcases"] section[data-facet-kind]');
    await shelves.first().waitFor({ state: "visible", timeout: 45_000 });
    // Bring the first section with a banner (else the first section) under the header.
    const withBanner = page
      .locator('[data-testid="brand-showcases"] section[data-facet-kind]:has(img[width="1200"])')
      .first();
    const target = (await withBanner.count()) ? withBanner : shelves.first();
    await target.evaluate((node) => node.scrollIntoView({ block: "start" }));
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(1_500);
    await target.evaluate((node) => node.scrollIntoView({ block: "start" }));
    await page.evaluate(() => window.scrollBy(0, -90));
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(outDir, `${item.name}.png`) });
    // A small copy too, for reading the pictures back from the job log.
    await page.screenshot({ path: join(outDir, `${item.name}.jpg`), type: "jpeg", quality: 80 });
    // The same section on its own, so before and after line up whatever the scroll.
    await target.screenshot({
      path: join(outDir, `${item.name}-section.jpg`),
      type: "jpeg",
      quality: 80,
    });
    metrics[item.name] = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="brand-showcases"] section[data-facet-kind]')]
        .slice(0, 4)
        .map((section) => ({
          section: section.querySelector("h2")?.textContent?.trim(),
          height: Math.round(section.getBoundingClientRect().height),
        })),
    );
    await context.close();
  }
} finally {
  await browser.close();
}
await writeFile(join(outDir, "metrics.json"), JSON.stringify(metrics, null, 2));
console.log(JSON.stringify(metrics, null, 2));
