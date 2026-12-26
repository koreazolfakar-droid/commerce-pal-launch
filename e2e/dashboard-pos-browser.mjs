// Point of sale in a real browser against an in-memory billing backend:
// open a shift, scan a barcode and an IMEI, discount, split/LBP payment with
// change, receipt, invoices list and detail, then phone/tablet/Arabic layouts.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const shots = process.env.SPACE_CALL_POS_SCREENSHOTS || "";
if (shots) mkdirSync(shots, { recursive: true });

const settings = {
  businessName: "Space Call",
  taxNumber: "123456-601",
  businessAddress: "Hamra, Beirut",
  businessPhone: "+961 1 000 000",
  secondaryCurrency: "LBP",
  exchangeRate: 89500,
  secondaryRounding: 1000,
  taxEnabled: false,
  taxRate: 11,
  taxInclusive: false,
  taxLabel: "TVA",
  invoicePrefix: "INV",
  creditNotePrefix: "CN",
  maxCashierDiscountPercent: 20,
  requireOpenShift: true,
  footerEn: "Thank you for choosing Space Call",
  footerAr: "شكرًا لاختياركم Space Call",
  version: 1,
  updatedAt: new Date().toISOString(),
  canEdit: false,
};

const catalog = [
  {
    productId: "p-case",
    variantId: "v-case",
    title: "Silicone case iPhone 16",
    titleAr: "غطاء سيليكون آيفون 16",
    variantTitle: "Black",
    sku: "CASE-16-BK",
    barcode: "6291000000011",
    price: 25,
    currency: "USD",
    stock: 40,
    trackInventory: true,
    allowBackorder: false,
    serialTracking: false,
    imageUrl: null,
    matchedSerial: null,
  },
  {
    productId: "p-phone",
    variantId: "v-phone",
    title: "Galaxy S25 256GB",
    titleAr: null,
    variantTitle: "Default",
    sku: "S25-256",
    barcode: null,
    price: 899,
    currency: "USD",
    stock: 3,
    trackInventory: true,
    allowBackorder: false,
    serialTracking: true,
    imageUrl: null,
    matchedSerial: null,
  },
];
const serials = { 350000000000002: "v-phone", "SN-A2": "v-phone" };

const state = { shift: null, invoices: [], salePayloads: [] };
const round = (value) => Math.round((value + 1e-9) * 100) / 100;

function shiftJson() {
  if (!state.shift) return null;
  const sales = state.invoices.filter((invoice) => invoice.kind === "invoice");
  return {
    ...state.shift,
    expectedUsd: state.shift.openingUsd,
    expectedSecondary: state.shift.openingSecondary,
    salesCount: sales.length,
    returnsCount: 0,
    salesTotal: round(sales.reduce((sum, invoice) => sum + invoice.total, 0)),
    returnsTotal: 0,
    byMethod: [],
    cashMovements: [],
  };
}

function createSale(payload) {
  state.salePayloads.push(payload);
  const lines = payload.items.map((entry, position) => {
    const item = catalog.find((candidate) => candidate.variantId === entry.variant_id);
    const lineTotal = round(item.price * entry.quantity - entry.discount);
    return {
      id: `line-${position}`,
      position,
      productId: item.productId,
      variantId: item.variantId,
      title: item.title,
      variantTitle: item.variantTitle,
      sku: item.sku,
      quantity: entry.quantity,
      unitPrice: item.price,
      discountTotal: entry.discount,
      lineTotal,
      allocatedTotal: lineTotal,
      taxTotal: 0,
      returnedQuantity: 0,
      serials: entry.serials,
      refundedTotal: 0,
      refundedTax: 0,
      returnedSerials: [],
    };
  });
  const subtotal = round(lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0));
  const discountTotal = round(
    lines.reduce((sum, line) => sum + line.discountTotal, 0) + payload.cart_discount,
  );
  const total = round(subtotal - discountTotal);
  assert.equal(total, payload.expected_total, "the register sends the total the server computes");
  const paid = round(
    payload.payments.reduce(
      (sum, payment) =>
        sum +
        (payment.currency === "USD"
          ? payment.amount
          : round(payment.amount / settings.exchangeRate)),
      0,
    ),
  );
  const change = paid - total > 0.01 ? round(paid - total) : 0;
  const number = `INV-${String(state.invoices.length + 1).padStart(6, "0")}`;
  const invoice = {
    id: `inv-${state.invoices.length + 1}`,
    kind: "invoice",
    number,
    orderId: `order-${state.invoices.length + 1}`,
    orderNumber: `1${String(state.invoices.length + 1).padStart(4, "0")}-48213`,
    originalInvoiceId: null,
    originalNumber: null,
    channel: "pos",
    status: "paid",
    customerName: payload.customer_name || "Walk-in customer",
    customerTaxNumber: payload.customer_tax_number,
    currency: "USD",
    secondaryCurrency: "LBP",
    exchangeRate: settings.exchangeRate,
    subtotal,
    discountTotal,
    shippingTotal: 0,
    taxLabel: null,
    taxRate: 0,
    taxInclusive: false,
    taxTotal: 0,
    total,
    paidTotal: total,
    creditedTotal: 0,
    changeTotal: change,
    notes: payload.notes,
    reason: null,
    shiftId: payload.shift_id,
    issuedAt: new Date().toISOString(),
    version: 1,
    lines,
    payments: [
      ...payload.payments.map((payment, index) => ({
        id: `pay-${index}`,
        kind: "payment",
        method: payment.method,
        currency: payment.currency,
        amount: payment.amount,
        amountUsd:
          payment.currency === "USD"
            ? payment.amount
            : round(payment.amount / settings.exchangeRate),
        exchangeRate: payment.currency === "USD" ? 1 : settings.exchangeRate,
        reference: payment.reference,
        createdAt: new Date().toISOString(),
      })),
      ...(change > 0
        ? [
            {
              id: "change",
              kind: "change",
              method: "cash",
              currency: payload.change_currency,
              amount:
                payload.change_currency === "USD"
                  ? change
                  : Math.round((change * settings.exchangeRate) / settings.secondaryRounding) *
                    settings.secondaryRounding,
              amountUsd: change,
              exchangeRate: settings.exchangeRate,
              reference: null,
              createdAt: new Date().toISOString(),
            },
          ]
        : []),
    ],
    creditNotes: [],
    replayed: false,
  };
  state.invoices.unshift(invoice);
  return invoice;
}

const { browser, context } = await createDashboardBrowser();
await context.route("**/rest/v1/rpc/**", async (route) => {
  const url = new URL(route.request().url());
  const name = url.pathname.split("/rpc/")[1];
  const args = route.request().postDataJSON() ?? {};
  switch (name) {
    case "get_billing_settings":
      return route.fulfill({ json: settings });
    case "pos_current_shift":
      return route.fulfill({ json: shiftJson() });
    case "pos_open_shift":
      state.shift = {
        id: "shift-1",
        number: 7,
        registerLabel: args.p_register_label,
        status: "open",
        openedAt: new Date().toISOString(),
        openingUsd: args.p_opening_usd,
        openingSecondary: args.p_opening_secondary,
        secondaryCurrency: "LBP",
        closedAt: null,
        countedUsd: null,
        countedSecondary: null,
        notes: null,
      };
      return route.fulfill({ json: shiftJson() });
    case "pos_shift_summary":
      return route.fulfill({ json: shiftJson() });
    case "pos_catalog_search": {
      const query = String(args.p_query || "")
        .trim()
        .toLowerCase();
      if (serials[query.toUpperCase()] || serials[query]) {
        const variantId = serials[query.toUpperCase()] || serials[query];
        const item = catalog.find((candidate) => candidate.variantId === variantId);
        return route.fulfill({
          json: [
            {
              ...item,
              matchedSerial: query.toUpperCase().startsWith("SN") ? query.toUpperCase() : query,
            },
          ],
        });
      }
      return route.fulfill({
        json: catalog.filter(
          (item) =>
            item.barcode === query ||
            item.sku.toLowerCase() === query ||
            item.title.toLowerCase().includes(query) ||
            (item.titleAr ?? "").includes(query),
        ),
      });
    }
    case "pos_create_sale":
      return route.fulfill({ json: createSale(args.p_payload) });
    case "list_invoices":
      return route.fulfill({
        json: {
          total: state.invoices.length,
          summary: {
            invoiced: round(state.invoices.reduce((sum, invoice) => sum + invoice.total, 0)),
            credited: 0,
            outstanding: 0,
            tax: 0,
          },
          rows: state.invoices.map((invoice) => ({
            id: invoice.id,
            kind: invoice.kind,
            number: invoice.number,
            channel: invoice.channel,
            status: invoice.status,
            customerName: invoice.customerName,
            orderNumber: invoice.orderNumber,
            orderId: invoice.orderId,
            total: invoice.total,
            paidTotal: invoice.paidTotal,
            creditedTotal: 0,
            taxTotal: 0,
            currency: "USD",
            issuedAt: invoice.issuedAt,
          })),
        },
      });
    case "get_invoice":
      return route.fulfill({
        json: state.invoices.find((invoice) => invoice.id === args.p_invoice_id) ?? null,
      });
    default:
      return route.fallback();
  }
});

const text = async (locator) => (await locator.textContent()).replace(/[\u2066-\u2069]/g, "");

async function noHorizontalOverflow(page, label) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  assert.ok(overflow <= 1, `${label}: page overflows horizontally by ${overflow}px`);
}

try {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + "/dashboard/pos");

  // 1. The register asks for an opening count first.
  await page.getByRole("heading", { name: "Open the register" }).waitFor();
  await page.getByLabel("Cash in USD").fill("150");
  await page.getByLabel("Cash in LBP").fill("2,000,000");
  await page.getByRole("button", { name: "Open shift" }).click();
  const scan = page.getByTestId("pos-scan");
  await scan.waitFor();
  assert.equal(state.shift.openingSecondary, 2000000);

  // 2. A barcode scan adds the case straight away; a second scan merges.
  await scan.fill("6291000000011");
  await scan.press("Enter");
  await page.getByTestId("pos-cart").getByText("Silicone case iPhone 16").waitFor();
  await scan.fill("6291000000011");
  await scan.press("Enter");
  await page.waitForFunction(
    () =>
      document.querySelector('[data-testid="pos-cart"] input[aria-label="Quantity"]')?.value ===
      "2",
    null,
    { timeout: 5000 },
  );

  // 3. Scanning an IMEI adds the exact device, already verified.
  await scan.fill("350000000000002");
  await scan.press("Enter");
  await page.getByTestId("pos-cart").getByText("350000000000002").waitFor();
  assert.equal(await text(page.getByTestId("pos-total")), "$949.00");

  // 4. Cart discount through the keyboard shortcut (10% is within the cashier limit).
  await page.keyboard.press("F4");
  await page.getByRole("button", { name: "10%" }).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await page.getByTestId("pos-total").filter({ hasText: "$854.10" }).waitFor();
  if (shots) await page.screenshot({ path: `${shots}/pos-desktop-cart.png` });

  // 5. Pay part in USD cash and the rest in LBP cash; change is given in LBP.
  await page.keyboard.press("F9");
  const dialog = page.getByRole("dialog", { name: "Payment" });
  await dialog.waitFor();
  await dialog.getByTestId("tender-amount").fill("800");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.getByRole("radio", { name: "Cash LL" }).click();
  await dialog.getByTestId("tender-amount").fill("5,000,000");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.getByTestId("tender-remaining").filter({ hasText: "$0.00" }).waitFor();
  assert.equal(await text(dialog.getByTestId("tender-change")), "$1.77");
  await dialog.getByRole("radio", { name: /\d LL/ }).click();
  if (shots) await page.screenshot({ path: `${shots}/pos-desktop-payment.png` });
  await dialog.getByTestId("pos-complete").click();

  const receipt = page.getByRole("dialog", { name: "Sale complete" });
  await receipt.waitFor();
  assert.equal(await text(receipt.getByTestId("receipt-change")), "158,000 LL");
  const payload = state.salePayloads.at(-1);
  assert.equal(payload.expected_total, 854.1);
  assert.equal(payload.cart_discount, 94.9);
  assert.deepEqual(payload.items.find((item) => item.variant_id === "v-phone").serials, [
    "350000000000002",
  ]);
  assert.equal(payload.change_currency, "LBP");
  assert.ok(payload.idempotency_key.length >= 16);
  await receipt.getByText("INV-000001").first().waitFor();
  const downloadEvent = page.waitForEvent("download");
  await receipt.getByRole("button", { name: "Download PDF", exact: true }).click();
  const receiptPdf = await downloadEvent;
  assert.equal(receiptPdf.suggestedFilename(), "Space-Call-Invoice-INV-000001.pdf");
  assert.ok((await receiptPdf.path()), "receipt PDF must download");
  assert.equal(await receipt.getByRole("button", { name: "Share PDF", exact: true }).count(), 1);
  if (shots) await page.screenshot({ path: `${shots}/pos-desktop-receipt.png` });
  await receipt.getByRole("button", { name: "New sale" }).click();
  await page.getByText("The cart is empty").waitFor();
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-testid") === "pos-scan",
  );

  // 6. The sale is on the invoices page and opens as an A4 invoice.
  await page.goto(origin + "/dashboard/invoices");
  await page.getByRole("link", { name: "INV-000001" }).first().click();
  await page.waitForURL("**/dashboard/invoices/inv-1");
  await page
    .getByRole("article", { name: /INV-000001/ })
    .first()
    .waitFor();
  if (shots) await page.screenshot({ path: `${shots}/invoice-detail-a4.png`, fullPage: true });

  // 7. Tablet and phone: no sideways scrolling, sticky charge bar on the phone.
  await page.goto(origin + "/dashboard/pos");
  await scan.waitFor();
  await scan.fill("CASE-16-BK");
  await scan.press("Enter");
  await page.getByTestId("pos-cart").waitFor();
  for (const [width, height, name] of [
    [820, 1180, "tablet"],
    [390, 844, "phone"],
  ]) {
    await page.setViewportSize({ width, height });
    await noHorizontalOverflow(page, name);
    if (shots) await page.screenshot({ path: `${shots}/pos-${name}.png` });
  }
  await page.locator(".pos-charge-bar button").waitFor();

  // 8. Arabic, right to left.
  await page.setViewportSize({ width: 1280, height: 860 });
  await page.getByRole("button", { name: "AR", exact: true }).click();
  await page.getByRole("heading", { name: "نقطة البيع" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.dir || document.body.dir), "rtl");
  await noHorizontalOverflow(page, "arabic");
  if (shots) await page.screenshot({ path: `${shots}/pos-arabic.png` });

  console.log(
    "Verified shift opening, barcode/IMEI scanning, discount, USD+LBP payment with LBP change, receipt, invoices and responsive Arabic layout.",
  );
} finally {
  await browser.close();
}
