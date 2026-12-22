import DashboardWorkTools from "@/dashboard/components/layout/DashboardWorkTools";
import { PageTitle } from "@/dashboard/components/layout/PageTitle";
import { downloadCsv } from "@/dashboard/lib/exportCsv";
import { useLanguage } from "@/dashboard/i18n";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Boxes,
  ChevronDown,
  CircleCheck,
  Download,
  Inbox,
  Package,
  PackageX,
  RefreshCw,
  ShoppingBag,
  Tags,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { useLocation } from "wouter";
import { loadDashboardHomeSnapshot, type DashboardHomeSnapshot } from "@/dashboard/data/home";
import { MONEY_LOCALE, dashboardLocale } from "@/dashboard/lib/format";

type ReportPeriod = 7 | 30 | 90;
type ChartMetric = "revenue" | "orders";
type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const REPORT_PERIODS: ReportPeriod[] = [7, 30, 90];

const ORDER_STATUS_TONES: Record<string, Tone> = {
  new: "info",
  pending: "warning",
  confirmed: "info",
  processing: "warning",
  ready: "warning",
  out_for_delivery: "info",
  delivered: "success",
  done: "success",
  cancelled: "danger",
};

const PAYMENT_STATUS_TONES: Record<string, Tone> = {
  paid: "success",
  unpaid: "warning",
  refunded: "neutral",
  partially_refunded: "neutral",
};

/** "out_for_delivery" → "Out for delivery"; matches the dashboard's translation keys. */
function statusLabel(value: string) {
  const text = value.replace(/_/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1).toLowerCase() : "—";
}

function StatusPill({ value, tones }: { value: string; tones: Record<string, Tone> }) {
  const { t } = useLanguage();
  const key = value.toLowerCase();
  return (
    <span className="sc-ov-pill" data-tone={tones[key] ?? "neutral"}>
      <span aria-hidden="true" className="sc-ov-pill-dot" />
      {t(statusLabel(key))}
    </span>
  );
}

function Sparkline({ id, values }: { id: string; values: number[] }) {
  if (values.length < 2 || !values.some((value) => value > 0)) return null;
  const data = values.map((value, index) => ({ index, value }));
  return (
    <div className="sc-ov-spark" aria-hidden="true" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--dashboard-accent)" stopOpacity={0.28} />
              <stop offset="100%" stopColor="var(--dashboard-accent)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--dashboard-accent)"
            strokeWidth={1.75}
            fill={`url(#${id})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  detail,
  trend,
  sparkId,
  featured = false,
}: {
  icon: typeof BarChart3;
  label: string;
  value: string;
  detail: string;
  trend?: number[];
  sparkId?: string;
  featured?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <div className="dashboard-panel dashboard-kpi sc-ov-kpi" data-featured={featured || undefined}>
      <div className="dashboard-kpi-top">
        <span className="dashboard-kpi-label">{t(label)}</span>
        <span className="dashboard-kpi-icon" aria-hidden="true">
          <Icon className="size-5" />
        </span>
      </div>
      <div className="dashboard-kpi-value">{value}</div>
      <div className="dashboard-kpi-detail">{t(detail)}</div>
      {trend && sparkId ? <Sparkline id={sparkId} values={trend} /> : null}
    </div>
  );
}

function Panel({
  title,
  subtitle,
  className = "",
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  className?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <section className={`dashboard-panel sc-ov-panel ${className}`}>
      <div className="dashboard-panel-heading sc-ov-panel-heading">
        <div className="min-w-0">
          <h2>{t(title)}</h2>
          {subtitle ? <p>{t(subtitle)}</p> : null}
        </div>
        {action ? <div className="sc-ov-panel-action">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div className="dashboard-empty-state">
      <Inbox className="size-6" aria-hidden="true" />
      <p>{children}</p>
    </div>
  );
}

export default function DashboardHomePage({ analyticsView = false }: { analyticsView?: boolean }) {
  return (
    <div className="dashboard-home-page sc-ov-page">
      <PageTitle eyebrow="Space Call" title={analyticsView ? "Analytics" : "Dashboard"} />
      <DashboardReport analyticsView={analyticsView} />
      {!analyticsView && <DashboardWorkTools />}
    </div>
  );
}

export function DashboardReport({ analyticsView = false }: { analyticsView?: boolean }) {
  const { t, lang } = useLanguage();
  const locale = dashboardLocale(lang);
  const money = (value: number, currency = "USD") =>
    new Intl.NumberFormat(MONEY_LOCALE, { style: "currency", currency, maximumFractionDigits: 2 }).format(
      value,
    );
  const integer = (value: number) => value.toLocaleString(locale);
  const [period, setPeriod] = useState<ReportPeriod>(30);
  // Keep report labels tied to the data that actually loaded, including after a failed range change.
  const [snapshotPeriod, setSnapshotPeriod] = useState<ReportPeriod>(30);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const requestId = useRef(0);
  const periodLabel = t(
    snapshotPeriod === 7 ? "Last 7 days" : snapshotPeriod === 90 ? "Last 90 days" : "Last 30 days",
  );
  const [, navigate] = useLocation();
  const [snapshot, setSnapshot] = useState<DashboardHomeSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [chartMetric, setChartMetric] = useState<ChartMetric>("revenue");

  const load = useCallback(
    async (manual = false) => {
      const request = ++requestId.current;
      if (manual) setRefreshing(true);
      else setLoading(true);
      try {
        const next = await loadDashboardHomeSnapshot(period);
        if (request !== requestId.current) return;
        setUpdatedAt(new Date());
        setSnapshot(next);
        setSnapshotPeriod(period);
        setError("");
        if (manual) toast.success(t("Dashboard refreshed."));
      } catch (cause) {
        if (request !== requestId.current) return;
        const message = cause instanceof Error ? cause.message : "Unable to load dashboard.";
        setError(message);
        if (manual) toast.error(message);
      } finally {
        if (request === requestId.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [period, t],
  );

  useEffect(() => {
    void load(false);
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  const rangeLabel = useMemo(() => {
    if (!snapshot) return "Last 30 days";
    const start = new Date(snapshot.periodStart).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
    });
    const end = new Date(snapshot.periodEnd).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return `${start} – ${end}`;
  }, [snapshot, locale]);

  // Chart summary derived only from the loaded trend points; nothing is estimated.
  const trendSummary = useMemo(() => {
    const points = snapshot?.trend ?? [];
    const total = points.reduce((sum, point) => sum + point[chartMetric], 0);
    const best = points.reduce<(typeof points)[number] | null>(
      (top, point) => (point[chartMetric] > (top ? top[chartMetric] : 0) ? point : top),
      null,
    );
    return { total, average: points.length ? total / points.length : 0, best };
  }, [snapshot, chartMetric]);

  if (loading && !snapshot) {
    return (
      <div className="sc-ov space-y-5" aria-busy="true">
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <RefreshCw className="size-4 animate-spin text-primary" />
          {t("Loading live dashboard data…")}
        </div>
        <div aria-hidden="true" className="animate-pulse space-y-4">
          <div className="sc-ov-kpis">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="dashboard-panel space-y-5 p-5">
                <div className="h-3 w-24 max-w-full rounded bg-muted" />
                <div className="h-8 w-32 max-w-full rounded bg-muted" />
                <div className="h-3 w-20 rounded bg-muted" />
              </div>
            ))}
          </div>
          <div className="sc-ov-skeleton-grid">
            <div className="dashboard-panel h-80 bg-card" />
            <div className="dashboard-panel h-80 bg-card" />
          </div>
        </div>
      </div>
    );
  }

  if (error && !snapshot) {
    return (
      <div role="alert" className="sc-ov-alert" data-tone="danger">
        <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1 break-words">
          <p className="font-semibold">{t("Dashboard data could not be loaded.")}</p>
          <p className="mt-1">{error}</p>
        </div>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={refreshing}
          aria-busy={refreshing}
          className="dashboard-button shrink-0"
        >
          {refreshing ? t("Loading live dashboard data…") : t("Retry")}
        </button>
      </div>
    );
  }

  if (!snapshot) return null;

  const stockIssues = [
    {
      key: "out",
      label: "Out of stock",
      detail: "Tracked active variants at zero",
      value: snapshot.outOfStockVariants,
      tone: "danger" as Tone,
      icon: PackageX,
    },
    {
      key: "low",
      label: "Low stock",
      detail: "Tracked variants with 1–10 units",
      value: snapshot.lowStockVariants,
      tone: "warning" as Tone,
      icon: AlertTriangle,
    },
  ].filter((row) => row.value > 0);
  const topProductRevenue = Math.max(0, ...snapshot.topProducts.map((product) => product.revenue));
  const hasChartData = snapshot.trend.some((point) => point[chartMetric] > 0);
  const formatMetric = (value: number) =>
    chartMetric === "revenue" ? money(value) : integer(Math.round(value * 10) / 10);

  return (
    <div className="sc-ov" aria-busy={loading || refreshing}>
      <div className="dashboard-overview-header sc-ov-toolbar">
        <div className="sc-ov-toolbar-copy">
          <h2>{t("Store performance")}</h2>
          <p className="sc-ov-range">
            <span>{rangeLabel}</span>
            {updatedAt && (
              <>
                <span aria-hidden="true">·</span>
                <time dateTime={updatedAt.toISOString()}>
                  {t(error ? "Last successful update" : "Updated")}{" "}
                  {updatedAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                </time>
              </>
            )}
          </p>
        </div>
        <div className="dashboard-overview-tools sc-ov-tools">
          <div role="group" aria-label={t("Report period")} className="sc-ov-segment">
            {REPORT_PERIODS.map((days) => (
              <button
                key={days}
                type="button"
                data-period={days}
                aria-pressed={period === days}
                aria-label={t(`Last ${days} days`)}
                disabled={refreshing}
                onClick={() => setPeriod(days)}
              >
                {t(`${days} days`)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading || refreshing}
            className="dashboard-button sc-ov-icon-button"
            aria-label={t("Refresh")}
            title={t("Refresh")}
          >
            <RefreshCw
              aria-hidden="true"
              className={`size-4 ${loading || refreshing ? "animate-spin" : ""}`}
            />
          </button>
          <button
            type="button"
            disabled={loading || refreshing || period !== snapshotPeriod || Boolean(error)}
            className="dashboard-button dashboard-button-primary"
            onClick={() =>
              downloadCsv(`space-call-report-${snapshotPeriod}d.csv`, [
                ["Metric", "Value", "Period start", "Period end"],
                [
                  "Gross sales (USD)",
                  snapshot.totalSales,
                  snapshot.periodStart,
                  snapshot.periodEnd,
                ],
                [
                  "Orders in period",
                  snapshot.ordersLast30Days,
                  snapshot.periodStart,
                  snapshot.periodEnd,
                ],
                ["Customers (current)", snapshot.customerCount, "", ""],
                ["Products (current)", snapshot.productCount, "", ""],
                ["Units on hand (current)", snapshot.totalUnits, "", ""],
                ["Low-stock variants (current)", snapshot.lowStockVariants, "", ""],
                ["Out-of-stock variants (current)", snapshot.outOfStockVariants, "", ""],
              ])
            }
          >
            <Download className="size-4" aria-hidden="true" />
            {t("Export report")}
          </button>
        </div>
      </div>

      {loading || refreshing ? (
        <div role="status" className="sc-ov-alert" data-tone="neutral">
          <RefreshCw className="size-4 shrink-0 animate-spin" aria-hidden="true" />
          <p>
            {lang === "ar"
              ? "جارٍ تحديث التقرير… الأرقام المعروضة من آخر تحديث ناجح."
              : "Updating report… Showing the last successfully loaded figures."}
          </p>
        </div>
      ) : null}
      {error ? (
        <div role="alert" className="sc-ov-alert" data-tone="warning">
          <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 break-words">
            <p className="font-semibold">
              {lang === "ar"
                ? "تعذّر تحديث التقرير. الأرقام أدناه من آخر تحديث ناجح."
                : "Report update failed. Figures below are from the last successful update."}
            </p>
            <p className="mt-1">{error}</p>
          </div>
          <button
            type="button"
            className="dashboard-button shrink-0"
            disabled={loading || refreshing}
            onClick={() => void load(true)}
          >
            {t("Retry")}
          </button>
        </div>
      ) : null}

      <div className="sc-ov-kpis dashboard-overview-metrics dashboard-home-primary-metrics">
        <KpiCard
          icon={BarChart3}
          label="Gross sales"
          value={money(snapshot.totalSales)}
          detail="Completed paid sales · full refunds excluded"
          trend={snapshot.trend.map((point) => point.revenue)}
          sparkId="sc-ov-spark-revenue"
          featured
        />
        <KpiCard
          icon={ShoppingBag}
          label="Orders"
          value={integer(snapshot.ordersLast30Days)}
          detail={periodLabel}
          trend={snapshot.trend.map((point) => point.orders)}
          sparkId="sc-ov-spark-orders"
        />
        <KpiCard
          icon={Users}
          label="Customers"
          value={integer(snapshot.customerCount)}
          detail="Registered customers"
        />
        <KpiCard
          icon={Package}
          label="Products"
          value={integer(snapshot.productCount)}
          detail={`${integer(snapshot.activeProductCount)} ${t("Active")}`}
        />
      </div>
      <p className="sc-ov-footnote">
        {t("Sales and orders follow the selected period; catalog and stock show current totals.")}
      </p>

      <div className="sc-ov-layout">
        <div className="sc-ov-main">
          <Panel
            title={chartMetric === "revenue" ? "Revenue trend" : "Orders trend"}
            subtitle={`${t(chartMetric === "revenue" ? "Completed sales" : "Orders")} · ${periodLabel}`}
            className="sc-ov-area-chart"
            action={
              <div role="group" aria-label={t("Chart metric")} className="sc-ov-segment">
                {(["revenue", "orders"] as ChartMetric[]).map((metric) => (
                  <button
                    key={metric}
                    type="button"
                    aria-pressed={chartMetric === metric}
                    onClick={() => setChartMetric(metric)}
                  >
                    {t(metric === "revenue" ? "Revenue" : "Orders")}
                  </button>
                ))}
              </div>
            }
          >
            <dl className="sc-ov-chart-stats">
              <div>
                <dt>{t("Period total")}</dt>
                <dd>{formatMetric(trendSummary.total)}</dd>
              </div>
              <div>
                <dt>{t("Daily average")}</dt>
                <dd>{formatMetric(trendSummary.average)}</dd>
              </div>
              <div>
                <dt>{t("Best day")}</dt>
                <dd>
                  {trendSummary.best
                    ? `${trendSummary.best.label} · ${formatMetric(trendSummary.best[chartMetric])}`
                    : "—"}
                </dd>
              </div>
            </dl>
            <div className="dashboard-chart sc-ov-chart" dir="ltr">
              {!hasChartData ? (
                <EmptyState>
                  {t(
                    chartMetric === "revenue"
                      ? "No sales in this period."
                      : "No orders in this period.",
                  )}
                </EmptyState>
              ) : chartMetric === "revenue" ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={snapshot.trend}
                    margin={{ top: 10, right: 8, left: -6, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="dashboardRevenueFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--dashboard-accent)" stopOpacity={0.22} />
                        <stop
                          offset="100%"
                          stopColor="var(--dashboard-accent)"
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      minTickGap={28}
                    />
                    <YAxis tickLine={false} axisLine={false} fontSize={11} width={48} />
                    <Tooltip formatter={(value) => money(Number(value))} />
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name={t("Revenue")}
                      stroke="var(--dashboard-accent)"
                      fill="url(#dashboardRevenueFill)"
                      strokeWidth={2}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={snapshot.trend}
                    margin={{ top: 10, right: 8, left: -6, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis
                      dataKey="label"
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      minTickGap={28}
                    />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      width={48}
                    />
                    <Tooltip cursor={{ fillOpacity: 0.08 }} />
                    <Bar
                      dataKey="orders"
                      name={t("Orders")}
                      fill="var(--dashboard-accent)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </Panel>

          <Panel
            title="Recent orders"
            className="sc-ov-area-orders"
            action={
              <button
                type="button"
                className="sc-ov-link"
                onClick={() => navigate("/dashboard/orders")}
              >
                {t("View all")}
                <ArrowUpRight className="size-4 dashboard-directional" aria-hidden="true" />
              </button>
            }
          >
            {snapshot.recentOrders.length ? (
              <ul className="sc-ov-list">
                {snapshot.recentOrders.map((order) => (
                  <li key={order.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/dashboard/orders/${order.id}`)}
                      className="dashboard-recent-order-row sc-ov-order"
                    >
                      <span className="sc-ov-order-main">
                        <span className="sc-ov-order-title">
                          <bdi>#{order.orderNumber}</bdi> · <bdi>{order.customer}</bdi>
                        </span>
                        <time className="sc-ov-muted" dateTime={order.createdAt}>
                          {new Date(order.createdAt).toLocaleString(locale, {
                            month: "short",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>
                      </span>
                      <span className="sc-ov-order-status">
                        <StatusPill value={order.status} tones={ORDER_STATUS_TONES} />
                        <StatusPill value={order.paymentStatus} tones={PAYMENT_STATUS_TONES} />
                      </span>
                      <span className="sc-ov-order-total">
                        {money(order.total, order.currency || "USD")}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState>{t("No orders exist yet. New orders will appear here.")}</EmptyState>
            )}
          </Panel>
        </div>

        <div className="sc-ov-aside">
          {!analyticsView && (
            <Panel
              title="Stock alerts"
              subtitle="Needs attention"
              className="dashboard-attention-panel sc-ov-area-attention"
            >
              {stockIssues.length ? (
                <ul className="sc-ov-list">
                  {stockIssues.map((row) => (
                    <li key={row.key}>
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/inventory?attention=${row.key}`)}
                        className="dashboard-attention-row sc-ov-alert-row"
                      >
                        <span className="sc-ov-badge-icon" data-tone={row.tone} aria-hidden="true">
                          <row.icon className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="sc-ov-row-title">{t(row.label)}</span>
                          <span className="sc-ov-muted">{t(row.detail)}</span>
                        </span>
                        <span className="sc-ov-count" data-tone={row.tone}>
                          {integer(row.value)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="sc-ov-all-clear">
                  <CircleCheck className="size-5" aria-hidden="true" />
                  <p>{t("No low-stock or out-of-stock variants.")}</p>
                </div>
              )}
            </Panel>
          )}

          <Panel
            title="Top selling products"
            subtitle={`${t("Completed sales")} · ${periodLabel}`}
            className="sc-ov-area-products"
          >
            {snapshot.topProducts.length ? (
              <ol className="sc-ov-list sc-ov-ranked">
                {snapshot.topProducts.map((product, index) => (
                  <li key={product.productId ?? product.title} className="sc-ov-rank-row">
                    <span className="sc-ov-rank" aria-hidden="true">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="sc-ov-rank-line">
                        <span className="sc-ov-row-title truncate">{product.title}</span>
                        <span className="sc-ov-rank-value">{money(product.revenue)}</span>
                      </span>
                      <span className="sc-ov-meter" aria-hidden="true">
                        <span
                          style={{
                            width: `${topProductRevenue ? Math.max(4, (product.revenue / topProductRevenue) * 100) : 0}%`,
                          }}
                        />
                      </span>
                      <span className="sc-ov-muted">
                        {integer(product.quantity)} {t("sold")}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState>{t("No sales data yet.")}</EmptyState>
            )}
          </Panel>

          <Panel
            title="Top brands"
            subtitle={`${t("By completed sale value")} · ${periodLabel}`}
            className="sc-ov-area-brands"
          >
            {snapshot.topBrands.length ? (
              <ul className="sc-ov-brands">
                {snapshot.topBrands.map((brand) => (
                  <li key={brand.brandId}>
                    <span className="sc-ov-rank-line">
                      <span className="sc-ov-row-title truncate">{brand.name}</span>
                      <span className="sc-ov-rank-value">{brand.share}%</span>
                    </span>
                    <span className="sc-ov-meter" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, Math.max(0, brand.share))}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState>{t("No brand sales data yet.")}</EmptyState>
            )}
          </Panel>

          <details className="dashboard-panel dashboard-stock-summary sc-ov-area-totals">
            <summary>
              {t("Stock and catalog totals")}
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <dl className="sc-ov-totals dashboard-home-secondary-metrics">
              {[
                { icon: Boxes, label: "Units on hand", value: snapshot.totalUnits },
                { icon: Activity, label: "Low stock", value: snapshot.lowStockVariants },
                { icon: Package, label: "Out of stock", value: snapshot.outOfStockVariants },
                { icon: Tags, label: "Visible brands", value: snapshot.visibleBrandCount },
              ].map((item) => (
                <div key={item.label}>
                  <dt>
                    <item.icon className="size-4" aria-hidden="true" />
                    {t(item.label)}
                  </dt>
                  <dd>{integer(item.value)}</dd>
                </div>
              ))}
            </dl>
          </details>
        </div>
      </div>
    </div>
  );
}
