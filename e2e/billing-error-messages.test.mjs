// Every error code the live billing/POS functions raise has an English and Arabic message
// in the dashboard, and codes that contain other codes resolve to the right message.
// The billing functions on production match these three migrations (checked 2026-12-25:
// the same 57 `raise exception` codes, read with pg_proc on project rtwyankpxtffqqrasyzw).
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL("../" + path, import.meta.url), "utf8");
const [billing, ...migrations] = await Promise.all([
  read("src/dashboard/data/billing.ts"),
  read("supabase/migrations/20261214120000_billing_pos_invoices.sql"),
  read("supabase/migrations/20261214120100_fix_pos_sale_safeupdate.sql"),
  read("supabase/migrations/20261214130000_pos_cash_controls_and_return_serials.sql"),
]);

const raised = new Set();
for (const sql of migrations) {
  for (const match of sql.matchAll(/raise\s+exception\s+'([^']+)'/gi)) raised.add(match[1]);
}

const block = billing.slice(
  billing.indexOf("const ERROR_MESSAGES"),
  billing.indexOf("export class BillingError"),
);
const messages = new Map();
for (const match of block.matchAll(
  /^ {2}(?:"([^"]+)"|([a-z_]+)): \{\s*en: "([^"]+)",\s*ar: "([^"]+)",?\s*\}/gm,
)) {
  messages.set(match[1] ?? match[2], { en: match[3], ar: match[4] });
}

test("the billing migrations raise the expected set of codes", () => {
  assert.equal(raised.size, 57, [...raised].sort().join(", "));
});

test("every billing/POS error code has an English and Arabic message", () => {
  const missing = [...raised].filter((code) => !messages.has(code)).sort();
  assert.deepEqual(missing, []);
  for (const [code, { en, ar }] of messages) {
    assert.ok(en.trim().length > 3, `${code}: English text`);
    assert.match(ar, /[\u0600-\u06FF]/, `${code}: Arabic text`);
  }
});

test("lookup prefers an exact code, then the longest contained code", () => {
  const start = billing.indexOf("export function billingErrorCode(");
  const end = billing.indexOf("export function billingErrorMessage(");
  assert.ok(start > 0 && end > start);
  const source = billing
    .slice(start, end)
    .replace("export function", "function")
    .replace("(message: string): string | null", "(message)")
    .replace("let best: string | null = null", "let best = null");
  const ERROR_MESSAGES = Object.fromEntries(messages);
  const billingErrorCode = new Function("ERROR_MESSAGES", `${source}\nreturn billingErrorCode;`)(
    ERROR_MESSAGES,
  );
  assert.equal(billingErrorCode("invalid_items"), "invalid_items");
  assert.equal(billingErrorCode("invalid_item"), "invalid_item");
  assert.equal(billingErrorCode("invalid_payments"), "invalid_payments");
  assert.equal(billingErrorCode("invalid_payment_method"), "invalid_payment_method");
  assert.equal(billingErrorCode("insufficient_stock_on_confirm"), "insufficient_stock_on_confirm");
  assert.equal(billingErrorCode("Saving failed: invalid_items"), "invalid_items");
  assert.equal(billingErrorCode("dashboard staff required"), "dashboard staff required");
  assert.equal(billingErrorCode("something else"), null);
  // call() and billingErrorMessage() both use the shared lookup.
  assert.match(billing, /const code = billingErrorCode\(message\) \?\? "unknown"/);
  assert.match(billing, /: billingErrorCode\(raw\)/);
});
