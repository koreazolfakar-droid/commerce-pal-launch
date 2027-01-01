import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import { loadInventoryAlerts, type AlertSort, type AlertStatus } from "@/dashboard/data/analytics";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import Pill from "@/dashboard/components/page/Pill";
import { useAnalyticsResource } from "@/dashboard/hooks/useAnalyticsResource";
import { inventoryHref } from "@/dashboard/lib/analytics";
import { dashboardLocale } from "@/dashboard/lib/format";
import {
  AnalyticsEmpty,
  AnalyticsError,
  AnalyticsPanel,
  AnalyticsSkeleton,
  ProductThumbnail,
} from "./AnalyticsPrimitives";

export default function InventoryAlertCenter({ revision }: { revision: number }) {
  const { t, lang } = useLanguage();
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState<AlertStatus>("all");
  const [sort, setSort] = useState<AlertSort>("severity");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(search.trim());
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  const load = useCallback(
    (signal: AbortSignal) => loadInventoryAlerts({ search: debounced, status, sort, page }, signal),
    [debounced, status, sort, page],
  );
  const key = JSON.stringify([debounced, status, sort, page, revision, retry]);
  const resource = useAnalyticsResource(key, load);
  const { data, loading, error } = resource;
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 8));
  useEffect(() => {
    if (data && page > pages) setPage(pages);
  }, [data, page, pages]);
  const label = { out: "Out of stock", critical: "Critical stock", low: "Low stock" };
  const count = (n: number) => n.toLocaleString(dashboardLocale(lang));
  const pending = search.trim() !== debounced;
  return (
    <AnalyticsPanel
      title="Inventory alert center"
      description="Current tracked variants · low ≤10, critical ≤3, out ≤0"
      action={
        <Link className="sc-link" href="/dashboard/inventory">
          {t("Manage inventory")}
        </Link>
      }
    >
      <div className="analytics-alert-filters sc-tools">
        <label className="sc-search">
          <span className="sr-only">{t("Search stock alerts")}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Search product, SKU or variant")}
            maxLength={120}
          />
        </label>
        <FilterSelect<AlertStatus>
          label={t("Stock status")}
          value={status}
          options={[
            { value: "all", label: t("All alerts") },
            { value: "out", label: t("Out of stock") },
            { value: "critical", label: t("Critical stock") },
            { value: "low", label: t("Low stock") },
          ]}
          onChange={(next) => {
            setStatus(next);
            setPage(1);
          }}
        />
        <FilterSelect<AlertSort>
          label={t("Sort stock alerts")}
          value={sort}
          options={[
            { value: "severity", label: t("Priority first") },
            { value: "stock-asc", label: t("Stock: low to high") },
            { value: "stock-desc", label: t("Stock: high to low") },
            { value: "name", label: t("Product name") },
          ]}
          onChange={(next) => {
            setSort(next);
            setPage(1);
          }}
        />
      </div>
      {loading || pending ? (
        <AnalyticsSkeleton />
      ) : error ? (
        <AnalyticsError message={error} onRetry={() => setRetry((n) => n + 1)} />
      ) : data?.items.length ? (
        <>
          <div className="analytics-alert-list">
            {data.items.map((item) => (
              <article key={item.variantId} className="analytics-alert-row">
                <ProductThumbnail src={item.image} />
                <div className="analytics-alert-product">
                  <Link href={`/dashboard/products/${item.productId}`}>{item.title}</Link>
                  <p>{item.variant || t("Default variant")}</p>
                  <small dir="auto">
                    {t("SKU")}: {item.sku || "—"}
                  </small>
                </div>
                <div className="analytics-alert-stock">
                  <strong>
                    {count(item.stock)} <small>{t("on hand")}</small>
                  </strong>
                  <small>
                    {t("Threshold")}: {count(item.threshold)}
                  </small>
                </div>
                <Pill tone={item.status === "low" ? "warn" : "bad"}>{t(label[item.status])}</Pill>
                <div className="analytics-row-actions">
                  <Link
                    className="sc-btn"
                    href={inventoryHref(item.sku || item.title)}
                    aria-label={`${t("Adjust stock")} · ${item.title} · ${item.variant || ""}`}
                  >
                    <SlidersHorizontal aria-hidden="true" />
                    {t("Adjust stock")}
                  </Link>
                  <Link
                    className="sc-link"
                    href={`/dashboard/products/${item.productId}`}
                    aria-label={`${t("View product")} · ${item.title}`}
                  >
                    {t("View product")}
                  </Link>
                </div>
              </article>
            ))}
          </div>
          <div className="analytics-pagination">
            <span role="status">
              {count(data.total)} {t("stock alerts")} · {count(page)} / {count(pages)}
            </span>
            <div>
              <button
                type="button"
                className="sc-btn is-icon"
                aria-label={t("Previous page")}
                disabled={page === 1}
                onClick={() => setPage((n) => n - 1)}
              >
                <ChevronLeft className="dashboard-directional" aria-hidden="true" />
              </button>
              <button
                type="button"
                className="sc-btn is-icon"
                aria-label={t("Next page")}
                disabled={page >= pages}
                onClick={() => setPage((n) => n + 1)}
              >
                <ChevronRight className="dashboard-directional" aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      ) : (
        <AnalyticsEmpty
          title={
            search || status !== "all"
              ? "No matching stock alerts."
              : "Your inventory is in good shape."
          }
          description={
            search || status !== "all"
              ? "Try another search or stock status."
              : "No tracked variants need attention right now."
          }
        />
      )}
    </AnalyticsPanel>
  );
}
