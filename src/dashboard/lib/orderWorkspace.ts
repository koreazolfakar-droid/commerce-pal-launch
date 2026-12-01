import type { DashboardOrderListItem } from "@/dashboard/data/orders";

export function money(order: Pick<DashboardOrderListItem, "currency" | "total">) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: order.currency || "USD",
  }).format(order.total);
}

export function formatDate(value: string) {
  return new Date(value).toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
