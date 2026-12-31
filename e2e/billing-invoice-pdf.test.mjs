import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

async function moduleUrl(path, imports = {}) {
  const source = await readFile(new URL("../" + path, import.meta.url), "utf8");
  let js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  for (const [specifier, url] of Object.entries(imports))
    js = js.replaceAll(JSON.stringify(specifier), JSON.stringify(url));
  return "data:text/javascript;charset=utf-8," + encodeURIComponent(js);
}

const pdfModule = await moduleUrl("src/lib/imagePdf.ts");
const { billingPdfContent } = await import(
  await moduleUrl("src/dashboard/components/billing/billingInvoicePdf.ts", {
    "@/dashboard/lib/billingFormat": await moduleUrl("src/dashboard/lib/billingFormat.ts"),
    "@/dashboard/lib/posCart": await moduleUrl("src/dashboard/lib/posCart.ts"),
    "@/lib/imagePdf": pdfModule,
    "./documentCopy": await moduleUrl("src/dashboard/components/billing/documentCopy.ts"),
  })
);
const { buildImagePdf } = await import(pdfModule);
const settings = {
  businessName: "Space Call",
  taxNumber: "1234",
  businessPhone: "+961 1 123 456",
  exchangeRate: 99000,
  secondaryRounding: 1000,
  secondaryCurrency: "LBP",
};
const line = {
  title: "Phone",
  variantTitle: "Black",
  sku: "SKU-1",
  quantity: 2,
  unitPrice: 50,
  discountTotal: 5,
  lineTotal: 95,
  allocatedTotal: 23,
  serials: ["SERIAL-1", "SERIAL-2"],
  returnedQuantity: 1,
};
const invoice = {
  id: "invoice-1",
  kind: "invoice",
  number: "INV-001",
  status: "partial",
  currency: "USD",
  customerName: "Test customer",
  orderNumber: "123",
  notes: "PRIVATE_STAFF_NOTE",
  issuedAt: "2026-12-25T08:00:00Z",
  subtotal: 100,
  discountTotal: 5,
  shippingTotal: 0,
  taxTotal: 9.41,
  taxRate: 11,
  taxLabel: "TVA",
  taxInclusive: true,
  total: 95,
  paidTotal: 40,
  creditedTotal: 0,
  exchangeRate: 89500,
  secondaryCurrency: "LBP",
  lines: [line],
  payments: [{ kind: "payment", method: "cash", amount: 40, currency: "USD" }],
};
const clean = (value) => value.replace(/[\u2066-\u2069]/g, "");
const row = (rows, key) => clean(rows.find(([name]) => name === key)?.[1] || "");

test("billing PDF uses issued line totals, included tax, discounts and actual partial payment", () => {
  const content = billingPdfContent(invoice, settings, "en");
  assert.equal(clean(content.items[0].values[3]), "$95.00");
  assert.equal(row(content.totals, "Discount"), "−$5.00");
  assert.equal(row(content.totals, "TVA 11% (included)"), "$9.41");
  assert.equal(row(content.totals, "Total"), "$95.00");
  assert.equal(row(content.payments, "Balance due"), "$55.00");
  assert.match(row(content.totals, "Equivalent LL"), /8,503,000 LL/);
  assert.ok(!JSON.stringify(content).includes("PRIVATE_STAFF_NOTE"));
});
test("credit notes print allocated refund amounts and never a balance due", () => {
  const content = billingPdfContent(
    {
      ...invoice,
      kind: "credit_note",
      status: "refunded",
      originalNumber: "INV-001",
      total: 23,
      paidTotal: 23,
      payments: [{ kind: "refund", method: "cash", amount: 23, currency: "USD" }],
    },
    settings,
    "en",
  );
  assert.equal(content.title, "Credit note");
  assert.equal(clean(content.items[0].values[3]), "$23.00");
  assert.equal(row(content.payments, "Refunded · Cash"), "$23.00");
  assert.equal(row(content.payments, "Balance due"), "");
});
test("void invoice retains its real status and omits a misleading amount due", () => {
  const content = billingPdfContent(
    { ...invoice, status: "void", paidTotal: 0, payments: [] },
    settings,
    "ar",
  );
  assert.equal(content.status, "ملغاة");
  assert.equal(content.payments.length, 0);
  assert.deepEqual(
    content.meta.find(([label]) => label === "هاتف المؤسسة"),
    ["هاتف المؤسسة", "+961 1 123 456", true],
  );
});
test("historical invoice without a rate never uses the current billing settings rate", () => {
  const content = billingPdfContent({ ...invoice, exchangeRate: null }, settings, "en");
  assert.equal(row(content.totals, "Equivalent LL"), "");
  assert.ok(!content.footer.some((value) => value.includes("99,000")));
});
test("all serials remain in the customer document model", () => {
  const serials = Array.from({ length: 100 }, (_, i) => "SERIAL-" + i);
  const content = billingPdfContent({ ...invoice, lines: [{ ...line, serials }] }, settings, "ar");
  for (const serial of serials)
    assert.ok(content.items[0].details.some((value) => clean(value).endsWith(": " + serial)));
});
test("shared image PDF container has an A4 page tree and valid object offsets", async () => {
  // Browser integration tests verify the JPEG payloads; here verify the PDF container.
  const pdf = await buildImagePdf([
    new Uint8Array([255, 216, 255, 217]),
    new Uint8Array([255, 216, 255, 217]),
  ]);
  assert.equal(pdf.type, "application/pdf");
  const raw = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
  assert.match(raw, /\/Type \/Pages \/Count 2/);
  assert.equal((raw.match(/\/MediaBox \[0 0 595 842\]/g) || []).length, 2);
  const xref = Number(/startxref\n(\d+)/.exec(raw)[1]);
  assert.equal(raw.slice(xref, xref + 4), "xref");
  const entries = raw.slice(xref).split("\n").slice(3, 11);
  entries.forEach((entry, index) => {
    const offset = Number(entry.split(" ")[0]);
    assert.ok(raw.startsWith(`${index + 1} 0 obj\n`, offset));
  });
});
