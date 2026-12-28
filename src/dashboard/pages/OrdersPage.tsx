import { customerNameLabel, paymentMethodLabel } from "@/dashboard/lib/orderLabels";
import { StatusBadge, OrdersSkeleton } from "@/dashboard/components/orders/OrderListPresentation";
import { money, formatDate } from "@/dashboard/lib/orderWorkspace";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import {
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Loader2,
  RefreshCw,
  Search,
  ShoppingBag,
  SlidersHorizontal,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import OrderQuickDrawer from "@/dashboard/components/orders/OrderQuickDrawer";
import { useDashboardRealtimeRefresh } from "@/dashboard/hooks/useDashboardRealtimeRefresh";
import {
  listDashboardOrders,
  orderStatusLabel,
  paymentStatusLabel,
  type DashboardOrderListItem,
  type DashboardOrderStatus,
  type DashboardOrdersResult,
  type DashboardOrdersSort,
  type DashboardPaymentStatus,
} from "@/dashboard/data/orders";

const STATUS_TABS: Array<"all" | DashboardOrderStatus> = [
  "all",
  "new",
  "confirmed",
  "processing",
  "ready",
  "out_for_delivery",
  "delivered",
  "done",
  "cancelled",
];

function OrderMobileCard({
  order,
  onOpen,
  disabled,
}: {
  order: DashboardOrderListItem;
  onOpen: () => void;
  disabled: boolean;
}) {
  const { t, lang } = useLanguage();
  return (
    <article className="border-b border-border p-4 last:border-b-0">
      <button
        type="button"
        onClick={onOpen}
        disabled={disabled}
        className="w-full rounded-lg text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait disabled:opacity-60"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13px] font-semibold tabular-nums text-primary">
              <bdi dir="ltr">#{order.publicOrderNumber}</bdi>
            </div>
            <div className="mt-1 truncate text-sm font-semibold text-foreground">
              {customerNameLabel(order.customerName, lang) || t("Unnamed customer")}
            </div>
            <div className="mt-0.5 truncate text-xs text-muted-foreground">
              <bdi dir="ltr">{order.customerPhone}</bdi>
            </div>
          </div>
          <StatusBadge status={orderStatusLabel(order.status)} />
        </div>

        <div className="mt-3 rounded-lg bg-muted/60 p-3">
          <div className="line-clamp-2 text-xs text-foreground/80">
            {order.itemSummary || t("No line items")}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {order.itemCount} {t(order.itemCount === 1 ? "unit" : "units")}
          </div>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <div className="text-xs text-muted-foreground">{t("Total")}</div>
            <div className="mt-1 text-sm font-semibold tabular-nums text-foreground">
              {money(order)}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">{t("Payment")}</div>
            <div className="mt-1">
              <StatusBadge status={paymentStatusLabel(order.paymentStatus)} />
            </div>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
          <span className="text-xs tabular-nums text-muted-foreground">
            {formatDate(order.createdAt, lang)}
          </span>
          <span className="text-xs font-semibold text-primary">{t("Open order →")}</span>
        </div>
      </button>
    </article>
  );
}

export default function OrdersPage() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [search, setSearch] = useDashboardQueryState<string>("search", "");
  const [status, setStatus] = useDashboardQueryState<"all" | DashboardOrderStatus>(
    "status",
    "all",
    STATUS_TABS,
  );
  const [paymentStatus, setPaymentStatus] = useDashboardQueryState<"all" | DashboardPaymentStatus>(
    "payment",
    "all",
    ["all", "unpaid", "paid", "partially_refunded", "refunded"],
  );
  const [sort, setSort] = useDashboardQueryState<DashboardOrdersSort>("sort", "newest", [
    "newest",
    "oldest",
    "total_high",
    "total_low",
  ]);
  const [page, setPage] = useDashboardQueryState<number>("page", 1);
  const [result, setResult] = useState<DashboardOrdersResult | null>(null);
  const [quickOrderId, setQuickOrderId] = useState<string | null>(null);
  const requestVersion = useRef(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (manual = false) => {
      const version = ++requestVersion.current;
      if (manual) setRefreshing(true);
      else setLoading(true);

      try {
        const next = await listDashboardOrders({
          search,
          status,
          paymentStatus,
          sort,
          page,
          pageSize: 25,
        });
        if (version !== requestVersion.current) return;
        const lastPage = Math.max(1, Math.ceil(next.total / next.pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setResult(next);
        setError("");
        if (manual) toast.success("Orders refreshed.");
      } catch (cause) {
        if (version !== requestVersion.current) return;
        const message = cause instanceof Error ? cause.message : "Unable to load orders.";
        setError(message);
        if (manual) toast.error(message);
      } finally {
        if (version === requestVersion.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [page, paymentStatus, search, sort, status, setPage],
  );

  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(() => void load(false), search ? 300 : 0);
    return () => {
      requestVersion.current += 1;
      window.clearTimeout(timer);
    };
  }, [load, search]);

  useDashboardRealtimeRefresh(["store_orders"], () => void load(false));

  const stats = result?.stats;

  const statusCount = (value: "all" | DashboardOrderStatus) => {
    if (!stats) return 0;
    if (value === "all") return stats.all;
    if (value === "out_for_delivery") return stats.outForDelivery;
    return stats[value];
  };

  const hasFilters =
    Boolean(search.trim()) || status !== "all" || paymentStatus !== "all" || sort !== "newest";

  const clearFilters = () => {
    setSearch("");
    setStatus("all");
    setPaymentStatus("all");
    setSort("newest");
    setPage(1);
  };

  if (loading && !result) {
    return <OrdersSkeleton />;
  }

  if (error && !result) {
    return (
      <div className="rounded-2xl border border-rose-100 bg-rose-50 p-6">
        <div className="text-sm font-bold text-rose-700">{t("Orders could not be loaded.")}</div>
        <div className="mt-1 text-xs text-rose-600">{error}</div>
        <button
          type="button"
          onClick={() => void load(true)}
          className="mt-4 rounded-xl bg-rose-600 px-4 py-2 text-[11px] font-bold text-white"
        >
          {t("Retry")}
        </button>
      </div>
    );
  }

  const orders = result?.orders ?? [];
  const total = result?.total ?? 0;
  const pageSize = result?.pageSize ?? 25;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="sc-list-page pb-4 sm:pb-8">
      <PageHeader
        eyebrow="Commerce / Orders"
        title="Orders"
        description="Review, confirm and fulfil customer orders."
      >
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading || refreshing}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
          {refreshing ? t("Refreshing…") : t("Refresh")}
        </button>
      </PageHeader>

      <div aria-busy={loading || refreshing} className="sc-list-panel dashboard-catalog-panel">
        <ListStatusTabs
          label="Order status"
          value={status}
          tabs={STATUS_TABS.map((value) => ({
            value,
            label: value === "all" ? "All" : orderStatusLabel(value),
            count: statusCount(value),
          }))}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        />

        <div className="sc-list-toolbar">
          <div className="sc-list-search">
            <Search aria-hidden="true" />
            <input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              aria-label={t("Public order #, customer, phone or email")}
              placeholder={t("Public order #, customer, phone or email")}
              className="sc-list-control"
            />
          </div>

          <div className="sc-list-filters overflow-x-auto">
            <label className="sc-list-select">
              <span className="sr-only">{t("Payment status")}</span>
              <CircleDollarSign aria-hidden="true" />
              <select
                value={paymentStatus}
                onChange={(event) => {
                  setPaymentStatus(event.target.value as "all" | DashboardPaymentStatus);
                  setPage(1);
                }}
                className="sc-list-control"
              >
                <option value="all">{t("All payments")}</option>
                {(["unpaid", "paid", "partially_refunded", "refunded"] as const).map((value) => (
                  <option key={value} value={value}>
                    {t(paymentStatusLabel(value))}
                  </option>
                ))}
              </select>
            </label>

            <label className="sc-list-select">
              <span className="sr-only">{t("Sort orders")}</span>
              <SlidersHorizontal aria-hidden="true" />
              <select
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value as DashboardOrdersSort);
                  setPage(1);
                }}
                className="sc-list-control"
              >
                <option value="newest">{t("Newest first")}</option>
                <option value="oldest">{t("Oldest first")}</option>
                <option value="total_high">{t("Highest total")}</option>
                <option value="total_low">{t("Lowest total")}</option>
              </select>
            </label>

            <button
              type="button"
              onClick={clearFilters}
              disabled={!hasFilters}
              className="sc-list-text-button"
            >
              {t("Clear filters")}
            </button>
          </div>

          <DashboardListViews
            scope="orders"
            keys={["status", "payment", "sort"]}
            presets={[
              { name: "Needs confirmation", query: "status=new" },
              { name: "Ready for dispatch", query: "status=ready" },
              { name: "Unpaid", query: "payment=unpaid" },
            ]}
          />
        </div>

        {loading && result ? (
          <div className="sc-list-updating" role="status">
            <Loader2 className="size-3 animate-spin" />
            {t("Updating order queue…")}
          </div>
        ) : null}

        <div className="lg:hidden">
          {orders.map((order) => (
            <OrderMobileCard
              key={order.id}
              order={order}
              onOpen={() => setQuickOrderId(order.id)}
              disabled={loading || refreshing}
            />
          ))}
        </div>

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[980px] text-start">
            <thead>
              <tr className="sc-list-thead-row">
                <th className="px-5 py-3">{t("Order")}</th>
                <th className="px-3 py-3">{t("Customer")}</th>
                <th className="px-3 py-3">{t("Items")}</th>
                <th className="px-3 py-3">{t("Total")}</th>
                <th className="px-3 py-3">{t("Payment")}</th>
                <th className="px-3 py-3">{t("Status")}</th>
                <th className="px-5 py-3">{t("Placed")}</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr
                  key={order.id}
                  onClick={() => {
                    if (!loading && !refreshing) setQuickOrderId(order.id);
                  }}
                  className={`border-b border-border transition ${loading || refreshing ? "opacity-60" : "cursor-pointer hover:bg-muted/50"}`}
                >
                  <td className="px-5 py-4">
                    <button
                      type="button"
                      disabled={loading || refreshing}
                      aria-label={`${t("Order")} #${order.publicOrderNumber}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        setQuickOrderId(order.id);
                      }}
                      className="whitespace-nowrap rounded-md text-[13px] font-semibold tabular-nums text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-wait"
                    >
                      <bdi dir="ltr">#{order.publicOrderNumber}</bdi>
                    </button>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {paymentMethodLabel(order.paymentMethod, lang)}
                    </div>
                  </td>
                  <td className="max-w-[210px] px-3 py-4">
                    <div className="truncate text-[13px] font-semibold text-foreground">
                      {customerNameLabel(order.customerName, lang) || t("Unnamed customer")}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-muted-foreground">
                      <bdi dir="ltr">{order.customerPhone}</bdi>
                    </div>
                  </td>
                  <td className="max-w-[270px] px-3 py-4">
                    <div className="truncate text-[13px] text-foreground/80">
                      {order.itemSummary || t("No line items")}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {order.itemCount} {t(order.itemCount === 1 ? "unit" : "units")}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-4 text-[13px] font-semibold tabular-nums text-foreground">
                    {money(order)}
                  </td>
                  <td className="px-3 py-4">
                    <StatusBadge status={paymentStatusLabel(order.paymentStatus)} />
                  </td>
                  <td className="px-3 py-4">
                    <StatusBadge status={orderStatusLabel(order.status)} />
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-xs tabular-nums text-muted-foreground">
                    {formatDate(order.createdAt, lang)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {!orders.length ? (
          <div className="px-6 py-14 text-center">
            <ShoppingBag className="mx-auto size-8 text-slate-300" />
            <div className="mt-3 text-sm font-semibold text-foreground">
              {hasFilters ? t("No orders match these filters.") : t("No orders yet.")}
            </div>
            <div className="mt-1 text-[13px] text-muted-foreground">
              {hasFilters
                ? t("Clear filters or try another search.")
                : t("The first successful storefront order will appear here automatically.")}
            </div>
            {hasFilters ? (
              <button type="button" onClick={clearFilters} className="dashboard-button mt-4">
                {t("Clear filters")}
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <span className="text-xs text-muted-foreground">
            {t("Showing")} {total ? ((result?.page ?? page) - 1) * pageSize + 1 : 0}–
            {Math.min((result?.page ?? page) * pageSize, total)} {t("of")} {total}
          </span>
          <div className="flex items-center justify-between gap-2 sm:justify-end">
            <span className="text-xs text-muted-foreground">
              {t("Page")} {result?.page ?? page} {t("of")} {totalPages}
            </span>
            <button
              type="button"
              aria-label={t("Previous orders page")}
              disabled={page <= 1 || loading || refreshing}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              className="dashboard-pager-button"
            >
              <ChevronLeft className="dashboard-directional size-4" />
            </button>
            <button
              type="button"
              aria-label={t("Next orders page")}
              disabled={page >= totalPages || loading || refreshing}
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              className="dashboard-pager-button"
            >
              <ChevronRight className="dashboard-directional size-4" />
            </button>
          </div>
        </div>
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-[11px] text-amber-700">
          {t("Last refresh warning:")} {error}
        </div>
      ) : null}

      <OrderQuickDrawer
        orderId={quickOrderId}
        onClose={() => setQuickOrderId(null)}
        onOpenFull={(orderId) => {
          setQuickOrderId(null);
          navigate(`/dashboard/orders/${orderId}`);
        }}
      />
    </div>
  );
}
