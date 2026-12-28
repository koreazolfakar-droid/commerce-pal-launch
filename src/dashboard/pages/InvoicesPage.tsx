import { customerNameLabel } from "@/dashboard/lib/orderLabels";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import { ChevronLeft, ChevronRight, RefreshCw, Search, Settings2, Store } from "lucide-react";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import "@/dashboard/components/billing/billing.css";
import "@/dashboard/styles/sales-invoices.css";
import {
  billingErrorMessage,
  listInvoices,
  type Invoice,
  type InvoiceList,
} from "@/dashboard/data/billing";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime, formatMoney, STATUS_LABELS } from "@/dashboard/lib/billingFormat";

const PAGE_SIZE = 25;

export function InvoiceStatusBadge({
  status,
  lang,
}: {
  status: Invoice["status"];
  lang: "en" | "ar";
}) {
  return (
    <span className={`si-badge si-badge--${status}`}>
      {STATUS_LABELS[status]?.[lang] ?? status}
    </span>
  );
}

/** Status tabs in the order a cashier acts on them: money still owed first. */
const STATUS_TAB_ORDER: Invoice["status"][] = ["unpaid", "partial", "paid", "refunded", "void"];

export default function InvoicesPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [, navigate] = useLocation();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"" | Invoice["kind"]>("");
  const [status, setStatus] = useState<"" | Invoice["status"]>("");
  const [channel, setChannel] = useState<"" | Invoice["channel"]>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<InvoiceList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const version = useRef(0);

  const load = useCallback(async () => {
    const request = ++version.current;
    setLoading(true);
    setError("");
    try {
      const next = await listInvoices({
        search,
        kind: kind || null,
        status: status || null,
        channel: channel || null,
        from: from ? new Date(`${from}T00:00:00`).toISOString() : null,
        to: to ? new Date(new Date(`${to}T00:00:00`).getTime() + 86_400_000).toISOString() : null,
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      if (request === version.current) setResult(next);
    } catch (cause) {
      if (request === version.current) setError(billingErrorMessage(cause, lang));
    } finally {
      if (request === version.current) setLoading(false);
    }
  }, [search, kind, status, channel, from, to, page, lang]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / PAGE_SIZE));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setSearch(query.trim());
  };
  const filtered = Boolean(search || kind || status || channel || from || to);
  const clearFilters = () => {
    setQuery("");
    setSearch("");
    setKind("");
    setStatus("");
    setChannel("");
    setFrom("");
    setTo("");
    setPage(1);
  };
  const shownFrom = result && result.total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const shownTo = result ? Math.min(result.total, (page - 1) * PAGE_SIZE + result.rows.length) : 0;
  const customerName = (name: string) => customerNameLabel(name, lang);
  const metrics: { label: string; value: number | undefined; attention?: boolean }[] = [
    { label: L("Invoiced", "المفوتر"), value: result?.summary.invoiced },
    { label: L("Credited", "المرتجع"), value: result?.summary.credited },
    {
      label: L("Outstanding", "غير المحصّل"),
      value: result?.summary.outstanding,
      attention: (result?.summary.outstanding ?? 0) > 0,
    },
    { label: L("Tax collected", "الضريبة المحصلة"), value: result?.summary.tax },
  ];

  return (
    <div aria-busy={loading} className="sc-list-page">
      <PageHeader
        eyebrow={L("Sales / Billing", "المبيعات / الفوترة")}
        title={L("Invoices", "الفواتير")}
        description={L(
          "Every sale from the register and the website, with credit notes and payments.",
          "كل مبيعات الصندوق والموقع، مع الإشعارات الدائنة والدفعات.",
        )}
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />{" "}
          {L("Refresh", "تحديث")}
        </button>
        <Link href="/dashboard/billing-settings" className="dashboard-button">
          <Settings2 className="size-3.5" aria-hidden="true" /> {L("Settings", "الإعدادات")}
        </Link>
        <Link href="/dashboard/pos" className="dashboard-button dashboard-button-primary">
          <Store className="size-3.5" aria-hidden="true" /> {L("Open register", "فتح نقطة البيع")}
        </Link>
      </PageHeader>

      <div className="sc-list-panel">
        <ListStatusTabs<"" | Invoice["status"]>
          label={L("Status", "الحالة")}
          value={status}
          onChange={(value) => {
            setPage(1);
            setStatus(value);
          }}
          tabs={[
            { value: "", label: L("All", "الكل") },
            ...STATUS_TAB_ORDER.map((value) => ({ value, label: STATUS_LABELS[value][lang] })),
          ]}
        />

        <div className="sc-list-toolbar">
          <form onSubmit={submit} role="search" className="si-search-form">
            <label className="sc-list-search">
              <span className="sr-only">
                {L(
                  "Search invoice number, customer or order",
                  "ابحث برقم الفاتورة أو الزبون أو الطلب",
                )}
              </span>
              <Search aria-hidden="true" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label={L(
                  "Search invoice number, customer or order",
                  "ابحث برقم الفاتورة أو الزبون أو الطلب",
                )}
                placeholder={L(
                  "Search invoice number, customer or order",
                  "ابحث برقم الفاتورة أو الزبون أو الطلب",
                )}
                className="sc-list-control"
              />
            </label>
            <button type="submit" className="si-toolbar-button">
              {L("Search", "بحث")}
            </button>
          </form>
          <div className="sc-list-filters si-filters">
            <div className="sc-list-select is-plain">
              <select
                aria-label={L("Type", "النوع")}
                value={kind}
                onChange={(e) => {
                  setPage(1);
                  setKind(e.target.value as typeof kind);
                }}
                className="sc-list-control"
              >
                <option value="">{L("All types", "كل الأنواع")}</option>
                <option value="invoice">{L("Invoices", "فواتير")}</option>
                <option value="credit_note">{L("Credit notes", "إشعارات دائنة")}</option>
              </select>
            </div>
            <div className="sc-list-select is-plain">
              <select
                aria-label={L("Channel", "القناة")}
                value={channel}
                onChange={(e) => {
                  setPage(1);
                  setChannel(e.target.value as typeof channel);
                }}
                className="sc-list-control"
              >
                <option value="">{L("All channels", "كل القنوات")}</option>
                <option value="pos">{L("Register", "الصندوق")}</option>
                <option value="web">{L("Website", "الموقع")}</option>
              </select>
            </div>
            <div className="si-range">
              <label>
                {L("From", "من")}
                <input
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => {
                    setPage(1);
                    setFrom(e.target.value);
                  }}
                  className="sc-list-control"
                />
              </label>
              <label>
                {L("To", "إلى")}
                <input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => {
                    setPage(1);
                    setTo(e.target.value);
                  }}
                  className="sc-list-control"
                />
              </label>
            </div>
            {filtered ? (
              <button type="button" onClick={clearFilters} className="sc-list-text-button">
                {L("Clear filters", "مسح الفلاتر")}
              </button>
            ) : null}
          </div>
        </div>

        <dl
          className="si-metrics"
          aria-label={L("Totals for the current filters", "المجاميع حسب الفلاتر الحالية")}
        >
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className={`si-metric${metric.attention ? " is-attention" : ""}`}
            >
              <dt>{metric.label}</dt>
              <dd>{metric.value === undefined ? "—" : formatMoney(metric.value)}</dd>
            </div>
          ))}
        </dl>

        {error ? (
          <div role="alert" className="si-alert">
            <p>{error}</p>
            <button type="button" onClick={() => void load()} className="si-toolbar-button">
              {L("Retry", "إعادة المحاولة")}
            </button>
          </div>
        ) : null}

        {loading && !result ? (
          <div
            role="status"
            aria-label={L("Loading…", "جارٍ التحميل…")}
            className="border-t border-border"
          >
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="si-skeleton-row" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </div>
            ))}
          </div>
        ) : !result?.rows.length ? (
          <div className="si-state border-t border-border">
            <div>
              <h2>
                {filtered
                  ? L("No invoices match these filters", "لا توجد فواتير تطابق هذه الفلاتر")
                  : L("No invoices yet", "لا توجد فواتير بعد")}
              </h2>
              <p>
                {filtered
                  ? L("Clear the filters or try another search.", "امسح الفلاتر أو جرّب بحثًا آخر.")
                  : L(
                      "Sales from the register appear here automatically.",
                      "تظهر مبيعات الصندوق هنا تلقائيًا.",
                    )}
              </p>
              <div className="si-state-actions">
                {filtered ? (
                  <button type="button" onClick={clearFilters} className="si-toolbar-button">
                    {L("Clear filters", "مسح الفلاتر")}
                  </button>
                ) : (
                  <Link href="/dashboard/pos" className="si-toolbar-button">
                    {L("Open register", "فتح نقطة البيع")}
                  </Link>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="si-table min-w-[820px]">
                <thead>
                  <tr className="sc-list-thead-row">
                    <th scope="col">{L("Number", "الرقم")}</th>
                    <th scope="col">{L("Date", "التاريخ")}</th>
                    <th scope="col">{L("Customer", "الزبون")}</th>
                    <th scope="col">{L("Channel", "القناة")}</th>
                    <th scope="col">{L("Status", "الحالة")}</th>
                    <th scope="col" className="is-end">
                      {L("Total", "الإجمالي")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.id} onClick={() => navigate(`/dashboard/invoices/${row.id}`)}>
                      <td className="whitespace-nowrap">
                        <Link
                          href={`/dashboard/invoices/${row.id}`}
                          onClick={(event) => event.stopPropagation()}
                          className="si-link si-num"
                          dir="ltr"
                        >
                          {row.number}
                        </Link>
                        {row.kind === "credit_note" ? (
                          <span className="si-tag ms-2">{L("Credit note", "إشعار دائن")}</span>
                        ) : null}
                      </td>
                      <td className="si-muted si-num whitespace-nowrap">
                        {formatDateTime(row.issuedAt, lang)}
                      </td>
                      <td>
                        <span className="si-cell-truncate" title={row.customerName}>
                          {customerName(row.customerName)}
                        </span>
                        {row.orderNumber ? (
                          <span className="si-sub si-num">
                            {L("Order", "الطلب")} <bdi dir="ltr">#{row.orderNumber}</bdi>
                          </span>
                        ) : null}
                      </td>
                      <td className="si-muted">
                        {row.channel === "pos" ? L("Register", "الصندوق") : L("Website", "الموقع")}
                      </td>
                      <td>
                        <InvoiceStatusBadge status={row.status} lang={lang} />
                      </td>
                      <td
                        className={`is-end si-num font-semibold${row.status === "void" ? " si-muted line-through" : ""}`}
                      >
                        <bdi dir="ltr">
                          {row.kind === "credit_note" ? "−" : ""}
                          {formatMoney(row.total, row.currency)}
                        </bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="si-cards border-t border-border md:hidden">
              {result.rows.map((row) => (
                <li key={row.id}>
                  <Link href={`/dashboard/invoices/${row.id}`} className="si-card">
                    <span className="si-card-row">
                      <span className="si-card-title si-num" dir="ltr">
                        {row.number}
                      </span>
                      <span className="si-card-amount">
                        <bdi dir="ltr">
                          {row.kind === "credit_note" ? "−" : ""}
                          {formatMoney(row.total, row.currency)}
                        </bdi>
                      </span>
                    </span>
                    <span className="si-card-row">
                      <span className="si-card-meta">{customerName(row.customerName)}</span>
                      <InvoiceStatusBadge status={row.status} lang={lang} />
                    </span>
                    <span className="si-card-meta si-num">
                      {formatDateTime(row.issuedAt, lang)} ·{" "}
                      {row.channel === "pos" ? L("Register", "الصندوق") : L("Website", "الموقع")}
                      {row.kind === "credit_note" ? ` · ${L("Credit note", "إشعار دائن")}` : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="si-pager">
          <span className="si-num">
            {result && result.total
              ? L(
                  `${shownFrom}–${shownTo} of ${result.total} · Page ${page} of ${totalPages}`,
                  `${shownFrom}–${shownTo} من ${result.total} · الصفحة ${page} من ${totalPages}`,
                )
              : loading
                ? L("Loading…", "جارٍ التحميل…")
                : L("0 invoices", "0 فاتورة")}
          </span>
          <span className="si-pager-buttons">
            <button
              type="button"
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              disabled={page <= 1 || loading}
            >
              <ChevronLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />{" "}
              {L("Previous", "السابق")}
            </button>
            <button
              type="button"
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
              disabled={page >= totalPages || loading}
            >
              {L("Next", "التالي")}{" "}
              <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
