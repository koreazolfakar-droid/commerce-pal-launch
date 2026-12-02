import type { PurchaseOrderSummary, ReceivingSummary } from "@/dashboard/data/receiving";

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
    const now = clock();
    if (
      (needle && !`${po.poNumber} ${po.supplierName} ${po.status}`.toLowerCase().includes(needle)) ||
      (poStatusFilter !== "all" && po.status !== poStatusFilter) ||
      (poSupplierFilter !== "all" && po.supplierId !== poSupplierFilter)
    ) {
      return false;
    }
    if (poDeliveryFilter === "all") return true;
    if (poDeliveryFilter === "unscheduled") return !po.expectedAt;
    if (!po.expectedAt) return false;

    const expected = new Date(po.expectedAt);
    switch (poDeliveryFilter) {
      case "overdue":
        return expected < now && !["received", "closed", "cancelled"].includes(po.status);
      case "today": {
        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const endOfToday = new Date(now);
        endOfToday.setHours(23, 59, 59, 999);
        return expected >= startOfToday && expected <= endOfToday;
      }
      case "next7": {
        const nextSevenDays = new Date(now);
        nextSevenDays.setDate(nextSevenDays.getDate() + 7);
        return expected >= now && expected <= nextSevenDays;
      }
      default:
        return false;
    }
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
