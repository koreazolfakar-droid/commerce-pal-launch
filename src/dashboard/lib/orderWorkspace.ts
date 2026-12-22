import type { DashboardOrderListItem } from "@/dashboard/data/orders";

export function money(order: Pick<DashboardOrderListItem, "currency" | "total">) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: order.currency || "USD",
  }).format(order.total);
}

/**
 * Order times follow the dashboard language, not the browser's. Same rule as
 * dashboardLocale() in lib/format.ts; kept inline because this module is
 * loaded on its own by the domain tests.
 */
export function formatDate(value: string, lang: "en" | "ar" = "en") {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(lang === "ar" ? "ar-u-nu-latn" : "en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
