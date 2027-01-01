// The register beyond a plain sale: product tiles and the option chooser, the
// cart line's own actions, customer, clear and undo, quick scans, a refused
// sale, cash in/out, closing the shift, returns, and the phone's cart sheet.
// Every save is also answered with an error once: nothing may be lost.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const shots = process.env.SPACE_CALL_POS_SCREENSHOTS || "";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const plain = (text) => text.replace(/[\u2066-\u2069]/g, "").trim();

// One product with three options: two that differ in price and one that is gone.
const option = (n, title, price, stock) => ({
  id: id(n),
  product_id: id(303),
  title,
  sku: `SC-1002-${title}`,
  barcode: null,
  price,
  compare_at_price: null,
  stock_quantity: stock,
  track_inventory: true,
  allow_backorder: false,
  image_url: null,
  is_active: true,
  sort_order: n,
  options: {},
});
const options = [
  option(1301, "Blue", 329, 4),
  option(1302, "Black", 349, 5),
  option(1303, "Green", 329, 0),
];

async function open({ role = "admin", phone = false, lang = "en", settings = {} } = {}) {
  const { browser, context } = await createDashboardBrowser({
    role,
    fixtures: dashboardSampleData,
  });
  context.setDefaultTimeout(8000);
  await context.addInitScript((language) => {
    localStorage.setItem("spacecall-language", language);
    window.prints = 0;
    window.print = () => (window.prints += 1);
  }, lang);
  const calls = [];
  /** RPC name -> the error its next call is answered with. */
  const fail = new Map();
  /** RPC name -> what its calls are answered with instead of the sample data. */
  const answers = new Map();
  let priceNow = 24.99;
  await context.route("**/rest/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const name = url.pathname.split("/").at(-1);
    if (name === "store_product_variants" && request.method() === "GET") {
      const answer = dashboardSampleData(url, request);
      const rows = JSON.parse(answer.body)
        .filter((row) => row.product_id !== id(303))
        .map((row) => (row.id === id(404) ? { ...row, price: priceNow } : row));
      if (rows.length) rows.push(...options);
      return route.fulfill({ ...answer, body: JSON.stringify(rows) });
    }
    if (name === "store_products" && request.method() === "GET") {
      const answer = dashboardSampleData(url, request);
      const rows = JSON.parse(answer.body);
      if (Array.isArray(rows))
        rows.forEach((row) => Object.assign(row, { serial_tracking: row.id === id(301) }));
      return route.fulfill({ ...answer, body: JSON.stringify(rows) });
    }
    if (!url.pathname.includes("/rpc/")) return route.fallback();
    const args = request.postDataJSON() ?? {};
    calls.push([name, args]);
    if (fail.has(name)) {
      const message = fail.get(name);
      fail.delete(name);
      return route.fulfill({ status: 400, json: { message, code: "P0001" } });
    }
    if (name === "get_billing_settings") {
      const answer = dashboardSampleData(url, request);
      return route.fulfill({ json: { ...JSON.parse(answer.body), ...settings } });
    }
    if (answers.has(name)) return route.fulfill({ json: await answers.get(name)(args) });
    return route.fallback();
  });
  const page = await context.newPage();
  page.crashes = [];
  page.on("pageerror", (error) => page.crashes.push(error.message));
  await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
  await page.goto(`${origin}/dashboard/pos`);
  return {
    browser,
    page,
    calls,
    fail,
    answers,
    setPrice: (value) => (priceNow = value),
    of: (name) => calls.filter(([called]) => called === name).map(([, args]) => args),
    total: async () => plain(await page.getByTestId("pos-total").textContent()),
    focused: () =>
      page.waitForFunction(
        () => document.activeElement?.getAttribute("data-testid") === "pos-scan",
      ),
    toast: (text) =>
      page.locator("[data-sonner-toast]").filter({ hasText: text }).first().waitFor(),
  };
}
const sale = (payload, total) => ({
  id: id(1401),
  kind: "invoice",
  number: "INV-000200",
  channel: "pos",
  status: "paid",
  customerName: payload.customer_name ?? "Walk-in customer",
  currency: "USD",
  secondaryCurrency: "LBP",
  exchangeRate: 89500,
  subtotal: total,
  total,
  paidTotal: total,
  issuedAt: new Date().toISOString(),
  version: 1,
  lines: [],
  payments: [],
  creditNotes: [],
});

// ----------------------------------------------------------- the wide screen
{
  const pos = await open();
  const { page, fail, answers, of } = pos;
  try {
    const tile = (name) => page.locator(".sc-pos-tile").filter({ hasText: name });
    const cart = page.getByTestId("pos-cart");
    await tile("Galaxy S25 Ultra").waitFor();
    await pos.focused();

    // Categories narrow the tiles; drafts and archived products are not there.
    const all = await page.locator(".sc-pos-tile").count();
    assert.equal(await tile("UGREEN 100W").count(), 0, "a draft is not for sale");
    await page.getByRole("button", { name: "Chargers", exact: true }).click();
    assert.equal(await page.locator(".sc-pos-tile").count(), 1);
    await page.getByRole("button", { name: "Best sellers", exact: true }).click();
    assert.equal(await page.locator(".sc-pos-tile").count(), 2);
    await page.getByRole("button", { name: "All", exact: true }).click();
    assert.equal(await page.locator(".sc-pos-tile").count(), all);

    // A tile adds its product, twice merges, and the scan box has the focus again.
    await tile("Anker Nano").click();
    await pos.focused();
    await tile("Anker Nano").click();
    assert.equal(await cart.getByRole("textbox", { name: "Quantity" }).inputValue(), "2");
    assert.equal(await pos.total(), "$49.98");

    // Nothing left of a product: it says so and adds nothing.
    await tile("Anker 322").click();
    await pos.toast("out of stock");
    assert.equal(await cart.locator(".sc-pos-line").count(), 1);

    // Several options: the chooser asks which, and one that is gone cannot be chosen.
    await tile("Redmi Note 14").click();
    const chooser = page.getByRole("dialog", { name: "Redmi Note 14 Pro" });
    assert.ok(await chooser.getByRole("button", { name: /Green/ }).isDisabled());
    if (shots) await page.screenshot({ path: `${shots}/pos-options.png` });
    await chooser.getByRole("button", { name: /Black/ }).click();
    await chooser.waitFor({ state: "detached" });
    await pos.focused();
    assert.equal(await pos.total(), "$398.98");

    // The line opens for its discount and for removing it.
    const phoneLine = cart.locator(".sc-pos-line").filter({ hasText: "Redmi" });
    await phoneLine.locator(".sc-pos-line-open").click();
    await phoneLine.getByRole("button", { name: "Discount", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Discount" });
    await dialog.getByRole("radio", { name: "USD" }).click();
    await dialog.getByLabel("Discount value").fill("49");
    await dialog.getByRole("button", { name: "Apply" }).click();
    assert.equal(await pos.total(), "$349.98");
    await phoneLine.getByRole("button", { name: "Discount", exact: true }).click();
    await dialog.getByRole("button", { name: "Remove discount" }).click();
    assert.equal(await pos.total(), "$398.98");
    await phoneLine.getByRole("button", { name: "Remove item" }).click();
    assert.equal(await pos.total(), "$49.98");

    // More than there is in stock stops the sale and says how many there are.
    await cart.getByRole("textbox", { name: "Quantity" }).fill("99");
    await cart.getByText("Only 38 in stock.").waitFor();
    assert.ok(await page.getByTestId("pos-charge").isDisabled());
    await cart.getByRole("textbox", { name: "Quantity" }).fill("2");
    await cart.getByRole("button", { name: "Decrease quantity" }).click();
    assert.equal(await pos.total(), "$24.99");

    // Clearing the cart can be taken back.
    await page.getByRole("button", { name: "Clear cart" }).click();
    await page.getByText("The cart is empty").waitFor();
    await page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" }).click();
    assert.equal(await pos.total(), "$24.99");

    // Two scans in a row while the first is still being looked up: both go in.
    const search = answers.get("pos_catalog_search");
    answers.set("pos_catalog_search", async (args) => {
      if (args.p_query === "SC-1006") await new Promise((resolve) => setTimeout(resolve, 600));
      const url = new URL(`${origin}/rest/v1/rpc/pos_catalog_search`);
      return JSON.parse(dashboardSampleData(url, { postDataJSON: () => args }).body);
    });
    const scan = page.getByTestId("pos-scan");
    for (const code of ["SC-1006", "SC-1003"]) {
      await scan.fill(code);
      await scan.press("Enter");
    }
    await cart.locator(".sc-pos-line").filter({ hasText: "Galaxy Buds3" }).waitFor();
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('[data-testid="pos-cart"] input[aria-label="Quantity"]')]
          .map((input) => input.value)
          .sort()
          .join() === "1,2",
    );
    if (!search) answers.delete("pos_catalog_search");

    // An unknown code stays in the box, selected, so the next scan replaces it.
    await scan.fill("NOPE-1");
    await scan.press("Enter");
    await pos.toast("Nothing matches");
    assert.equal(await scan.inputValue(), "NOPE-1");
    // The search answers with an error: the typed code is not lost either.
    fail.set("pos_catalog_search", "boom");
    await scan.fill("SC-1003");
    await page.waitForTimeout(50);
    await scan.press("Enter");
    await pos.toast("boom");
    await scan.fill("");
    await page.waitForTimeout(400);

    // A phone needs its IMEI: the tile adds it, the sale waits for the number.
    await scan.fill("SC-1000");
    await scan.press("Enter");
    const galaxy = cart.locator(".sc-pos-line").filter({ hasText: "S25 Ultra" });
    await galaxy.getByText("0 of 1 scanned").waitFor();
    assert.ok(await page.getByTestId("pos-charge").isDisabled());
    await galaxy.getByLabel("Serial or IMEI").fill("111");
    await galaxy.getByRole("button", { name: "Check" }).click();
    await pos.toast("not in stock for this product");
    await galaxy.getByLabel("Serial or IMEI").fill("356789100004821");
    await galaxy.getByRole("button", { name: "Check" }).click();
    await galaxy.getByText("35•••••••4821").waitFor();
    assert.ok(await page.getByTestId("pos-charge").isEnabled());
    await scan.fill("356789100004821");
    await scan.press("Enter");
    await pos.toast("already in the cart");
    await galaxy.locator(".sc-pos-line-open").click();
    await galaxy.getByRole("button", { name: "Remove 356789100004821" }).click();
    await galaxy.getByText("0 of 1 scanned").waitFor();
    await galaxy.getByRole("button", { name: "Remove item" }).click();

    // The customer: a known one fills the name, with a tax number and a note.
    await page.getByRole("button", { name: "Choose customer" }).click();
    dialog = page.getByRole("dialog", { name: "Customer" });
    await dialog.getByLabel("Customer tax number").fill("601-22");
    await dialog.getByLabel("Note on the invoice").fill("Gift");
    await dialog.getByLabel("Customer name").fill("Lea");
    await dialog.getByRole("button", { name: /Lea Khoury/ }).click();
    await page.locator(".sc-pos-customer").getByText("Lea Khoury").waitFor();

    // The three pay buttons start with their own way to pay; Transfer and LL are there too.
    for (const [button, method] of [
      ["Whish", "Whish"],
      ["Card", "Card"],
      ["Cash", "Cash USD"],
    ]) {
      await page.locator(".sc-pos-payments").getByRole("button", { name: button }).click();
      dialog = page.getByRole("dialog", { name: "Payment" });
      await dialog.getByRole("radio", { name: method, checked: true }).waitFor();
      assert.equal(await dialog.getByRole("radio", { name: /Transfer|Cash LL/ }).count(), 2);
      assert.equal(await dialog.getByTestId("tender-amount").inputValue(), "268.98");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
    }

    // The price changed meanwhile: the sale is refused and the cart shows the new price.
    await page.keyboard.press("F9");
    dialog = page.getByRole("dialog", { name: "Payment" });
    await dialog.getByTestId("tender-amount").press("Enter");
    pos.setPrice(25.5);
    fail.set("pos_create_sale", "pricing_changed");
    await page.keyboard.press("F9");
    await pos.toast("Prices or tax settings changed");
    await dialog.waitFor({ state: "detached" });
    await page.getByTestId("pos-total").filter({ hasText: "$270.00" }).waitFor();

    // Any other refusal keeps the window and its payments; the retry has the same key.
    await page.locator(".sc-pos-print").click();
    await page.keyboard.press("F9");
    await dialog.getByRole("radio", { name: "Transfer" }).click();
    await dialog.getByLabel("Reference (optional)").fill("TR-9");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    fail.set("pos_create_sale", "insufficient_stock");
    await dialog.getByTestId("pos-complete").click();
    await pos.toast("Not enough stock");
    answers.set("pos_create_sale", ({ p_payload }) => sale(p_payload, 270));
    await dialog.getByTestId("pos-complete").click();
    const receipt = page.getByRole("dialog", { name: "Sale complete" });
    await receipt.waitFor();
    const [, refused, paid] = of("pos_create_sale").map((args) => args.p_payload);
    assert.equal(refused.idempotency_key, paid.idempotency_key, "a retry never charges twice");
    assert.equal(paid.expected_total, 270);
    assert.equal(paid.customer_name, "Lea Khoury");
    assert.equal(paid.customer_tax_number, "601-22");
    assert.equal(paid.notes, "Gift");
    assert.deepEqual(paid.payments, [
      { method: "transfer", currency: "USD", amount: 270, reference: "TR-9" },
    ]);
    await page.waitForFunction(() => window.prints === 1);
    await receipt.getByRole("radio", { name: "A4" }).click();
    await receipt.getByRole("radio", { name: "عربي" }).click();
    await receipt.getByRole("button", { name: "Print" }).click();
    await page.waitForFunction(() => window.prints === 2);
    assert.equal(
      await receipt.getByRole("link", { name: "Open invoice" }).getAttribute("href"),
      `/dashboard/invoices/${id(1401)}`,
    );
    await receipt.getByRole("button", { name: "New sale" }).click();
    await page.getByText("The cart is empty").waitFor();
    await page.locator(".sc-pos-customer").getByText("Walk-in customer").waitFor();
    await pos.focused();

    // Keys: F9 and F4 do nothing on an empty cart; a stray key goes to the scan box.
    await page.keyboard.press("F9");
    await page.keyboard.press("F4");
    assert.equal(await page.getByRole("dialog").count(), 0);
    await page.evaluate(() => document.activeElement.blur());
    await page.keyboard.type("anker");
    assert.equal(await scan.inputValue(), "anker");
    await page.locator("#pos-results").waitFor();
    await page.keyboard.press("Escape");
    await page.locator("#pos-results").waitFor({ state: "detached" });
    await scan.fill("");
    // Space on a focused tile presses the tile; it is not typed into the scan box.
    await tile("Galaxy Buds3").focus();
    await page.keyboard.press("Space");
    await cart.getByText("Galaxy Buds3 Pro").waitFor();
    assert.equal(await scan.inputValue(), "");
    await page.getByRole("button", { name: "Clear cart" }).click();

    // In a long cart the line just added is in view, and so are the total and the pay button.
    await page.evaluate(() => {
      const lines = Array.from({ length: 16 }, (_, index) => ({
        variantId: `v-${index}`,
        productId: `p-${index}`,
        title: `Item ${index}`,
        variantTitle: "",
        sku: "",
        imageUrl: "",
        unitPrice: 1,
        quantity: 1,
        discount: 0,
        serialTracking: false,
        serials: [],
        stock: 9,
        trackInventory: true,
        allowBackorder: false,
      }));
      localStorage.setItem("space-call:pos-cart", JSON.stringify({ lines, cartDiscount: 0 }));
    });
    await page.reload();
    await tile("Anker Nano").click();
    await page.waitForFunction(() => {
      const seen = (element, within) => {
        const box = element.getBoundingClientRect();
        return box.top >= within.top - 1 && box.bottom <= within.bottom + 1;
      };
      const list = document.querySelector('[data-testid="pos-cart"]');
      const added = [...list.children].find((line) => line.textContent.includes("Anker Nano"));
      const screen = { top: 0, bottom: innerHeight };
      return (
        added &&
        seen(added, list.getBoundingClientRect()) &&
        ["pos-total", "pos-charge"].every((name) =>
          seen(document.querySelector(`[data-testid="${name}"]`), screen),
        )
      );
    });
    await page.getByRole("button", { name: "Clear cart" }).click();

    // Return: found by number, refused once, then a credit note.
    await page.getByRole("button", { name: "Return", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Return" });
    await dialog.getByRole("textbox").fill("Haddad");
    await dialog.getByRole("button", { name: "Find" }).click();
    await dialog.getByRole("button", { name: /INV-000148/ }).click();
    await pos.toast("cannot be returned");
    await dialog.getByRole("textbox").fill("INV-000145");
    await dialog.getByRole("button", { name: "Find" }).click();
    dialog = page.getByRole("dialog", { name: "Return from INV-000145" });
    await dialog.getByRole("button", { name: "Increase" }).last().click();
    await dialog.getByLabel("Reason").fill("Wrong colour");
    await dialog.getByRole("button", { name: "Continue" }).click();
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    fail.set("pos_create_return", "shift_closed");
    await dialog.getByRole("button", { name: "Confirm return" }).click();
    await pos.toast("already closed");
    answers.set("pos_create_return", ({ p_payload }) => ({
      ...sale(p_payload, 24.99),
      kind: "credit_note",
      number: "CN-000010",
    }));
    await dialog.getByRole("button", { name: "Confirm return" }).click();
    await page.getByRole("dialog", { name: "Credit note issued" }).waitFor();
    assert.equal(of("pos_create_return").at(-1).p_payload.shift_id, id(1201));
    await page.getByRole("button", { name: "New sale" }).click();

    // Cash out of the drawer, refused once.
    await page.getByRole("button", { name: "Cash in/out" }).click();
    dialog = page.getByRole("dialog", { name: "Cash in / out" });
    await dialog.getByLabel("Amount").fill("1,000");
    await dialog.getByRole("radio", { name: "LBP" }).click();
    await dialog.getByLabel("Reason").fill("Coffee");
    fail.set("pos_record_cash_movement", "shift_closed");
    await dialog.getByRole("button", { name: "Save" }).click();
    await pos.toast("already closed");
    const shift = JSON.parse(
      dashboardSampleData(new URL(`${origin}/rest/v1/rpc/pos_current_shift`), {
        postDataJSON: () => ({}),
      }).body,
    );
    answers.set("pos_record_cash_movement", () => ({ ...shift, expectedUsd: 77 }));
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(of("pos_record_cash_movement").at(-1), {
      p_shift_id: id(1201),
      p_kind: "pay_out",
      p_currency: "LBP",
      p_amount: 1000,
      p_reason: "Coffee",
    });
    await page.locator(".sc-pos-state").getByText("$77.00").waitFor();

    // What the shift did so far.
    await page.locator(".sc-pos-state").click();
    dialog = page.getByRole("dialog", { name: "Shift #7" });
    await dialog.getByText("Opening cash").waitFor();
    await page.keyboard.press("Escape");

    // The rest of the actions.
    await page.getByRole("button", { name: "More register actions" }).click();
    await page.getByRole("menuitem", { name: "Billing settings" }).waitFor();
    await page.getByRole("menuitem", { name: "Full screen" }).waitFor();
    await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
    await page.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor();
    await page.keyboard.press("Escape");

    // Closing the shift, refused once, then its report and the opening count again.
    await page.getByRole("button", { name: "Close shift" }).click();
    dialog = page.getByRole("dialog", { name: "Close shift" });
    await dialog.getByLabel("Counted USD").fill("118");
    await dialog.getByText("−$2.00").waitFor();
    await dialog.getByLabel("Counted LBP").fill("2000000");
    fail.set("pos_close_shift", "shift_not_yours");
    await dialog.getByRole("button", { name: "Close shift" }).click();
    await pos.toast("Only the cashier who opened this shift");
    answers.set("pos_close_shift", (args) => ({
      ...shift,
      status: "closed",
      closedAt: new Date().toISOString(),
      countedUsd: args.p_counted_usd,
      countedSecondary: args.p_counted_secondary,
    }));
    await dialog.getByRole("button", { name: "Close shift" }).click();
    dialog = page.getByRole("dialog", { name: "Shift report" });
    await dialog.getByRole("button", { name: "Print" }).click();
    await page.waitForFunction(() => window.prints === 1);
    await dialog.getByRole("button", { name: "Done" }).click();
    await page.getByRole("heading", { name: "Open the register" }).waitFor();
    assert.equal(await page.getByRole("button", { name: "Cash in/out" }).count(), 0);
    fail.set("pos_open_shift", "shift_already_open");
    await page.getByRole("button", { name: "Open shift" }).click();
    await page.locator("[data-sonner-toast]").first().waitFor();
    await page.getByRole("button", { name: "Open shift" }).click();
    await page.getByTestId("pos-scan").waitFor();
    assert.deepEqual(page.crashes, []);
  } finally {
    await pos.browser.close();
  }
}

// ------------------------------------------- a cashier, and no shift required
{
  const pos = await open({ role: "editor", settings: { canEdit: false, requireOpenShift: false } });
  const { page, answers } = pos;
  try {
    answers.set("pos_current_shift", () => null);
    await page.reload();
    await page.locator(".sc-pos-tile").first().waitFor();
    assert.equal(await page.getByRole("button", { name: "Close shift" }).count(), 0);
    await page.getByRole("button", { name: "More register actions" }).click();
    assert.equal(await page.getByRole("menuitem", { name: "Billing settings" }).count(), 0);
    await page.keyboard.press("Escape");
    // Above the cashier's limit the sale stops.
    await page.locator(".sc-pos-tile").filter({ hasText: "Anker Nano" }).click();
    await page.keyboard.press("F4");
    const dialog = page.getByRole("dialog", { name: "Discount" });
    await dialog.getByText("cashier limit 20%").waitFor();
    await dialog.getByLabel("Discount value").fill("25");
    await dialog.getByText("needs an admin").waitFor();
    await dialog.getByRole("button", { name: "Apply" }).click();
    await page.getByText("Discounts above 20% need an admin.").waitFor();
    assert.ok(await page.getByTestId("pos-charge").isDisabled());
    assert.deepEqual(page.crashes, []);
  } finally {
    await pos.browser.close();
  }
}

// ----------------------------------------------- loading fails, then recovers
{
  const pos = await open();
  const { page, fail } = pos;
  try {
    await page.getByTestId("pos-scan").waitFor();
    fail.set("get_billing_settings", "no connection");
    await page.reload();
    await page.getByText("The register could not load.").waitFor();
    await page.getByRole("button", { name: "Retry" }).click();
    await page.getByTestId("pos-scan").waitFor();
    // Without the product tiles the register still scans and sells.
    let broken = true;
    await page
      .context()
      .route("**/rest/v1/store_products?**", (route) =>
        broken ? route.fulfill({ status: 500, json: { message: "down" } }) : route.fallback(),
      );
    await page.reload();
    await page.getByText("Scanning and search still work").waitFor({ timeout: 15000 });
    await page.getByTestId("pos-scan").fill("SC-1003");
    await page.getByTestId("pos-scan").press("Enter");
    await page.getByTestId("pos-cart").getByText("Anker Nano").waitFor();
    broken = false;
    await page.locator(".sc-pos-grid-empty").getByRole("button", { name: "Retry" }).click();
    await page.locator(".sc-pos-tile").nth(3).waitFor();
    assert.deepEqual(page.crashes, []);
  } finally {
    await pos.browser.close();
  }
}

// ----------------------------------------------------------- the phone, Arabic
{
  const pos = await open({ phone: true, lang: "ar" });
  const { page, answers, of } = pos;
  try {
    const bar = page.locator(".sc-pos-bar");
    await page.locator(".sc-pos-tile").first().waitFor();
    assert.ok(await bar.locator(".pos-charge-bar button").isDisabled());
    await page.locator(".sc-pos-tile").filter({ hasText: "Anker Nano" }).click();
    await bar.getByText("السلة: 1 قطعة").waitFor();
    assert.match(plain(await bar.locator(".pos-charge-bar button").textContent()), /24\.99/);
    await page.locator(".sc-pos-tile").filter({ hasText: "S25 Ultra" }).click();
    await bar.getByText("رقم تسلسلي/IMEI").waitFor();
    await bar.getByRole("button", { name: "عرض السلة" }).click();
    const sheet = page.getByRole("dialog", { name: "السلة" });
    const line = sheet.locator(".sc-pos-line").filter({ hasText: "S25 Ultra" });
    await line.getByRole("textbox", { name: "رقم تسلسلي أو IMEI" }).fill("356789100004821");
    await line.getByRole("button", { name: "تحقق" }).click();
    await line.getByText("35•••••••4821").waitFor();
    // A window over the sheet closes back to the sheet.
    await sheet.getByRole("button", { name: "اختيار زبون" }).click();
    await page.getByRole("dialog", { name: "الزبون" }).getByRole("button", { name: "تم" }).click();
    await sheet.getByRole("button", { name: "بطاقة" }).click();
    const payment = page.getByRole("dialog", { name: "الدفع" });
    await payment.getByRole("radio", { name: "بطاقة", checked: true }).waitFor();
    await payment.getByRole("button", { name: "إضافة" }).click();
    answers.set("pos_create_sale", ({ p_payload }) => sale(p_payload, 1173.99));
    await payment.getByTestId("pos-complete").click();
    await page.getByRole("dialog", { name: "تمت عملية البيع" }).waitFor();
    assert.equal(of("pos_create_sale").at(-1).p_payload.expected_total, 1173.99);
    await page.getByRole("button", { name: "بيع جديد" }).click();
    assert.equal(await page.getByRole("dialog").count(), 0, "the cart sheet closed with the sale");
    await bar.getByText("السلة فارغة").waitFor();

    await page.getByRole("button", { name: "مسح بالكاميرا" }).click();
    await page.getByRole("dialog", { name: "مسح بالكاميرا" }).waitFor();
    await page.keyboard.press("Escape");
    // Everything of the wide header, and the way out of the page, is in the menu.
    await page.getByRole("button", { name: "إجراءات الكاشير" }).click();
    for (const label of [
      "إرجاع",
      "إدخال/إخراج نقدي",
      "تفاصيل الوردية",
      "إغلاق الوردية",
      "الرئيسية",
    ])
      await page.getByRole("menuitem", { name: label, exact: true }).waitFor();
    await page.keyboard.press("Escape");
    for (const width of [320, 390, 767]) {
      await page.setViewportSize({ width, height: 844 });
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 1, `${width}px scrolls sideways by ${wide}px`);
    }
    assert.deepEqual(page.crashes, []);
  } finally {
    await pos.browser.close();
  }
}
console.log(
  "Verified tiles, options, line actions, customer, undo, quick scans, refused saves, returns, cash, shift closing and the phone's cart sheet.",
);
