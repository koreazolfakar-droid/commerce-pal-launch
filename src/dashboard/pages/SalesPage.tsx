import { customerNameLabel } from "@/dashboard/lib/orderLabels";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import { ChevronLeft, ChevronRight, ReceiptText, RefreshCw, Search, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "@/dashboard/lib/toast";
import { Link, useLocation } from "wouter";
import {
  listDashboardSales,
  type DashboardSale,
  type DashboardSalesResult,
} from "@/dashboard/data/sales";
import { MONEY_LOCALE, dashboardLocale, formatDateTime } from "@/dashboard/lib/format";
import { useSay } from "@/dashboard/hooks/useSay";
import "@/dashboard/styles/reports.css";

function money(value: number, currency: string) {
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
const PAYMENT_TONES: Record<string, PillTone> = {
  paid: "good",
  pending: "warn",
  partially_paid: "warn",
  failed: "bad",
};

/** Readable label for a stored code ("cash_on_delivery" → "Cash on delivery"). */
function codeLabel(value: string, names: Record<string, [string, string]>, lang: "en" | "ar") {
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
            : lang === "ar"
              ? "تعذر تحميل المبيعات."
              : "Unable to load sales.";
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
  const say = useSay();
  const shownFrom = result && result.total ? (page - 1) * result.pageSize + 1 : 0;
  const shownTo = result
    ? Math.min(result.total, (page - 1) * result.pageSize + result.sales.length)
    : 0;
  const clearSearch = () => {
    setQuery("");
    setPage(1);
    setSearch("");
    if (!search && page === 1) void load(false);
  };

  const customer = (sale: DashboardSale) => <bdi>{customerNameLabel(sale.customerName, lang)}</bdi>;
  const delivery = (sale: DashboardSale) =>
    sale.shippingTotal === 0 ? (
      t("Free")
    ) : (
      <bdi dir="ltr">{money(sale.shippingTotal, sale.currency)}</bdi>
    );
  const payment = (sale: DashboardSale) => (
    <Pill tone={PAYMENT_TONES[sale.paymentStatus] ?? "neutral"}>
      {codeLabel(sale.paymentStatus, PAYMENT_STATUS_NAMES, lang)}
    </Pill>
  );

  return (
    <div aria-busy={loading} className="sc-page has-late-actions rp-sales">
      <PageHeader
        eyebrow="Commerce / Completed orders"
        title="Sales"
        description="Read-only sales ledger created when an order reaches DONE."
        count={search ? undefined : result?.total}
      >
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
          {t("Refresh")}
        </button>
        <Link href="/dashboard/analytics" className="sc-btn">
          {t("Analytics")}
        </Link>
      </PageHeader>

      <form onSubmit={submitSearch} role="search" className="sc-tools">
        <label className="sc-search">
          <span className="sr-only">{t("Search order number, customer or phone")}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t("Search order number, customer or phone")}
            placeholder={t("Search order number, customer or phone")}
          />
        </label>
        {query || search ? (
          <button
            type="button"
            onClick={clearSearch}
            className="sc-btn is-tall is-icon is-ghost"
            aria-label={t("Clear search")}
            title={t("Clear search")}
          >
            <X aria-hidden="true" />
          </button>
        ) : null}
        <button type="submit" className="sc-btn is-tall">
          {t("Search")}
        </button>
      </form>

      {search && result ? (
        <p className="sc-muted" aria-live="polite">
          {result.total.toLocaleString(locale)} {ar ? "مبيعات مطابقة" : "matching sales"}
        </p>
      ) : null}

      {error ? (
        <div role="alert" className="sc-notice" data-tone="bad">
          <span className="grow">
            {say(error)}{" "}
            {result
              ? ar
                ? "تظهر آخر بيانات تم تحميلها بنجاح. أعد المحاولة لتحديثها."
                : "Showing the last successful data. Retry to update it."
              : null}
          </span>
          <button
            type="button"
            onClick={() => void load(Boolean(result))}
            disabled={loading}
            className="sc-link"
          >
            {t("Retry")}
          </button>
        </div>
      ) : null}

      {loading && !result ? (
        <div role="status" aria-label={t("Loading…")} className="sc-box">
          <div className="rp-skeleton animate-pulse" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} />
            ))}
          </div>
        </div>
      ) : result?.sales.length ? (
        <div className="sc-box sc-table-box">
          <div className="hidden overflow-x-auto lg:block">
            <table className="sc-table">
              <thead>
                <tr>
                  <th scope="col">{t("Order")}</th>
                  <th scope="col">{t("Customer")}</th>
                  <th scope="col">{t("Payment")}</th>
                  <th scope="col">{t("Completed")}</th>
                  <th scope="col" className="is-end">
                    {t("Delivery")}
                  </th>
                  <th scope="col" className="is-end">
                    {t("Total")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {result.sales.map((sale) => (
                  <tr
                    key={sale.id}
                    data-open
                    onClick={() => navigate(`/dashboard/orders/${sale.orderId}`)}
                  >
                    <td>
                      <Link
                        href={`/dashboard/orders/${sale.orderId}`}
                        onClick={(event) => event.stopPropagation()}
                        className="sc-row-button w-fit"
                        aria-label={`${t("Open order →")} #${sale.orderNumber}`}
                      >
                        <bdi dir="ltr">#{sale.orderNumber}</bdi>
                      </Link>
                    </td>
                    <td className="max-w-[260px]">
                      <span className="sc-one-line">{customer(sale)}</span>
                      {sale.customerPhone ? (
                        <span className="sc-sub-line">
                          <bdi dir="ltr">{sale.customerPhone}</bdi>
                        </span>
                      ) : null}
                    </td>
                    <td>
                      {payment(sale)}
                      <span className="sc-sub-line">
                        {codeLabel(sale.paymentMethod, METHOD_NAMES, lang)}
                      </span>
                    </td>
                    <td className="sc-ink2 whitespace-nowrap">{when(sale.completedAt, locale)}</td>
                    <td className="is-end sc-ink2 whitespace-nowrap">{delivery(sale)}</td>
                    <td className="is-end sc-strong whitespace-nowrap">
                      <bdi dir="ltr">{money(sale.total, sale.currency)}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="rp-rows lg:hidden">
            {result.sales.map((sale) => (
              <li key={sale.id}>
                <button type="button" onClick={() => navigate(`/dashboard/orders/${sale.orderId}`)}>
                  <span className="sc-card-row">
                    <span className="grow sc-one-line sc-strong">{customer(sale)}</span>
                    <span className="sc-strong">
                      <bdi dir="ltr">{money(sale.total, sale.currency)}</bdi>
                    </span>
                  </span>
                  <span className="sc-card-row mt-1">
                    <span className="grow sc-sub-line">
                      <bdi dir="ltr">#{sale.orderNumber}</bdi> ·{" "}
                      {formatDateTime(sale.completedAt, lang)}
                      {sale.customerPhone ? (
                        <>
                          {" · "}
                          <bdi dir="ltr">{sale.customerPhone}</bdi>
                        </>
                      ) : null}
                      <br />
                      {codeLabel(sale.paymentMethod, METHOD_NAMES, lang)} · {t("Delivery")}:{" "}
                      {delivery(sale)}
                    </span>
                    {payment(sale)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : result && !error ? (
        <div className="sc-box sc-empty">
          <ReceiptText className="size-8" aria-hidden="true" />
          <div>
            <h2 className="sc-side-title">
              {search ? t("No results") : t("No completed sales yet.")}
            </h2>
            <p>
              {search
                ? t("Clear filters or try another search.")
                : t("A sale appears here only after an order reaches DONE.")}
            </p>
          </div>
          {search ? (
            <button type="button" onClick={clearSearch} className="sc-btn">
              {t("Clear search")}
            </button>
          ) : (
            <Link href="/dashboard/orders" className="sc-btn">
              {ar ? "افتح الطلبات" : "Open orders"}
            </Link>
          )}
        </div>
      ) : null}

      <div className="sc-foot">
        <span>
          {result?.total ? (
            <>
              <bdi dir="ltr">
                {shownFrom.toLocaleString(locale)}–{shownTo.toLocaleString(locale)}
              </bdi>{" "}
              {t("of")} {result.total.toLocaleString(locale)} {t("sales")}
            </>
          ) : loading ? (
            t("Loading…")
          ) : (
            `${(result?.total ?? 0).toLocaleString(locale)} ${t("sales")}`
          )}
        </span>
        {totalPages > 1 ? (
          <div className="sc-foot-end">
            <span>
              {t("Page")} {page.toLocaleString(locale)} {t("of")}{" "}
              {totalPages.toLocaleString(locale)}
            </span>
            <button
              type="button"
              className="sc-btn is-icon"
              aria-label={t("Previous")}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1 || loading}
            >
              <ChevronLeft className="dashboard-directional" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="sc-btn is-icon"
              aria-label={t("Next")}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
              disabled={!result || page >= totalPages || loading}
            >
              <ChevronRight className="dashboard-directional" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
      <p className="sc-muted">
        {t("Ledger rule")}: {t("DELIVERED → DONE → Sales")} ·{" "}
        {t("One immutable sales snapshot per order.")}
      </p>
    </div>
  );
}
