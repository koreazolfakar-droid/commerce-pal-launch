// The orders list and the order beside it: stages, filters, the next step,
// payment, cancel, export, and an order that must never change by itself.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const calls = [];
let newest = null; // an order that arrives while the page is open
let refuse = null; // the server's next answer to a status change

function fixtures(url, request) {
  const rpc = url.pathname.match(/\/rpc\/(\w+)$/)?.[1];
  if (rpc === "update_store_order_status" || rpc === "update_store_order_payment_status") {
    calls.push([rpc, request.postDataJSON()]);
    if (refuse) {
      const answer = { status: 400, json: { code: "P0001", message: refuse } };
      refuse = null;
      return answer;
    }
    return { json: { id: request.postDataJSON().p_order_id, version: 2 } };
  }
  const sample = dashboardSampleData(url, request);
  if (url.pathname.endsWith("/store_orders") && !url.searchParams.has("id")) {
    calls.push(["list", url.searchParams]);
    const list = JSON.parse(sample.body);
    if (newest && list.length)
      return { ...sample, body: JSON.stringify([newest(list[0]), ...list]) };
  }
  return sample;
}

const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
const errors = [];
try {
  await context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/dashboard/orders`);

  const panel = page.locator(".sc-side");
  const title = panel.locator(".sc-side-title");
  await title.getByText("#60336-23430").waitFor();
  const rows = page.locator(".sc-table tbody tr");
  assert.equal(await rows.count(), 6);

  // A new order arrives on top. The panel keeps the order it showed.
  newest = (order) => ({
    ...order,
    id: "00000000-0000-4000-8000-000000000999",
    order_number: "99999-00001",
    public_order_number: "99999-00001",
  });
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await rows.filter({ hasText: "99999-00001" }).waitFor();
  assert.equal((await title.textContent()).trim(), "#60336-23430", "the shown order stays");
  newest = null;

  // The next step sends the version it was read at.
  await panel.getByRole("button", { name: "Confirm order", exact: true }).click();
  await page.waitForFunction(() => document.body.textContent.includes("marked Confirmed"));
  let call = calls.findLast(([name]) => name === "update_store_order_status")[1];
  assert.equal(call.p_status, "confirmed");
  assert.equal(call.p_expected_version, 1);

  // Payment and cancel ask first.
  await panel.getByRole("button", { name: "Record payment", exact: true }).click();
  assert.ok(!calls.some(([name]) => name === "update_store_order_payment_status"));
  await page
    .getByRole("alertdialog")
    .or(page.getByRole("dialog"))
    .getByRole("button", { name: "Record payment", exact: true })
    .click();
  await page.waitForFunction(() =>
    document.body.textContent.includes("Payment status changed to Paid"),
  );
  call = calls.findLast(([name]) => name === "update_store_order_payment_status")[1];
  assert.equal(call.p_payment_status, "paid");

  const more = panel.getByRole("button", { name: "More order actions" });
  await more.click();
  await page.keyboard.press("Escape");
  assert.equal(await more.getAttribute("aria-expanded"), "false");
  await more.click();
  await panel.getByRole("menuitem", { name: "Cancel order" }).click();
  refuse = "order_version_conflict";
  await page
    .getByRole("alertdialog")
    .or(page.getByRole("dialog"))
    .getByRole("button", { name: "Cancel order", exact: true })
    .click();
  await page.locator("[data-sonner-toast][data-type=error]").first().waitFor();

  // An invoice exists after delivery only; before it the button says so.
  await panel.getByRole("button", { name: "Invoice", exact: true }).click();
  await page.getByText("The invoice is ready once the order is delivered.").first().waitFor();

  // Another row, from the keyboard.
  await page.getByRole("button", { name: "Order #60336-23434" }).focus();
  await page.keyboard.press("Enter");
  await title.getByText("#60336-23434").waitFor();

  // Stages filter and let go; payment, delivery and sort reach the request.
  const stage = page.getByRole("navigation", { name: "Order status" }).getByRole("button", {
    name: /^Ready/,
  });
  await stage.click();
  await page.waitForURL(/status=ready/);
  assert.equal(await stage.getAttribute("aria-pressed"), "true");
  await stage.click();
  await page.waitForURL((url) => !url.searchParams.has("status"));
  await page.getByLabel("Payment status", { exact: true }).selectOption("unpaid");
  await page.getByLabel("Delivery type", { exact: true }).selectOption("free");
  await page.getByLabel("Sort orders", { exact: true }).selectOption("oldest");
  await page.waitForURL(/payment=unpaid.*delivery=free.*sort=oldest/);
  await page.waitForTimeout(400);
  const asked = calls.findLast(([name]) => name === "list")[1];
  assert.equal(asked.get("payment_status"), "eq.unpaid");
  assert.equal(asked.get("delivery_type"), "eq.free");
  assert.match(asked.get("order"), /created_at\.asc/);
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await page.waitForURL((url) => !url.search);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export", exact: true }).click(),
  ]);
  const csv = await readFile(await download.path(), "utf8");
  assert.match(csv, /Order/);
  assert.match(csv, /60336-23430/);

  // Below 1240px the same press opens the quick view; phones hide the filters
  // behind one button.
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.getByRole("button", { name: "Order #60336-23431" }).click();
  await page.getByRole("dialog").getByText("Open full order").first().waitFor();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  const toggle = page.getByRole("button", { name: "Filters and sorting" });
  const payment = page.getByLabel("Payment status", { exact: true });
  assert.equal(await payment.isVisible(), false);
  await toggle.click();
  await payment.selectOption("paid");
  await page.waitForURL(/payment=paid/);
  await toggle.click();
  assert.equal(await payment.isVisible(), false, "the filter row closes while a filter is on");
  const fits = await page.evaluate(
    () => document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth,
  );
  assert.ok(fits, "no sideways scrolling on phones");
  await page.locator(".sc-card").first().click();
  await page.getByRole("dialog").getByText("Open full order").first().waitFor();
  assert.deepEqual(errors, []);
  console.log("Orders checks passed: panel, next step, payment, cancel, filters, export, phone.");
} finally {
  await browser.close();
}
