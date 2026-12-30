/* Every dashboard page uses the whole area beside the navigation: no centred
 * column with empty sides, no sideways scrolling, and no empty row above the title.
 * Wide screens have no top bar: the page is a panel 8px from the screen's edges with
 * 20px above and 28px beside its content, as in the approved design. */
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const origin = process.env.SPACE_CALL_ORIGIN || "http://127.0.0.1:4173";
const routes = [
  "products",
  "orders",
  "customers",
  "inventory",
  "analytics",
  "settings",
  "billing-settings",
  "homepage",
];
const sizes = [
  { width: 1968, height: 872 },
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
];

const { browser, context } = await createDashboardBrowser();
await context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
const page = await context.newPage();
const failures = [];
try {
  for (const size of sizes) {
    await page.setViewportSize(size);
    for (const route of routes) {
      await page.goto(`${origin}/dashboard/${route}`);
      await page.locator("#dashboard-main h1").first().waitFor();
      const m = await page.evaluate(() => {
        const main = document.querySelector("#dashboard-main");
        const area = document.querySelector(".dashboard-desktop-content");
        const header = document.querySelector(".dashboard-header");
        const box = main.getBoundingClientRect();
        const style = getComputedStyle(main);
        const root = document.scrollingElement;
        return {
          unused: Math.round(area.getBoundingClientRect().width - box.width),
          gutter: Math.round(parseFloat(style.paddingInlineStart)),
          overflow: root.scrollWidth - root.clientWidth,
          titleTop: Math.round(
            main.querySelector("h1").getBoundingClientRect().top -
              header.getBoundingClientRect().bottom,
          ),
        };
      });
      const at = `${route} at ${size.width}px`;
      if (size.width >= 1536) {
        // The content itself, not only the heading, starts right at the panel's top.
        const first = await page.evaluate(() => {
          const top = document.querySelector(".dashboard-header").getBoundingClientRect().bottom;
          const boxes = [...document.querySelectorAll("#dashboard-main *")]
            .map((node) => node.getBoundingClientRect())
            .filter((box) => box.width > 40 && box.height > 10);
          return Math.round(Math.min(...boxes.map((box) => box.top)) - top);
        });
        if (first > 30) failures.push(`${at}: content starts ${first}px down`);
      }
      // A visible scrollbar may take a few pixels of the area.
      if (m.unused > 16) failures.push(`${at}: ${m.unused}px of the content area is unused`);
      if (m.overflow > 0) failures.push(`${at}: scrolls sideways by ${m.overflow}px`);
      if (size.width >= 1024 && m.gutter > 28) failures.push(`${at}: side gutter ${m.gutter}px`);
      if (size.width >= 1024 && m.titleTop > 72)
        failures.push(`${at}: title starts ${m.titleTop}px down`);
    }
  }

  // The Save button leaves its form for the top bar; it must still submit it.
  await context.route("**/rest/v1/rpc/get_billing_settings*", (route) =>
    route.fulfill({
      json: {
        canEdit: true,
        version: 1,
        exchangeRate: 89500,
        secondaryCurrency: "LBP",
        secondaryRounding: 1000,
        taxRate: 0,
        invoicePrefix: "INV",
        creditNotePrefix: "CN",
        maxCashierDiscountPercent: 10,
      },
    }),
  );
  let saved = 0;
  await context.route("**/rest/v1/rpc/update_billing_settings*", (route) => {
    saved += 1;
    return route.fulfill({ json: {} });
  });
  await page.setViewportSize({ width: 1968, height: 872 });
  await page.goto(`${origin}/dashboard/billing-settings`);
  // Page actions sit in the page heading (there is no top bar on wide screens).
  const save = page.locator('.dashboard-page-actions button[type="submit"]').first();
  await save.click();
  await page.waitForTimeout(1500);
  if (!saved) failures.push("billing settings: Save in the page heading did not submit the form");
} finally {
  await browser.close();
}
if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`dashboard page width: ${routes.length} pages × ${sizes.length} sizes passed`);
