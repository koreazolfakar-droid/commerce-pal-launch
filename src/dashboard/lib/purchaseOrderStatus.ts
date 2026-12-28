export type PurchaseOrderTone = "neutral" | "info" | "success" | "warning" | "danger";

/** One wording and one colour per purchase-order status, on the list, the filters and the detail page. */
export const PURCHASE_ORDER_STATUS: Record<
  string,
  { en: string; ar: string; tone: PurchaseOrderTone }
> = {
  draft: { en: "Draft", ar: "مسودة", tone: "neutral" },
  pending_approval: { en: "Pending approval", ar: "بانتظار الموافقة", tone: "warning" },
  approved: { en: "Approved", ar: "موافق عليه", tone: "info" },
  ordered: { en: "Issued", ar: "صادر", tone: "info" },
  partially_received: { en: "Partially received", ar: "مستلم جزئياً", tone: "warning" },
  received: { en: "Received", ar: "مستلم", tone: "success" },
  closed: { en: "Closed", ar: "مغلق", tone: "neutral" },
  rejected: { en: "Rejected", ar: "مرفوض", tone: "danger" },
  cancelled: { en: "Cancelled", ar: "ملغى", tone: "neutral" },
};

export function purchaseOrderStatusLabel(status: string, lang: string) {
  const known = PURCHASE_ORDER_STATUS[status];
  if (known) return lang === "ar" ? known.ar : known.en;
  const text = (status || "event").replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
