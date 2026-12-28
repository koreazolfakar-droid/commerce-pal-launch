import { customerNameLabel } from "@/dashboard/lib/orderLabels";
import DashboardWorkTools from "@/dashboard/components/layout/DashboardWorkTools";
import { PageTitle } from "@/dashboard/components/layout/PageTitle";
import { downloadCsv } from "@/dashboard/lib/exportCsv";
import { useLanguage } from "@/dashboard/i18n";
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Download,
  Inbox,
  Package,
  RefreshCw,
  ShoppingBag,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "@/dashboard/lib/toast";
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

function Sparkline({ values }: { id?: string; values: number[] }) {
  if (values.length < 2 || !values.some((value) => value > 0)) return null;
  const data = values.map((value, index) => ({ index, value }));
  return (
    <div className="sc-ov-spark" aria-hidden="true" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, left: 0, bottom: 0 }}>
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--dashboard-accent)"
            strokeWidth={1.5}
            fill="var(--dashboard-accent)"
            fillOpacity={0.08}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const ARABIC_ORDER_NOUN: Record<string, string> = {
  zero: "طلب",
  one: "طلب",
  two: "طلبان",
  few: "طلبات",
  many: "طلبًا",
  other: "طلب",
};

/** Arabic counted noun for "order", following the language's plural categories (1, 2, 3–10, 11–99, 100+). */
function arabicOrderNoun(count: number) {
  return ARABIC_ORDER_NOUN[new Intl.PluralRules("ar").select(count)] ?? "طلب";
}

/** Chart days are UTC calendar dates ("2026-12-15"); format them without shifting the day. */
function chartDate(
  point: { date: string; label: string },
  locale: string,
  options: Intl.DateTimeFormatOptions,
) {
  const parsed = point.date ? new Date(`${point.date}T00:00:00Z`) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return point.label;
  return parsed.toLocaleDateString(locale, { ...options, timeZone: "UTC" });
}

type TrendTooltipProps = {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
  metric: ChartMetric;
  locale: string;
  lang: string;
  average: number;
  formatMetric: (value: number) => string;
  formatInteger: (value: number) => string;
  formatMoney: (value: number) => string;
};

/** One readout per day: the value first, then how the day compares with the period's daily average. */
function TrendTooltip({
  active,
  payload,
  metric,
  locale,
  lang,
  average,
  formatMetric,
  formatInteger,
  formatMoney,
}: TrendTooltipProps) {
  const point = payload?.[0]?.payload as
    { date: string; label: string; revenue: number; orders: number } | undefined;
  if (!active || !point) return null;
  const ar = lang === "ar";
  const value = point[metric];
  const change = average > 0 ? Math.round(((value - average) / average) * 100) : null;
  const sameAsAverage = ar ? "مساوٍ للمتوسط اليومي" : "Same as the daily average";
  const versusAverage = ar ? "مقارنة بالمتوسط اليومي" : "vs daily average";
  // The signed percentage stays in one LTR run so "−63%" never reorders in Arabic.
  const changeText =
    change === null ? null : change === 0 ? (
      sameAsAverage
    ) : (
      <>
        <bdi dir="ltr">{`${change > 0 ? "+" : "−"}${formatInteger(Math.abs(change))}%`}</bdi>{" "}
        {versusAverage}
      </>
    );
  return (
    <div className="sc-ov-tooltip" dir={ar ? "rtl" : "ltr"}>
      <p className="sc-ov-tooltip-date">
        {chartDate(point, locale, {
          weekday: "short",
          month: "short",
          day: "numeric",
          year: "numeric",
        })}
      </p>
      <p className="sc-ov-tooltip-row">
        <span
          aria-hidden="true"
          className="sc-ov-tooltip-key"
          data-shape={metric === "orders" ? "bar" : "line"}
        />
        <span className="sc-ov-tooltip-value">{formatMetric(value)}</span>
        <span className="sc-ov-tooltip-name">
          {metric === "revenue" ? (ar ? "الإيرادات" : "Revenue") : ar ? "الطلبات" : "Orders"}
        </span>
      </p>
      {changeText ? (
        <p
          className="sc-ov-tooltip-meta"
          data-direction={change && change > 0 ? "up" : change && change < 0 ? "down" : undefined}
        >
          {changeText}
        </p>
      ) : null}
      <p className="sc-ov-tooltip-meta">
        {metric === "revenue"
          ? `${formatInteger(point.orders)} ${ar ? arabicOrderNoun(point.orders) : point.orders === 1 ? "order" : "orders"}`
          : `${formatMoney(point.revenue)} ${ar ? "مبيعات مكتملة" : "completed sales"}`}
      </p>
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
    new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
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
    const activeDays = points.filter((point) => point[chartMetric] > 0).length;
    return {
      total,
      average: points.length ? total / points.length : 0,
      best,
      activeDays,
      days: points.length,
    };
  }, [snapshot, chartMetric]);

  if (loading && !snapshot) {
    return (
      <div className="sc-ov space-y-5" aria-busy="true">
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <RefreshCw className="size-4 animate-spin text-primary" />
          {t("Loading live dashboard data…")}
        </div>
        <div aria-hidden="true" className="animate-pulse space-y-4">
          <div className="sc-ov-kpis sc-ov-skeleton-strip">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="space-y-3 p-5">
                <div className="h-3 w-24 max-w-full rounded bg-muted" />
                <div className="h-7 w-32 max-w-full rounded bg-muted" />
                <div className="h-3 w-20 rounded bg-muted" />
              </div>
            ))}
          </div>
          <div className="sc-ov-skeleton-grid">
            <div className="dashboard-panel h-96 bg-card" />
            <div className="dashboard-panel h-96 bg-card" />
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
    },
    {
      key: "low",
      label: "Low stock",
      detail: "Tracked variants with 1–10 units",
      value: snapshot.lowStockVariants,
      tone: "warning" as Tone,
    },
  ].filter((row) => row.value > 0);
  const topProductRevenue = Math.max(0, ...snapshot.topProducts.map((product) => product.revenue));
  const hasChartData = snapshot.trend.some((point) => point[chartMetric] > 0);
  const formatMetric = (value: number) =>
    chartMetric === "revenue" ? money(value) : integer(Math.round(value * 10) / 10);
  // Axis ticks stay short ($6K, 1.2K) so the plot keeps its width on phones.
  const compactAxis = (value: number) =>
    chartMetric === "revenue"
      ? new Intl.NumberFormat(MONEY_LOCALE, {
          style: "currency",
          currency: "USD",
          notation: "compact",
          maximumFractionDigits: 1,
        }).format(value)
      : new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(
          value,
        );
  const metricName = chartMetric === "revenue" ? t("Revenue") : t("Orders");
  const chartSummary = hasChartData
    ? `${metricName}, ${periodLabel}: ${t("Daily average")} ${formatMetric(trendSummary.average)}${
        trendSummary.best
          ? `; ${t("Best day")} ${chartDate(trendSummary.best, locale, { month: "short", day: "numeric" })} ${formatMetric(trendSummary.best[chartMetric])}`
          : ""
      }.`
    : "";
  const axisTick = { fontSize: 12, fill: "var(--color-muted-foreground)" };
  const xAxisProps = {
    dataKey: "date",
    tickLine: false,
    axisLine: false,
    tick: axisTick,
    tickMargin: 10,
    minTickGap: 32,
    interval: "equidistantPreserveStart" as const,
    tickFormatter: (value: string) =>
      chartDate({ date: value, label: value }, locale, { month: "short", day: "numeric" }),
  };
  const yAxisProps = {
    tickLine: false,
    axisLine: false,
    tick: axisTick,
    width: 52,
    tickMargin: 6,
    tickCount: 5,
    tickFormatter: (value: number) => compactAxis(Number(value)),
  };
  const averageLine =
    hasChartData && trendSummary.average > 0 ? (
      <ReferenceLine
        y={trendSummary.average}
        stroke="var(--color-muted-foreground)"
        strokeOpacity={0.7}
        strokeDasharray="6 4"
        strokeWidth={1.25}
        ifOverflow="extendDomain"
      />
    ) : null;
  const tooltip = (
    <Tooltip
      cursor={
        chartMetric === "revenue"
          ? { stroke: "var(--color-muted-foreground)", strokeOpacity: 0.4, strokeWidth: 1 }
          : { fill: "var(--color-muted-foreground)", fillOpacity: 0.08 }
      }
      isAnimationActive={false}
      wrapperStyle={{ outline: "none", zIndex: 5 }}
      content={
        <TrendTooltip
          metric={chartMetric}
          locale={locale}
          lang={lang}
          average={trendSummary.average}
          formatMetric={formatMetric}
          formatInteger={integer}
          formatMoney={(value) => money(value)}
        />
      }
    />
  );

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
                ["Paid sales (USD)", snapshot.totalSales, snapshot.periodStart, snapshot.periodEnd],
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
          label="Paid sales"
          value={money(snapshot.totalSales)}
          detail="Total paid after discounts · full refunds excluded"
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
                <dt>{t("Daily average")}</dt>
                <dd>
                  <span aria-hidden="true" className="sc-ov-legend-rule" />
                  {formatMetric(trendSummary.average)}
                </dd>
              </div>
              <div>
                <dt>{t("Best day")}</dt>
                <dd>
                  {trendSummary.best ? (
                    <>
                      {formatMetric(trendSummary.best[chartMetric])}
                      <span className="sc-ov-stat-note">
                        {chartDate(trendSummary.best, locale, { month: "short", day: "numeric" })}
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div>
                <dt>
                  {chartMetric === "revenue"
                    ? lang === "ar"
                      ? "أيام فيها مبيعات"
                      : "Days with sales"
                    : lang === "ar"
                      ? "أيام فيها طلبات"
                      : "Days with orders"}
                </dt>
                <dd>
                  {integer(trendSummary.activeDays)}
                  <span className="sc-ov-stat-note">
                    {lang === "ar"
                      ? `من ${integer(trendSummary.days)}`
                      : `of ${integer(trendSummary.days)}`}
                  </span>
                </dd>
              </div>
            </dl>
            <div
              className="dashboard-chart sc-ov-chart"
              dir="ltr"
              role={hasChartData ? "figure" : undefined}
              aria-label={chartSummary || undefined}
            >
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
                    accessibilityLayer
                    data={snapshot.trend}
                    margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} strokeOpacity={0.7} />
                    <XAxis {...xAxisProps} />
                    <YAxis {...yAxisProps} />
                    {averageLine}
                    {tooltip}
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name={t("Revenue")}
                      stroke="var(--dashboard-accent)"
                      strokeWidth={2}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      fill="var(--dashboard-accent)"
                      fillOpacity={0.08}
                      dot={false}
                      activeDot={{
                        r: 4.5,
                        fill: "var(--dashboard-accent)",
                        stroke: "var(--color-card)",
                        strokeWidth: 2,
                      }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    accessibilityLayer
                    data={snapshot.trend}
                    margin={{ top: 12, right: 12, left: 0, bottom: 0 }}
                    barCategoryGap="18%"
                  >
                    <CartesianGrid vertical={false} strokeOpacity={0.7} />
                    <XAxis {...xAxisProps} />
                    <YAxis {...yAxisProps} allowDecimals={false} />
                    {tooltip}
                    <Bar
                      dataKey="orders"
                      name={t("Orders")}
                      fill="var(--dashboard-accent)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                      isAnimationActive={false}
                    />
                    {/* Drawn after the bars so the average reads across them. */}
                    {averageLine}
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
              <>
                <div className="sc-ov-order-head" aria-hidden="true">
                  <span>{t("Order")}</span>
                  <span>{t("Status")}</span>
                  <span>{t("Total")}</span>
                </div>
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
                            <bdi>{customerNameLabel(order.customer, lang) || "—"}</bdi>
                          </span>
                          <span className="sc-ov-muted sc-ov-order-meta">
                            <bdi className="sc-ov-order-number">#{order.orderNumber}</bdi>
                            <span aria-hidden="true">·</span>
                            <time dateTime={order.createdAt}>
                              {new Date(order.createdAt).toLocaleString(locale, {
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </time>
                          </span>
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
              </>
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
                        <span
                          className="sc-ov-status-dot"
                          data-tone={row.tone}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="sc-ov-row-title">{t(row.label)}</span>
                          <span className="sc-ov-muted">{t(row.detail)}</span>
                        </span>
                        <span className="sc-ov-count" data-tone={row.tone}>
                          {integer(row.value)}
                        </span>
                        <ChevronRight
                          className="sc-ov-row-chevron dashboard-directional"
                          aria-hidden="true"
                        />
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
                        <span dir="auto" className="sc-ov-row-title truncate rtl:text-right">
                          {product.title}
                        </span>
                        <span className="sc-ov-rank-value">{money(product.revenue)}</span>
                      </span>
                      <span className="sc-ov-meter" aria-hidden="true">
                        <span
                          style={{
                            width: `${topProductRevenue ? Math.max(2, (product.revenue / topProductRevenue) * 100) : 0}%`,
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
                { label: "Units on hand", value: snapshot.totalUnits },
                { label: "Low stock", value: snapshot.lowStockVariants },
                { label: "Out of stock", value: snapshot.outOfStockVariants },
                { label: "Visible brands", value: snapshot.visibleBrandCount },
              ].map((item) => (
                <div key={item.label}>
                  <dt>{t(item.label)}</dt>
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
