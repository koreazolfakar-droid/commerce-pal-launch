import type { InventoryRow } from "@/dashboard/data/inventory";

export type StockState = "none" | "out" | "low" | "in";

/** The state of one variant against the page's low-stock limit. */
export function stockState(
  row: Pick<InventoryRow, "stock" | "trackInventory">,
  limit: number,
): StockState {
  if (!row.trackInventory) return "none";
  return row.stock <= 0 ? "out" : row.stock <= limit ? "low" : "in";
}

export const STOCK_STATE_TONE = { out: "bad", low: "warn", in: "good", none: "neutral" } as const;

export function stockStateLabel(state: StockState, ar: boolean) {
  return {
    out: ar ? "نفد" : "Out of stock",
    low: ar ? "منخفض" : "Low stock",
    in: ar ? "متوفر" : "In stock",
    none: ar ? "غير متتبَّع" : "Not tracked",
  }[state];
}

/** The same fields the inventory list searches on the server. */
export function matchesInventorySearch(row: InventoryRow, search: string) {
  const wanted = search.trim().toLowerCase();
  if (!wanted) return true;
  return [row.productName, row.variantTitle, row.optionsLabel, row.sku, row.barcode, row.brand]
    .join(" ")
    .toLowerCase()
    .includes(wanted);
}

/** Imported single-variant products carry a placeholder title and option. */
export function shownVariantName(row: InventoryRow) {
  const title = row.variantTitle.trim();
  return /^default( title)?$/i.test(title) ? "" : title;
}
/** The options as "Storage: 256GB", unless the variant's name already says them all. */
export function shownOptions(row: InventoryRow) {
  if (/^title: default title$/i.test(row.optionsLabel)) return "";
  const name = shownVariantName(row).toLowerCase();
  const said = row.optionsLabel
    .split(" · ")
    .every((option) => name.includes(option.slice(option.indexOf(": ") + 2).toLowerCase()));
  return name && said ? "" : row.optionsLabel;
}
export function variantLabel(row: InventoryRow, fallback: string) {
  return `${row.productName} — ${row.variantTitle || fallback}`;
}

/** Opens a purchase order with this item on it, and its supplier when one is known. */
export function orderFromSupplierHref(variantId: string, supplierId?: string) {
  const query = new URLSearchParams({ variant: variantId });
  if (supplierId) query.set("supplier", supplierId);
  return `/dashboard/purchase-orders/new?${query}`;
}
