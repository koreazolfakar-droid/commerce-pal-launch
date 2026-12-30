import { looseSupabase } from "@/integrations/supabase/looseClient";
import { getDashboardRole } from "@/dashboard/data/catalog";

export type DashboardHomeOrder = {
  id: string;
  orderNumber: string;
  customer: string;
  total: number;
  currency: string;
  status: string;
  paymentStatus: string;
  createdAt: string;
};

export type DashboardHomeTrendPoint = {
  date: string;
  label: string;
  revenue: number;
  orders: number;
};

export type DashboardHomeTopProduct = {
  productId: string | null;
  title: string;
  quantity: number;
  revenue: number;
};

export type DashboardHomeTopBrand = {
  brandId: string;
  name: string;
  revenue: number;
  share: number;
};

export type DashboardHomeSnapshot = {
  periodStart: string;
  periodEnd: string;
  totalSales: number;
  ordersLast30Days: number;
  customerCount: number;
  productCount: number;
  activeProductCount: number;
  totalUnits: number;
  lowStockVariants: number;
  outOfStockVariants: number;
  visibleBrandCount: number;
  recentOrders: DashboardHomeOrder[];
  trend: DashboardHomeTrendPoint[];
  topProducts: DashboardHomeTopProduct[];
  topBrands: DashboardHomeTopBrand[];
};

function throwIfError(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function requireDashboardStaff() {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard authentication is required.");
  return role;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function array(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(object) : [];
}

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function number(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullableText(value: unknown) {
  return typeof value === "string" && value ? value : null;
}

function normalizeSnapshot(value: unknown): DashboardHomeSnapshot {
  const row = object(value);

  return {
    periodStart: text(row.periodStart),
    periodEnd: text(row.periodEnd),
    totalSales: number(row.totalSales),
    ordersLast30Days: number(row.ordersLast30Days),
    customerCount: number(row.customerCount),
    productCount: number(row.productCount),
    activeProductCount: number(row.activeProductCount),
    totalUnits: number(row.totalUnits),
    lowStockVariants: number(row.lowStockVariants),
    outOfStockVariants: number(row.outOfStockVariants),
    visibleBrandCount: number(row.visibleBrandCount),
    recentOrders: array(row.recentOrders).map((item) => ({
      id: text(item.id),
      orderNumber: text(item.orderNumber),
      customer: text(item.customer),
      total: number(item.total),
      currency: text(item.currency) || "USD",
      status: text(item.status),
      paymentStatus: text(item.paymentStatus),
      createdAt: text(item.createdAt),
    })),
    trend: array(row.trend).map((item) => ({
      date: text(item.date),
      label: text(item.label),
      revenue: number(item.revenue),
      orders: number(item.orders),
    })),
    topProducts: array(row.topProducts).map((item) => ({
      productId: nullableText(item.productId),
      title: text(item.title),
      quantity: number(item.quantity),
      revenue: number(item.revenue),
    })),
    topBrands: array(row.topBrands).map((item) => ({
      brandId: text(item.brandId),
      name: text(item.name),
      revenue: number(item.revenue),
      share: number(item.share),
    })),
  };
}

/** Paid sales and order count for the window just before the last `days`
 * days, from the same server function and window length, so the home page
 * can say how the current period compares. */
export type DashboardReportDays = 1 | 7 | 30 | 90;

export async function loadDashboardHomePreviousPeriod(
  days: DashboardReportDays = 30,
): Promise<{ totalSales: number; orders: number; trend: DashboardHomeTrendPoint[] }> {
  await requireDashboardStaff();

  // The same elapsed time, `days` earlier: today so far against yesterday up
  // to the same hour, so a period that is still running is not set against a
  // finished one.
  const now = new Date();
  const currentStart = new Date(now);
  currentStart.setUTCDate(currentStart.getUTCDate() - (days - 1));
  currentStart.setUTCHours(0, 0, 0, 0);
  const shift = days * 24 * 60 * 60 * 1000;
  const start = new Date(currentStart.getTime() - shift);
  const end = new Date(now.getTime() - shift);

  const { data, error } = await looseSupabase.rpc("get_dashboard_home_snapshot", {
    p_start: start.toISOString(),
    p_end: end.toISOString(),
  });
  throwIfError(error, "Loading the previous period failed");
  const snapshot = normalizeSnapshot(data);
  return {
    totalSales: snapshot.totalSales,
    orders: snapshot.ordersLast30Days,
    trend: snapshot.trend,
  };
}

export async function loadDashboardHomeSnapshot(
  days: DashboardReportDays = 30,
): Promise<DashboardHomeSnapshot> {
  await requireDashboardStaff();

  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - (days - 1));
  start.setUTCHours(0, 0, 0, 0);

  const { data, error } = await looseSupabase.rpc("get_dashboard_home_snapshot", {
    p_start: start.toISOString(),
    p_end: end.toISOString(),
  });
  throwIfError(error, "Loading dashboard home snapshot failed");

  const snapshot = normalizeSnapshot(data);
  if (!snapshot.periodStart || !snapshot.periodEnd) {
    throw new Error("Loading dashboard home snapshot failed: invalid server response.");
  }

  return snapshot;
}

/** The first picture of each product, for the home page's lists. */
export async function loadDashboardProductThumbnails(
  productIds: string[],
): Promise<Record<string, string>> {
  const ids = [...new Set(productIds.filter(Boolean))];
  if (!ids.length) return {};
  await requireDashboardStaff();
  const { data, error } = await looseSupabase
    .from("store_product_images")
    .select("product_id,url,is_primary,sort_order")
    .in("product_id", ids);
  throwIfError(error, "Loading product pictures failed");
  const rows = ((data ?? []) as {
    product_id: string;
    url: string | null;
    is_primary: boolean | null;
    sort_order: number | null;
  }[])
    .filter((row) => row.url)
    .sort(
      (a, b) =>
        Number(Boolean(b.is_primary)) - Number(Boolean(a.is_primary)) ||
        (a.sort_order ?? 0) - (b.sort_order ?? 0),
    );
  const thumbs: Record<string, string> = {};
  for (const row of rows) thumbs[row.product_id] ??= row.url as string;
  return thumbs;
}

/** The first pictured product of each order, for lists that show orders. */
export async function loadDashboardOrderThumbnails(
  orderIds: string[],
): Promise<Record<string, string>> {
  const ids = [...new Set(orderIds.filter(Boolean))];
  if (!ids.length) return {};
  await requireDashboardStaff();
  const { data, error } = await looseSupabase
    .from("store_order_items")
    .select("order_id,product_id")
    .in("order_id", ids)
    .order("created_at", { ascending: true });
  throwIfError(error, "Loading order pictures failed");
  const rows = (data ?? []) as { order_id: string; product_id: string | null }[];
  const pictures = await loadDashboardProductThumbnails(rows.map((row) => row.product_id ?? ""));
  const thumbs: Record<string, string> = {};
  for (const row of rows) {
    const picture = pictures[row.product_id ?? ""];
    if (picture) thumbs[row.order_id] ??= picture;
  }
  return thumbs;
}
