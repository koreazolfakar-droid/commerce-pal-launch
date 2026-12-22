import type { ScanOutcome } from "@/dashboard/lib/receivingScan";

/** What each scan outcome means, in the receiver's words. */
export const OUTCOME_TEXT: Record<ScanOutcome, [string, string]> = {
  accepted: ["Counted", "تم العدّ"],
  unknown_code: ["Unknown code, not counted", "كود غير معروف، لم يُحتسب"],
  not_on_po: ["Not on this order, not counted", "غير موجود بهذا الطلب، لم يُحتسب"],
  inactive_product: [
    "Product is archived or not tracked in stock, not counted",
    "المنتج مؤرشف أو غير متتبّع بالمخزون، لم يُحتسب",
  ],
  supplier_link_inactive: [
    "This supplier no longer supplies it, not counted",
    "الربط مع هذا المورّد متوقف، لم يُحتسب",
  ],
  exceeds_remaining: ["More than ordered, not counted", "أكثر من الكمية المطلوبة، لم يُحتسب"],
  ambiguous: ["Which one is it?", "أي واحد منهم؟"],
};
