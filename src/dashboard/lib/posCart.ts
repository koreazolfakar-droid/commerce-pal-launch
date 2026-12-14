/**
 * Point-of-sale cart and tender math.
 *
 * Mirrors the server rules in pos_create_sale (supabase migration
 * 20261214120000_billing_pos_invoices.sql) so the register shows exactly what
 * the database will charge. The server recomputes everything and rejects the
 * sale with `pricing_changed` if the expected total differs.
 *
 * Dependency-free so it can be unit tested in isolation.
 */

export type PosTenderMethod = "cash" | "card" | "whish" | "transfer";

export type PosCartLine = {
  variantId: string;
  productId: string;
  title: string;
  variantTitle: string;
  sku: string;
  imageUrl: string;
  unitPrice: number;
  quantity: number;
  /** Absolute discount for the whole line, in the order currency. */
  discount: number;
  serialTracking: boolean;
  serials: string[];
  stock: number;
  trackInventory: boolean;
  allowBackorder: boolean;
};

export type PosTender = {
  id: string;
  method: PosTenderMethod;
  currency: string;
  amount: number;
  reference: string;
};

export type PosMoneySettings = {
  secondaryCurrency: string;
  exchangeRate: number;
  secondaryRounding: number;
  taxEnabled: boolean;
  taxRate: number;
  taxInclusive: boolean;
  maxCashierDiscountPercent: number;
};

export type PosTotals = {
  itemCount: number;
  subtotal: number;
  lineDiscounts: number;
  cartDiscount: number;
  discountTotal: number;
  discountPercent: number;
  net: number;
  tax: number;
  total: number;
};

export type PosTenderSummary = {
  paid: number;
  nonCash: number;
  remaining: number;
  change: number;
  tolerance: number;
  complete: boolean;
  nonCashOverpaid: boolean;
};

/** Round half away from zero to cents, like Postgres numeric round(x, 2). */
export function roundMoney(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  const scaled = Math.abs(value) * factor;
  // Nudge values like 1.005 that are stored as 1.00499999… back to the half.
  const rounded = Math.round(scaled + 1e-7) / factor;
  return value < 0 ? -rounded : rounded;
}

export function toUsd(amount: number, currency: string, rate: number): number {
  if (currency === "USD") return roundMoney(amount);
  if (!(rate > 0)) return 0;
  return roundMoney(amount / rate);
}

/** USD → secondary currency, rounded to the cash step (e.g. 1,000 LBP). */
export function fromUsd(usd: number, rate: number, step: number): number {
  if (!(rate > 0)) return 0;
  if (!(step > 0)) return roundMoney(usd * rate);
  return Math.round((usd * rate) / step + 1e-9) * step;
}

export function cashTolerance(
  settings: Pick<PosMoneySettings, "secondaryRounding" | "exchangeRate">,
): number {
  const rate = settings.exchangeRate > 0 ? settings.exchangeRate : 1;
  return Math.max(0.01, roundMoney((settings.secondaryRounding || 0) / rate));
}

export function lineGross(line: Pick<PosCartLine, "unitPrice" | "quantity">): number {
  return roundMoney(line.unitPrice * line.quantity);
}

export function lineNet(line: Pick<PosCartLine, "unitPrice" | "quantity" | "discount">): number {
  return roundMoney(lineGross(line) - line.discount);
}

export function computeTotals(
  lines: readonly PosCartLine[],
  cartDiscount: number,
  settings: Pick<PosMoneySettings, "taxEnabled" | "taxRate" | "taxInclusive">,
): PosTotals {
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + lineGross(line), 0));
  const lineDiscounts = roundMoney(lines.reduce((sum, line) => sum + roundMoney(line.discount), 0));
  const cart = roundMoney(Math.max(0, cartDiscount));
  const net = roundMoney(subtotal - lineDiscounts - cart);
  let tax = 0;
  let total = net;
  if (settings.taxEnabled && settings.taxRate > 0) {
    if (settings.taxInclusive) {
      tax = roundMoney(net - net / (1 + settings.taxRate / 100));
    } else {
      tax = roundMoney((net * settings.taxRate) / 100);
      total = roundMoney(net + tax);
    }
  }
  const discountTotal = roundMoney(lineDiscounts + cart);
  return {
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    subtotal,
    lineDiscounts,
    cartDiscount: cart,
    discountTotal,
    discountPercent: subtotal > 0 ? (discountTotal / subtotal) * 100 : 0,
    net,
    tax,
    total,
  };
}

export function summarizeTenders(
  tenders: readonly PosTender[],
  total: number,
  settings: Pick<PosMoneySettings, "exchangeRate" | "secondaryRounding">,
): PosTenderSummary {
  const tolerance = cashTolerance(settings);
  let paid = 0;
  let nonCash = 0;
  for (const tender of tenders) {
    const usd = toUsd(tender.amount, tender.currency, settings.exchangeRate);
    paid += usd;
    if (tender.method !== "cash") nonCash += usd;
  }
  paid = roundMoney(paid);
  nonCash = roundMoney(nonCash);
  const rawRemaining = roundMoney(total - paid);
  const remaining = rawRemaining > tolerance ? rawRemaining : 0;
  const rawChange = roundMoney(paid - total);
  const change = rawChange > tolerance ? rawChange : 0;
  const nonCashOverpaid = nonCash > total + 0.005;
  return {
    paid,
    nonCash,
    remaining,
    change,
    tolerance,
    complete: (total === 0 || tenders.length > 0) && paid + tolerance >= total && !nonCashOverpaid,
    nonCashOverpaid,
  };
}

export type PosCartIssue =
  | { kind: "empty" }
  | { kind: "serials"; variantId: string; missing: number }
  | { kind: "stock"; variantId: string; available: number }
  | { kind: "line_discount"; variantId: string }
  | { kind: "cart_discount" }
  | { kind: "discount_limit"; limit: number };

export function cartIssues(
  lines: readonly PosCartLine[],
  cartDiscount: number,
  settings: Pick<
    PosMoneySettings,
    "maxCashierDiscountPercent" | "taxEnabled" | "taxRate" | "taxInclusive"
  >,
  options: { isAdmin: boolean },
): PosCartIssue[] {
  const issues: PosCartIssue[] = [];
  if (lines.length === 0) return [{ kind: "empty" }];
  for (const line of lines) {
    if (line.serialTracking && line.serials.length !== line.quantity) {
      issues.push({
        kind: "serials",
        variantId: line.variantId,
        missing: line.quantity - line.serials.length,
      });
    }
    if (line.trackInventory && !line.allowBackorder && line.quantity > line.stock) {
      issues.push({ kind: "stock", variantId: line.variantId, available: line.stock });
    }
    if (line.discount < 0 || line.discount > lineGross(line) + 0.001) {
      issues.push({ kind: "line_discount", variantId: line.variantId });
    }
  }
  const totals = computeTotals(lines, cartDiscount, settings);
  if (cartDiscount < 0 || cartDiscount > totals.subtotal - totals.lineDiscounts + 0.001) {
    issues.push({ kind: "cart_discount" });
  }
  if (!options.isAdmin && totals.discountPercent > settings.maxCashierDiscountPercent + 0.001) {
    issues.push({ kind: "discount_limit", limit: settings.maxCashierDiscountPercent });
  }
  return issues;
}

/** Converts a discount typed as a percentage or an amount into an amount. */
export function discountAmount(base: number, value: number, mode: "percent" | "amount"): number {
  if (!Number.isFinite(value) || value <= 0 || base <= 0) return 0;
  const amount = mode === "percent" ? (base * Math.min(value, 100)) / 100 : value;
  return roundMoney(Math.min(amount, base));
}

/** Convenient cash amounts a customer is likely to hand over. */
export function quickCashAmounts(
  due: number,
  currency: string,
  rate: number,
  step: number,
): number[] {
  if (!(due > 0)) return [];
  if (currency === "USD") {
    const exact = roundMoney(due);
    const candidates = [
      Math.ceil(exact),
      ...[5, 10, 20, 50, 100].map((note) => Math.ceil(exact / note) * note),
    ];
    return unique([exact, ...candidates])
      .filter((value) => value >= exact)
      .slice(0, 5);
  }
  const exact = fromUsd(due, rate, step);
  const candidates = [100_000, 500_000, 1_000_000, 5_000_000].map(
    (note) => Math.ceil(exact / note) * note,
  );
  return unique([exact, ...candidates])
    .filter((value) => value >= exact)
    .slice(0, 5);
}

function unique(values: number[]): number[] {
  return [...new Set(values.map((value) => roundMoney(value)))].sort((a, b) => a - b);
}

/** Adds a scanned product to the cart, merging with an existing line. */
export function addToCart(
  lines: readonly PosCartLine[],
  item: Omit<PosCartLine, "quantity" | "discount" | "serials">,
  serial?: string | null,
): { lines: PosCartLine[]; error?: "duplicate_serial" } {
  const normalized = serial?.trim() || null;
  const existing = lines.find((line) => line.variantId === item.variantId);
  if (
    normalized &&
    existing?.serials.some((value) => value.toLowerCase() === normalized.toLowerCase())
  ) {
    return { lines: [...lines], error: "duplicate_serial" };
  }
  if (existing && normalized && existing.serials.length < existing.quantity) {
    // Fill a unit that was added by barcode and is still waiting for its serial.
    return {
      lines: lines.map((line) =>
        line.variantId === item.variantId
          ? { ...line, serials: [...line.serials, normalized] }
          : line,
      ),
    };
  }
  if (existing) {
    return {
      lines: lines.map((line) =>
        line.variantId === item.variantId
          ? {
              ...line,
              quantity: line.quantity + 1,
              serials: normalized ? [...line.serials, normalized] : line.serials,
            }
          : line,
      ),
    };
  }
  return {
    lines: [
      ...lines,
      { ...item, quantity: 1, discount: 0, serials: normalized ? [normalized] : [] },
    ],
  };
}

export function setLineQuantity(
  lines: readonly PosCartLine[],
  variantId: string,
  quantity: number,
): PosCartLine[] {
  const next = Math.max(0, Math.min(999, Math.trunc(quantity)));
  if (next === 0) return lines.filter((line) => line.variantId !== variantId);
  return lines.map((line) => {
    if (line.variantId !== variantId) return line;
    const serials = line.serials.slice(0, next);
    const discount = Math.min(line.discount, roundMoney(line.unitPrice * next));
    return { ...line, quantity: next, serials, discount };
  });
}

/** Server payload for pos_create_sale. */
export function salePayload(input: {
  idempotencyKey: string;
  shiftId: string | null;
  lines: readonly PosCartLine[];
  cartDiscount: number;
  total: number;
  tenders: readonly PosTender[];
  changeCurrency: string;
  customerName: string;
  customerTaxNumber: string;
  notes: string;
}) {
  return {
    idempotency_key: input.idempotencyKey,
    shift_id: input.shiftId,
    customer_name: input.customerName.trim() || null,
    customer_tax_number: input.customerTaxNumber.trim() || null,
    notes: input.notes.trim() || null,
    items: input.lines.map((line) => ({
      variant_id: line.variantId,
      quantity: line.quantity,
      discount: roundMoney(line.discount),
      serials: line.serialTracking ? line.serials : [],
    })),
    cart_discount: roundMoney(input.cartDiscount),
    expected_total: roundMoney(input.total),
    payments: input.tenders.map((tender) => ({
      method: tender.method,
      currency: tender.currency,
      amount: roundMoney(tender.amount),
      reference: tender.reference.trim() || null,
    })),
    change_currency: input.changeCurrency,
  };
}

/**
 * Refund for returning `quantity` units of an invoice line, exactly as
 * pos_create_return computes it: a proportional share of the amount paid for
 * the line, and whatever is left of it for the last units.
 */
export function lineRefund(
  line: {
    quantity: number;
    returnedQuantity: number;
    allocatedTotal: number;
    refundedTotal: number;
  },
  quantity: number,
): number {
  if (quantity <= 0) return 0;
  if (line.quantity - line.returnedQuantity - quantity === 0) {
    return roundMoney(line.allocatedTotal - line.refundedTotal);
  }
  return roundMoney((line.allocatedTotal * quantity) / line.quantity);
}
