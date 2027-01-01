import type {
  CreatePurchaseOrderInput,
  ProcurementProductOption,
} from "@/dashboard/data/receiving";
import { orderLineUnits } from "@/dashboard/lib/receivingTerms";

/** What the create and the edit form hold, as typed. */
export type PurchaseOrderDraftLine = {
  id: string;
  optionKey: string;
  /** Units paid for; free units are typed separately and added on save. */
  expectedQuantity: string;
  freeQuantity: string;
  unitCost: string;
};

export type PurchaseOrderDraft = {
  supplierId: string;
  locationId: string;
  poNumber: string;
  expectedAt: string;
  currency: string;
  exchangeRate: string;
  discount: string;
  tax: string;
  shipping: string;
  notes: string;
  lines: PurchaseOrderDraftLine[];
};

export const EMPTY_PURCHASE_ORDER: PurchaseOrderDraft = {
  supplierId: "",
  locationId: "",
  poNumber: "",
  expectedAt: "",
  currency: "USD",
  exchangeRate: "1",
  discount: "0",
  tax: "0",
  shipping: "0",
  notes: "",
  lines: [],
};

export function newDraftLine(optionKey: string): PurchaseOrderDraftLine {
  return {
    id: crypto.randomUUID(),
    optionKey,
    expectedQuantity: "1",
    freeQuantity: "0",
    unitCost: "0",
  };
}

const numberOrZero = (value: string) => {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

export function draftLineTotal(line: PurchaseOrderDraftLine) {
  return numberOrZero(line.expectedQuantity) * numberOrZero(line.unitCost);
}

export function draftTotals(draft: PurchaseOrderDraft) {
  const subtotal = draft.lines.reduce((sum, line) => sum + draftLineTotal(line), 0);
  return {
    subtotal,
    total: Math.max(
      0,
      subtotal -
        numberOrZero(draft.discount) +
        numberOrZero(draft.tax) +
        numberOrZero(draft.shipping),
    ),
  };
}

/** A stored time as a datetime-local field writes it: in the reader's own zone. */
export function toLocalDateTime(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** The checked form as the database takes it. Throws the sentence to show. */
export function purchaseOrderInput(
  draft: PurchaseOrderDraft,
  options: ProcurementProductOption[],
  lang: string,
): CreatePurchaseOrderInput {
  if (!draft.supplierId) throw new Error("Select a supplier.");
  if (!draft.poNumber.trim()) throw new Error("PO number is required.");
  if (!draft.locationId) throw new Error("Select a store / warehouse.");
  if (!draft.lines.length) throw new Error("Add at least one product.");
  for (const [label, value] of [
    ["Discount", draft.discount],
    ["Tax", draft.tax],
    ["Shipping", draft.shipping],
  ]) {
    if (!Number.isFinite(Number(value || 0)) || Number(value || 0) < 0)
      throw new Error(`${label} must be zero or greater.`);
  }
  const exchangeRate = Number(draft.exchangeRate);
  if (!draft.exchangeRate.trim() || !Number.isFinite(exchangeRate) || exchangeRate <= 0)
    throw new Error("Enter a positive exchange rate.");

  const used = new Set<string>();
  const items = draft.lines.map((line) => {
    const option = options.find((item) => item.key === line.optionKey);
    if (!option) throw new Error("Select a valid product.");
    if (used.has(option.key)) throw new Error("The same product / variant cannot be added twice.");
    used.add(option.key);
    const units = orderLineUnits(line.expectedQuantity, line.freeQuantity);
    if (!units)
      throw new Error(
        lang === "ar"
          ? "اكتب كميات صحيحة: مدفوعة أو مجانية، بأعداد صحيحة."
          : "Enter whole paid or free quantities, at least one unit in total.",
      );
    const unitCost = Number(line.unitCost);
    if (!line.unitCost.trim() || !Number.isFinite(unitCost) || unitCost < 0)
      throw new Error("Unit cost must be zero or greater.");
    return { productId: option.productId, variantId: option.variantId, ...units, unitCost };
  });

  return {
    supplierId: draft.supplierId,
    locationId: draft.locationId,
    poNumber: draft.poNumber,
    currency: draft.currency,
    expectedAt: draft.expectedAt ? new Date(draft.expectedAt).toISOString() : null,
    discountAmount: Number(draft.discount || 0),
    taxAmount: Number(draft.tax || 0),
    shippingAmount: Number(draft.shipping || 0),
    exchangeRate,
    notes: draft.notes,
    items,
  };
}
