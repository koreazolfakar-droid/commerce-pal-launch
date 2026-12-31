import type { PosCatalogItem } from "@/dashboard/data/billing";
import { posItemIsOut } from "@/dashboard/data/posCatalog";
import { formatNumber } from "@/dashboard/lib/billingFormat";
import type { PosCartIssue } from "@/dashboard/lib/posCart";

type PosLang = "en" | "ar";

/** "2 قطع", "11 قطعة" / "1 item": how many pieces the cart holds. */
export function piecesLabel(count: number, lang: PosLang) {
  const number = count.toLocaleString("en-US");
  if (lang === "en") return `${number} ${count === 1 ? "item" : "items"}`;
  return `${number} ${count >= 2 && count <= 10 ? "قطع" : "قطعة"}`;
}

/** "12 قطعة", "Out of stock" or "Not tracked". */
export function stockLabel(item: PosCatalogItem, lang: PosLang) {
  const ar = lang === "ar";
  if (posItemIsOut(item)) return ar ? "نفد المخزون" : "Out of stock";
  if (!item.trackInventory) return ar ? "غير متتبع" : "Not tracked";
  return ar ? `المخزون ${formatNumber(item.stock)}` : `Stock ${formatNumber(item.stock)}`;
}

/** What stops the sale, in one short sentence each. */
export function blockingText(issue: PosCartIssue, lang: PosLang) {
  const ar = lang === "ar";
  if (issue.kind === "serials")
    return ar
      ? `امسح ${issue.missing} رقم تسلسلي/IMEI إضافي.`
      : `Scan ${issue.missing} more serial/IMEI.`;
  if (issue.kind === "stock")
    return ar ? "بعض الأصناف غير متوفرة بالكمية المطلوبة." : "Some items are out of stock.";
  if (issue.kind === "discount_limit")
    return ar
      ? `الخصم فوق ${issue.limit}% يحتاج موافقة المدير.`
      : `Discounts above ${issue.limit}% need an admin.`;
  return ar ? "أحد الخصومات غير صالح." : "A discount is not valid.";
}
