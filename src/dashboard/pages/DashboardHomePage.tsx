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
  MessageCircle,
  CreditCard,
  Layers3,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import {
  loadDashboardHomePreviousPeriod,
  loadDashboardHomeSnapshot,
  loadDashboardOrderThumbnails,
  loadDashboardProductThumbnails,
  type DashboardHomeSnapshot,
  type DashboardHomeTrendPoint,
} from "@/dashboard/data/home";
import {
  loadDashboardOrderStats,
  loadDashboardUnpaidOrders,
  type DashboardOrderStats,
} from "@/dashboard/data/orders";
import { useQuery } from "@tanstack/react-query";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { loadSupportUnreadCount } from "@/lib/supportChat";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { MONEY_LOCALE, dashboardLocale } from "@/dashboard/lib/format";

type ReportPeriod = 1 | 7 | 30 | 90;
type ChartMetric = "revenue" | "orders";
type Tone = "success" | "warning" | "danger" | "info" | "neutral";

const REPORT_PERIODS: ReportPeriod[] = [7, 30, 90];
/** The home page also offers "Today", as in the approved mockup. */
const HOME_PERIODS: ReportPeriod[] = [1, 7, 30, 90];

const ORDER_STATUS_TONES: Record<string, Tone> = {
  new: "info",
  pending: "warning",
  confirmed: "neutral",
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

const PILL_TONES: Record<Tone, PillTone> = {
  success: "good",
  warning: "warn",
  danger: "bad",
  info: "info",
  neutral: "neutral",
};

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
  change = null,
}: {
  icon: typeof BarChart3;
  label: string;
  value: string;
  detail: string;
  trend?: number[];
  sparkId?: string;
  featured?: boolean;
  /** How this period compares with the one before it, when it is known. */
  change?: { text: string; tone: "up" | "down" | "flat" } | null;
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
      {change ? (
        <div className="sc-ov-change" data-tone={change.tone}>
          {change.text}
        </div>
      ) : null}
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
      {/* Home draws its own heading (date line, title, period, export). */}
      {analyticsView ? <PageTitle eyebrow="Space Call" title="Analytics" /> : null}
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
  const periodLabel =
    snapshotPeriod === 1
      ? lang === "ar"
        ? "اليوم"
        : "Today"
      : t(
          snapshotPeriod === 7
            ? "Last 7 days"
            : snapshotPeriod === 90
              ? "Last 90 days"
              : "Last 30 days",
        );
  const [, navigate] = useLocation();
  const [snapshot, setSnapshot] = useState<DashboardHomeSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [chartMetric, setChartMetric] = useState<ChartMetric>("revenue");
  // Extras around the report: they never block it, and a failure only hides them.
  const [previous, setPrevious] = useState<{
    totalSales: number;
    orders: number;
    trend: DashboardHomeTrendPoint[];
  } | null>(null);
  const [orderStats, setOrderStats] = useState<DashboardOrderStats | null>(null);
  const [unpaid, setUnpaid] = useState<{ count: number; total: number } | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const [orderThumbs, setOrderThumbs] = useState<Record<string, string>>({});
  // Phones show the chart alone in the sales card; its controls sit further down.
  const phone = useMediaQuery("(max-width: 767px)");
  const { user } = useCustomerAuth();
  const unread = useQuery({
    queryKey: ["support-unread", user?.id],
    queryFn: loadSupportUnreadCount,
    enabled: Boolean(user?.id) && !analyticsView,
    staleTime: 5000,
    refetchInterval: 10000,
    retry: false,
    gcTime: 0,
  });
  const unreadCount = unread.isError ? 0 : (unread.data ?? 0);

  useEffect(() => {
    if (!updatedAt) return;
    let current = true;
    setPrevious(null);
    void loadDashboardHomePreviousPeriod(snapshotPeriod)
      .then((value) => current && setPrevious(value))
      .catch(() => current && setPrevious(null));
    if (!analyticsView) {
      void loadDashboardOrderStats()
        .then((value) => current && setOrderStats(value))
        .catch(() => current && setOrderStats(null));
      void loadDashboardUnpaidOrders()
        .then((value) => current && setUnpaid(value))
        .catch(() => current && setUnpaid(null));
    }
    return () => {
      current = false;
    };
  }, [analyticsView, snapshotPeriod, updatedAt]);

  // Pictures for the top sellers; a failure only leaves the grey tiles.
  const topProductIds = (snapshot?.topProducts ?? [])
    .map((product) => product.productId ?? "")
    .join(",");
  useEffect(() => {
    if (analyticsView || !topProductIds) return;
    let current = true;
    void loadDashboardProductThumbnails(topProductIds.split(","))
      .then((value) => current && setThumbs(value))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [analyticsView, topProductIds]);

  // One product picture for each recent order.
  const recentOrderIds = (snapshot?.recentOrders ?? []).map((order) => order.id).join(",");
  useEffect(() => {
    if (analyticsView || !recentOrderIds) return;
    let current = true;
    void loadDashboardOrderThumbnails(recentOrderIds.split(","))
      .then((value) => current && setOrderThumbs(value))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [analyticsView, recentOrderIds]);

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

  const homeHeading = analyticsView ? null : <h1 className="sc-home-title">{t("Dashboard")}</h1>;
  if (loading && !snapshot) {
    return (
      <div className="sc-ov space-y-5" aria-busy="true">
        {homeHeading}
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
      <>
        {homeHeading}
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
      </>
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
  const percent = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
    signDisplay: "exceptZero",
  });
  const comparedWith = (current: number, before: number | undefined) => {
    if (before === undefined || previous === null) return null;
    if (before <= 0)
      return current > 0
        ? { text: t("New activity vs the previous period"), tone: "up" as const }
        : null;
    const change = ((current - before) / before) * 100;
    const rounded = Math.round(change);
    return {
      text: `${percent.format(rounded)}% ${t("vs the previous period")}`,
      tone: rounded > 0 ? ("up" as const) : rounded < 0 ? ("down" as const) : ("flat" as const),
    };
  };
  const ar = lang === "ar";
  // "Needs you", as in the approved mockup: new orders, unpaid orders, out of
  // stock, low stock, unread messages. Only what has something waiting shows.
  /** Arabic counts 2 to 10 in the plural, 1 and 11 up in the singular. */
  const counted = (count: number, one: string, few: string) =>
    count >= 2 && count <= 10 ? few : one;
  const needsYou = analyticsView
    ? []
    : [
        {
          key: "new",
          count: orderStats?.new ?? 0,
          title: ar ? counted(orderStats?.new ?? 0, "طلب جديد", "طلبات جديدة") : "New orders",
          detail: ar ? "بانتظار التأكيد" : "Waiting to be confirmed",
          href: "/dashboard/orders?status=new",
          icon: ShoppingBag,
          tone: "info" as Tone,
        },
        {
          key: "unpaid",
          count: unpaid?.count ?? 0,
          title: ar
            ? counted(unpaid?.count ?? 0, "طلب غير مدفوع", "طلبات غير مدفوعة")
            : "Unpaid orders",
          detail: unpaid ? `${money(unpaid.total)} ${ar ? "ما انقبضت" : "not collected yet"}` : "",
          href: "/dashboard/orders?payment=unpaid",
          icon: CreditCard,
          tone: "warning" as Tone,
        },
        {
          key: "out",
          count: snapshot.outOfStockVariants,
          title: ar
            ? counted(snapshot.outOfStockVariants, "منتج نفد", "منتجات نفدت")
            : "Out of stock",
          detail: ar ? "منتجات كمّيتها صفر" : "Items at zero",
          href: "/dashboard/inventory?attention=out",
          icon: AlertTriangle,
          tone: "danger" as Tone,
        },
        {
          key: "low",
          count: snapshot.lowStockVariants,
          title: ar ? "مخزون منخفض" : "Low stock",
          detail: ar ? "بين 1 و10 قطع" : "1 to 10 units left",
          href: "/dashboard/inventory?attention=low",
          icon: Layers3,
          tone: "warning" as Tone,
        },
        {
          key: "messages",
          count: unreadCount,
          title: ar ? counted(unreadCount, "رسالة جديدة", "رسائل جديدة") : "New messages",
          detail: ar ? "من العملاء" : "From customers",
          href: "/dashboard/messages",
          icon: MessageCircle,
          tone: "info" as Tone,
        },
      ].filter((item) => item.count > 0);
  const needsTotal = needsYou.reduce((sum, item) => sum + item.count, 0);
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

  // ---------------------------------------------------------------- home
  // The approved mockup (restructure-mockup.mjs, homeDesk / homePhone).
  if (!analyticsView) {
    // Levantine month names on the date line, as in the mockup ("كانون الأول").
    const today = new Date().toLocaleDateString(ar ? "ar-LB-u-nu-latn" : locale, {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    const signed = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 1,
      signDisplay: "exceptZero",
    });
    /** "+18.4%" against the period before, or null when there is nothing to compare. */
    const percentChange = (current: number, before: number | undefined) => {
      if (before === undefined || before <= 0) return null;
      const change = Math.round(((current - before) / before) * 1000) / 10;
      return {
        text: `${signed.format(change)}%`,
        tone: change > 0 ? "up" : change < 0 ? "down" : "flat",
      } as const;
    };
    const metricValue = chartMetric === "revenue" ? snapshot.totalSales : snapshot.ordersLast30Days;
    const metricBefore =
      previous === null
        ? undefined
        : chartMetric === "revenue"
          ? previous.totalSales
          : previous.orders;
    const heroChange = percentChange(metricValue, metricBefore);
    const averageOrder = snapshot.ordersLast30Days
      ? snapshot.totalSales / snapshot.ordersLast30Days
      : 0;
    const averageBefore =
      previous && previous.orders ? previous.totalSales / previous.orders : undefined;
    const orderDifference = previous === null ? null : snapshot.ordersLast30Days - previous.orders;
    const beforeLabel =
      snapshotPeriod === 1
        ? ar
          ? "عن مبارح"
          : "vs yesterday"
        : ar
          ? `عن الـ ${integer(snapshotPeriod)} يوم اللي قبل`
          : `vs the previous ${integer(snapshotPeriod)} days`;
    const chartData = snapshot.trend.map((point, index) => ({
      ...point,
      previous: previous?.trend[index]?.[chartMetric] ?? null,
    }));
    const hiddenProducts = Math.max(0, snapshot.productCount - snapshot.activeProductCount);
    const lastPoint = chartData.length ? chartData[chartData.length - 1] : null;
    // Five evenly spaced dates under the chart, the last one included.
    // Phones have room for the first and the last one only.
    const homeTicks =
      phone && chartData.length > 2
        ? [chartData[0].date, chartData[chartData.length - 1].date]
        : chartData.length > 5
          ? [0, 1, 2, 3, 4].map(
              (step) => chartData[Math.round((step * (chartData.length - 1)) / 4)].date,
            )
          : chartData.map((point) => point.date);
    // Three quiet lines at the quarters, as in the mockup.
    const quarterLines = ({
      offset,
    }: {
      offset: { top?: number | string; height?: number | string };
    }) =>
      [0.25, 0.5, 0.75].map((part) => Number(offset.top ?? 0) + Number(offset.height ?? 0) * part);
    // The first and last dates hang inward, so the chart's edges never cut them.
    const dateTick = ({
      x,
      y,
      payload,
    }: {
      x?: number | string;
      y?: number | string;
      payload?: { value?: string };
    }) => {
      const value = payload?.value ?? "";
      const anchor =
        value === homeTicks[0] ? "start" : value === homeTicks.at(-1) ? "end" : "middle";
      return (
        <text x={x} y={y} dy="0.71em" textAnchor={anchor} {...axisTick}>
          {/* The chart is drawn left to right; an Arabic date still reads right to left. */}
          {ar ? `\u2067${xAxisProps.tickFormatter(value)}\u2069` : xAxisProps.tickFormatter(value)}
        </text>
      );
    };
    const paymentLabel = (value: string) => {
      const key = value.toLowerCase();
      if (ar && key === "unpaid") return "غير مدفوع";
      if (ar && key === "paid") return "مدفوع";
      return t(statusLabel(key));
    };
    const shortPeriod =
      snapshotPeriod === 1
        ? ar
          ? "اليوم"
          : "Today"
        : ar
          ? `${integer(snapshotPeriod)} ${snapshotPeriod === 7 ? "أيام" : "يوم"}`
          : `${snapshotPeriod} days`;
    const metricToggle = (
      <div role="group" aria-label={t("Chart metric")} className="sc-ov-segment sc-home-seg">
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
    );
    const trendStats = (
      <dl className="sc-home-stats">
        <div>
          <dt>{t("Daily average")}</dt>
          <dd>{formatMetric(trendSummary.average)}</dd>
        </div>
        <div>
          <dt>{t("Best day")}</dt>
          <dd>
            {trendSummary.best ? (
              <>
                <bdi>{formatMetric(trendSummary.best[chartMetric])}</bdi>{" "}
                <span className="sc-home-muted">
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
              ? ar
                ? "أيام فيها مبيعات"
                : "Days with sales"
              : ar
                ? "أيام فيها طلبات"
                : "Days with orders"}
          </dt>
          <dd>
            {ar
              ? `${integer(trendSummary.activeDays)} من ${integer(trendSummary.days)}`
              : `${integer(trendSummary.activeDays)} of ${integer(trendSummary.days)}`}
          </dd>
        </div>
      </dl>
    );
    const exportReport = () =>
      downloadCsv(`space-call-report-${snapshotPeriod}d.csv`, [
        ["Metric", "Value", "Period start", "Period end"],
        ["Paid sales (USD)", snapshot.totalSales, snapshot.periodStart, snapshot.periodEnd],
        ["Orders in period", snapshot.ordersLast30Days, snapshot.periodStart, snapshot.periodEnd],
        ["Customers (current)", snapshot.customerCount, "", ""],
        ["Products (current)", snapshot.productCount, "", ""],
        ["Units on hand (current)", snapshot.totalUnits, "", ""],
        ["Low-stock variants (current)", snapshot.lowStockVariants, "", ""],
        ["Out-of-stock variants (current)", snapshot.outOfStockVariants, "", ""],
      ]);
    return (
      <div
        className="sc-ov sc-home"
        aria-busy={loading || refreshing}
        data-report-period={periodLabel}
      >
        <header className="dashboard-overview-header sc-home-head">
          <div className="min-w-0">
            <p className="sc-home-date">{today}</p>
            <h1 className="sc-home-title">{t("Dashboard")}</h1>
          </div>
          <div className="dashboard-overview-tools sc-home-tools">
            <div role="group" aria-label={t("Report period")} className="sc-ov-segment sc-home-seg">
              {HOME_PERIODS.map((days) => (
                <button
                  key={days}
                  type="button"
                  data-period={days}
                  aria-pressed={period === days}
                  aria-label={days === 1 ? (ar ? "اليوم" : "Today") : t(`Last ${days} days`)}
                  disabled={refreshing}
                  onClick={() => setPeriod(days)}
                >
                  {days === 1
                    ? ar
                      ? "اليوم"
                      : "Today"
                    : ar
                      ? `${integer(days)} ${days === 7 ? "أيام" : "يوم"}`
                      : `${days} days`}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={loading || refreshing || period !== snapshotPeriod || Boolean(error)}
              className="dashboard-button sc-home-ghost sc-home-export"
              onClick={exportReport}
              aria-label={t("Export report")}
              data-place="head"
            >
              <Download className="size-[15px]" aria-hidden="true" />
              {t("Export")}
            </button>
          </div>
        </header>

        {loading || refreshing ? (
          <div role="status" className="sc-ov-alert" data-tone="neutral">
            <RefreshCw className="size-4 shrink-0 animate-spin" aria-hidden="true" />
            <p>
              {ar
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
                {ar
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

        <section className="sc-ov-needs sc-home-needs" aria-labelledby="sc-ov-needs-title">
          <div className="sc-home-section-head">
            <h2 id="sc-ov-needs-title" className="sc-ov-needs-title">
              {t("Needs you")}
            </h2>
            {needsTotal ? (
              <span className="sc-home-muted">
                {ar
                  ? `${integer(needsTotal)} ${needsTotal > 10 ? "شي" : "أشيا"}`
                  : `${integer(needsTotal)} items`}
              </span>
            ) : null}
          </div>
          {needsYou.length ? (
            <ul
              className="sc-ov-needs-list sc-home-needs-list"
              data-count={needsYou.length}
              style={{ "--needs-count": needsYou.length } as React.CSSProperties}
            >
              {needsYou.map(({ key, count, title, detail, href, icon: Icon, tone }) => (
                <li key={key}>
                  <button
                    type="button"
                    className="sc-ov-needs-item sc-home-need"
                    data-tone={tone}
                    onClick={() => navigate(href)}
                  >
                    <span className="sc-ov-needs-icon" aria-hidden="true">
                      <Icon className="size-4" />
                    </span>
                    <span className="sc-home-need-copy">
                      <span className="sc-home-need-title">
                        {integer(count)} {title}
                      </span>
                      {detail ? <span className="sc-home-need-detail">{detail}</span> : null}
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
            <p className="sc-ov-needs-clear">
              <CircleCheck className="size-4" aria-hidden="true" />
              {t("Nothing is waiting for you right now.")}
            </p>
          )}
        </section>

        <div className="sc-home-main">
          <section className="dashboard-panel sc-home-hero" aria-labelledby="sc-home-hero-title">
            <div className="sc-home-hero-head">
              <div className="min-w-0">
                <h2 id="sc-home-hero-title" className="sc-home-label">
                  {chartMetric === "revenue" ? t("Paid sales") : t("Orders")}
                </h2>
                <div className="sc-home-hero-value">
                  <span dir="ltr" className="sc-home-big">
                    {chartMetric === "revenue"
                      ? money(snapshot.totalSales)
                      : integer(snapshot.ordersLast30Days)}
                  </span>
                  {heroChange ? (
                    <span className="sc-home-pill" data-tone={heroChange.tone}>
                      <bdi dir="ltr">{heroChange.text}</bdi>
                    </span>
                  ) : null}
                </div>
                {metricBefore !== undefined ? (
                  <p className="sc-home-muted">
                    {beforeLabel} (
                    <bdi dir="ltr">
                      {chartMetric === "revenue" ? money(metricBefore) : integer(metricBefore)}
                    </bdi>
                    )
                  </p>
                ) : (
                  <p className="sc-home-muted">{periodLabel}</p>
                )}
              </div>
              {phone ? null : metricToggle}
            </div>
            <div
              className="dashboard-chart sc-ov-chart sc-home-chart"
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
              ) : chartData.length < 2 ? (
                // "Today" is one day: a line needs two points, so show one bar.
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    accessibilityLayer
                    data={chartData}
                    margin={{ top: 8, right: 12, left: 12, bottom: 0 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke="var(--ds-line-soft)"
                      horizontalCoordinatesGenerator={quarterLines}
                    />
                    <XAxis {...xAxisProps} />
                    <YAxis hide domain={[0, "auto"]} />
                    {tooltip}
                    <Bar
                      dataKey={chartMetric}
                      name={t(chartMetric === "revenue" ? "Revenue" : "Orders")}
                      fill="var(--dashboard-accent)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={48}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    accessibilityLayer
                    data={chartData}
                    margin={{ top: 8, right: 12, left: 12, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="sc-home-fill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" stopColor="var(--dashboard-accent)" stopOpacity={0.16} />
                        <stop offset="1" stopColor="var(--dashboard-accent)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      vertical={false}
                      stroke="var(--ds-line-soft)"
                      horizontalCoordinatesGenerator={quarterLines}
                    />
                    <XAxis
                      {...xAxisProps}
                      interval={0}
                      ticks={homeTicks}
                      tick={dateTick}
                      padding={{ left: 4, right: 4 }}
                    />
                    <YAxis hide domain={[0, "auto"]} />
                    {tooltip}
                    <Area
                      type="monotone"
                      dataKey="previous"
                      name={ar ? "الفترة اللي قبل" : "Previous period"}
                      stroke="var(--color-muted-foreground)"
                      strokeOpacity={0.7}
                      strokeWidth={1.5}
                      strokeDasharray="3 4"
                      fill="none"
                      dot={false}
                      activeDot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                    <Area
                      type="monotone"
                      dataKey={chartMetric}
                      name={t(chartMetric === "revenue" ? "Revenue" : "Orders")}
                      stroke="var(--dashboard-accent)"
                      strokeWidth={2.2}
                      fill="url(#sc-home-fill)"
                      dot={false}
                      activeDot={{
                        r: 4,
                        fill: "var(--color-card)",
                        stroke: "var(--dashboard-accent)",
                        strokeWidth: 2,
                      }}
                      isAnimationActive={false}
                    />
                    {lastPoint ? (
                      <ReferenceDot
                        x={lastPoint.date}
                        y={lastPoint[chartMetric]}
                        r={4}
                        fill="var(--color-card)"
                        stroke="var(--dashboard-accent)"
                        strokeWidth={2}
                        ifOverflow="visible"
                      />
                    ) : null}
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
            {phone ? null : trendStats}
          </section>

          <div className="sc-home-kpis dashboard-home-primary-metrics">
            <div className="dashboard-panel sc-home-kpi">
              <p className="sc-home-label">{t("Orders")}</p>
              <div className="sc-home-kpi-row">
                <span className="sc-home-kpi-value">{integer(snapshot.ordersLast30Days)}</span>
                {orderDifference !== null ? (
                  <span
                    className="sc-home-pill"
                    data-tone={orderDifference > 0 ? "up" : orderDifference < 0 ? "down" : "flat"}
                  >
                    {orderDifference === 0 ? (
                      ar ? (
                        "متل قبل"
                      ) : (
                        "Same as before"
                      )
                    ) : (
                      <>
                        <bdi dir="ltr">{signed.format(orderDifference)}</bdi>{" "}
                        {phone ? null : ar ? "عن قبل" : "vs before"}
                      </>
                    )}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="dashboard-panel sc-home-kpi">
              <p
                className="sc-home-label"
                title={
                  ar
                    ? "المبيعات المدفوعة مقسومة على عدد الطلبات بالفترة"
                    : "Paid sales divided by the orders in the period"
                }
              >
                {ar ? "المبيعات لكل طلب" : "Sales per order"}
              </p>
              <div className="sc-home-kpi-row">
                <span className="sc-home-kpi-value" dir="ltr">
                  {phone
                    ? new Intl.NumberFormat(MONEY_LOCALE, {
                        style: "currency",
                        currency: "USD",
                        maximumFractionDigits: 0,
                      }).format(averageOrder)
                    : money(averageOrder)}
                </span>
                {(() => {
                  const change = percentChange(averageOrder, averageBefore);
                  return change ? (
                    <span className="sc-home-pill" data-tone={change.tone}>
                      <bdi dir="ltr">{change.text}</bdi>
                    </span>
                  ) : null;
                })()}
              </div>
            </div>
            <div className="dashboard-panel sc-home-kpi">
              <p className="sc-home-label">{t("Customers")}</p>
              <div className="sc-home-kpi-row">
                <span className="sc-home-kpi-value">{integer(snapshot.customerCount)}</span>
                <span className="sc-home-pill" data-tone="plain">
                  {ar ? "مسجّلين" : "Registered"}
                </span>
              </div>
            </div>
            <div className="dashboard-panel sc-home-kpi">
              <p className="sc-home-label">{ar ? "منتجات نشطة" : "Active products"}</p>
              <div className="sc-home-kpi-row">
                <span className="sc-home-kpi-value">
                  {ar
                    ? `${integer(snapshot.activeProductCount)} من ${integer(snapshot.productCount)}`
                    : `${integer(snapshot.activeProductCount)} of ${integer(snapshot.productCount)}`}
                </span>
                {hiddenProducts ? (
                  <span className="sc-home-pill" data-tone="plain">
                    {ar
                      ? `${integer(hiddenProducts)} مش منشور`
                      : `${integer(hiddenProducts)} not live`}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {phone ? (
          <section className="dashboard-panel sc-home-trend" aria-label={t("Chart metric")}>
            {metricToggle}
            {trendStats}
          </section>
        ) : null}

        <div className="sc-home-lower">
          <section className="dashboard-panel sc-home-box" aria-labelledby="sc-home-orders-title">
            <div className="sc-home-box-head">
              <h2 id="sc-home-orders-title">{ar ? "آخر الطلبات" : t("Recent orders")}</h2>
              <button
                type="button"
                className="sc-ov-link"
                onClick={() => navigate("/dashboard/orders")}
              >
                {t("All orders")}
                <ChevronRight className="size-3.5 dashboard-directional" aria-hidden="true" />
              </button>
            </div>
            {snapshot.recentOrders.length ? (
              <ul className="sc-home-orders">
                {snapshot.recentOrders.map((order) => {
                  const name = customerNameLabel(order.customer, lang) || "—";
                  return (
                    <li key={order.id}>
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/orders/${order.id}`)}
                        className="dashboard-recent-order-row sc-home-order"
                      >
                        <span className="sc-home-thumb" data-size="small" aria-hidden="true">
                          {orderThumbs[order.id] ? (
                            <img
                              src={orderThumbs[order.id]}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <Package className="size-4" />
                          )}
                        </span>
                        <span className="sc-home-order-main">
                          <span className="sc-home-order-name">
                            <bdi>{name}</bdi>
                          </span>
                          <span className="sc-home-muted">
                            <bdi dir="ltr">#{order.orderNumber}</bdi>
                            {" · "}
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
                        {/* Columns on wide screens; one line under the name on phones. */}
                        <span className="sc-home-order-states">
                          <span className="sc-home-order-status">
                            <Pill
                              tone={
                                PILL_TONES[
                                  ORDER_STATUS_TONES[order.status.toLowerCase()] ?? "neutral"
                                ]
                              }
                            >
                              {t(statusLabel(order.status.toLowerCase()))}
                            </Pill>
                          </span>
                          <span className="sc-home-order-pay">
                            {paymentLabel(order.paymentStatus)}
                          </span>
                        </span>
                        <span className="sc-home-order-total">
                          <bdi dir="ltr">{money(order.total, order.currency || "USD")}</bdi>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState>{t("No orders exist yet. New orders will appear here.")}</EmptyState>
            )}
          </section>

          <section className="dashboard-panel sc-home-box" aria-labelledby="sc-home-top-title">
            <div className="sc-home-box-head">
              <h2 id="sc-home-top-title">{ar ? "الأكثر مبيعاً" : t("Top selling products")}</h2>
              <span className="sc-home-muted" title={periodLabel}>
                {shortPeriod}
              </span>
            </div>
            {snapshot.topProducts.length ? (
              <ol className="sc-home-top">
                {snapshot.topProducts.map((product) => (
                  <li key={product.productId ?? product.title}>
                    <span className="sc-home-thumb" aria-hidden="true">
                      {product.productId && thumbs[product.productId] ? (
                        <img
                          src={thumbs[product.productId]}
                          alt=""
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <Package className="size-4" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span dir="auto" className="sc-home-top-title">
                        {product.title}
                      </span>
                      <span className="sc-home-bar" aria-hidden="true">
                        <span
                          style={{
                            width: `${topProductRevenue ? Math.max(2, (product.revenue / topProductRevenue) * 100) : 0}%`,
                          }}
                        />
                      </span>
                    </span>
                    <span className="sc-home-top-figures">
                      <span dir="ltr">{money(product.revenue)}</span>
                      <span className="sc-home-muted">
                        {integer(product.quantity)} {ar ? "مبيع" : t("sold")}
                      </span>
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState>{t("No sales data yet.")}</EmptyState>
            )}
          </section>
        </div>

        {/* Everything the old page offered stays, under the mockup's layout. */}
        <div className="sc-home-extras">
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
                      <span className="sc-ov-status-dot" data-tone={row.tone} aria-hidden="true" />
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

        <footer className="sc-home-foot">
          <span>
            {rangeLabel}
            {updatedAt ? (
              <>
                {" · "}
                <time dateTime={updatedAt.toISOString()}>
                  {t(error ? "Last successful update" : "Updated")}{" "}
                  {updatedAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}
                </time>
              </>
            ) : null}
          </span>
          {/* Phones have no room for Export beside the period; it sits here. */}
          <button
            type="button"
            disabled={loading || refreshing || period !== snapshotPeriod || Boolean(error)}
            className="dashboard-button sc-home-ghost sc-home-foot-export"
            onClick={exportReport}
          >
            <Download className="size-[15px]" aria-hidden="true" />
            {t("Export report")}
          </button>
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading || refreshing}
            className="dashboard-button sc-home-ghost"
            aria-label={t("Refresh")}
          >
            <RefreshCw
              className={`size-[15px] ${loading || refreshing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {t("Refresh")}
          </button>
        </footer>
      </div>
    );
  }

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

      {!analyticsView && (
        <section className="sc-ov-needs" aria-labelledby="sc-ov-needs-title">
          <h3 id="sc-ov-needs-title" className="sc-ov-needs-title">
            {t("Needs you")}
          </h3>
          {needsYou.length ? (
            <ul className="sc-ov-needs-list">
              {needsYou.map(({ key, count, title: label, href, icon: Icon, tone }) => (
                <li key={key}>
                  <button
                    type="button"
                    className="sc-ov-needs-item"
                    data-tone={tone}
                    onClick={() => navigate(href)}
                  >
                    <span className="sc-ov-needs-icon" aria-hidden="true">
                      <Icon className="size-4" />
                    </span>
                    <span className="sc-ov-needs-count">{integer(count)}</span>
                    <span className="sc-ov-needs-label">{t(label)}</span>
                    <ChevronRight
                      className="sc-ov-row-chevron dashboard-directional"
                      aria-hidden="true"
                    />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sc-ov-needs-clear">
              <CircleCheck className="size-4" aria-hidden="true" />
              {t("Nothing is waiting for you right now.")}
            </p>
          )}
        </section>
      )}

      <div className="sc-ov-kpis dashboard-overview-metrics dashboard-home-primary-metrics">
        <KpiCard
          icon={BarChart3}
          label="Paid sales"
          value={money(snapshot.totalSales)}
          detail="Total paid after discounts · full refunds excluded"
          trend={snapshot.trend.map((point) => point.revenue)}
          sparkId="sc-ov-spark-revenue"
          featured
          change={comparedWith(snapshot.totalSales, previous?.totalSales)}
        />
        <KpiCard
          icon={ShoppingBag}
          label="Orders"
          value={integer(snapshot.ordersLast30Days)}
          detail={periodLabel}
          trend={snapshot.trend.map((point) => point.orders)}
          sparkId="sc-ov-spark-orders"
          change={comparedWith(snapshot.ordersLast30Days, previous?.orders)}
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
