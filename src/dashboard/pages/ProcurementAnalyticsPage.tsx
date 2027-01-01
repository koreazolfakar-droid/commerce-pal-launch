import { loadStockLevels, type StockLevel } from "@/dashboard/data/receivingTerms";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import { Plus, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  buildProcurementAnalytics,
  buildReorderSuggestions,
  loadReceivingWorkspace,
  type ReceivingWorkspace,
} from "@/dashboard/data/receiving";
import { MONEY_LOCALE, dashboardLocale } from "@/dashboard/lib/format";
import { localizeMessage } from "@/dashboard/lib/toast";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";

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
    () =>
      workspace && validTarget ? buildReorderSuggestions(workspace, parsedTarget, levels) : [],
    [levels, parsedTarget, validTarget, workspace],
  );

  const tr = (en: string, arabic: string) => (lang === "ar" ? arabic : en);
  const integer = (value: number) => value.toLocaleString(locale);

  const header = (
    <PageHeader
      eyebrow="Commerce / Procurement"
      title="Procurement Analytics"
      description="Spend in USD at each PO’s saved exchange rate, delivery risk, supplier activity and reorder suggestions."
    >
      <button
        type="button"
        className="sc-btn is-primary"
        onClick={() => navigate("/dashboard/purchase-orders/new")}
      >
        <Plus aria-hidden="true" />
        {t("Create Purchase Order")}
      </button>
    </PageHeader>
  );

  if (!workspace || !analytics) {
    return (
      <div className="sc-page sc-buying" aria-busy={loading}>
        {header}
        {loading ? (
          <div role="status" className="sc-box">
            <span className="sr-only">
              {tr("Loading procurement data…", "جارٍ تحميل بيانات المشتريات…")}
            </span>
            <div className="sc-pu-skeleton animate-pulse" aria-hidden="true">
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index}>
                  <span />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="sc-notice" data-tone="bad" role="alert">
            <span className="grow break-words">
              {localizeMessage(error || "Unable to load procurement analytics.", lang)}
            </span>
            <button type="button" className="sc-link" onClick={() => void load()}>
              {t("Retry")}
            </button>
          </div>
        )}
      </div>
    );
  }

  const spenders = analytics.supplierSpend.slice(0, 12);
  const topSpend = Math.max(1, ...spenders.map((supplier) => supplier.spend));
  const receivedTotal = analytics.receivedUnits + analytics.damagedUnits;
  const usableShare = receivedTotal ? (analytics.receivedUnits / receivedTotal) * 100 : 0;
  const figures = [
    {
      label: t("Purchase spend"),
      value: money(analytics.totalSpend),
      hint: tr("All POs except cancelled and rejected", "كل أوامر الشراء عدا الملغاة والمرفوضة"),
    },
    {
      label: t("Open POs"),
      value: integer(analytics.openPoCount),
      hint: tr(
        "Awaiting approval, ordered or partly received",
        "بانتظار الموافقة أو مطلوبة أو مستلمة جزئيًا",
      ),
      href: "/dashboard/purchase-orders",
    },
    {
      label: t("Overdue POs"),
      value: integer(analytics.overduePoCount),
      tone: analytics.overduePoCount ? "sc-bad" : undefined,
      hint: tr("Open and past the expected date", "مفتوحة وتجاوزت التاريخ المتوقع"),
      href: "/dashboard/purchase-orders?delivery=overdue",
    },
    {
      label: t("Damage rate"),
      // No approved receipts means no rate yet; "0.0%" would claim a perfect record.
      value: receivedTotal ? `${(analytics.damageRate * 100).toFixed(1)}%` : "—",
      tone: analytics.damageRate >= 0.05 ? "sc-warn" : undefined,
      hint: tr("Damaged share of approved receiving", "نسبة التالف من الاستلام المعتمد"),
      href: "/dashboard/receiving",
    },
  ];

  return (
    <div aria-busy={loading} className="sc-page sc-buying">
      {header}

      {error ? (
        <div role="alert" className="sc-notice">
          <span className="grow break-words">
            {tr(
              "Refresh failed. Showing the last successfully loaded data.",
              "تعذّر التحديث. البيانات المعروضة من آخر تحميل ناجح.",
            )}{" "}
            {localizeMessage(error, lang)}
          </span>
          <button type="button" className="sc-link" disabled={loading} onClick={() => void load()}>
            {t("Retry")}
          </button>
        </div>
      ) : null}

      <dl className="sc-figures" aria-label={tr("Purchasing summary", "ملخّص المشتريات")}>
        {figures.map((figure) => (
          <div key={figure.label} className="sc-figure">
            <dt>{figure.label}</dt>
            <dd className={figure.tone}>
              {figure.href ? (
                <Link href={figure.href} aria-label={`${figure.label}: ${figure.value}`}>
                  <bdi dir="ltr">{figure.value}</bdi>
                </Link>
              ) : (
                <bdi dir="ltr">{figure.value}</bdi>
              )}
            </dd>
            <dd className="sc-sub-line">{figure.hint}</dd>
          </div>
        ))}
      </dl>

      <section className="sc-box sc-od-card" aria-labelledby="sc-reorder">
        <div className="sc-od-card-head">
          <h2 id="sc-reorder">{t("Suggested reorder")}</h2>
          <label className="sc-od-field sc-buying-target">
            <span>{t("Target stock")}</span>
            <input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              value={targetStock}
              onChange={(event) => setTargetStock(event.target.value)}
              aria-invalid={!validTarget}
              aria-describedby={!validTarget ? "procurement-target-error" : undefined}
            />
          </label>
        </div>
        <p className="sc-buying-note">
          {t("Uses current stock plus quantities already on open purchase orders.")}{" "}
          {tr(
            "An item's own minimum and maximum come before the general target.",
            "حدود الصنف الأدنى والأعلى تتقدّم على الهدف العام.",
          )}
        </p>
        {!validTarget ? (
          <p id="procurement-target-error" role="alert" className="sc-buying-note sc-bad">
            {tr(
              "Enter a whole target stock quantity greater than zero.",
              "أدخل عدداً صحيحاً أكبر من صفر للمخزون المستهدف.",
            )}
          </p>
        ) : !suggestions.length ? (
          <p role="status" className="sc-pu-none">
            {t("No products are below the selected projected stock target.")}{" "}
            {tr(
              "Raise the target stock to see more suggestions.",
              "ارفع المخزون المستهدف لعرض اقتراحات أكثر.",
            )}
          </p>
        ) : (
          <table className="sc-table sc-buying-table" role="table">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader">{t("Product / Variant")}</th>
                <th role="columnheader">{t("Stock")}</th>
                <th role="columnheader">{t("On order")}</th>
                <th role="columnheader">{t("Projected")}</th>
                <th role="columnheader">{t("Suggested supplier")}</th>
                <th role="columnheader">{t("Suggested qty")}</th>
                <th role="columnheader">
                  <span className="sr-only">{t("Actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {suggestions.map((item) => (
                <tr key={item.key} role="row">
                  <td role="cell" className="is-name">
                    <bdi className="sc-strong sc-one-line">{item.title}</bdi>
                    {item.sku ? (
                      <span className="sc-sub-line">
                        <bdi dir="ltr">{item.sku}</bdi>
                      </span>
                    ) : null}
                  </td>
                  <td
                    role="cell"
                    data-label={t("Stock")}
                    className={item.currentStock <= 0 ? "sc-bad" : undefined}
                  >
                    {item.currentStock}
                  </td>
                  <td role="cell" data-label={t("On order")}>
                    {item.onOrder}
                  </td>
                  <td role="cell" data-label={t("Projected")} className="sc-ink2">
                    {item.currentStock + item.onOrder}
                  </td>
                  <td role="cell" className="is-supplier">
                    {item.recommendedSupplierName ? (
                      <bdi>{item.recommendedSupplierName}</bdi>
                    ) : (
                      <span className="sc-muted">{t("No supplier history")}</span>
                    )}
                  </td>
                  <td role="cell" className="is-qty">
                    <span className="sc-strong">{item.suggestedQuantity}</span>
                    {item.min !== null || item.max !== null ? (
                      <span className="sc-sub-line">
                        {tr("Min", "أدنى")} {item.min ?? "—"} · {tr("Max", "أعلى")}{" "}
                        {item.max ?? "—"}
                      </span>
                    ) : null}
                  </td>
                  <td role="cell" className="is-order">
                    {item.variantId ? (
                      <Link
                        className="sc-btn is-small"
                        href={orderPath(
                          item.variantId,
                          item.recommendedSupplierId,
                          item.suggestedQuantity,
                        )}
                        aria-label={`${tr("Order", "اطلب")} ${item.title}`}
                      >
                        {tr("Order", "اطلب")}
                      </Link>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="sc-split has-side">
        <section className="sc-box sc-od-card" aria-labelledby="sc-spend">
          <div className="sc-od-card-head">
            <h2 id="sc-spend">{t("Supplier spend")}</h2>
            <span className="sc-muted">
              {tr("USD, saved exchange rates", "بالدولار، بسعر الصرف المحفوظ")}
            </span>
          </div>
          {spenders.length ? (
            <ol className="sc-buying-spend">
              {spenders.map((supplier) => (
                <li key={supplier.supplierId}>
                  <bdi className="sc-strong sc-one-line">{supplier.supplierName}</bdi>
                  <bdi dir="ltr" className="sc-strong">
                    {money(supplier.spend)}
                  </bdi>
                  <span className="sc-buying-bar" aria-hidden="true">
                    <span
                      style={{ inlineSize: `${Math.max(1, (supplier.spend / topSpend) * 100)}%` }}
                    />
                  </span>
                  <span className="sc-sub-line">
                    {supplier.poCount} {t("POs ·")} {supplier.completedPoCount} {t("completed ·")}{" "}
                    {supplier.damagedUnits} {t("damaged units")}
                  </span>
                  <span className="sc-sub-line">
                    {t("On-time")}{" "}
                    <b
                      dir="ltr"
                      className={
                        supplier.completedPoCount > 0 && supplier.onTimeRate < 0.8
                          ? "sc-warn"
                          : undefined
                      }
                    >
                      {supplier.completedPoCount > 0
                        ? `${(supplier.onTimeRate * 100).toFixed(0)}%`
                        : "—"}
                    </b>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="sc-pu-none">
              {t("No purchasing data yet.")}{" "}
              {tr(
                "Create a purchase order to start tracking supplier spend.",
                "أنشئ أمر شراء لبدء تتبّع إنفاق الموردين.",
              )}
            </p>
          )}
        </section>

        <section className="sc-box sc-od-card" aria-labelledby="sc-quality">
          <div className="sc-od-card-head">
            <h2 id="sc-quality">{t("Receiving quality")}</h2>
          </div>
          <div className="sc-buying-quality">
            <dl>
              <div>
                <dt>{t("Usable received")}</dt>
                <dd>{integer(analytics.receivedUnits)}</dd>
              </div>
              <div>
                <dt>{t("Damaged")}</dt>
                <dd className={analytics.damagedUnits ? "sc-bad" : undefined}>
                  {integer(analytics.damagedUnits)}
                </dd>
              </div>
            </dl>
            <div
              className="sc-buying-bar"
              role="img"
              aria-label={`${t("Usable received")}: ${integer(analytics.receivedUnits)} · ${t("Damaged")}: ${integer(analytics.damagedUnits)}`}
            >
              {receivedTotal ? (
                <>
                  <span className="is-usable" style={{ inlineSize: `${usableShare}%` }} />
                  <span className="is-damaged" style={{ inlineSize: `${100 - usableShare}%` }} />
                </>
              ) : null}
            </div>
            <p className="sc-sub-line">
              {receivedTotal
                ? tr(
                    `${integer(receivedTotal)} units counted on approved receipts.`,
                    `${integer(receivedTotal)} وحدة في الاستلامات المعتمدة.`,
                  )
                : tr("No approved receipts yet.", "لا توجد استلامات معتمدة بعد.")}
            </p>
          </div>
        </section>
      </div>

      <div className="sc-foot">
        <span role="status">
          {loading
            ? tr("Updating data…", "جارٍ تحديث البيانات…")
            : updatedAt
              ? `${t("Updated")} ${updatedAt.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}`
              : ""}
        </span>
        <button
          type="button"
          className="sc-btn is-ghost"
          disabled={loading}
          onClick={() => void load()}
        >
          <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
          {t(loading ? "Refreshing…" : "Refresh")}
        </button>
      </div>
    </div>
  );
}

/** Opens a new order with the item as its first line, as many as suggested, and its last supplier. */
function orderPath(variantId: string, supplierId: string | null, quantity: number) {
  const params = new URLSearchParams({ variant: variantId });
  if (supplierId) params.set("supplier", supplierId);
  params.set("quantity", String(quantity));
  return `/dashboard/purchase-orders/new?${params}`;
}
