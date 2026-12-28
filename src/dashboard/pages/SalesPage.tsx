import { customerNameLabel } from "@/dashboard/lib/orderLabels";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "@/dashboard/lib/toast";
import { Link, useLocation } from "wouter";
import { listDashboardSales, type DashboardSalesResult } from "@/dashboard/data/sales";
import { MONEY_LOCALE, dashboardLocale } from "@/dashboard/lib/format";
import "@/dashboard/styles/sales-invoices.css";

function money(value: number, currency: string, locale: string) {
  try {
    return new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency: currency || "USD",
    }).format(value);
  } catch {
    return `${currency || "USD"} ${value.toFixed(2)}`;
  }
}

function when(value: string, locale: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

const METHOD_NAMES: Record<string, [string, string]> = {
  cash_on_delivery: ["Cash on delivery", "الدفع عند الاستلام"],
  cash: ["Cash", "نقدًا"],
  card: ["Card", "بطاقة"],
  whish: ["Whish", "Whish"],
  transfer: ["Transfer", "تحويل"],
  pos: ["Register", "الصندوق"],
};
const PAYMENT_STATUS_NAMES: Record<string, [string, string]> = {
  paid: ["Paid", "مدفوع"],
  pending: ["Pending", "قيد الانتظار"],
  partially_paid: ["Partly paid", "مدفوع جزئيًا"],
  refunded: ["Refunded", "مسترد"],
  partially_refunded: ["Partly refunded", "مسترد جزئيًا"],
  failed: ["Failed", "فشل"],
};

/** Readable label for a stored code ("cash_on_delivery" → "Cash on delivery"). */
function codeLabel(
  value: string,
  names: Record<string, [string, string]>,
  lang: "en" | "ar",
) {
  const known = names[value];
  if (known) return lang === "ar" ? known[1] : known[0];
  const words = value.replaceAll("_", " ").trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : "—";
}

export default function SalesPage() {
  const { t, lang } = useLanguage();
  const locale = dashboardLocale(lang);
  const [, navigate] = useLocation();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<DashboardSalesResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestVersion = useRef(0);

  const load = useCallback(
    async (manual = false) => {
      const request = ++requestVersion.current;
      setLoading(true);
      // A new search/page must never show rows from the previous query.
      if (!manual) setResult(null);
      setError("");
      try {
        const next = await listDashboardSales({ search, page, pageSize: 10 });
        if (request !== requestVersion.current) return;
        setResult(next);
        const lastPage = Math.max(1, Math.ceil(next.total / next.pageSize));
        if (page > lastPage) setPage(lastPage);
        if (manual) toast.success(lang === "ar" ? "تم تحديث المبيعات." : "Sales refreshed.");
      } catch (cause) {
        if (request !== requestVersion.current) return;
        const message =
          cause instanceof Error
            ? cause.message
            : lang === "ar" ? "تعذر تحميل المبيعات." : "Unable to load sales.";
        setError(message);
        if (manual) toast.error(message);
      } finally {
        if (request === requestVersion.current) setLoading(false);
      }
    },
    [page, search, lang],
  );

  useEffect(() => {
    void load(false);
    return () => {
      // Discard responses after filters change or this page unmounts.
      requestVersion.current += 1;
    };
  }, [load]);

  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / (result?.pageSize ?? 10)));

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextSearch = query.trim().replace(/^#\s*(\d+)$/, "$1");
    setQuery(nextSearch);
    if (page === 1 && search === nextSearch) {
      void load(false);
      return;
    }
    setPage(1);
    setSearch(nextSearch);
  };

  const ar = lang === "ar";
  const shownFrom = result && result.total ? (page - 1) * result.pageSize + 1 : 0;
  const shownTo = result ? Math.min(result.total, (page - 1) * result.pageSize + result.sales.length) : 0;
  const clearSearch = () => {
    setQuery("");
    setPage(1);
    setSearch("");
    if (!search && page === 1) void load(false);
  };

  return (
    <div aria-busy={loading} className="sc-list-page">
      <PageHeader
        eyebrow="Commerce / Completed orders"
        title="Sales"
        description="Read-only sales ledger created when an order reaches DONE."
      >
        <button
          onClick={() => void load(true)}
          disabled={loading}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
          {t("Refresh")}
        </button>
      </PageHeader>

      <div className="sc-list-panel">
        <div className="sc-list-toolbar">
          <form onSubmit={submitSearch} role="search" className="si-search-form">
            <label className="sc-list-search">
              <span className="sr-only">{t("Search order number, customer or phone")}</span>
              <Search aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={t("Search order number, customer or phone")}
                placeholder={t("Search order number, customer or phone")}
                className="sc-list-control"
              />
            </label>
            <button type="submit" className="si-toolbar-button">
              {t("Search")}
            </button>
          </form>
          {(query || search) && (
            <button type="button" onClick={clearSearch} className="sc-list-text-button">
              {t("Clear search")}
            </button>
          )}
        </div>

        <div className="sc-list-statusbar">
          <span className="si-num" aria-live="polite">
            {result ? (
              <>
                <strong className="font-semibold text-foreground">
                  {result.total.toLocaleString(locale)}
                </strong>{" "}
                {search
                  ? ar ? "مبيعات مطابقة" : "matching sales"
                  : t("Completed sales").toLocaleLowerCase(locale)}
              </>
            ) : loading ? (
              t("Loading…")
            ) : (
              "—"
            )}
          </span>
          <span className="si-note">
            <span>{t("Ledger rule")}:</span>
            <strong>{t("DELIVERED → DONE → Sales")}</strong>
            <span>{t("One immutable sales snapshot per order.")}</span>
          </span>
        </div>

        {error && (
          <div role="alert" className="si-alert">
            <p>
              {error}
              {result && (
                <span className="si-sub">
                  {ar ? "تظهر آخر بيانات تم تحميلها بنجاح. أعد المحاولة لتحديثها." : "Showing the last successful data. Retry to update it."}
                </span>
              )}
            </p>
            <button
              type="button"
              onClick={() => void load(Boolean(result))}
              disabled={loading}
              className="si-toolbar-button"
            >
              {t("Retry")}
            </button>
          </div>
        )}

        {loading && !result ? (
          <div role="status" aria-label={t("Loading…")} className="border-t border-border">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="si-skeleton-row" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </div>
            ))}
          </div>
        ) : error && !result ? null : (result?.sales.length ?? 0) === 0 ? (
          <div className="si-state border-t border-border">
            <div>
              <h2>{search ? t("No results") : t("No completed sales yet.")}</h2>
              <p>
                {search ? t("Clear filters or try another search.") : t("A sale appears here only after an order reaches DONE.")}
              </p>
              <div className="si-state-actions">
                {search ? (
                  <button type="button" onClick={clearSearch} className="si-toolbar-button">
                    {t("Clear search")}
                  </button>
                ) : (
                  <Link href="/dashboard/orders" className="si-toolbar-button">
                    {ar ? "افتح الطلبات" : "Open orders"}
                  </Link>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="si-table min-w-[760px]">
                <thead>
                  <tr className="sc-list-thead-row">
                    <th scope="col">{t("Order")}</th>
                    <th scope="col">{t("Customer")}</th>
                    <th scope="col">{t("Payment")}</th>
                    <th scope="col">{t("Completed")}</th>
                    <th scope="col" className="is-end">{t("Delivery")}</th>
                    <th scope="col" className="is-end">{t("Total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {result?.sales.map((sale) => (
                    <tr
                      key={sale.id}
                      onClick={() => navigate(`/dashboard/orders/${sale.orderId}`)}
                    >
                      <td>
                        <Link
                          href={`/dashboard/orders/${sale.orderId}`}
                          onClick={(event) => event.stopPropagation()}
                          className="si-link si-num"
                          aria-label={`${t("Open order →")} #${sale.orderNumber}`}
                        >
                          #{sale.orderNumber}
                        </Link>
                      </td>
                      <td>
                        <span className="si-cell-truncate font-medium">
                          {customerNameLabel(sale.customerName, lang)}
                        </span>
                        {sale.customerPhone ? (
                          <span className="si-sub si-num">
                            <bdi dir="ltr">{sale.customerPhone}</bdi>
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {codeLabel(sale.paymentMethod, METHOD_NAMES, lang)}
                        <span className="si-sub">
                          {codeLabel(sale.paymentStatus, PAYMENT_STATUS_NAMES, lang)}
                        </span>
                      </td>
                      <td className="si-muted si-num">{when(sale.completedAt, locale)}</td>
                      <td className="is-end si-muted si-num">
                        {sale.shippingTotal === 0
                          ? t("Free")
                          : money(sale.shippingTotal, sale.currency, locale)}
                      </td>
                      <td className="is-end si-num font-semibold">
                        {money(sale.total, sale.currency, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="si-cards border-t border-border md:hidden">
              {result?.sales.map((sale) => (
                <li key={sale.id}>
                  <button
                    type="button"
                    onClick={() => navigate(`/dashboard/orders/${sale.orderId}`)}
                    className="si-card"
                  >
                    <span className="si-card-row">
                      <span className="si-card-title si-num">#{sale.orderNumber}</span>
                      <span className="si-card-amount">
                        {money(sale.total, sale.currency, locale)}
                      </span>
                    </span>
                    <span className="si-card-row">
                      <span className="si-card-meta">
                        {customerNameLabel(sale.customerName, lang)}
                      </span>
                      <span className="si-card-meta">
                        {codeLabel(sale.paymentMethod, METHOD_NAMES, lang)}
                      </span>
                    </span>
                    <span className="si-card-meta si-num">{when(sale.completedAt, locale)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="si-pager">
          <span className="si-num">
            {result && result.total ? (
              <>
                {shownFrom.toLocaleString(locale)}–{shownTo.toLocaleString(locale)} {t("of")}{" "}
                {result.total.toLocaleString(locale)} {t("sales")} · {t("Page")}{" "}
                {page.toLocaleString(locale)} {t("of")} {totalPages.toLocaleString(locale)}
              </>
            ) : loading ? (
              t("Loading…")
            ) : (
              <>
                {(result?.total ?? 0).toLocaleString(locale)} {t("sales")}
              </>
            )}
          </span>
          <span className="si-pager-buttons">
            <button
              type="button"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1 || loading}
            >
              <ChevronLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" /> {t("Previous")}
            </button>
            <button
              type="button"
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
              disabled={!result || page >= totalPages || loading}
            >
              {t("Next")}
              <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
