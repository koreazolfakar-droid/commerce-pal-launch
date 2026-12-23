import { loadStockLevels, type StockLevel } from "@/dashboard/data/receivingTerms";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import DashboardResponsiveTable from "@/dashboard/components/DashboardResponsiveTable";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import {
  buildProcurementAnalytics,
  buildReorderSuggestions,
  loadReceivingWorkspace,
  type ReceivingWorkspace,
} from "@/dashboard/data/receiving";
import { MONEY_LOCALE, dashboardLocale } from "@/dashboard/lib/format";
import {
  AnalyticsEmpty,
  AnalyticsPanel,
  AnalyticsSkeleton,
  SmartKpi,
} from "@/dashboard/components/analytics/AnalyticsPrimitives";
import "@/dashboard/components/analytics/analytics.css";

export default function ProcurementAnalyticsPage() {
  const { t, lang } = useLanguage();
  const locale = dashboardLocale(lang);
  const money = (value: number) =>
    new Intl.NumberFormat(MONEY_LOCALE, { style: "currency", currency: "USD" }).format(value);
  const [, navigate] = useLocation();
  const [workspace, setWorkspace] = useState<ReceivingWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [targetStock, setTargetStock] = useState("10");
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const requestId = useRef(0);
  const parsedTarget = /^\d+$/.test(targetStock.trim()) ? Number(targetStock) : NaN;
  const validTarget = Number.isSafeInteger(parsedTarget) && parsedTarget > 0;

  const load = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const next = await loadReceivingWorkspace({
        includeAudit: false,
        includeSerials: false,
      });
      if (request !== requestId.current) return;
      setWorkspace(next);
      setUpdatedAt(new Date());
    } catch (cause) {
      if (request !== requestId.current) return;
      setError(cause instanceof Error ? cause.message : "Unable to load procurement analytics.");
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      requestId.current += 1;
    };
  }, [load]);

  const [levels, setLevels] = useState<ReadonlyMap<string, StockLevel>>(new Map());
  useEffect(() => {
    let active = true;
    // Without levels every item falls back to the general target.
    loadStockLevels()
      .then((next) => active && setLevels(next))
      .catch((cause) => console.warn("[procurement-analytics] stock levels failed", cause));
    return () => {
      active = false;
    };
  }, []);

  const analytics = useMemo(
    () => (workspace ? buildProcurementAnalytics(workspace) : null),
    [workspace],
  );
  const suggestions = useMemo(
    () => (workspace && validTarget ? buildReorderSuggestions(workspace, parsedTarget, levels) : []),
    [levels, parsedTarget, validTarget, workspace],
  );

  const tr = (en: string, arabic: string) => (lang === "ar" ? arabic : en);
  const integer = (value: number) => value.toLocaleString(locale);

  if (loading && !workspace) {
    return (
      <div role="status" aria-busy="true" className="analytics-page analytics-procurement">
        <span className="sr-only">
          {lang === "ar" ? "جارٍ تحميل بيانات المشتريات…" : "Loading procurement data…"}
        </span>
        <div className="analytics-panel analytics-loading">
          <AnalyticsSkeleton cards={4} />
        </div>
        <div className="analytics-chart-grid">
          <div className="analytics-panel">
            <AnalyticsSkeleton />
          </div>
          <div className="analytics-panel">
            <AnalyticsSkeleton />
          </div>
        </div>
      </div>
    );
  }

  if (!workspace || !analytics) {
    return (
      <div className="analytics-page analytics-procurement">
        <div role="alert" className="analytics-error">
          <h1 className="text-sm font-semibold">{t("Procurement Analytics")}</h1>
          <p className="break-words">{t(error || "Unable to load procurement analytics.")}</p>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="dashboard-button"
          >
            <RefreshCw aria-hidden="true" className="size-4" />
            {t("Retry")}
          </button>
        </div>
      </div>
    );
  }

  const topSpend = Math.max(1, ...analytics.supplierSpend.slice(0, 12).map((s) => s.spend));
  const receivedTotal = analytics.receivedUnits + analytics.damagedUnits;
  const usableShare = receivedTotal ? (analytics.receivedUnits / receivedTotal) * 100 : 0;

  return (
    <div aria-busy={loading} className="analytics-page analytics-procurement sc-list-page">
      <PageHeader
        eyebrow="Commerce / Procurement"
        title="Procurement Analytics"
        description="Spend in USD at each PO’s saved exchange rate, delivery risk, supplier activity and reorder suggestions."
      >
        <button type="button" onClick={() => void load()} disabled={loading} className="dashboard-button">
          <RefreshCw aria-hidden="true" className={`size-4 ${loading ? "animate-spin" : ""}`} />
          {t("Refresh")}
        </button>
        <button
          type="button"
          onClick={() => navigate("/dashboard/purchase-orders/new")}
          className="dashboard-button dashboard-button-primary"
        >
          {t("Create Purchase Order")}
        </button>
      </PageHeader>

      {error && (
        <div role="alert" className="analytics-error">
          <strong>{lang === "ar" ? "تعذّر التحديث. البيانات المعروضة من آخر تحميل ناجح." : "Refresh failed. Showing the last successfully loaded data."}</strong>
          <p className="break-words">{t(error)}</p>
        </div>
      )}

      <p role="status" className="analytics-caption">
        {loading
          ? (lang === "ar" ? "جارٍ تحديث البيانات…" : "Updating data…")
          : updatedAt
            ? `${t("Updated")} ${updatedAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`
            : ""}
      </p>
      <section className="analytics-panel analytics-overview" aria-label={tr("Purchasing summary", "ملخّص المشتريات")}>
        <div className="analytics-kpi-grid analytics-kpi-strip analytics-procurement-strip">
          <SmartKpi
            title="Purchase spend"
            value={money(analytics.totalSpend)}
            current={analytics.totalSpend}
            helper={tr("All POs except cancelled and rejected", "كل أوامر الشراء عدا الملغاة والمرفوضة")}
          />
          <SmartKpi
            title="Open POs"
            value={integer(analytics.openPoCount)}
            current={analytics.openPoCount}
            helper={tr("Awaiting approval, ordered or partly received", "بانتظار الموافقة أو مطلوبة أو مستلمة جزئيًا")}
            href="/dashboard/purchase-orders"
          />
          <SmartKpi
            title="Overdue POs"
            value={integer(analytics.overduePoCount)}
            current={analytics.overduePoCount}
            status={analytics.overduePoCount ? "critical" : "normal"}
            helper={tr("Open and past the expected date", "مفتوحة وتجاوزت التاريخ المتوقع")}
            href="/dashboard/purchase-orders"
          />
          <SmartKpi
            title="Damage rate"
            // No approved receipts means no rate yet; "0.0%" would claim a perfect record.
            value={receivedTotal ? `${(analytics.damageRate * 100).toFixed(1)}%` : "—"}
            current={analytics.damageRate}
            status={analytics.damageRate >= 0.05 ? "warning" : "normal"}
            helper={tr("Damaged share of approved receiving", "نسبة التالف من الاستلام المعتمد")}
            href="/dashboard/receiving"
          />
        </div>
      </section>

      <div className="analytics-chart-grid analytics-procurement-grid">
        <AnalyticsPanel title="Supplier spend" description="PO value in USD using the saved exchange rates.">
          {analytics.supplierSpend.length ? (
            <ol className="analytics-supplier-list">
              {analytics.supplierSpend.slice(0, 12).map((supplier) => (
                <li key={supplier.supplierId}>
                  <div className="analytics-supplier-head">
                    <strong>
                      <bdi>{supplier.supplierName}</bdi>
                    </strong>
                    <b dir="ltr">{money(supplier.spend)}</b>
                  </div>
                  <div className="analytics-supplier-bar" aria-hidden="true">
                    <span style={{ inlineSize: `${Math.max(1, (supplier.spend / topSpend) * 100)}%` }} />
                  </div>
                  <div className="analytics-supplier-meta">
                    <span>
                      {supplier.poCount} {t("POs ·")} {supplier.completedPoCount} {t("completed ·")}{" "}
                      {supplier.damagedUnits} {t("damaged units")}
                    </span>
                    <span
                      className={
                        supplier.completedPoCount > 0 && supplier.onTimeRate < 0.8
                          ? "analytics-supplier-ontime late"
                          : "analytics-supplier-ontime"
                      }
                    >
                      {t("On-time")}{" "}
                      <b dir="ltr">
                        {supplier.completedPoCount > 0
                          ? `${(supplier.onTimeRate * 100).toFixed(0)}%`
                          : "—"}
                      </b>
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            <AnalyticsEmpty
              title="No purchasing data yet."
              description={tr(
                "Create a purchase order to start tracking supplier spend.",
                "أنشئ أمر شراء لبدء تتبّع إنفاق الموردين.",
              )}
            />
          )}
        </AnalyticsPanel>

        <AnalyticsPanel title="Receiving quality" description="Approved receiving units and damaged units.">
          <div className="analytics-quality">
            <dl>
              <div>
                <dt>
                  <i className="usable" aria-hidden="true" />
                  {t("Usable received")}
                </dt>
                <dd>{integer(analytics.receivedUnits)}</dd>
              </div>
              <div>
                <dt>
                  <i className="damaged" aria-hidden="true" />
                  {t("Damaged")}
                </dt>
                <dd>{integer(analytics.damagedUnits)}</dd>
              </div>
            </dl>
            <div
              className="analytics-quality-bar"
              role="img"
              aria-label={`${t("Usable received")}: ${integer(analytics.receivedUnits)} · ${t("Damaged")}: ${integer(analytics.damagedUnits)}`}
            >
              {receivedTotal ? (
                <>
                  <span className="usable" style={{ inlineSize: `${usableShare}%` }} />
                  <span className="damaged" style={{ inlineSize: `${100 - usableShare}%` }} />
                </>
              ) : null}
            </div>
            <p className="analytics-caption">
              {receivedTotal
                ? tr(
                    `${integer(receivedTotal)} units counted on approved receipts.`,
                    `${integer(receivedTotal)} وحدة في الاستلامات المعتمدة.`,
                  )
                : tr("No approved receipts yet.", "لا توجد استلامات معتمدة بعد.")}
            </p>
          </div>
        </AnalyticsPanel>
      </div>

      <section className="analytics-panel analytics-reorder">
        <div className="analytics-panel-header">
          <div className="min-w-0">
            <h2>{t("Suggested reorder")}</h2>
            <p>
              {t("Uses current stock plus quantities already on open purchase orders.")}{" "}
              {tr(
                "An item's own minimum and maximum come before the general target.",
                "حدود الصنف الأدنى والأعلى تتقدّم على الهدف العام.",
              )}
            </p>
          </div>
          <label className="analytics-target">
            {t("Target stock")}
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={targetStock}
              onChange={(e) => setTargetStock(e.target.value)}
              aria-invalid={!validTarget}
              aria-describedby={!validTarget ? "procurement-target-error" : undefined}
            />
          </label>
        </div>
        {!validTarget && (
          <p id="procurement-target-error" role="alert" className="analytics-field-error">
            {lang === "ar" ? "أدخل عدداً صحيحاً أكبر من صفر للمخزون المستهدف." : "Enter a whole target stock quantity greater than zero."}
          </p>
        )}
        <DashboardResponsiveTable>
          <table className="analytics-table">
            <thead>
              <tr className="sc-list-thead-row">
                <th scope="col">{t("Product / Variant")}</th>
                <th scope="col">{t("SKU")}</th>
                <th scope="col" className="num">{t("Stock")}</th>
                <th scope="col" className="num">{t("On order")}</th>
                <th scope="col" className="num">{t("Projected")}</th>
                <th scope="col">{t("Suggested supplier")}</th>
                <th scope="col" className="num">{t("Suggested qty")}</th>
              </tr>
            </thead>
            <tbody>
              {suggestions.map((item) => (
                <tr key={item.key}>
                  <td className="name">
                    <bdi>{item.title}</bdi>
                  </td>
                  <td className="sku">
                    <bdi dir="ltr">{item.sku || "—"}</bdi>
                  </td>
                  <td className={item.currentStock <= 0 ? "num out" : "num"}>{item.currentStock}</td>
                  <td className="num">{item.onOrder}</td>
                  <td className="num muted">{item.currentStock + item.onOrder}</td>
                  <td className={item.recommendedSupplierName ? "" : "muted"}>
                    {item.recommendedSupplierName ?? t("No supplier history")}
                  </td>
                  <td className="num strong">
                    {item.suggestedQuantity}
                    {item.min !== null || item.max !== null ? (
                      <span className="block text-[11px] font-medium text-muted-foreground">
                        {tr("Min", "أدنى")} {item.min ?? "—"} · {tr("Max", "أعلى")} {item.max ?? "—"}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </DashboardResponsiveTable>
        {validTarget && !suggestions.length ? (
          <AnalyticsEmpty
            title="No products are below the selected projected stock target."
            description={tr(
              "Raise the target stock to see more suggestions.",
              "ارفع المخزون المستهدف لعرض اقتراحات أكثر.",
            )}
          />
        ) : null}
      </section>
    </div>
  );
}
