import type { DashboardLanguage } from "@/dashboard/lib/format";

/** Stored codes for how an order was paid and where it came from, in words. */
const PAYMENT_METHODS: Record<string, Record<DashboardLanguage, string>> = {
  cash: { en: "Cash", ar: "نقداً" },
  card: { en: "Card", ar: "بطاقة" },
  cash_on_delivery: { en: "Cash on delivery", ar: "الدفع عند الاستلام" },
  whish: { en: "Whish", ar: "Whish" },
  whish_money: { en: "Whish", ar: "Whish" },
  transfer: { en: "Transfer", ar: "تحويل" },
};

const ORDER_SOURCES: Record<string, Record<DashboardLanguage, string>> = {
  website: { en: "Website", ar: "الموقع" },
  pos: { en: "POS", ar: "الكاشير" },
};

function label(
  map: Record<string, Record<DashboardLanguage, string>>,
  value: string | null | undefined,
  lang: DashboardLanguage,
) {
  if (!value) return "—";
  return map[value.toLowerCase()]?.[lang] ?? value;
}

/** Codes without a name of their own are shown as stored, never hidden. */
export function paymentMethodLabel(value: string | null | undefined, lang: DashboardLanguage) {
  return label(PAYMENT_METHODS, value, lang);
}

export function orderSourceLabel(value: string | null | undefined, lang: DashboardLanguage) {
  return label(ORDER_SOURCES, value, lang);
}

/** Counter sales without a name are stored as "Walk-in customer". */
export function customerNameLabel(name: string, lang: DashboardLanguage) {
  return name === "Walk-in customer" && lang === "ar" ? "زبون مباشر" : name;
}

/** "3 طلبات قبل" / "3 earlier orders", or nothing for a first order. */
export function earlierOrders(count: number | null, ar: boolean) {
  if (!count) return "";
  if (!ar) return `${count} earlier ${count === 1 ? "order" : "orders"}`;
  if (count === 1) return "طلب قبل";
  if (count === 2) return "طلبين قبل";
  return `${count} ${count <= 10 ? "طلبات" : "طلب"} قبل`;
}

/** Direction of a name typed by staff: a Latin supplier in an Arabic list, or the other way round. */
export function nameDirection(name: string | null | undefined) {
  const first = /[A-Za-z\u0590-\u08FF]/.exec(name ?? "")?.[0];
  return first ? (/[A-Za-z]/.test(first) ? "ltr" : "rtl") : undefined;
}
