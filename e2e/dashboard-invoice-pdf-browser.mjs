// Real browser + intercepted billing RPCs; no customer data or backend writes.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const output = process.env.SPACE_CALL_PDF_TEST_OUTPUT;
if (output) mkdirSync(output, { recursive: true });

const settings = {
  businessName: "Space Call",
  taxNumber: "TEST-TAX-123",
  businessAddress: "بيروت، لبنان",
  businessPhone: "+961 1 000 000",
  secondaryCurrency: "LBP",
  exchangeRate: 95000,
  secondaryRounding: 1000,
  taxEnabled: true,
  taxRate: 11,
  taxInclusive: true,
  taxLabel: "TVA",
  invoicePrefix: "INV",
  creditNotePrefix: "CN",
  maxCashierDiscountPercent: 20,
  maxCashierPayOutUsd: 50,
  requireOpenShift: true,
  footerEn: "Thank you for choosing Space Call",
  footerAr: "شكراً لاختياركم Space Call",
  version: 1,
  updatedAt: "2026-12-25T10:00:00Z",
  canEdit: false,
};
const line = (i) => ({
  id: "line-" + i,
  position: i,
  productId: null,
  variantId: null,
  title:
    i === 1
      ? "Samsung Galaxy الهاتف الذكي إصدار خاص بذاكرة 256GB"
      : "قطعة إلكترونية / Accessory " + i,
  variantTitle: "Black / أسود",
  sku: "TEST-SKU-" + i,
  quantity: 2,
  unitPrice: 25,
  discountTotal: 2,
  lineTotal: 48,
  allocatedTotal: 48,
  taxTotal: 4.76,
  returnedQuantity: 0,
  serials: ["TEST-SERIAL-" + i],
  refundedTotal: 0,
  refundedTax: 0,
  returnedSerials: [],
});
const invoice = {
  id: "pdf-fixture",
  kind: "invoice",
  number: "INV-PDF-001",
  orderId: "order-fixture",
  orderNumber: "ORDER-123",
  originalInvoiceId: null,
  originalNumber: null,
  channel: "web",
  status: "partial",
  customerName: "زبون تجريبي / Test customer",
  customerTaxNumber: null,
  currency: "USD",
  secondaryCurrency: "LBP",
  exchangeRate: 89500,
  subtotal: 150,
  discountTotal: 6,
  shippingTotal: 0,
  taxLabel: "TVA",
  taxRate: 11,
  taxInclusive: true,
  taxTotal: 14.28,
  total: 144,
  paidTotal: 40,
  creditedTotal: 0,
  changeTotal: 0,
  notes: "INTERNAL_PRIVATE_NOTE",
  reason: null,
  shiftId: null,
  issuedAt: "2026-12-25T10:00:00Z",
  version: 1,
  lines: [line(1), line(2), line(3)],
  payments: [
    {
      id: "payment-1",
      kind: "payment",
      method: "cash",
      currency: "USD",
      amount: 40,
      amountUsd: 40,
      exchangeRate: 1,
      reference: null,
      createdAt: "2026-12-25T10:00:00Z",
    },
  ],
  creditNotes: [],
};

const long = {
  ...invoice,
  id: "pdf-long",
  number: "INV-PDF-LONG",
  status: "paid",
  lines: Array.from({ length: 40 }, (_, i) => line(i + 1)),
  subtotal: 2000,
  discountTotal: 80,
  taxTotal: 190.48,
  total: 1920,
  paidTotal: 1920,
  payments: [{ ...invoice.payments[0], amount: 1920, amountUsd: 1920 }],
};
long.lines[2].serials = Array.from(
  { length: 35 },
  (_, i) => "TEST-LONG-SERIAL-" + String(i + 1).padStart(3, "0"),
);
const credit = {
  ...invoice,
  id: "pdf-credit",
  kind: "credit_note",
  number: "CN-PDF-001",
  originalInvoiceId: invoice.id,
  originalNumber: invoice.number,
  reason: "Returned merchandise",
  status: "refunded",
  lines: [{ ...line(1), allocatedTotal: 24 }],
  subtotal: 24,
  discountTotal: 0,
  taxTotal: 2.38,
  total: 24,
  paidTotal: 24,
  payments: [{ ...invoice.payments[0], kind: "refund", amount: 24, amountUsd: 24 }],
};
const voided = {
  ...invoice,
  id: "pdf-void",
  number: "INV-PDF-VOID",
  status: "void",
  paidTotal: 0,
  payments: [],
};
const fixtures = [invoice, long, credit, voided];

function inspectPdf(bytes, minimumPages) {
  assert.ok(bytes.length > 5000, "PDF must contain rendered document bytes");
  const raw = bytes.toString("latin1");
  assert.ok(raw.startsWith("%PDF-1.4"));
  assert.ok(raw.endsWith("%%EOF"));
  const pages = Number(/\/Type \/Pages \/Count (\d+)/.exec(raw)?.[1]);
  assert.ok(pages >= minimumPages, `expected at least ${minimumPages} pages, found ${pages}`);
  const xref = Number(/startxref\n(\d+)/.exec(raw)?.[1]);
  assert.equal(raw.slice(xref, xref + 4), "xref");
  return pages;
}

const { browser, context } = await createDashboardBrowser();
const writes = [];
await context.route("**/rest/v1/rpc/**", async (route) => {
  const rpc = new URL(route.request().url()).pathname.split("/").at(-1);
  const args = route.request().postDataJSON() || {};
  if (rpc === "get_billing_settings") return route.fulfill({ json: settings });
  if (rpc === "get_invoice")
    return route.fulfill({ json: fixtures.find((row) => row.id === args.p_invoice_id) || null });
  if (rpc === "get_dashboard_order_serial_assignments")
    return route.fulfill({
      json: [
        {
          id: "serial-1",
          lineId: "line-order-1",
          soldAt: invoice.issuedAt,
          serialNumber: "TEST-DEVICE-1",
          imei1: "350000000000001",
          imei2: null,
          releasedAt: null,
          verifiedAt: invoice.issuedAt,
        },
        {
          id: "serial-2",
          lineId: "line-order-1",
          soldAt: invoice.issuedAt,
          serialNumber: "TEST-DEVICE-2",
          imei1: "350000000000002",
          imei2: null,
          releasedAt: null,
          verifiedAt: invoice.issuedAt,
        },
      ],
    });
  if (rpc === "dashboard_passkey_stepup_ready") return route.fulfill({ json: true });
  if (/issue|record|void|update|create|return|complete/.test(rpc)) writes.push(rpc);
  return route.fulfill({ json: null });
});

const orderRow = {
  id: "order-fixture",
  order_number: 123,
  public_order_number: "ORDER-123",
  status: "delivered",
  payment_status: "paid",
  payment_method: "cash",
  customer_name: "Test customer",
  customer_phone: "+961 70 000 000",
  customer_email: null,
  delivery_address: "Test address",
  city: "Beirut",
  notes: null,
  customer_reference: null,
  currency: "USD",
  subtotal: 50,
  shipping_total: 0,
  discount_total: 2,
  total: 48,
  source: "web",
  delivery_type: "free",
  delivery_location: null,
  version: 1,
  completed_at: null,
  created_at: invoice.issuedAt,
  updated_at: invoice.issuedAt,
};
await context.route("**/rest/v1/store_orders?*", (route) => route.fulfill({ json: orderRow }));
await context.route("**/rest/v1/store_order_items?*", (route) =>
  route.fulfill({
    json: [
      {
        id: "line-order-1",
        order_id: orderRow.id,
        product_id: null,
        variant_id: null,
        title: "Phone case",
        variant_title: "Black",
        sku: "CASE-1",
        unit_price: 25,
        quantity: 2,
        line_total: 48,
        options: [],
        warranty_snapshot: null,
        warranty_sale_date: null,
        warranty_expires_on: null,
        warranty_activation_date: null,
        created_at: invoice.issuedAt,
      },
    ],
  }),
);

try {
  const page = await context.newPage();
  await page.addInitScript(() => {
    // Desktop browser fallback; override explicitly for the native-share test.
    Object.defineProperty(navigator, "canShare", { configurable: true, value: () => false });
  });
  async function open(row) {
    await page.goto(origin + "/dashboard/invoices/" + row.id);
    await page.getByRole("heading", { name: row.number, exact: true }).waitFor({ timeout: 30000 });
  }
  async function download(button, name, minPages = 1) {
    const event = page.waitForEvent("download");
    await button.click();
    const downloaded = await event;
    assert.equal(downloaded.suggestedFilename(), name);
    const bytes = readFileSync(await downloaded.path());
    const count = inspectPdf(bytes, minPages);
    if (output) await downloaded.saveAs(output + "/" + name);
    return count;
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await open(invoice);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    true,
    "mobile invoice actions fit",
  );
  await download(
    page.getByRole("button", { name: "Download PDF", exact: true }),
    "Space-Call-Invoice-INV-PDF-001.pdf",
  );

  // Unsupported native file sharing must download an actual PDF, not a bare link.
  await download(
    page.getByRole("button", { name: "Share PDF", exact: true }),
    "Space-Call-Invoice-INV-PDF-001.pdf",
  );

  // A supported OS share sheet receives an application/pdf File, no public URL.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "canShare", {
      configurable: true,
      value: (data) => data.files?.[0]?.type === "application/pdf",
    });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (data) => {
        const file = data.files[0];
        window.__invoiceShare = {
          name: file.name,
          mime: file.type,
          bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
          url: data.url || null,
        };
      },
    });
  });
  await page.getByRole("button", { name: "Share PDF", exact: true }).click();
  const ready = page.getByRole("button", { name: "Share ready PDF" });
  await page.waitForFunction(
    () =>
      window.__invoiceShare ||
      [...document.querySelectorAll("button")].some((b) =>
        b.textContent.includes("Share ready PDF"),
      ),
  );
  if (await ready.count()) await ready.click();
  await page.waitForFunction(() => Boolean(window.__invoiceShare));
  const shared = await page.evaluate(() => window.__invoiceShare);
  assert.equal(shared.name, "Space-Call-Invoice-INV-PDF-001.pdf");
  assert.equal(shared.mime, "application/pdf");
  assert.equal(shared.url, null);
  inspectPdf(Buffer.from(shared.bytes), 1);

  // The selected document language is independent of dashboard language.
  await open(long);
  await page.getByRole("radio", { name: "عربي", exact: true }).click();
  const pages = await download(
    page.getByRole("button", { name: "Download PDF", exact: true }),
    "Space-Call-Invoice-INV-PDF-LONG.pdf",
    3,
  );
  console.log(`PASS long Arabic invoice: ${pages} A4 pages`);

  await open(credit);
  await download(
    page.getByRole("button", { name: "Download PDF", exact: true }),
    "Space-Call-Credit-Note-CN-PDF-001.pdf",
  );
  await open(voided);
  await download(
    page.getByRole("button", { name: "Download PDF", exact: true }),
    "Space-Call-Invoice-INV-PDF-VOID.pdf",
  );
  // The pre-existing customer order PDF also supports share/download without issuing a billing record.
  await page.goto(origin + "/dashboard/orders/order-fixture");
  await page.getByRole("heading", { name: /ORDER-123/ }).waitFor({ timeout: 30000 });
  await download(
    page.getByRole("button", { name: "Download PDF", exact: true }),
    "Space-Call-Order-ORDER-123.pdf",
  );
  await download(
    page.getByRole("button", { name: "Share PDF", exact: true }),
    "Space-Call-Order-ORDER-123.pdf",
  );
  orderRow.status = "confirmed";
  await page.reload();
  await page.getByRole("heading", { name: /ORDER-123/ }).waitFor({ timeout: 30000 });
  assert.equal(
    await page.getByRole("button", { name: "Download PDF", exact: true }).count(),
    0,
    "preserve existing delivery eligibility",
  );
  assert.deepEqual(writes, [], "export must never invoke billing mutations");
  console.log(
    "PASS real PDF download, OS file share, desktop fallback, Arabic pagination, credit note, void invoice and read-only export",
  );
} finally {
  await browser.close();
}
