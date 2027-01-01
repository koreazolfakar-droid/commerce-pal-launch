import { customerNameLabel } from "@/dashboard/lib/orderLabels";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ChevronLeft,
  ChevronRight,
  ReceiptText,
  RefreshCw,
  Search,
  Settings2,
  SlidersHorizontal,
  Store,
} from "lucide-react";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import InvoiceStatusPill from "@/dashboard/components/billing/InvoiceStatusPill";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import "@/dashboard/styles/sales-invoices.css";
import {
  billingErrorMessage,
  listInvoices,
  type Invoice,
  type InvoiceList,
  type InvoiceListRow,
} from "@/dashboard/data/billing";
import { useLanguage } from "@/dashboard/i18n";
import { formatMoney, STATUS_LABELS } from "@/dashboard/lib/billingFormat";
import { formatDateTime, formatDayMonth } from "@/dashboard/lib/format";

const PAGE_SIZE = 25;
const KINDS = ["", "invoice", "credit_note"] as const;
const CHANNELS = ["", "pos", "web"] as const;
/** Status tabs in the order a cashier acts on them: money still owed first. */
const STATUSES = ["", "unpaid", "partial", "paid", "refunded", "void"] as const;

/** Midnight at the shop of a picked day, or nothing for an empty or mistyped one. */
function dayStart(day: string, plusDays = 0) {
  const [year, month, date] = day.split("-").map(Number);
  const start = new Date(year, month - 1, date + plusDays);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(start.getTime())
    ? start.toISOString()
    : null;
}

export default function InvoicesPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [, navigate] = useLocation();
  // Kept in the address, so "Back" from an invoice finds the same list.
  const [search, setSearch] = useDashboardQueryState<string>("search", "");
  const [status, setStatus] = useDashboardQueryState<"" | Invoice["status"]>(
    "status",
    "",
    STATUSES,
  );
  const [kind, setKind] = useDashboardQueryState<"" | Invoice["kind"]>("type", "", KINDS);
  const [channel, setChannel] = useDashboardQueryState<"" | Invoice["channel"]>(
    "channel",
    "",
    CHANNELS,
  );
  const [from, setFrom] = useDashboardQueryState<string>("from", "");
  const [to, setTo] = useDashboardQueryState<string>("to", "");
  const [page, setPage] = useDashboardQueryState<number>("page", 1);
  const [filtersOpen, setFiltersOpen] = useState(false);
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
        from: dayStart(from),
        to: dayStart(to, 1),
        limit: PAGE_SIZE,
        offset: (page - 1) * PAGE_SIZE,
      });
      if (request !== version.current) return;
      const lastPage = Math.max(1, Math.ceil(next.total / PAGE_SIZE));
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setResult(next);
    } catch (cause) {
      if (request === version.current) setError(billingErrorMessage(cause, lang));
    } finally {
      if (request === version.current) setLoading(false);
    }
  }, [search, kind, status, channel, from, to, page, lang, setPage]);

  // While someone types, wait for a pause before asking the server.
  const typing = useRef(false);
  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(() => void load(), typing.current ? 300 : 0);
    typing.current = false;
    return () => {
      version.current += 1;
      window.clearTimeout(timer);
    };
  }, [load]);

  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / PAGE_SIZE));
  const filtered = Boolean(search || kind || status || channel || from || to);
  const clearFilters = () => {
    setSearch("");
    setKind("");
    setStatus("");
    setChannel("");
    setFrom("");
    setTo("");
    setPage(1);
  };
  /** Every filter starts again from the first page. */
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };
  const shownFrom = result && result.total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const shownTo = result ? Math.min(result.total, (page - 1) * PAGE_SIZE + result.rows.length) : 0;
  const customerName = (name: string) => customerNameLabel(name, lang);
  const channelName = (row: InvoiceListRow) =>
    row.channel === "pos" ? L("Register", "الصندوق") : L("Website", "الموقع");
  const amount = (row: InvoiceListRow) => (
    <bdi dir="ltr" className={row.status === "void" ? "si-void" : undefined}>
      {row.kind === "credit_note" ? "−" : ""}
      {formatMoney(row.total, row.currency)}
    </bdi>
  );
  const figures: { label: string; value: number | undefined; owed?: boolean }[] = [
    { label: L("Invoiced", "المفوتر"), value: result?.summary.invoiced },
    { label: L("Credited", "المرتجع"), value: result?.summary.credited },
    { label: L("Outstanding", "غير المحصّل"), value: result?.summary.outstanding, owed: true },
    { label: L("Tax collected", "الضريبة المحصلة"), value: result?.summary.tax },
  ];
  const searchBox = (
    <label className="sc-search">
      <span className="sr-only">
        {L("Search invoice number, customer or order", "ابحث برقم الفاتورة أو الزبون أو الطلب")}
      </span>
      <Search aria-hidden="true" />
      <input
        type="search"
        value={search}
        onChange={(event) => {
          typing.current = true;
          setSearch(event.target.value);
          setPage(1);
        }}
        placeholder={L(
          "Invoice number, customer or order",
          "رقم الفاتورة، اسم الزبون أو رقم الطلب",
        )}
      />
    </label>
  );

  return (
    <div aria-busy={loading} className="sc-page has-late-actions sc-invoices">
      <PageHeader
        eyebrow={L("Sales / Billing", "المبيعات / الفوترة")}
        title={L("Invoices", "الفواتير")}
        description={L(
          "Every sale from the register and the website, with credit notes and payments.",
          "كل مبيعات الصندوق والموقع، مع الإشعارات الدائنة والدفعات.",
        )}
        count={filtered ? undefined : result?.total}
      >
        <Link href="/dashboard/billing-settings" className="sc-btn is-ghost">
          <Settings2 aria-hidden="true" /> {L("Settings", "الإعدادات")}
        </Link>
        <Link href="/dashboard/pos" className="sc-btn">
          <Store aria-hidden="true" /> {L("Open register", "فتح نقطة البيع")}
        </Link>
      </PageHeader>

      {/* Phones: the search comes first, with the filters behind one button. */}
      <div className="sc-tools lg:!hidden">
        {searchBox}
        <button
          type="button"
          className="sc-btn is-icon sc-filter-toggle"
          aria-label={L("Filters", "الفلاتر")}
          aria-expanded={filtersOpen}
          data-set={kind || channel || from || to ? "" : undefined}
          onClick={() => setFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal aria-hidden="true" />
        </button>
      </div>

      <div className="sc-tabs-row">
        <ListStatusTabs<"" | Invoice["status"]>
          label={L("Status", "الحالة")}
          value={status}
          onChange={change(setStatus)}
          tabs={STATUSES.map((value) => ({
            value,
            label: value ? STATUS_LABELS[value][lang] : L("All", "الكل"),
          }))}
        />
      </div>

      <dl
        className="sc-figures"
        aria-label={L("Totals for the current filters", "المجاميع حسب الفلاتر الحالية")}
      >
        {figures.map((figure) => (
          <div key={figure.label} className="sc-figure">
            <dt>{figure.label}</dt>
            <dd data-owed={(figure.owed && (figure.value ?? 0) > 0) || undefined}>
              {figure.value === undefined ? "—" : formatMoney(figure.value)}
            </dd>
          </div>
        ))}
      </dl>

      <div className="sc-tools is-filters" data-open={filtersOpen}>
        <div className="hidden lg:contents">{searchBox}</div>
        <FilterSelect
          label={L("Type", "النوع")}
          value={kind}
          options={[
            { value: "", label: L("All types", "كل الأنواع") },
            { value: "invoice", label: L("Invoices", "فواتير") },
            { value: "credit_note", label: L("Credit notes", "إشعارات دائنة") },
          ]}
          onChange={change(setKind)}
        />
        <FilterSelect
          label={L("Channel", "القناة")}
          value={channel}
          options={[
            { value: "", label: L("All channels", "كل القنوات") },
            { value: "pos", label: L("Register", "الصندوق") },
            { value: "web", label: L("Website", "الموقع") },
          ]}
          onChange={change(setChannel)}
        />
        <label className="si-day" data-set={from ? "" : undefined}>
          {L("From", "من")}
          <input
            type="date"
            value={from}
            max={to || undefined}
            onChange={(event) => change(setFrom)(event.target.value)}
          />
        </label>
        <label className="si-day" data-set={to ? "" : undefined}>
          {L("To", "إلى")}
          <input
            type="date"
            value={to}
            min={from || undefined}
            onChange={(event) => change(setTo)(event.target.value)}
          />
        </label>
        {filtered ? (
          <button type="button" onClick={clearFilters} className="sc-link">
            {L("Clear filters", "مسح الفلاتر")}
          </button>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="sc-notice" data-tone="bad">
          <span className="grow">{error}</span>
          <button type="button" onClick={() => void load()} className="sc-link">
            {L("Retry", "إعادة المحاولة")}
          </button>
        </div>
      ) : null}

      {loading && !result ? (
        <div role="status" aria-label={L("Loading…", "جارٍ التحميل…")} className="sc-box">
          <div className="si-skeleton animate-pulse" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} />
            ))}
          </div>
        </div>
      ) : result?.rows.length ? (
        <div className="sc-box sc-table-box">
          <div className="hidden overflow-x-auto lg:block">
            <table className="sc-table">
              <thead>
                <tr>
                  <th scope="col">{L("Number", "الرقم")}</th>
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
                  <tr
                    key={row.id}
                    data-open
                    onClick={() => navigate(`/dashboard/invoices/${row.id}`)}
                  >
                    <td>
                      <Link
                        href={`/dashboard/invoices/${row.id}`}
                        onClick={(event) => event.stopPropagation()}
                        className="sc-row-button w-fit"
                      >
                        <bdi dir="ltr">{row.number}</bdi>
                      </Link>
                      <span className="sc-sub-line">
                        {row.kind === "credit_note" ? `${L("Credit note", "إشعار دائن")} · ` : ""}
                        {formatDateTime(row.issuedAt, lang)}
                      </span>
                    </td>
                    <td className="max-w-[260px]">
                      <span className="sc-one-line" title={customerName(row.customerName)}>
                        <bdi>{customerName(row.customerName)}</bdi>
                      </span>
                      {row.orderNumber ? (
                        <span className="sc-sub-line">
                          {L("Order", "الطلب")} <bdi dir="ltr">#{row.orderNumber}</bdi>
                        </span>
                      ) : null}
                    </td>
                    <td className="sc-ink2">{channelName(row)}</td>
                    <td>
                      <InvoiceStatusPill status={row.status} lang={lang} />
                    </td>
                    <td className="is-end sc-strong whitespace-nowrap">{amount(row)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="si-rows lg:hidden">
            {result.rows.map((row) => (
              <li key={row.id}>
                <Link href={`/dashboard/invoices/${row.id}`}>
                  <span className="sc-card-row">
                    <span className="grow sc-one-line sc-strong">
                      <bdi>{customerName(row.customerName)}</bdi>
                    </span>
                    <span className="sc-strong">{amount(row)}</span>
                  </span>
                  <span className="sc-card-row mt-1">
                    <span className="grow sc-sub-line">
                      <bdi dir="ltr">{row.number}</bdi> · {formatDayMonth(row.issuedAt, lang)}
                      <br />
                      {channelName(row)}
                      {row.kind === "credit_note" ? ` · ${L("Credit note", "إشعار دائن")}` : ""}
                    </span>
                    <InvoiceStatusPill status={row.status} lang={lang} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : result ? (
        <div className="sc-box sc-empty">
          <ReceiptText className="size-8" aria-hidden="true" />
          <div>
            <h2 className="sc-side-title">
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
          </div>
          {filtered ? (
            <button type="button" onClick={clearFilters} className="sc-btn">
              {L("Clear filters", "مسح الفلاتر")}
            </button>
          ) : (
            <Link href="/dashboard/pos" className="sc-btn">
              {L("Open register", "فتح نقطة البيع")}
            </Link>
          )}
        </div>
      ) : null}

      <div className="sc-foot">
        <span>
          {result?.total
            ? L(
                `${shownFrom}–${shownTo} of ${result.total}`,
                `${shownFrom}–${shownTo} من ${result.total}`,
              )
            : loading
              ? L("Loading…", "جارٍ التحميل…")
              : result
                ? L("0 invoices", "0 فاتورة")
                : null}
        </span>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
          {L("Refresh", "تحديث")}
        </button>
        {totalPages > 1 ? (
          <div className="sc-foot-end">
            <span>{L(`Page ${page} of ${totalPages}`, `الصفحة ${page} من ${totalPages}`)}</span>
            <button
              type="button"
              className="sc-btn is-icon"
              aria-label={L("Previous", "السابق")}
              disabled={page <= 1 || loading}
              onClick={() => setPage(Math.max(1, page - 1))}
            >
              <ChevronLeft className="dashboard-directional" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="sc-btn is-icon"
              aria-label={L("Next", "التالي")}
              disabled={page >= totalPages || loading}
              onClick={() => setPage(Math.min(totalPages, page + 1))}
            >
              <ChevronRight className="dashboard-directional" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
