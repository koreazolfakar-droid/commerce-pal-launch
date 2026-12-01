import type { PurchaseOrderSummary, ReceivingSummary, ReceivingSupplier, ProcurementProductOption } from "@/dashboard/data/receiving";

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

export function filterPurchaseOrders(
  purchaseOrders: PurchaseOrderSummary[],
  query: string,
  poStatusFilter: string,
  poSupplierFilter: string,
  poDeliveryFilter: string,
  clock: () => Date = () => new Date(),
) {
  const needle = query.trim().toLowerCase();
  return purchaseOrders.filter((po) => {
    const matchesSearch =
      !needle || `${po.poNumber} ${po.supplierName} ${po.status}`.toLowerCase().includes(needle);
    const matchesStatus = poStatusFilter === "all" || po.status === poStatusFilter;
    const matchesSupplier = poSupplierFilter === "all" || po.supplierId === poSupplierFilter;
    const now = clock();
    const expected = po.expectedAt ? new Date(po.expectedAt) : null;
    const endOfToday = new Date(now);
    endOfToday.setHours(23, 59, 59, 999);
    const nextSevenDays = new Date(now);
    nextSevenDays.setDate(nextSevenDays.getDate() + 7);
    const matchesDelivery =
      poDeliveryFilter === "all" ||
      (poDeliveryFilter === "overdue" &&
        expected != null &&
        expected < now &&
        !["received", "closed", "cancelled"].includes(po.status)) ||
      (poDeliveryFilter === "today" &&
        expected != null &&
        expected >= new Date(now.getFullYear(), now.getMonth(), now.getDate()) &&
        expected <= endOfToday) ||
      (poDeliveryFilter === "next7" &&
        expected != null &&
        expected >= now &&
        expected <= nextSevenDays) ||
      (poDeliveryFilter === "unscheduled" && expected == null);
    return matchesSearch && matchesStatus && matchesSupplier && matchesDelivery;
  });
}

export function filterReceivings(receivings: ReceivingSummary[], query: string) {
  const needle = query.trim().toLowerCase();
  if (!needle) return receivings;
  return receivings.filter((receipt) =>
    `${receipt.receiptNumber} ${receipt.poNumber} ${receipt.supplierName} ${receipt.invoiceNumber} ${receipt.employee}`
      .toLowerCase()
      .includes(needle),
  );
}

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

export function optionKeyForLine(
  line: PurchaseOrderSummary["items"][number],
  options: ProcurementProductOption[],
) {
  const preferred = line.variantId ?? line.productId;
  if (options.some((option) => option.key === preferred)) return preferred;
  return (
    options.find(
      (option) => option.productId === line.productId && option.variantId === line.variantId,
    )?.key ?? ""
  );
}

export function previewPurchaseOrderTotal(
  lines: readonly { expectedQuantity: string; unitCost: string }[],
  discount: string,
  tax: string,
  shipping: string,
) {
  const subtotal = lines.reduce((sum, line) => {
    const qty = Number(line.expectedQuantity || 0);
    const cost = Number(line.unitCost || 0);
    return sum + (Number.isFinite(qty) ? qty : 0) * (Number.isFinite(cost) ? cost : 0);
  }, 0);
  return Math.max(0, subtotal - Number(discount || 0) + Number(tax || 0) + Number(shipping || 0));
}
