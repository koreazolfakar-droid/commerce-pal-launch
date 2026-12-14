import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "wouter";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Settings2,
  Store,
} from "lucide-react";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import "@/dashboard/components/billing/billing.css";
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
  const tone: Record<Invoice["status"], string> = {
    paid: "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-300",
    partial:
      "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-300",
    unpaid: "bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-300",
    refunded: "bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300",
    void: "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-950/50 dark:text-rose-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${tone[status]}`}
    >
      {STATUS_LABELS[status]?.[lang] ?? status}
    </span>
  );
}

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
  const selectClass =
    "h-10 rounded-xl border border-border bg-card px-3 text-xs font-medium text-foreground outline-none focus:border-primary";

  return (
    <div aria-busy={loading}>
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

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [L("Invoiced", "المفوتر"), result?.summary.invoiced],
          [L("Credited", "المرتجع"), result?.summary.credited],
          [L("Outstanding", "غير المحصّل"), result?.summary.outstanding],
          [L("Tax collected", "الضريبة المحصلة"), result?.summary.tax],
        ].map(([label, value]) => (
          <div
            key={label as string}
            className="rounded-2xl border border-border bg-card p-4 shadow-sm"
          >
            <div className="text-[11px] text-muted-foreground">{label}</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-foreground">
              {value === undefined ? "—" : formatMoney(value as number)}
            </div>
          </div>
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
        <div className="grid gap-3 border-b border-border p-4">
          <form onSubmit={submit} role="search" className="flex flex-wrap gap-2">
            <div className="relative min-w-0 flex-[1_1_240px]">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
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
                className="h-10 w-full rounded-xl border border-border bg-card pe-3 ps-9 text-sm text-foreground outline-none focus:border-primary"
              />
            </div>
            <button type="submit" className="dashboard-button dashboard-button-primary h-10">
              {L("Search", "بحث")}
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label={L("Type", "النوع")}
              value={kind}
              onChange={(e) => {
                setPage(1);
                setKind(e.target.value as typeof kind);
              }}
              className={selectClass}
            >
              <option value="">{L("All types", "كل الأنواع")}</option>
              <option value="invoice">{L("Invoices", "فواتير")}</option>
              <option value="credit_note">{L("Credit notes", "إشعارات دائنة")}</option>
            </select>
            <select
              aria-label={L("Status", "الحالة")}
              value={status}
              onChange={(e) => {
                setPage(1);
                setStatus(e.target.value as typeof status);
              }}
              className={selectClass}
            >
              <option value="">{L("All statuses", "كل الحالات")}</option>
              {(Object.keys(STATUS_LABELS) as Invoice["status"][]).map((value) => (
                <option key={value} value={value}>
                  {STATUS_LABELS[value][lang]}
                </option>
              ))}
            </select>
            <select
              aria-label={L("Channel", "القناة")}
              value={channel}
              onChange={(e) => {
                setPage(1);
                setChannel(e.target.value as typeof channel);
              }}
              className={selectClass}
            >
              <option value="">{L("All channels", "كل القنوات")}</option>
              <option value="pos">{L("Register", "الصندوق")}</option>
              <option value="web">{L("Website", "الموقع")}</option>
            </select>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {L("From", "من")}
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  setPage(1);
                  setFrom(e.target.value);
                }}
                className={selectClass}
              />
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {L("To", "إلى")}
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  setPage(1);
                  setTo(e.target.value);
                }}
                className={selectClass}
              />
            </label>
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            className="m-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
          >
            {error}
            <button
              type="button"
              onClick={() => void load()}
              className="ms-3 rounded-lg border border-current px-3 py-1 text-xs font-semibold"
            >
              {L("Retry", "إعادة المحاولة")}
            </button>
          </div>
        ) : null}

        {loading && !result ? (
          <div
            role="status"
            className="grid min-h-[280px] place-items-center text-sm text-muted-foreground"
          >
            <span className="flex items-center gap-2">
              <Loader2 className="size-5 animate-spin" aria-hidden="true" />{" "}
              {L("Loading…", "جارٍ التحميل…")}
            </span>
          </div>
        ) : !result?.rows.length ? (
          <div className="grid min-h-[260px] place-items-center px-6 text-center">
            <div>
              <FileText className="mx-auto size-8 text-muted-foreground/50" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-foreground">
                {L("No invoices yet", "لا توجد فواتير بعد")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {L(
                  "Sales from the register appear here automatically.",
                  "تظهر مبيعات الصندوق هنا تلقائيًا.",
                )}
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[860px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
                    <th scope="col" className="px-4 py-3 text-start">
                      {L("Number", "الرقم")}
                    </th>
                    <th scope="col" className="px-4 py-3 text-start">
                      {L("Date", "التاريخ")}
                    </th>
                    <th scope="col" className="px-4 py-3 text-start">
                      {L("Customer", "الزبون")}
                    </th>
                    <th scope="col" className="px-4 py-3 text-start">
                      {L("Channel", "القناة")}
                    </th>
                    <th scope="col" className="px-4 py-3 text-start">
                      {L("Status", "الحالة")}
                    </th>
                    <th scope="col" className="px-4 py-3 text-end">
                      {L("Total", "الإجمالي")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => navigate(`/dashboard/invoices/${row.id}`)}
                      className="cursor-pointer border-b border-border/60 transition hover:bg-muted/50"
                    >
                      <td className="px-4 py-3 font-semibold text-foreground">
                        <Link
                          href={`/dashboard/invoices/${row.id}`}
                          onClick={(event) => event.stopPropagation()}
                          className="underline-offset-4 hover:underline"
                          dir="ltr"
                        >
                          {row.number}
                        </Link>
                        {row.kind === "credit_note" ? (
                          <span className="ms-2 text-[11px] font-medium text-muted-foreground">
                            {L("Credit note", "إشعار دائن")}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {formatDateTime(row.issuedAt, lang)}
                      </td>
                      <td className="px-4 py-3 text-foreground">
                        {row.customerName === "Walk-in customer" && ar
                          ? "زبون مباشر"
                          : row.customerName}
                        {row.orderNumber ? (
                          <span className="text-xs text-muted-foreground" dir="ltr">
                            {" "}
                            · #{row.orderNumber}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {row.channel === "pos" ? L("Register", "الصندوق") : L("Website", "الموقع")}
                      </td>
                      <td className="px-4 py-3">
                        <InvoiceStatusBadge status={row.status} lang={lang} />
                      </td>
                      <td className="px-4 py-3 text-end font-semibold tabular-nums text-foreground">
                        {row.kind === "credit_note" ? "−" : ""}
                        {formatMoney(row.total, row.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="grid gap-2 p-3 md:hidden">
              {result.rows.map((row) => (
                <li key={row.id}>
                  <Link
                    href={`/dashboard/invoices/${row.id}`}
                    className="block rounded-xl border border-border bg-card p-3 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-foreground" dir="ltr">
                          {row.number}
                        </div>
                        <div className="truncate text-xs text-muted-foreground">
                          {row.customerName === "Walk-in customer" && ar
                            ? "زبون مباشر"
                            : row.customerName}
                        </div>
                      </div>
                      <div className="text-end">
                        <div className="text-sm font-bold tabular-nums text-foreground">
                          {row.kind === "credit_note" ? "−" : ""}
                          {formatMoney(row.total, row.currency)}
                        </div>
                        <InvoiceStatusBadge status={row.status} lang={lang} />
                      </div>
                    </div>
                    <div className="mt-2 text-[11px] text-muted-foreground">
                      {formatDateTime(row.issuedAt, lang)}
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="flex items-center justify-between border-t border-border px-4 py-3">
          <button
            type="button"
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            disabled={page <= 1 || loading}
            className="flex h-9 items-center gap-1 rounded-xl border border-border px-3 text-xs font-semibold text-muted-foreground disabled:opacity-40"
          >
            <ChevronLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />{" "}
            {L("Previous", "السابق")}
          </button>
          <span className="text-xs text-muted-foreground">
            {page} / {totalPages} · {result?.total ?? 0}
          </span>
          <button
            type="button"
            onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            disabled={page >= totalPages || loading}
            className="flex h-9 items-center gap-1 rounded-xl border border-border px-3 text-xs font-semibold text-muted-foreground disabled:opacity-40"
          >
            {L("Next", "التالي")}{" "}
            <ChevronRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
