// The products list: several brands at once, removable filters, the grid,
// choosing on phones, and price and stock changes for several products.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const prices = [];
const stocks = [];
let refusePrice = "";
let refuseStock = false;

function fixtures(url, request) {
  const rpc = url.pathname.match(/\/rpc\/(\w+)$/)?.[1];
  const args = rpc ? request.postDataJSON() : null;
  if (rpc === "save_store_advanced_variants") {
    prices.push(args);
    if (refusePrice && args.p_batch[0].p_sku === refusePrice)
      return { status: 400, json: { message: "invalid variant price or stock" } };
    return { json: [] };
  }
  if (rpc === "set_store_inventory_stock_v2") {
    stocks.push(args);
    if (refuseStock)
      return {
        status: 409,
        json: { message: "Inventory changed in another session. Refresh and try again." },
      };
    return { json: [{ new_stock: args.p_stock }] };
  }
  return dashboardSampleData(url, request);
}

const { browser, context } = await createDashboardBrowser({ fixtures });
const errors = [];
try {
  await context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/dashboard/products`);
  const rows = page.locator(".sc-table tbody tr");
  await rows.first().waitFor();
  const all = await rows.count();

  // Two brands together, each filter with its own way out.
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("checkbox", { name: "Samsung", exact: true }).check();
  const samsung = await rows.count();
  await page.getByRole("checkbox", { name: "Apple", exact: true }).check();
  assert.ok((await rows.count()) > samsung && (await rows.count()) < all);
  assert.equal(new URL(page.url()).searchParams.get("brand").split(",").length, 2);
  await page.keyboard.press("Escape");
  await page.getByText("Brand: Samsung, Apple").waitFor();
  await page.getByRole("button", { name: "Remove this filter" }).click();
  await page.waitForURL((url) => !url.searchParams.has("brand"));
  assert.equal(await rows.count(), all);

  // Prices: a preview first, then one request per product with its own rows.
  await page.getByRole("checkbox", { name: /^Select product: Galaxy S25/ }).check();
  await page.getByRole("checkbox", { name: /^Select product: Redmi/ }).check();
  await page.getByRole("button", { name: "Edit price", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit price" });
  await dialog.getByRole("button", { name: "Lower %", exact: true }).click();
  await dialog.getByRole("spinbutton").fill("10");
  await dialog.getByText("$1,034.10").waitFor();
  assert.equal(prices.length, 0, "nothing is saved before the button");
  refusePrice = "SC-1002";
  await dialog.getByRole("button", { name: "Change 2 prices" }).click();
  await dialog.getByText("invalid variant price or stock").waitFor();
  await dialog.getByText("Saved", { exact: true }).waitFor();
  assert.equal(prices.length, 2);
  assert.equal(prices[0].p_batch[0].p_price, 1034.1);
  assert.equal(prices[0].p_batch[0].stockBaseline, prices[0].p_batch[0].p_stock);
  refusePrice = "";
  await dialog.getByRole("button", { name: "Change 1 prices" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(prices.length, 3, "only the refused product is sent again");

  // Stock: only the counted versions are sent, each with the count it was read at.
  await page.getByRole("button", { name: "Edit stock", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Edit stock" });
  await sheet.getByRole("spinbutton", { name: /Redmi/ }).fill("15");
  refuseStock = true;
  await sheet.getByRole("button", { name: "Save 1 changes" }).click();
  await sheet.getByText("Stock now: 9.").waitFor();
  assert.equal(await sheet.getByRole("spinbutton", { name: /Redmi/ }).inputValue(), "15");
  refuseStock = false;
  stocks.length = 0;
  await page.mouse.click(5, 5);
  assert.ok(await sheet.isVisible(), "a press outside keeps the typed counts");
  await sheet.getByRole("button", { name: "Save 1 changes" }).click();
  await sheet.waitFor({ state: "detached" });
  assert.equal(stocks.length, 1);
  assert.equal(stocks[0].p_stock, 15);
  assert.equal(stocks[0].p_expected_stock, 9);

  assert.equal(
    await page.evaluate(() => document.activeElement?.textContent?.trim()),
    "Edit stock",
    "the keyboard goes back to where it was",
  );

  // A price that would round to nothing is never offered.
  await page.getByRole("button", { name: "Edit price", exact: true }).click();
  await dialog.getByRole("button", { name: "One price", exact: true }).click();
  await dialog.getByRole("spinbutton").fill("0.001");
  assert.ok(await dialog.getByRole("button", { name: "Change 0 prices" }).isDisabled());
  await page.keyboard.press("Escape");

  // Status asks first; the grid is remembered.
  await page.getByRole("button", { name: "Change status", exact: true }).click();
  await page.getByRole("menuitem", { name: "Move to draft" }).click();
  const confirm = page.getByRole("dialog", { name: "Confirm product status update" });
  await confirm.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByRole("button", { name: "Clear selection", exact: true }).click();
  await page.getByRole("button", { name: "Grid", exact: true }).click();
  await page.locator(".sc-product-grid").waitFor();
  await page.reload();
  await page.locator(".sc-product-grid > li").first().waitFor();
  await page.getByRole("button", { name: "List", exact: true }).click();

  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Import products" })
    .getByLabel("Product CSV file")
    .waitFor();
  await page.keyboard.press("Escape");

  // Phones: nothing to tick until "Select", then the same actions.
  await page.setViewportSize({ width: 390, height: 844 });
  const tick = page.getByRole("checkbox", { name: /^Select product: Galaxy S25/ });
  assert.equal(await tick.count(), 0);
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await tick.check();
  await page.getByRole("button", { name: "Edit price", exact: true }).click();
  await page.getByRole("dialog", { name: "Edit price" }).getByRole("spinbutton").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await tick.count(), 0);
  await page.getByRole("button", { name: /^Actions for Galaxy S25/ }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).waitFor();
  await page.keyboard.press("Escape");
  const fits = await page.evaluate(
    () => document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth,
  );
  assert.ok(fits, "no sideways scrolling on phones");
  assert.deepEqual(errors, []);
  console.log("Products checks passed: brands, chips, bulk price and stock, grid, import, phones.");
} finally {
  await browser.close();
}
