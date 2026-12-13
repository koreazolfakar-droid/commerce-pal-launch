/**
 * Customer-facing order status vocabulary shared by the account hub and the
 * My orders pages, so a status reads the same everywhere a shopper sees it.
 */

const STATUS_LABELS: Record<string, [en: string, ar: string]> = {
  new: ["Received", "تم استلام الطلب"],
  confirmed: ["Confirmed", "تم التأكيد"],
  processing: ["Preparing", "قيد التحضير"],
  ready: ["Ready", "جاهز"],
  out_for_delivery: ["On the way", "في الطريق"],
  delivered: ["Delivered", "تم التوصيل"],
  done: ["Delivered", "تم التوصيل"],
  cancelled: ["Cancelled", "ملغي"],
};

export const ORDER_STAGE_COUNT = 5;

export const ORDER_STAGE_LABELS: Record<"en" | "ar", readonly string[]> = {
  en: ["Received", "Preparing", "Ready", "On the way", "Delivered"],
  ar: ["استلمنا", "تحضير", "جاهز", "بالطريق", "تم التوصيل"],
};

export function customerStatusLabel(status: string, ar: boolean) {
  const label = STATUS_LABELS[status];
  return label ? label[ar ? 1 : 0] : status.replaceAll("_", " ");
}

/** Index into the five customer-visible stages; 0 for received/confirmed. */
export function orderStageIndex(status: string) {
  if (status === "processing") return 1;
  if (status === "ready") return 2;
  if (status === "out_for_delivery") return 3;
  if (status === "delivered" || status === "done") return 4;
  return 0;
}

export function isDeliveredOrder(status: string) {
  return status === "delivered" || status === "done";
}

export function isPastOrder(status: string) {
  return isDeliveredOrder(status) || status === "cancelled";
}
