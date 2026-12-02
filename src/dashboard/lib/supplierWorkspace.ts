import type { PurchaseOrderSummary, ReceivingSupplier } from "@/dashboard/data/receiving";

export function buildSupplierStats(purchaseOrders: readonly PurchaseOrderSummary[]) {
  const result = new Map<string, { poCount: number; spend: number; lastPoAt: string | null }>();
  for (const po of purchaseOrders) {
    const current = result.get(po.supplierId) ?? { poCount: 0, spend: 0, lastPoAt: null };
    current.poCount += 1;
    if (!["cancelled", "rejected"].includes(po.status))
      current.spend += po.grandTotal * po.exchangeRate;
    if (!current.lastPoAt || new Date(po.createdAt) > new Date(current.lastPoAt))
      current.lastPoAt = po.createdAt;
    result.set(po.supplierId, current);
  }
  return result;
}

export function filterSuppliers(suppliers: ReceivingSupplier[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return suppliers;
  return suppliers.filter((supplier) =>
    [supplier.name, supplier.code, supplier.phone, supplier.email]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
}
