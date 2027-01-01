import { useState } from "react";
import { Link } from "wouter";
import { Eye, Pencil, SlidersHorizontal } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import type { AnalyticsSnapshot, PerformanceProduct } from "@/dashboard/data/analytics";
import { inventoryHref } from "@/dashboard/lib/analytics";
import Dialog from "@/dashboard/components/page/Dialog";
import { AnalyticsEmpty, AnalyticsPanel, ProductThumbnail, Trend } from "./AnalyticsPrimitives";
import { MONEY_LOCALE, dashboardLocale } from "@/dashboard/lib/format";

export default function ProductPerformance({
  snapshot,
  compare,
}: {
  snapshot: AnalyticsSnapshot;
  compare: boolean;
}) {
  const { t, lang } = useLanguage();
  const [view, setView] = useState<PerformanceProduct | null>(null);
  const locale = dashboardLocale(lang);
  const money = (n: number) =>
    new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency: snapshot.currency,
      maximumFractionDigits: 2,
    }).format(n);
  const integer = (n: number) => n.toLocaleString(locale);
  const actions = (product: PerformanceProduct) => (
    <div className="analytics-row-actions">
      <button
        type="button"
        className="sc-btn is-icon is-ghost"
        title={t("View product")}
        aria-label={`${t("View product")} · ${product.title}`}
        onClick={() => setView(product)}
      >
        <Eye aria-hidden="true" />
      </button>
      <Link
        className="sc-btn is-icon is-ghost"
        title={t("Edit product")}
        aria-label={`${t("Edit product")} · ${product.title}`}
        href={`/dashboard/products/${product.productId}`}
      >
        <Pencil aria-hidden="true" />
      </Link>
      <Link
        className="sc-btn is-icon is-ghost"
        title={t("Adjust stock")}
        aria-label={`${t("Adjust stock")} · ${product.title}`}
        href={inventoryHref(product.sku || product.title)}
      >
        <SlidersHorizontal aria-hidden="true" />
      </Link>
    </div>
  );
  const stats = (product: PerformanceProduct, primary?: "units" | "revenue" | "stock") => (
    <dl className="analytics-product-stats">
      <div className={primary === "units" ? "primary" : undefined}>
        <dt>{t("Units sold")}</dt>
        <dd>{integer(product.units)}</dd>
      </div>
      <div>
        <dt>{t("Orders")}</dt>
        <dd>{integer(product.orders)}</dd>
      </div>
      <div className={primary === "revenue" ? "primary" : undefined}>
        <dt>{t("Revenue")}</dt>
        <dd>{money(product.revenue)}</dd>
      </div>
      <div className={primary === "stock" ? "primary" : undefined}>
        <dt>{t("Stock")}</dt>
        <dd>{product.stock === null ? t("Untracked") : integer(product.stock)}</dd>
      </div>
    </dl>
  );
  const sections = [
    {
      key: "topSelling",
      title: "Top selling products",
      subtitle: "Ranked by units sold",
      metric: "units",
    },
    {
      key: "lowestPerforming",
      title: "Lowest performing products",
      subtitle: "Active products · includes products with no sales",
      metric: "units",
    },
    {
      key: "highestRevenue",
      title: "Highest revenue products",
      subtitle: "Ranked by merchandise line revenue",
      metric: "revenue",
    },
    {
      key: "restock",
      title: "Products needing restock",
      subtitle: "Products with a tracked variant at 10 units or fewer",
      metric: "stock",
    },
  ] as const;
  return (
    <>
      <div className="analytics-section-heading">
        <div>
          <h2>{t("Product performance")}</h2>
          <p>
            {t("Sales follow the selected period. Stock is current. Trends compare units sold.")}{" "}
            {t("Up to 8 products per ranking")}
          </p>
        </div>
      </div>
      <div className="analytics-performance-grid">
        {sections.map((section) => {
          const list = snapshot.products[section.key];
          const values = list.map((product) =>
            section.metric === "revenue"
              ? product.revenue
              : section.metric === "stock"
                ? (product.stock ?? 0)
                : product.units,
          );
          // Restock bars show how close to empty each product is, against the 10-unit line.
          const scale = section.metric === "stock" ? 10 : Math.max(1, ...values);
          return (
            <AnalyticsPanel key={section.key} title={section.title} description={section.subtitle}>
              {list.length ? (
                <div className="analytics-performance-list">
                  {list.map((product, index) => (
                    <article className="analytics-performance-row" key={product.productId}>
                      <div className="analytics-performance-top">
                        <span className="analytics-rank">{integer(index + 1)}</span>
                        <ProductThumbnail src={product.image} />
                        <div className="analytics-product-name">
                          <button type="button" onClick={() => setView(product)}>
                            {product.title}
                          </button>
                          <small dir="auto">{product.sku || "—"}</small>
                        </div>
                        {compare && (
                          <Trend current={product.units} previous={product.previousUnits} />
                        )}
                      </div>
                      <div className="analytics-performance-meter" aria-hidden="true">
                        <span
                          className={section.metric === "stock" ? "stock" : ""}
                          style={{
                            inlineSize: `${Math.min(100, Math.max(values[index] > 0 ? 2 : 0, (values[index] / scale) * 100))}%`,
                          }}
                        />
                      </div>
                      <div className="analytics-performance-bottom">
                        {stats(product, section.metric)}
                        {actions(product)}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <AnalyticsEmpty
                  title={
                    section.key === "restock"
                      ? "No products need restocking."
                      : "No product performance data."
                  }
                  description="Try another date range to explore your store performance."
                />
              )}
            </AnalyticsPanel>
          );
        })}
      </div>
      <p className="analytics-caption">
        {t(
          "Product revenue uses recorded line totals before order-level discounts and shipping. Deleted products are excluded from rankings.",
        )}
      </p>
      {view && (
        <Dialog
          title={t("Product performance")}
          subtitle={<bdi>{view.title}</bdi>}
          onClose={() => setView(null)}
          footer={
            <>
              <Link className="sc-btn is-tall" href={`/dashboard/products/${view.productId}`}>
                {t("Edit product")}
              </Link>
              <Link
                className="sc-btn is-tall is-primary"
                href={inventoryHref(view.sku || view.title)}
              >
                {t("Adjust stock")}
              </Link>
            </>
          }
        >
          <div className="analytics-page analytics-product-preview">
            <div className="analytics-performance-top">
              <ProductThumbnail src={view.image} />
              <div className="analytics-product-name">
                <strong>
                  <bdi>{view.title}</bdi>
                </strong>
                <small>
                  {t("SKU")}: <bdi dir="ltr">{view.sku || "—"}</bdi>
                </small>
              </div>
              {compare && <Trend current={view.units} previous={view.previousUnits} />}
            </div>
            {stats(view)}
          </div>
        </Dialog>
      )}
    </>
  );
}
