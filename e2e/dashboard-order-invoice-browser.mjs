// One order and one invoice as pages, and the invoices list: every change with
// a refused answer first, the locks of a counter sale, print, and phones.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const calls = [];
const changed = new Map(); // what the "server" keeps for an order or an invoice
let refuse = ""; // the next change is answered with this error
let listFails = false;

const body = (answer) => JSON.parse(answer.body);
const withJson = (answer, json) => ({ ...answer, body: JSON.stringify(json) });
const keep = (id, change) => changed.set(id, { ...changed.get(id), ...change });
const CHANGES = {
  update_store_order_status: (args) => keep(args.p_order_id, { status: args.p_status }),
  update_store_order_payment_status: (args) =>
    keep(args.p_order_id, { payment_status: args.p_payment_status }),
  update_store_order_delivery: (args) =>
    keep(args.p_order_id, {
      delivery_type: args.p_delivery_type,
      shipping_total: args.p_shipping_total,
    }),
  process_dashboard_order_serial: () => {},
  activate_store_order_warranty: () => {},
  record_invoice_payment: (args) => keep(args.p_invoice_id, { status: "paid", paidTotal: 341 }),
  void_invoice: (args) => keep(args.p_invoice_id, { status: "void" }),
  pos_create_return: (args) =>
    keep(args.p_payload.invoice_id, { status: "refunded", creditedTotal: 243.99 }),
};
const INVOICE_CHANGES = ["record_invoice_payment", "void_invoice", "pos_create_return"];

function fixtures(url, request) {
  const rpc = url.pathname.match(/\/rpc\/(\w+)$/)?.[1];
  const args = rpc ? (request.postDataJSON() ?? {}) : {};
  if (rpc in CHANGES) {
    calls.push([rpc, args]);
    if (refuse) {
      const message = refuse;
      refuse = "";
      return { status: 400, json: { code: "P0001", message } };
    }
    CHANGES[rpc](args);
    if (!INVOICE_CHANGES.includes(rpc)) return { json: { version: 2 } };
    return fixtures(new URL(url.href.replace(rpc, "get_invoice")), {
      method: () => "POST",
      headers: () => ({}),
      postDataJSON: () => ({ p_invoice_id: args.p_invoice_id ?? args.p_payload.invoice_id }),
    });
  }
  if (rpc === "list_invoices") {
    calls.push([rpc, args]);
    if (listFails) return { status: 500, json: { message: "Failed to fetch" } };
  }
  const sample = dashboardSampleData(url, request);
  if (rpc === "list_invoices") return withJson(sample, { ...body(sample), total: 30 });
  if (rpc === "get_invoice" && body(sample))
    return withJson(sample, { ...body(sample), ...changed.get(args.p_invoice_id) });
  if (url.pathname.endsWith("/store_orders") && url.searchParams.has("id")) {
    const row = body(sample);
    const one = Array.isArray(row) ? row[0] : row;
    const next = one && { ...one, ...changed.get(one.id) };
    return withJson(sample, Array.isArray(row) ? (next ? [next] : []) : next);
  }
  return sample;
}

const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
const errors = [];
const last = (name) => calls.findLast(([called]) => called === name)?.[1];
const count = (name) => calls.filter(([called]) => called === name).length;
try {
  await context.route(/maps\.google\.com/, (route) => route.fulfill({ body: "map" }));
  await context.addInitScript(() => {
    localStorage.setItem("spacecall-language", "en");
    window.printed = [];
    window.print = () => window.printed.push(document.documentElement.dataset.billingPrint);
  });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(error.message));
  const button = (name, root = page) => root.getByRole("button", { name, exact: true });
  const toast = (text) => page.locator("[data-sonner-toast]", { hasText: text }).first().waitFor();
  const refused = async (press, name, code = "order_version_conflict") => {
    const before = count(name);
    refuse = code;
    await press();
    await page.locator("[data-sonner-toast][data-type=error]").first().waitFor();
    // The message may still be the one before: the request itself is what counts.
    for (let wait = 0; wait < 50 && count(name) === before; wait += 1)
      await page.waitForTimeout(100);
    assert.equal(count(name), before + 1, `${name} was sent once`);
  };
  const menu = async (name) => {
    await button("More order actions").click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };

  // ---------------------------------------------------------- a new order
  await page.setViewportSize({ width: 1440, height: 900 });
  keep(uuid(601), { delivery_location: { latitude: 33.8938, longitude: 35.5018, accuracy: 20 } });
  await page.goto(`${origin}/dashboard/orders?payment=unpaid`);
  await page.locator(".sc-side").getByRole("button", { name: "More order actions" }).click();
  await page.getByRole("menuitem", { name: "Open full order" }).click();
  await page.getByRole("heading", { name: "Order #60336-23430", level: 1 }).waitFor();
  assert.equal(await page.getByRole("list", { name: "Order stages" }).locator("li").count(), 7);
  assert.equal(
    await page.getByRole("link", { name: "Galaxy S25 Ultra 256GB" }).getAttribute("href"),
    `/dashboard/products/${uuid(301)}`,
  );
  await page.getByText("1 earlier order").waitFor();
  assert.match(
    await page.getByRole("link", { name: "Rami Haddad" }).getAttribute("href"),
    /customers\?search=%2B96170000101/,
  );
  await page.getByTitle("Delivery map").waitFor();
  assert.match(
    await page.getByTestId("order-location-directions").getAttribute("href"),
    /destination=33\.893800/,
  );
  await page.getByTestId("order-location-copy").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "33.893800, 35.501800");
  await menu("Copy order #");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "60336-23430");

  // Delivery fee: off until something changes, refused, then saved.
  const save = button("Save delivery");
  assert.ok(await save.isDisabled());
  await page.getByLabel("Fee", { exact: true }).fill("5.5");
  await refused(() => save.click(), "update_store_order_delivery", "order_invoice_issued");
  await toast("already has an invoice");
  await save.click();
  await toast("Delivery fee updated.");
  assert.deepEqual(last("update_store_order_delivery"), {
    p_order_id: uuid(601),
    p_delivery_type: "paid",
    p_shipping_total: 5.5,
    p_expected_version: 1,
  });
  await page.getByRole("combobox", { name: "Type" }).selectOption("free");
  await save.click();
  await toast("Free delivery applied.");

  // The next step: a refused answer keeps the stage.
  const confirm = button("Confirm order");
  await refused(() => confirm.click(), "update_store_order_status");
  await confirm.click();
  await button("Start processing").waitFor();
  assert.equal(last("update_store_order_status").p_status, "confirmed");

  // Payment: asks first, then the list of allowed changes.
  const status = page.getByLabel("Payment status", { exact: true });
  await button("Record payment").click();
  const asks = page.getByRole("dialog");
  await button("Cancel", asks).click();
  assert.equal(count("update_store_order_payment_status"), 0);
  await refused(() => status.selectOption("paid"), "update_store_order_payment_status");
  assert.equal(await status.inputValue(), "unpaid");
  await button("Record payment").click();
  await button("Record payment", asks).click();
  await toast("Payment status changed to Paid.");
  await asks.waitFor({ state: "detached" });
  assert.deepEqual(
    await status.locator("option").evaluateAll((all) => all.map((option) => option.value)),
    ["paid", "partially_refunded", "refunded"],
  );
  assert.equal(await page.getByLabel("Fee", { exact: true }).count(), 0, "the fee is locked");

  // Cancel asks; a refused answer leaves the question open.
  await menu("Cancel order");
  await refused(() => button("Cancel order", asks).click(), "update_store_order_status");
  await button("Cancel order", asks).click();
  await page.getByText("This order was cancelled").waitFor();
  assert.equal(await page.locator(".sc-od-bar").count(), 0, "nothing left to do");

  // Back to the list with its filter.
  await page.getByRole("link", { name: "Back to list" }).click();
  await page.waitForURL(/\/dashboard\/orders\?payment=unpaid$/);

  // ------------------------------------------------------- devices, warranty
  await page.goto(`${origin}/dashboard/orders/${uuid(603)}`);
  const scan = page.getByLabel("Scan IMEI or serial number");
  await scan.fill("356789100000212");
  await refused(() => scan.press("Enter"), "process_dashboard_order_serial", "serial_mismatch");
  assert.equal(await scan.inputValue(), "356789100000212", "the scan stays to correct");
  await button("Verify device").click();
  await page.waitForFunction(() => !document.querySelector(".sc-od-inline-form input")?.value);
  assert.equal(last("process_dashboard_order_serial").p_return, false);

  // Delivered: the invoice file, warranty, returned device, and no "done" before payment.
  await page.goto(`${origin}/dashboard/orders/${uuid(605)}`);
  await page.getByLabel("Activation date").fill("2026-12-20");
  await refused(() => button("Activate warranty").click(), "activate_store_order_warranty", "x");
  await button("Activate warranty").click();
  await status.selectOption("refunded");
  await toast("Payment status changed to Refunded.");
  await page.getByLabel("Scan IMEI or serial number").fill("356789100000441");
  await button("Restock verified return").click();
  await page.waitForFunction(() => !document.querySelector(".sc-od-inline-form input[dir]"));
  assert.equal(last("process_dashboard_order_serial").p_return, true);
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    button("Download invoice").click(),
  ]);
  assert.match(file.suggestedFilename(), /\.pdf$/);
  keep(uuid(605), { payment_status: "unpaid" });
  await menu("Refresh");
  await page.getByText("Mark the payment as paid before completing").waitFor();
  assert.ok(await button("Mark DONE").isDisabled());

  // A counter sale: payment and delivery only through its invoice.
  keep(uuid(602), { source: "pos" });
  await page.goto(`${origin}/dashboard/orders/${uuid(602)}`);
  await page.getByText("This is a POS sale.").first().waitFor();
  assert.ok(await status.isDisabled());
  assert.equal(await button("Record payment").count(), 0);
  assert.equal(await save.count(), 0);

  await page.goto(`${origin}/dashboard/orders/${uuid(999)}`);
  await page.getByText("Order not found.").waitFor();

  // --------------------------------------------------------- invoices list
  await page.goto(`${origin}/dashboard/invoices`);
  const rows = page.locator(".sc-table tbody tr");
  await rows.first().waitFor();
  await button("Unpaid", page.getByRole("navigation", { name: "Status" })).click();
  await page.waitForURL(/status=unpaid/);
  await page.getByRole("combobox", { name: "Type" }).selectOption("invoice");
  await page.getByRole("combobox", { name: "Channel" }).selectOption("web");
  await page.getByLabel("From", { exact: true }).fill("2020-01-01");
  await page.getByLabel("To", { exact: true }).fill("2030-01-01");
  await page.locator(".sc-search input:visible").fill("rami");
  await page.waitForURL(/search=rami/);
  await page.waitForTimeout(500);
  const asked = last("list_invoices");
  assert.equal(asked.p_search, "rami");
  assert.equal(asked.p_kind, "invoice");
  assert.equal(asked.p_status, "unpaid");
  assert.equal(asked.p_channel, "web");
  const hours = (Date.parse(asked.p_to) - Date.parse("2030-01-01T00:00:00")) / 3_600_000;
  assert.equal(hours, 24, "the last day counts in full");
  await page.getByRole("link", { name: "INV-000148" }).click();
  await page.getByRole("heading", { name: "INV-000148", level: 1 }).waitFor();
  await page.goBack();
  await page.waitForURL(/search=rami/);
  await rows.first().waitFor();
  assert.equal(await rows.count(), 1, "back finds the same list");
  await button("Clear filters").click();
  await page.waitForURL((url) => !url.search);
  await button("Next").click();
  await page.waitForURL(/page=2/);
  await page.waitForTimeout(200);
  assert.equal(last("list_invoices").p_offset, 25);
  await button("Previous").click();
  await page.waitForURL((url) => !url.search);
  listFails = true;
  await button("Refresh").click();
  await page.getByRole("alert").getByText("Connection lost").waitFor();
  listFails = false;
  await button("Retry").click();
  await rows.first().waitFor();

  // ------------------------------------------------------------ one invoice
  await rows.filter({ hasText: "INV-000147" }).click();
  await button("Record payment").click();
  const pay = page.getByRole("dialog", { name: "Record payment" });
  assert.ok(await button("Save payment", pay).isDisabled());
  await pay.getByRole("radio", { name: "Whish" }).click();
  await pay.getByPlaceholder("Reference (optional)").fill("WH-1");
  await button("Add", pay).click();
  await page.mouse.click(5, 5);
  assert.ok(await pay.isVisible(), "a press outside keeps the payment");
  await refused(
    () => button("Save payment", pay).click(),
    "record_invoice_payment",
    "admin_required",
  );
  await button("Save payment", pay).click();
  await pay.waitFor({ state: "detached" });
  assert.deepEqual(last("record_invoice_payment"), {
    p_invoice_id: uuid(1102),
    p_payments: [{ method: "whish", currency: "USD", amount: 141, reference: "WH-1" }],
    p_shift_id: null,
  });
  await page.locator(".sc-pill", { hasText: "Paid" }).first().waitFor();

  // Print follows the chosen paper; the preview's words follow its language.
  await button("Print").click();
  await page.waitForFunction(() => window.printed.at(-1) === "a4");
  await page.getByRole("radio", { name: "Receipt 80mm" }).click();
  await page.getByRole("radio", { name: "عربي" }).click();
  await page.locator('.billing-preview .billing-doc--receipt[dir="rtl"]').waitFor();
  await button("Print").click();
  await page.waitForFunction(() => window.printed.at(-1) === "receipt");

  // Return: the last piece only, a reason, and the exact amount.
  await page.goto(`${origin}/dashboard/invoices/${uuid(1104)}`);
  await button("Return items").click();
  const back = page.getByRole("dialog", { name: "Return from INV-000145" });
  await back.getByRole("button", { name: "Increase" }).last().click();
  assert.ok(await button("Continue", back).isDisabled());
  await back.getByLabel("Reason").fill("Did not fit");
  await button("Continue", back).click();
  assert.ok(await button("Confirm return", back).isDisabled());
  await button("Add", back).click();
  await refused(
    () => button("Confirm return", back).click(),
    "pos_create_return",
    "admin_required",
  );
  const key = last("pos_create_return").p_payload.idempotency_key;
  await button("Confirm return", back).click();
  await back.waitFor({ state: "detached" });
  const sent = last("pos_create_return").p_payload;
  assert.equal(sent.idempotency_key, key, "a retry can never return twice");
  assert.equal(sent.restock, true);
  assert.equal(sent.refunds[0].amount, 24.99);
  await page.getByRole("link", { name: /CN-000009/ }).click();
  await page.getByRole("heading", { name: "CN-000009", level: 1 }).waitFor();
  await page.getByRole("link", { name: /Original invoice/ }).waitFor();

  await page.goto(`${origin}/dashboard/invoices/${uuid(1101)}`);
  await button("More invoice actions").click();
  await page.getByRole("menuitem", { name: "Void", exact: true }).click();
  const stop = page.getByRole("dialog", { name: "Void invoice" });
  await stop.getByLabel("Reason").fill("Entered twice");
  await refused(() => page.keyboard.press("Enter"), "void_invoice", "invoice_not_voidable");
  await button("Void invoice", stop).click();
  await stop.waitFor({ state: "detached" });
  assert.equal(last("void_invoice").p_reason, "Entered twice");
  assert.equal(await button("Record payment").count(), 0);

  // -------------------------------------------------------------- phones
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [`orders/${uuid(604)}`, `invoices/${uuid(1106)}`, "invoices"]) {
    await page.goto(`${origin}/dashboard/${path}`);
    await page.locator("#dashboard-main h1").first().waitFor({ state: "attached" });
    await page.waitForTimeout(400);
    const view = await page.evaluate(() => ({
      fits: document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth,
      bar: document.querySelector(".sc-od-bar")?.getBoundingClientRect().bottom,
    }));
    assert.ok(view.fits, `${path}: no sideways scrolling`);
    if (path !== "invoices") assert.equal(view.bar, 844, `${path}: the buttons stay at the bottom`);
  }
  const kind = page.getByRole("combobox", { name: "Type" });
  assert.equal(await kind.isVisible(), false);
  await button("Filters").click();
  await kind.selectOption("credit_note");
  await page.waitForURL(/type=credit_note/);
  await page.locator(".si-rows a").first().click();
  await page.waitForURL(`**/invoices/${uuid(1103)}`);
  await button("All invoices").click();
  await page.waitForURL(/\/invoices\?type=credit_note$/);

  assert.deepEqual(errors, []);
  console.log("Order and invoice checks passed: steps, payment, fee, devices, returns, phones.");
} finally {
  await browser.close();
}
