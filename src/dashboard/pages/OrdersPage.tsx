import { customerNameLabel, paymentMethodLabel } from "@/dashboard/lib/orderLabels";
import { StatusBadge, OrdersSkeleton } from "@/dashboard/components/orders/OrderListPresentation";
import { money, formatDate } from "@/dashboard/lib/orderWorkspace";
import { formatDayMonth } from "@/dashboard/lib/format";
import { downloadCsv } from "@/dashboard/lib/exportCsv";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import StageStrip from "@/dashboard/components/page/StageStrip";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import Thumb from "@/dashboard/components/page/Thumb";
import OrderSidePanel from "@/dashboard/components/orders/OrderSidePanel";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { SIDE_PANEL_QUERY, useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  ReceiptText,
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
  listDashboardOrdersForExport,
  orderStatusLabel,
  paymentStatusLabel,
  type DashboardDeliveryType,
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

/** The first pictures of an order and how many products it holds. */
function OrderProducts({
  order,
  size,
  count = false,
}: {
  order: DashboardOrderListItem;
  size: number;
  count?: boolean;
}) {
  const { t, lang } = useLanguage();
  const units = `${order.itemCount} ${t(order.itemCount === 1 ? "unit" : "units")}`;
  const products =
    lang === "ar"
      ? `${order.lineCount} ${order.lineCount === 1 ? "منتج" : "منتجات"}`
      : `${order.lineCount} ${order.lineCount === 1 ? "product" : "products"}`;
  return (
    <span
      className="sc-inline"
      title={order.itemSummary ? `${order.itemSummary} · ${units}` : t("No line items")}
    >
      {order.images.map((src, index) => (
        <Thumb key={index} src={src} size={size} />
      ))}
      {count ? <span className="sc-sub-line">{products}</span> : null}
      <span className="sr-only">
        {order.itemSummary || t("No line items")}, {units}
      </span>
    </span>
  );
}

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
    <button type="button" onClick={onOpen} disabled={disabled} className="sc-card">
      <span className="sc-card-row">
        <span className="grow sc-one-line font-semibold">
          <bdi>{customerNameLabel(order.customerName, lang) || t("Unnamed customer")}</bdi>
        </span>
        <bdi dir="ltr" className="font-semibold">
          {money(order)}
        </bdi>
      </span>
      <span className="sc-sub-line mt-0.5" title={formatDate(order.createdAt, lang)}>
        <bdi dir="ltr">#{order.publicOrderNumber}</bdi>
        {" · "}
        {formatDayMonth(order.createdAt, lang)}
      </span>
      <span className="sc-card-row mt-2.5">
        <span className="grow">
          <OrderProducts order={order} size={28} />
        </span>
        <StatusBadge status={orderStatusLabel(order.status)} />
        <StatusBadge status={paymentStatusLabel(order.paymentStatus)} />
        <span className="sr-only">{t("Open order →")}</span>
      </span>
    </button>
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
  const [delivery, setDelivery] = useDashboardQueryState<"all" | DashboardDeliveryType>(
    "delivery",
    "all",
    ["all", "free", "paid", "pending"],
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
  const { role } = useDashboardIdentity();
  // Wide screens show the chosen order beside the list, others in the drawer.
  const wide = useMediaQuery(SIDE_PANEL_QUERY);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [panelRefresh, setPanelRefresh] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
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
          deliveryType: delivery,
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
    [delivery, page, paymentStatus, search, sort, status, setPage],
  );

  // The side panel keeps the order it shows until the person picks another or
  // changes the list: a new order arriving, or this one leaving the filter,
  // must never put a different order under the "next step" button.
  const listKey = [search, status, paymentStatus, delivery, sort, page].join("|");
  const currentListKey = useRef(listKey);
  currentListKey.current = listKey;
  const panelListKey = useRef("");
  useEffect(() => {
    if (!result) return;
    const sameList = panelListKey.current === currentListKey.current;
    panelListKey.current = currentListKey.current;
    setSelectedId((current) => (sameList && current ? current : (result.orders[0]?.id ?? null)));
  }, [result]);

  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(() => void load(false), search ? 300 : 0);
    return () => {
      requestVersion.current += 1;
      window.clearTimeout(timer);
    };
  }, [load, search]);

  useDashboardRealtimeRefresh(["store_orders"], () => {
    void load(false);
    setPanelRefresh((current) => current + 1);
  });

  const stats = result?.stats;

  const statusCount = (value: "all" | DashboardOrderStatus) => {
    if (!stats) return 0;
    if (value === "all") return stats.all;
    if (value === "out_for_delivery") return stats.outForDelivery;
    return stats[value];
  };

  const hasFilters =
    Boolean(search.trim()) ||
    status !== "all" ||
    paymentStatus !== "all" ||
    delivery !== "all" ||
    sort !== "newest";

  const clearFilters = () => {
    setSearch("");
    setStatus("all");
    setPaymentStatus("all");
    setDelivery("all");
    setSort("newest");
    setPage(1);
  };

  const exportOrders = async () => {
    setExporting(true);
    try {
      const { orders: rows, total: matching } = await listDashboardOrdersForExport({
        search,
        status,
        paymentStatus,
        deliveryType: delivery,
        sort,
      });
      downloadCsv(`space-call-orders-${new Date().toISOString().slice(0, 10)}.csv`, [
        [
          "Order",
          "Placed",
          "Customer",
          "Phone",
          "Email",
          "Items",
          "Units",
          "Total",
          "Currency",
          "Payment status",
          "Payment method",
          "Status",
        ],
        ...rows.map((order) => [
          `#${order.publicOrderNumber}`,
          order.createdAt,
          order.customerName,
          order.customerPhone,
          order.customerEmail ?? "",
          order.itemSummary,
          order.itemCount,
          order.total,
          order.currency,
          paymentStatusLabel(order.paymentStatus),
          order.paymentMethod,
          orderStatusLabel(order.status),
        ]),
      ]);
      if (rows.length < matching)
        toast.info(
          lang === "ar"
            ? `الملف فيه أول ${rows.length} طلب من أصل ${matching}. ضيّق الفلاتر لتصدّر الباقي.`
            : `The file holds the first ${rows.length} of ${matching} orders. Narrow the filters to export the rest.`,
        );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Orders export failed.");
    } finally {
      setExporting(false);
    }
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
  const ar = lang === "ar";
  const busy = loading || refreshing;
  const openOrder = (order: DashboardOrderListItem) => {
    if (busy) return;
    if (wide) setSelectedId(order.id);
    else setQuickOrderId(order.id);
  };

  return (
    <div className="sc-page has-late-actions sc-orders">
      <PageHeader
        eyebrow="Commerce / Orders"
        title="Orders"
        description="Review, confirm and fulfil customer orders."
        count={stats?.all}
      >
        {role === "admin" ? (
          <button
            type="button"
            className="sc-btn is-ghost"
            disabled={busy || exporting || !total}
            aria-busy={exporting}
            onClick={() => void exportOrders()}
          >
            {exporting ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Download aria-hidden="true" />
            )}
            {t("Export")}
          </button>
        ) : null}
        <button type="button" className="sc-btn" onClick={() => navigate("/dashboard/pos")}>
          <ReceiptText aria-hidden="true" />
          {ar ? "بيع بالكاشير" : "Sell at the counter"}
        </button>
      </PageHeader>

      {/* Phones: the search comes first, with the filters behind one button. */}
      <div className="sc-tools lg:!hidden">
        <OrderSearch
          value={search}
          onChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
        />
        <button
          type="button"
          className="sc-btn is-icon sc-filter-toggle"
          aria-label={ar ? "الفلاتر والترتيب" : "Filters and sorting"}
          aria-expanded={filtersOpen}
          data-set={paymentStatus !== "all" || delivery !== "all" || sort !== "newest" || undefined}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal aria-hidden="true" />
        </button>
      </div>

      <StageStrip
        label="Order status"
        value={status}
        all={{ value: "all", label: "All", count: statusCount("all") }}
        stages={STATUS_TABS.filter((value) => value !== "all").map((value) => ({
          value,
          label: orderStatusLabel(value as DashboardOrderStatus),
          count: statusCount(value),
          end: value === "done" || value === "cancelled",
          attention: value === "new" && statusCount(value) > 0,
        }))}
        onChange={(value) => {
          setStatus(value);
          setPage(1);
        }}
      />

      <div className="sc-tools is-filters" data-open={filtersOpen}>
        <div className="hidden lg:contents">
          <OrderSearch
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
        </div>
        <FilterSelect
          label={t("Payment status")}
          prefix={ar ? "الدفع" : "Payment"}
          value={paymentStatus}
          options={[
            { value: "all", label: ar ? "الكل" : "All" },
            ...(["unpaid", "paid", "partially_refunded", "refunded"] as const).map((value) => ({
              value,
              label: t(paymentStatusLabel(value)),
            })),
          ]}
          onChange={(value) => {
            setPaymentStatus(value);
            setPage(1);
          }}
        />
        <FilterSelect
          label={ar ? "نوع التوصيل" : "Delivery type"}
          prefix={ar ? "التوصيل" : "Delivery"}
          value={delivery}
          options={[
            { value: "all", label: ar ? "الكل" : "All" },
            { value: "free", label: ar ? "مجاني" : "Free" },
            { value: "paid", label: ar ? "برسوم" : "Paid" },
            { value: "pending", label: ar ? "لسا ما تحدّد" : "Not set yet" },
          ]}
          onChange={(value) => {
            setDelivery(value);
            setPage(1);
          }}
        />
        <FilterSelect
          label={t("Sort orders")}
          value={sort}
          options={[
            { value: "newest", label: ar ? "الأحدث" : "Newest" },
            { value: "oldest", label: ar ? "الأقدم" : "Oldest" },
            { value: "total_high", label: t("Highest total") },
            { value: "total_low", label: t("Lowest total") },
          ]}
          onChange={(value) => {
            setSort(value);
            setPage(1);
          }}
        />
        {hasFilters ? (
          <button type="button" onClick={clearFilters} className="sc-link">
            {t("Clear filters")}
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="sc-notice" role="alert">
          <span className="grow">
            {t("Last refresh warning:")} {error}
          </span>
          <button type="button" className="sc-link" onClick={() => void load(true)}>
            {t("Retry")}
          </button>
        </div>
      ) : null}

      <div
        aria-busy={busy}
        className={`sc-split${wide && selectedId ? " has-side" : ""}`}
        data-updating={(loading && Boolean(result)) || undefined}
      >
        <div className="min-w-0">
          {loading && result ? (
            <span className="sr-only" role="status">
              {t("Updating order queue…")}
            </span>
          ) : null}
          <div className="sc-cards is-phone lg:hidden">
            {orders.map((order) => (
              <OrderMobileCard
                key={order.id}
                order={order}
                onOpen={() => openOrder(order)}
                disabled={busy}
              />
            ))}
          </div>

          <div className="sc-box sc-table-box is-list-only">
            {orders.length ? (
              <div className="hidden overflow-x-auto lg:block">
                <table className="sc-table">
                  <thead>
                    <tr>
                      <th>{t("Order")}</th>
                      <th>{t("Products")}</th>
                      <th>{t("Status")}</th>
                      <th>{t("Payment")}</th>
                      <th className="is-end">{ar ? "المجموع" : "Total"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((order) => (
                      <tr
                        key={order.id}
                        data-open
                        aria-selected={wide ? order.id === selectedId : undefined}
                        onClick={() => openOrder(order)}
                      >
                        <td className="max-w-[230px]">
                          <button
                            type="button"
                            aria-disabled={busy || undefined}
                            aria-label={`${t("Order")} #${order.publicOrderNumber}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              openOrder(order);
                            }}
                            className="sc-row-button"
                          >
                            <bdi>
                              {customerNameLabel(order.customerName, lang) || t("Unnamed customer")}
                            </bdi>
                          </button>
                          <span className="sc-sub-line" title={formatDate(order.createdAt, lang)}>
                            <bdi dir="ltr">#{order.publicOrderNumber}</bdi> ·{" "}
                            {formatDayMonth(order.createdAt, lang)}
                          </span>
                        </td>
                        <td>
                          <OrderProducts order={order} size={30} count />
                        </td>
                        <td>
                          <StatusBadge status={orderStatusLabel(order.status)} />
                        </td>
                        <td>
                          <StatusBadge status={paymentStatusLabel(order.paymentStatus)} />
                          <span className="sc-sub-line">
                            {paymentMethodLabel(order.paymentMethod, lang)}
                          </span>
                        </td>
                        <td className="is-end sc-strong whitespace-nowrap">
                          <bdi dir="ltr">{money(order)}</bdi>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="sc-empty px-6 py-14 text-center">
                <ShoppingBag className="mx-auto size-8 text-slate-300" aria-hidden="true" />
                <div className="mt-3 text-sm font-semibold text-foreground">
                  {hasFilters ? t("No orders match these filters.") : t("No orders yet.")}
                </div>
                <div className="mt-1 text-[13px] text-muted-foreground">
                  {hasFilters
                    ? t("Clear filters or try another search.")
                    : t("The first successful storefront order will appear here automatically.")}
                </div>
                {hasFilters ? (
                  <button type="button" onClick={clearFilters} className="sc-btn mt-4">
                    {t("Clear filters")}
                  </button>
                ) : null}
              </div>
            )}
          </div>

          <div className="sc-foot mt-3">
            <span>
              {t("Showing")} {total ? ((result?.page ?? page) - 1) * pageSize + 1 : 0}–
              {Math.min((result?.page ?? page) * pageSize, total)} {t("of")} {total}
            </span>
            <button
              type="button"
              onClick={() => {
                void load(true);
                setPanelRefresh((current) => current + 1);
              }}
              disabled={busy}
              className="sc-btn is-ghost"
            >
              <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
              {refreshing ? t("Refreshing…") : t("Refresh")}
            </button>
            {totalPages > 1 ? (
              <div className="sc-foot-end">
                <span>
                  {t("Page")} {result?.page ?? page} {t("of")} {totalPages}
                </span>
                <button
                  type="button"
                  aria-label={t("Previous orders page")}
                  disabled={page <= 1 || busy}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="sc-btn is-icon"
                >
                  <ChevronLeft className="dashboard-directional" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={t("Next orders page")}
                  disabled={page >= totalPages || busy}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  className="sc-btn is-icon"
                >
                  <ChevronRight className="dashboard-directional" aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>

          <div className="mt-2">
            <DashboardListViews
              scope="orders"
              keys={["status", "payment", "delivery", "sort"]}
              presets={[
                { name: "Needs confirmation", query: "status=new" },
                { name: "Ready for dispatch", query: "status=ready" },
                { name: "Unpaid", query: "payment=unpaid" },
              ]}
            />
          </div>
        </div>

        {wide && selectedId ? (
          <OrderSidePanel
            orderId={selectedId}
            refreshKey={panelRefresh}
            onOpenFull={(orderId) => navigate(`/dashboard/orders/${orderId}`)}
            onOpenMessages={(customerId) =>
              navigate(`/dashboard/messages?customer=${encodeURIComponent(customerId)}`)
            }
            onChanged={() => void load(false)}
          />
        ) : null}
      </div>

      <OrderQuickDrawer
        orderId={wide ? null : quickOrderId}
        onClose={() => setQuickOrderId(null)}
        onOpenFull={(orderId) => {
          setQuickOrderId(null);
          navigate(`/dashboard/orders/${orderId}`);
        }}
      />
    </div>
  );
}

function OrderSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t, lang } = useLanguage();
  return (
    <div className="sc-search">
      <Search aria-hidden="true" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={t("Public order #, customer, phone or email")}
        placeholder={
          lang === "ar"
            ? "رقم الطلب، اسم العميل، الهاتف أو الإيميل"
            : "Order number, name, phone or email"
        }
      />
    </div>
  );
}
