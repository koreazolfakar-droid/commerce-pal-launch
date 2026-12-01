import type { PurchaseOrderSummary } from "@/dashboard/data/receiving";

export function integerOrZero(value: string) {
  const parsed = Number(value || 0);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : NaN;
}

export function money(value: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
}

export function purchaseOrderProgress(po: Pick<PurchaseOrderSummary, "expectedUnits" | "receivedUnits">) {
  if (po.expectedUnits <= 0) return 0;
  return Math.min(100, Math.round((po.receivedUnits / po.expectedUnits) * 100));
}
