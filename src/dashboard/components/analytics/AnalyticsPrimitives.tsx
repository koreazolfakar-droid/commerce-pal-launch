import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Inbox,
  Minus,
  Package,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { Link } from "wouter";
import { useLanguage } from "@/dashboard/i18n";
import { percentageChange } from "@/dashboard/lib/analytics";
import { dashboardLocale } from "@/dashboard/lib/format";
import type { ReactNode } from "react";

export function Trend({
  current,
  previous,
  baseline = "Current total",
  /** Costs and stock-outs are better when they fall: flip the colour, not the arrow. */
  lowerIsBetter = false,
  showComparison = false,
}: {
  current: number;
  previous: number | null | undefined;
  baseline?: string;
  lowerIsBetter?: boolean;
  showComparison?: boolean;
}) {
  const { t, lang } = useLanguage();
  const change = percentageChange(current, previous);
  if (previous == null) return <span className="analytics-trend neutral">{t(baseline)}</span>;
  if (change === null)
    return <span className="analytics-trend neutral">{t("No previous baseline")}</span>;
  const Icon = change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus;
  const good = lowerIsBetter ? change < 0 : change > 0;
  const tone = change === 0 ? "neutral" : good ? "positive" : "negative";
  return (
    <span title={t("Change vs previous period")} className="analytics-trend-group">
      <span className={`analytics-trend ${tone}`}>
        <Icon aria-hidden="true" className="size-3.5" />
        {Math.abs(change).toLocaleString(dashboardLocale(lang), {
          maximumFractionDigits: 1,
        })}
        %{" "}
        <span className="sr-only">
          {t(change > 0 ? "Increase" : change < 0 ? "Decrease" : "No change")}
        </span>
      </span>
      {showComparison && (
        <span className="analytics-trend-note">
          {lang === "ar" ? "مقارنة بالفترة السابقة" : "vs previous period"}
        </span>
      )}
    </span>
  );
}
export function SmartKpi({
  title,
  value,
  helper,
  href,
  current,
  previous,
  status = "normal",
  periodMetric = false,
}: {
  title: string;
  value: string;
  helper: string;
  /** Kept for callers that still pass one; metric cells no longer draw icons. */
  icon?: LucideIcon;
  href?: string;
  current: number;
  previous?: number | null;
  status?: "normal" | "warning" | "critical";
  periodMetric?: boolean;
}) {
  const { t, lang } = useLanguage();
  const statusLabel =
    status === "critical"
      ? lang === "ar"
        ? "يحتاج إجراء"
        : "Needs action"
      : status === "warning"
        ? lang === "ar"
          ? "راقب"
          : "Watch"
        : "";
  const body = (
    <>
      <div className="analytics-kpi-heading">
        <span>{t(title)}</span>
        {href && (
          <ChevronRight className="analytics-kpi-go size-4 rtl:rotate-180" aria-hidden="true" />
        )}
      </div>
      <div className="analytics-kpi-value">
        <bdi dir="ltr">{value}</bdi>
      </div>
      {(periodMetric || previous != null || statusLabel) && (
        <div className="analytics-kpi-footer">
          {statusLabel ? (
            <span className={`analytics-kpi-status ${status}`}>
              <TriangleAlert className="size-3.5" aria-hidden="true" />
              {statusLabel}
            </span>
          ) : (
            <Trend
              current={current}
              previous={previous}
              baseline={periodMetric ? "Comparison off" : "Current total"}
              showComparison
            />
          )}
        </div>
      )}
      <p>{helper}</p>
    </>
  );
  return href ? (
    <Link href={href} className={`analytics-kpi ${status}`} aria-label={`${t(title)}: ${value}`}>
      {body}
    </Link>
  ) : (
    <div className={`analytics-kpi ${status}`}>{body}</div>
  );
}
export function AnalyticsPanel({
  title,
  description,
  children,
  action,
  className = "",
}: {
  title: string;
  description?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const { t } = useLanguage();
  return (
    <section className={`analytics-panel ${className}`.trim()}>
      <div className="analytics-panel-header">
        <div className="min-w-0">
          <h2>{t(title)}</h2>
          {description && <p>{t(description)}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
export function AnalyticsEmpty({ title, description }: { title: string; description: string }) {
  const { t } = useLanguage();
  return (
    <div className="analytics-empty">
      <Inbox className="size-5" aria-hidden="true" />
      <h3>{t(title)}</h3>
      <p>{t(description)}</p>
    </div>
  );
}
export function AnalyticsError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="analytics-error" role="alert">
      <strong>{t("Unable to load analytics.")}</strong>
      <p>{t(message)}</p>
      <button type="button" className="analytics-button" onClick={onRetry}>
        <RefreshCw className="size-4" />
        {t("Retry")}
      </button>
    </div>
  );
}
export function AnalyticsSkeleton({ cards = 0 }: { cards?: number }) {
  const { t } = useLanguage();
  return (
    <div
      role="status"
      aria-label={t("Loading analytics…")}
      aria-busy="true"
      className={cards ? "analytics-kpi-grid" : "analytics-skeleton-list"}
    >
      {Array.from({ length: cards || 4 }, (_, i) => (
        <div key={i} className="analytics-skeleton" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
      ))}
    </div>
  );
}
export function ProductThumbnail({ src }: { src: string }) {
  return (
    <span className="analytics-thumbnail">
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      ) : null}
      <Package className="size-5" aria-hidden="true" />
    </span>
  );
}
