// Orders page: POS sales and invoiced orders change money only through the invoice / POS
// return. The database guards (pos_order_locked, order_invoice_issued) are prepared as
// /mnt/project-files/dashboard-db-fixes/orders/02_order_money_edit_guards.apply.sql and
// tested there on Postgres 16; this test covers the dashboard side.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [orders, page] = await Promise.all([
  read("src/dashboard/data/orders.ts"),
  read("src/dashboard/pages/OrderDetailPage.tsx"),
]);

function loadMessages() {
  const start = orders.indexOf("export const ORDER_MUTATION_ERROR_MESSAGES");
  const end = orders.indexOf("export function isPosOrder");
  const literal = orders
    .slice(start, end)
    .replace(/^export const ORDER_MUTATION_ERROR_MESSAGES: Record<string, \{ en: string; ar: string \}> = /, "return ");
  return new Function(literal)();
}

function loadFormatter(messages) {
  const start = orders.indexOf("export function orderMutationErrorMessage(");
  const end = orders.indexOf("}\n", orders.indexOf("return raw || fallback;")) + 2;
  const source = orders
    .slice(start, end)
    .replace("export function", "function")
    .replace(/\(\s*error: unknown,\s*lang: "en" \| "ar",\s*fallback: string,\s*\): string/, "(error, lang, fallback)");
  return new Function("ORDER_MUTATION_ERROR_MESSAGES", `${source}\nreturn orderMutationErrorMessage;`)(
    messages,
  );
}

test("both database guard codes have English and Arabic messages", () => {
  const messages = loadMessages();
  assert.deepEqual(Object.keys(messages).sort(), ["order_invoice_issued", "pos_order_locked"]);
  for (const [code, { en, ar }] of Object.entries(messages)) {
    assert.ok(en.length > 20, code);
    assert.match(ar, /[\u0600-\u06FF]/, code);
  }
});

test("payment and delivery errors are shown in the user's language", () => {
  const format = loadFormatter(loadMessages());
  const posError = new Error("Updating order payment status failed: pos_order_locked");
  assert.match(format(posError, "en", "x"), /POS sale/);
  assert.match(format(posError, "ar", "x"), /نقطة البيع/);
  const invoiceError = new Error("Updating order delivery failed: order_invoice_issued");
  assert.match(format(invoiceError, "en", "x"), /already has an invoice/);
  assert.match(format(invoiceError, "ar", "x"), /فاتورة/);
  // Other errors keep their current text.
  const other = new Error("Updating order payment status failed: order_version_conflict");
  assert.equal(format(other, "en", "x"), other.message);
  assert.equal(format(null, "en", "Payment status update failed."), "Payment status update failed.");
  assert.match(page, /orderMutationErrorMessage\(cause, lang === "ar" \? "ar" : "en", "Payment status update failed\."\)/);
  assert.match(page, /orderMutationErrorMessage\(cause, lang === "ar" \? "ar" : "en", "Delivery update failed\."\)/);
});

test("POS orders show a locked payment select and locked delivery fee", () => {
  assert.match(orders, /export function isPosOrder[\s\S]*?order\.source === "pos"/);
  assert.match(page, /const posOrder = isPosOrder\(order\)/);
  assert.match(page, /disabled=\{saving \|\| loading \|\| posOrder\}/);
  assert.match(page, /const canEditDelivery =\s*!posOrder &&/);
  assert.match(page, /\{posOrder \? \(\s*<div className="sc-od-note">\s*<Lock aria-hidden="true" \/>\s*\{posLockedNote\}/);
});

test("online orders keep the editable payment select and existing guards", () => {
  assert.match(page, /onChange=\{\(event\) =>\s*void changePayment\(event\.target\.value as DashboardPaymentStatus\)/);
  assert.match(page, /order\.paymentStatus === "unpaid" &&\s*!\["delivered", "done", "cancelled"\]\.includes\(order\.status\)/);
});
