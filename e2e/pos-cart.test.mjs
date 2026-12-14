import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../src/dashboard/lib/posCart.ts", import.meta.url), "utf8");
const transpiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const cart = await import("data:text/javascript;charset=utf-8," + encodeURIComponent(transpiled));

const settings = {
  secondaryCurrency: "LBP",
  exchangeRate: 89500,
  secondaryRounding: 1000,
  taxEnabled: false,
  taxRate: 11,
  taxInclusive: false,
  maxCashierDiscountPercent: 20,
};

const item = (overrides = {}) => ({
  variantId: "v1",
  productId: "p1",
  title: "Phone case",
  variantTitle: "",
  sku: "CASE-1",
  imageUrl: "",
  unitPrice: 25,
  serialTracking: false,
  stock: 10,
  trackInventory: true,
  allowBackorder: false,
  ...overrides,
});

test("rounding matches Postgres numeric round", () => {
  assert.equal(cart.roundMoney(1.005), 1.01);
  assert.equal(cart.roundMoney(2.675), 2.68);
  assert.equal(cart.roundMoney(-1.005), -1.01);
  assert.equal(cart.toUsd(4_000_000, "LBP", 89500), 44.69);
  assert.equal(cart.fromUsd(9.69, 89500, 1000), 867000);
  assert.equal(cart.cashTolerance(settings), 0.01);
});

test("totals: line and cart discounts, exclusive and inclusive tax", () => {
  const lines = [
    { ...item(), quantity: 2, discount: 0, serials: [] },
    { ...item({ variantId: "v2", unitPrice: 9.99 }), quantity: 1, discount: 0.99, serials: [] },
  ];
  const plain = cart.computeTotals(lines, 4, settings);
  assert.equal(plain.subtotal, 59.99);
  assert.equal(plain.discountTotal, 4.99);
  assert.equal(plain.total, 55);
  assert.equal(plain.itemCount, 3);

  const four = [{ ...item(), quantity: 4, discount: 0, serials: [] }];
  const exclusive = cart.computeTotals(four, 0, { ...settings, taxEnabled: true });
  assert.equal(exclusive.tax, 11);
  assert.equal(exclusive.total, 111);
  const inclusive = cart.computeTotals(four, 0, {
    ...settings,
    taxEnabled: true,
    taxInclusive: true,
  });
  assert.equal(inclusive.tax, 9.91);
  assert.equal(inclusive.total, 100);
});

test("tenders: split USD + LBP, change, rounding tolerance and card overpayment", () => {
  const split = cart.summarizeTenders(
    [
      { id: "a", method: "cash", currency: "USD", amount: 20, reference: "" },
      { id: "b", method: "cash", currency: "LBP", amount: 4_000_000, reference: "" },
    ],
    55,
    settings,
  );
  assert.equal(split.paid, 64.69);
  assert.equal(split.change, 9.69);
  assert.equal(split.remaining, 0);
  assert.ok(split.complete);

  // 10.37 USD paid as 928,000 LBP: within one rounding step, so no change and complete.
  const rounded = cart.summarizeTenders(
    [{ id: "c", method: "cash", currency: "LBP", amount: 928_000, reference: "" }],
    10.37,
    settings,
  );
  assert.equal(rounded.change, 0);
  assert.equal(rounded.remaining, 0);
  assert.ok(rounded.complete);

  const short = cart.summarizeTenders(
    [{ id: "d", method: "cash", currency: "USD", amount: 20, reference: "" }],
    25,
    settings,
  );
  assert.equal(short.remaining, 5);
  assert.equal(short.complete, false);

  const card = cart.summarizeTenders(
    [{ id: "e", method: "card", currency: "USD", amount: 30, reference: "" }],
    25,
    settings,
  );
  assert.ok(card.nonCashOverpaid);
  assert.equal(card.complete, false);
});

test("cart issues: serials, stock and the cashier discount limit", () => {
  const phone = {
    ...item({ variantId: "ph", serialTracking: true, unitPrice: 300, stock: 1 }),
    quantity: 2,
    discount: 0,
    serials: ["SN1"],
  };
  const issues = cart.cartIssues([phone], 0, settings, { isAdmin: false });
  assert.deepEqual(issues.map((issue) => issue.kind).sort(), ["serials", "stock"]);
  const discounted = [{ ...item(), quantity: 1, discount: 7.5, serials: [] }];
  assert.ok(
    cart
      .cartIssues(discounted, 0, settings, { isAdmin: false })
      .some((issue) => issue.kind === "discount_limit"),
  );
  assert.equal(cart.cartIssues(discounted, 0, settings, { isAdmin: true }).length, 0);
  assert.deepEqual(cart.cartIssues([], 0, settings, { isAdmin: false }), [{ kind: "empty" }]);
});

test("adding scans merges lines, fills pending serials and refuses duplicates", () => {
  let result = cart.addToCart([], item({ serialTracking: true }));
  assert.equal(result.lines[0].quantity, 1);
  assert.deepEqual(result.lines[0].serials, []);
  // Scanning the IMEI of the unit added by barcode fills it instead of adding another.
  result = cart.addToCart(result.lines, item({ serialTracking: true }), "IMEI-1");
  assert.equal(result.lines[0].quantity, 1);
  assert.deepEqual(result.lines[0].serials, ["IMEI-1"]);
  result = cart.addToCart(result.lines, item({ serialTracking: true }), "IMEI-2");
  assert.equal(result.lines[0].quantity, 2);
  const duplicate = cart.addToCart(result.lines, item({ serialTracking: true }), "imei-1");
  assert.equal(duplicate.error, "duplicate_serial");

  const lowered = cart.setLineQuantity(result.lines, "v1", 1);
  assert.deepEqual(lowered[0].serials, ["IMEI-1"]);
  assert.equal(cart.setLineQuantity(result.lines, "v1", 0).length, 0);
});

test("discounts and quick cash", () => {
  assert.equal(cart.discountAmount(50, 10, "percent"), 5);
  assert.equal(cart.discountAmount(50, 80, "amount"), 50);
  assert.equal(cart.discountAmount(50, -1, "amount"), 0);
  assert.deepEqual(cart.quickCashAmounts(17.5, "USD", 89500, 1000), [17.5, 18, 20, 50, 100]);
  const lbp = cart.quickCashAmounts(17.5, "LBP", 89500, 1000);
  assert.equal(lbp[0], 1_566_000);
  assert.ok(lbp.every((value) => value >= lbp[0]));
});

test("line refunds match the server's proportional rule", () => {
  const line = { quantity: 3, returnedQuantity: 0, allocatedTotal: 27, refundedTotal: 0 };
  assert.equal(cart.lineRefund(line, 1), 9);
  assert.equal(cart.lineRefund({ ...line, returnedQuantity: 1, refundedTotal: 9 }, 2), 18);
  const odd = { quantity: 3, returnedQuantity: 0, allocatedTotal: 10, refundedTotal: 0 };
  assert.equal(cart.lineRefund(odd, 1), 3.33);
  assert.equal(cart.lineRefund({ ...odd, returnedQuantity: 2, refundedTotal: 6.66 }, 1), 3.34);
});

test("sale payload carries exactly what the server validates", () => {
  const lines = [{ ...item(), quantity: 2, discount: 1.004, serials: [] }];
  const payload = cart.salePayload({
    idempotencyKey: "pos-1234567890abcdef",
    shiftId: "shift",
    lines,
    cartDiscount: 0,
    total: 49,
    tenders: [{ id: "x", method: "cash", currency: "USD", amount: 50, reference: " " }],
    changeCurrency: "LBP",
    customerName: "  ",
    customerTaxNumber: "",
    notes: "",
  });
  assert.equal(payload.customer_name, null);
  assert.deepEqual(payload.items, [{ variant_id: "v1", quantity: 2, discount: 1, serials: [] }]);
  assert.equal(payload.payments[0].reference, null);
  assert.equal(payload.change_currency, "LBP");
});
