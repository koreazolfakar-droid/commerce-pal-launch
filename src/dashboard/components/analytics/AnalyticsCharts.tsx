import { useMemo, useState } from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useLanguage } from "@/dashboard/i18n";
import type { AnalyticsSnapshot } from "@/dashboard/data/analytics";
import { percentageChange, type AnalyticsPeriod } from "@/dashboard/lib/analytics";
import { AnalyticsEmpty, AnalyticsPanel } from "./AnalyticsPrimitives";
import { MONEY_LOCALE, dashboardLocale } from "@/dashboard/lib/format";

type Point = AnalyticsSnapshot["trend"][number];
/** A plotted point: one day, or one week when the range is long. */
type Bucket = Point & { endDate: string; days: number };

/** Ranges past ~3 months plot weekly totals so bars and lines stay readable. */
const WEEKLY_AFTER_DAYS = 92;

function bucketTrend(trend: Point[]): Bucket[] {
  if (trend.length <= WEEKLY_AFTER_DAYS)
    return trend.map((point) => ({ ...point, endDate: point.date, days: 1 }));
  // Count weeks back from the last day so the latest week is always complete:
  // a 1-day "week" at the end would read as a collapse in sales. Leftover days
  // (fewer than 7) join the oldest bucket, and its tooltip says how many days it holds.
  const leftover = trend.length % 7;
  const starts: number[] = [];
  for (let i = leftover; i < trend.length; i += 7) starts.push(i);
  if (leftover) starts[0] = 0;
  return starts.map((start, index) => {
    const slice = trend.slice(start, starts[index + 1] ?? trend.length);
    const sum = (key: "revenue" | "orders") => slice.reduce((total, p) => total + p[key], 0);
    const sumPrevious = (key: "previousRevenue" | "previousOrders") =>
      slice.every((p) => p[key] == null)
        ? null
        : slice.reduce((total, p) => total + (p[key] ?? 0), 0);
    return {
      date: slice[0].date,
      previousDate: slice[0].previousDate,
      endDate: slice[slice.length - 1].date,
      days: slice.length,
      revenue: sum("revenue"),
      orders: sum("orders"),
      previousRevenue: sumPrevious("previousRevenue"),
      previousOrders: sumPrevious("previousOrders"),
    };
  });
}

/**
 * Net sales and orders over the selected period. The headline totals and their
 * change sit in the metric strip directly above these charts, so the charts
 * carry shape, comparison and per-day detail without repeating the numbers.
 * Time always runs left to right (also in Arabic) so dates read like a calendar.
 */
export default function AnalyticsCharts({
  snapshot,
  compare,
  period,
}: {
  snapshot: AnalyticsSnapshot;
  compare: boolean;
  /** Optional: names the period in each chart title ("Net sales by day, last 30 days"). */
  period?: AnalyticsPeriod;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const locale = dashboardLocale(lang);
  const [selected, setSelected] = useState("");
  const buckets = useMemo(() => bucketTrend(snapshot.trend), [snapshot.trend]);
  const weekly = buckets.length !== snapshot.trend.length;
  const date = (value: string, full = false) =>
    new Date(value).toLocaleDateString(locale, {
      month: full ? "long" : "short",
      day: "numeric",
      ...(full ? { year: "numeric" } : {}),
      timeZone: "UTC",
    });
  const money = (value: number) =>
    new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency: snapshot.currency,
      maximumFractionDigits: 2,
    }).format(value);
  const moneyAxis = (value: number) =>
    new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency: snapshot.currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  const integer = (value: number) => value.toLocaleString(locale);
  const percent = (value: number) =>
    `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toLocaleString(locale, {
      maximumFractionDigits: 1,
    })}%`;
  const label = (point: Bucket) =>
    point.days > 1 ? `${date(point.date)} – ${date(point.endDate, true)}` : date(point.date, true);
  const detail = (point: Bucket, revenue: boolean) => {
    const value = revenue ? point.revenue : point.orders;
    const previous = revenue ? point.previousRevenue : point.previousOrders;
    const change = compare ? percentageChange(value, previous) : null;
    const format = revenue ? money : integer;
    return (
      <div className="analytics-chart-tooltip">
        <strong>
          {point.days === 7 ? (ar ? "أسبوع " : "Week of ") : ""}
          {label(point)} · UTC
          {point.days > 1 && point.days !== 7
            ? ` · ${integer(point.days)} ${ar ? (point.days >= 11 ? "يومًا" : "أيام") : "days"}`
            : ""}
        </strong>
        <span>
          <i className={revenue ? "current" : "current bar"} aria-hidden="true" />
          {t("Selected period")}
          <b>{format(value)}</b>
        </span>
        {compare && (
          <>
            <span>
              <i className="previous" aria-hidden="true" />
              {t("Previous period")} · {date(point.previousDate)}
              <b>{format(previous ?? 0)}</b>
            </span>
            {change !== null && (
              <em className={change > 0 ? "up" : change < 0 ? "down" : ""}>
                {percent(change)} {ar ? "مقارنة بالفترة السابقة" : "vs previous period"}
              </em>
            )}
          </>
        )}
      </div>
    );
  };
  const periodName = period
    ? {
        "7D": ar ? "آخر 7 أيام" : "last 7 days",
        "30D": ar ? "آخر 30 يومًا" : "last 30 days",
        "90D": ar ? "آخر 90 يومًا" : "last 90 days",
        "12M": ar ? "آخر 12 شهرًا" : "last 12 months",
        custom: ar ? "النطاق المحدد" : "selected range",
      }[period]
    : "";
  const withPeriod = (title: string) =>
    periodName ? `${title}${ar ? "، " : ", "}${periodName}` : title;
  const charts = [
    {
      revenue: true,
      key: "revenue",
      previousKey: "previousRevenue",
      name: "Revenue trend",
      title: withPeriod(
        weekly
          ? ar
            ? "صافي المبيعات أسبوعيًا"
            : "Net sales by week"
          : ar
            ? "صافي المبيعات يوميًا"
            : "Net sales by day",
      ),
      description: ar
        ? "المنتجات بعد الخصومات · دون الشحن"
        : "Merchandise after discounts · shipping excluded",
    },
    {
      revenue: false,
      key: "orders",
      previousKey: "previousOrders",
      name: "Orders trend",
      title: withPeriod(
        weekly
          ? ar
            ? "الطلبات أسبوعيًا"
            : "Orders by week"
          : ar
            ? "الطلبات يوميًا"
            : "Orders by day",
      ),
      description: "Orders by creation date",
    },
  ] as const;
  return (
    <div className="analytics-chart-grid analytics-trend-grid">
      {charts.map(({ revenue, key, previousKey, name, title, description }) => {
        const hasData = snapshot.trend.some(
          (p) => p[key] !== 0 || (compare && (p[previousKey] ?? 0) !== 0),
        );
        const selectedPoint = buckets.find((p) => p.date === selected);
        const total = revenue ? snapshot.current.netSales : snapshot.current.orders;
        const prior = revenue ? snapshot.previous?.netSales : snapshot.previous?.orders;
        const summary = `${title}: ${revenue ? money(total) : integer(total)}${
          compare && prior != null
            ? ` · ${t("Previous period")}: ${revenue ? money(prior) : integer(prior)}`
            : ""
        }`;
        return (
          <AnalyticsPanel
            key={key}
            className="analytics-chart-panel"
            title={title}
            description={description}
            action={
              compare ? (
                <div className="analytics-chart-legend" aria-hidden="true">
                  <span>
                    <i className={revenue ? "current" : "current bar"} />
                    {t("Selected period")}
                  </span>
                  <span>
                    <i className="previous" />
                    {t("Previous period")}
                  </span>
                </div>
              ) : null
            }
          >
            {hasData ? (
              <>
                <div className="analytics-chart" dir="ltr" role="img" aria-label={summary}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={buckets}
                      accessibilityLayer
                      barCategoryGap="20%"
                      margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                      onClick={(state) => {
                        if (state?.activeLabel) setSelected(String(state.activeLabel));
                      }}
                    >
                      <CartesianGrid vertical={false} stroke="var(--analytics-grid)" />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(v) => date(String(v))}
                        tickLine={false}
                        axisLine={{ stroke: "var(--analytics-border)" }}
                        minTickGap={28}
                        tickMargin={8}
                        tick={{ fontSize: 12, fill: "var(--analytics-muted)" }}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        allowDecimals={revenue}
                        width={revenue ? 56 : 36}
                        tickMargin={6}
                        tickFormatter={(v) =>
                          revenue
                            ? moneyAxis(Number(v))
                            : Number(v).toLocaleString(locale, { notation: "compact" })
                        }
                        tick={{ fontSize: 12, fill: "var(--analytics-muted)" }}
                      />
                      <Tooltip
                        content={({ active, payload }) =>
                          active && payload?.[0]?.payload
                            ? detail(payload[0].payload as Bucket, revenue)
                            : null
                        }
                        cursor={
                          revenue
                            ? { stroke: "var(--analytics-muted)", strokeWidth: 1 }
                            : { fill: "var(--analytics-cursor)" }
                        }
                        wrapperStyle={{ maxWidth: "min(280px, 80vw)", zIndex: 10 }}
                        isAnimationActive={false}
                      />
                      {revenue ? (
                        <Area
                          type="monotone"
                          name={t("Net sales")}
                          dataKey={key}
                          stroke="var(--analytics-series)"
                          fill="var(--analytics-series)"
                          fillOpacity={0.07}
                          strokeWidth={2}
                          activeDot={{
                            r: 4,
                            stroke: "var(--card)",
                            strokeWidth: 2,
                            fill: "var(--analytics-series)",
                          }}
                          isAnimationActive={false}
                        />
                      ) : (
                        <Bar
                          name={t("Orders")}
                          dataKey={key}
                          fill="var(--analytics-series)"
                          radius={[3, 3, 0, 0]}
                          maxBarSize={22}
                          isAnimationActive={false}
                        />
                      )}
                      {compare && (
                        <Line
                          type={revenue ? "monotone" : "linear"}
                          name={t("Previous period")}
                          dataKey={previousKey}
                          stroke="var(--analytics-comparison)"
                          strokeWidth={1.5}
                          strokeDasharray="4 4"
                          dot={false}
                          activeDot={{
                            r: 3,
                            stroke: "var(--card)",
                            strokeWidth: 2,
                            fill: "var(--analytics-comparison)",
                          }}
                          isAnimationActive={false}
                        />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                <div className="analytics-chart-inspect">
                  <label>
                    <span>{t("Inspect date")}</span>
                    <select
                      aria-label={`${t("Inspect date")} · ${t(name)}`}
                      value={selected}
                      onChange={(e) => setSelected(e.target.value)}
                    >
                      <option value="">{t("Choose a date")}</option>
                      {buckets.map((p) => (
                        <option key={p.date} value={p.date}>
                          {label(p)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedPoint && <div aria-live="polite">{detail(selectedPoint, revenue)}</div>}
                </div>
              </>
            ) : (
              <div className="analytics-chart-empty">
                <AnalyticsEmpty
                  title={revenue ? "No sales in this period." : "No orders in this period."}
                  description="Try another date range to explore your store performance."
                />
              </div>
            )}
          </AnalyticsPanel>
        );
      })}
    </div>
  );
}
