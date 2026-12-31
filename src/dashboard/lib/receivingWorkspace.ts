import type { PurchaseOrderSummary, ReceivingSummary } from "@/dashboard/data/receiving";

export function integerOrZero(value: string) {
  const parsed = Number(value || 0);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : NaN;
}

export function money(value: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
}

export function purchaseOrderProgress(
  po: Pick<PurchaseOrderSummary, "expectedUnits" | "receivedUnits">,
) {
  if (po.expectedUnits <= 0) return 0;
  return Math.min(100, Math.round((po.receivedUnits / po.expectedUnits) * 100));
}

/** The supplier still owes goods: nothing refused, cancelled or finished. */
const DONE = ["received", "closed", "cancelled", "rejected"];

export function isPurchaseOrderOverdue(
  po: Pick<PurchaseOrderSummary, "expectedAt" | "status">,
  now = Date.now(),
) {
  return (
    po.expectedAt !== null && new Date(po.expectedAt).getTime() < now && !DONE.includes(po.status)
  );
}

/**
 * Suppliers with goods on the way who delivered more than half of their
 * finished orders after the agreed date. Fewer than three such orders say
 * nothing about a supplier yet.
 */
export function usuallyLateSuppliers(
  purchaseOrders: PurchaseOrderSummary[],
  receivings: ReceivingSummary[],
) {
  const lastReceipt = new Map<string, number>();
  for (const receipt of receivings) {
    if (receipt.status !== "approved") continue;
    const time = new Date(receipt.approvedAt ?? receipt.receivedAt).getTime();
    lastReceipt.set(
      receipt.purchaseOrderId,
      Math.max(time, lastReceipt.get(receipt.purchaseOrderId) ?? 0),
    );
  }
  const suppliers = new Map<string, { name: string; done: number; late: number; open: boolean }>();
  for (const po of purchaseOrders) {
    const row = suppliers.get(po.supplierId) ?? {
      name: po.supplierName,
      done: 0,
      late: 0,
      open: false,
    };
    suppliers.set(po.supplierId, row);
    if (po.status === "ordered" || po.status === "partially_received") row.open = true;
    const arrived = lastReceipt.get(po.id);
    if ((po.status !== "received" && po.status !== "closed") || !po.expectedAt || !arrived)
      continue;
    row.done += 1;
    if (arrived > new Date(po.expectedAt).getTime()) row.late += 1;
  }
  return [...suppliers.values()]
    .filter((row) => row.open && row.done >= 3 && row.late / row.done > 0.5)
    .map((row) => row.name);
}

export function receiptStatusLabel(status: string, lang: string) {
  const ar = lang === "ar";
  if (status === "draft") return ar ? "بانتظار الاعتماد" : "Awaiting approval";
  if (status === "approved") return ar ? "معتمد" : "Approved";
  if (status === "voided") return ar ? "ملغى" : "Voided";
  return status.charAt(0).toUpperCase() + status.slice(1).replaceAll("_", " ");
}
