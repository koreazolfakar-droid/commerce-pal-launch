import CustomerSidePanel from "@/dashboard/components/customers/CustomerSidePanel";
import {
  BlockedPill,
  CustomerAvatar,
  CustomerField,
  CustomerNote,
  CustomerTagEditor,
  CustomerTags,
} from "@/dashboard/components/customers/CustomerParts";
import { phoneLabel } from "@/dashboard/lib/customerProfile";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import Dialog from "@/dashboard/components/page/Dialog";
import FilterPanel from "@/dashboard/components/page/FilterPanel";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import {
  createDashboardCustomer,
  listDashboardCustomers,
  listDashboardCustomersForExport,
  type DashboardCustomerEmailFilter,
  type DashboardCustomerFilter,
  type DashboardCustomerLastOrder,
  type DashboardCustomerListItem,
  type DashboardCustomerListResult,
  type DashboardCustomerSort,
} from "@/dashboard/data/customers";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { SIDE_PANEL_QUERY, useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useLanguage } from "@/dashboard/i18n";
import { downloadCsv } from "@/dashboard/lib/exportCsv";
import { formatDate, formatDayMonth, formatMoney } from "@/dashboard/lib/format";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import "@/dashboard/styles/customers.css";

const FILTERS: DashboardCustomerFilter[] = ["all", "vip", "repeat", "blocked"];
const SORTS: DashboardCustomerSort[] = ["spent", "orders", "recent", "newest", "name"];
const EMAILS: DashboardCustomerEmailFilter[] = ["all", "with", "without"];
const LAST_ORDERS: DashboardCustomerLastOrder[] = ["all", "30", "90", "older", "never"];

const EMPTY_DRAFT = {
  name: "",
  phone: "",
  email: "",
  city: "",
  defaultAddress: "",
  tags: [] as string[],
  internalNotes: "",
  isVip: false,
  isBlocked: false,
};

export default function CustomersPage() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { role } = useDashboardIdentity();
  const [, navigate] = useLocation();
  const [search, setSearch] = useDashboardQueryState<string>("search", "");
  const [filter, setFilter] = useDashboardQueryState<DashboardCustomerFilter>(
    "filter",
    "all",
    FILTERS,
  );
  const [sort, setSort] = useDashboardQueryState<DashboardCustomerSort>("sort", "spent", SORTS);
  const [city, setCity] = useDashboardQueryState<string>("city", "");
  const [tag, setTag] = useDashboardQueryState<string>("tag", "");
  const [email, setEmail] = useDashboardQueryState<DashboardCustomerEmailFilter>(
    "email",
    "all",
    EMAILS,
  );
  const [lastOrder, setLastOrder] = useDashboardQueryState<DashboardCustomerLastOrder>(
    "last",
    "all",
    LAST_ORDERS,
  );
  const [page, setPage] = useDashboardQueryState<number>("page", 1);
  // The customer picked by hand, so Back and a shared link show the same panel.
  const [picked, setPicked] = useDashboardQueryState<string>("customer", "");
  const details = useMemo(() => ({ city, tag, email, lastOrder }), [city, tag, email, lastOrder]);
  const [result, setResult] = useState<DashboardCustomerListResult | null>(null);
  const requestVersion = useRef(0);
  const queryKey = JSON.stringify([search, filter, page, sort, details]);
  const currentQuery = useRef(queryKey);
  currentQuery.current = queryKey;
  const [resultQuery, setResultQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [panelRefresh, setPanelRefresh] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const panelDirty = useRef(false);
  const wide = useMediaQuery(SIDE_PANEL_QUERY);
  const phone = useMediaQuery("(max-width: 1023px)");

  const load = useCallback(
    async (manual = false) => {
      const version = ++requestVersion.current;
      const requestedQuery = queryKey;
      if (manual) setRefreshing(true);
      else setLoading(true);
      try {
        const next = await listDashboardCustomers({
          search,
          filter,
          sort,
          ...details,
          page,
          pageSize: 20,
        });
        if (version !== requestVersion.current || currentQuery.current !== requestedQuery) return;
        const lastPage = Math.max(1, Math.ceil(next.total / next.pageSize));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setResult(next);
        setResultQuery(requestedQuery);
        setError("");
        if (manual) toast.success("Customers refreshed.");
      } catch (cause) {
        if (version !== requestVersion.current || currentQuery.current !== requestedQuery) return;
        const message = cause instanceof Error ? cause.message : "Unable to load customers.";
        setError(message);
        if (manual) toast.error(message);
      } finally {
        if (version === requestVersion.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [filter, page, search, sort, details, queryKey, setPage],
  );

  useEffect(() => {
    setLoading(true);
    setError("");
    const timer = window.setTimeout(() => void load(false), search ? 250 : 0);
    return () => {
      requestVersion.current += 1;
      window.clearTimeout(timer);
    };
  }, [load, search]);

  const activeResult = resultQuery === queryKey ? result : null;
  const pending = loading || refreshing || (!activeResult && !error);
  // While another filter loads, the rows on screen stay, dimmed and not clickable.
  const customers = (activeResult ?? (pending ? result : null))?.customers ?? [];
  const total = activeResult?.total ?? 0;
  const pageSize = activeResult?.pageSize ?? 20;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const stats = result?.stats;
  const filterCount = [city, tag, email !== "all", lastOrder !== "all"].filter(Boolean).length;
  const hasFilters = Boolean(search.trim()) || filter !== "all" || filterCount > 0;

  // The panel keeps the customer it shows until the person picks another or
  // the list changes. A typed note keeps it open even then.
  const panelList = useRef("");
  useEffect(() => {
    if (!activeResult) return;
    const first = panelList.current === "";
    const sameList = panelList.current === queryKey;
    panelList.current = queryKey;
    const listed = activeResult.customers.some((customer) => customer.id === picked);
    setSelectedId((current) => {
      if (current && (sameList || panelDirty.current)) return current;
      return (listed || (first && picked) ? picked : activeResult.customers[0]?.id) ?? null;
    });
    // `picked` is read when a list arrives; choosing a row sets the panel itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeResult, queryKey]);

  const openCustomer = (customer: DashboardCustomerListItem) => {
    if (pending) return;
    if (!wide) {
      navigate(`/dashboard/customers/${customer.id}`);
      return;
    }
    if (customer.id === selectedId) return;
    if (panelDirty.current && !window.confirm(t("Discard unsaved changes?"))) return;
    setSelectedId(customer.id);
    setPicked(customer.id);
  };

  const clearFilters = () => {
    setSearch("");
    setFilter("all");
    setCity("");
    setTag("");
    setEmail("all");
    setLastOrder("all");
    setPage(1);
  };
  /** Every change of what the list shows starts again at its first page. */
  const change =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  const exportCustomers = async () => {
    setExporting(true);
    try {
      const { customers: rows, total: matching } = await listDashboardCustomersForExport({
        search,
        filter,
        sort,
        ...details,
      });
      downloadCsv(`space-call-customers-${new Date().toISOString().slice(0, 10)}.csv`, [
        [
          "Name",
          "Phone",
          "Email",
          "City",
          "Address",
          "Tags",
          "VIP",
          "Blocked",
          "Orders",
          "Total spent (USD)",
          "Last order",
          "Customer since",
        ],
        ...rows.map((customer) => [
          customer.name,
          customer.phone,
          customer.email ?? "",
          customer.city ?? "",
          customer.defaultAddress ?? "",
          customer.tags.join(", "),
          customer.isVip ? "Yes" : "No",
          customer.isBlocked ? "Yes" : "No",
          customer.totalOrders,
          customer.totalSpent,
          customer.lastOrderAt ?? "",
          customer.createdAt,
        ]),
      ]);
      if (rows.length < matching)
        toast.info(
          ar
            ? `الملف فيه أول ${rows.length} عميل من أصل ${matching}. ضيّق الفلاتر لتصدّر الباقي.`
            : `The file holds the first ${rows.length} of ${matching} customers. Narrow the filters to export the rest.`,
        );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Customers export failed.");
    } finally {
      setExporting(false);
    }
  };

  const sortOptions: { value: DashboardCustomerSort; label: string }[] = [
    { value: "spent", label: ar ? "الأكثر إنفاقاً" : "Top spenders" },
    { value: "orders", label: ar ? "الأكثر طلبات" : "Most orders" },
    { value: "recent", label: ar ? "آخر طلب" : "Latest order" },
    { value: "newest", label: ar ? "الأجدد" : "Newest" },
    { value: "name", label: ar ? "الاسم" : "By name" },
  ];
  const everything = ar ? "الكل" : "All";
  const field = <T extends string>(
    label: string,
    value: T,
    options: { value: T; label: string }[],
    set: (value: T) => void,
    className = "",
  ) => (
    <label className={`sc-field-line ${className}`}>
      <span>{label}</span>
      <select value={value} onChange={(event) => set(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
  /** The names in use, and the chosen one even when no customer has it any more. */
  const names = (used: string[] | undefined, chosen: string) => [
    { value: "", label: everything },
    ...[...new Set([...(used ?? []), ...(chosen ? [chosen] : [])])].map((name) => ({
      value: name,
      label: name,
    })),
  ];
  const repeatShare = stats?.total ? Math.round((stats.repeat / stats.total) * 100) : null;
  const lastOrderLabel = (customer: DashboardCustomerListItem) =>
    customer.lastOrderAt ? formatDayMonth(customer.lastOrderAt, lang) : "—";
  const orderCount = (count: number) =>
    ar ? `${count} طلب` : `${count} ${count === 1 ? "order" : "orders"}`;
  const searchName = t("Search name, phone, email or city");

  return (
    <div className="sc-page has-late-actions sc-customers">
      <PageHeader
        eyebrow="Commerce / Customers"
        title="Customers"
        description="Customer profiles, order history and lifetime value."
        count={stats?.total}
      >
        {role === "admin" ? (
          <button
            type="button"
            className="sc-btn is-ghost"
            disabled={pending || exporting || !total}
            aria-busy={exporting}
            onClick={() => void exportCustomers()}
          >
            {exporting ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <Download aria-hidden="true" />
            )}
            {t("Export")}
          </button>
        ) : null}
        <CreateCustomer onCreated={(id) => navigate(`/dashboard/customers/${id}`)} />
      </PageHeader>

      <dl
        className="sc-figures sc-only-wide"
        aria-label={ar ? "ملخص العملاء" : "Customers summary"}
      >
        <div className="sc-figure">
          <dt>{t("All customers")}</dt>
          <dd>{stats?.total ?? "—"}</dd>
        </div>
        <div className="sc-figure">
          <dt>{ar ? "رجعوا اشتروا" : "Bought again"}</dt>
          <dd>
            {stats?.repeat ?? "—"}
            {repeatShare === null ? null : (
              <small>
                <bdi dir="ltr">{repeatShare}%</bdi>
              </small>
            )}
          </dd>
        </div>
        <div className="sc-figure">
          <dt>{t("Avg. lifetime value")}</dt>
          <dd>
            <bdi dir="ltr">{stats ? formatMoney(stats.averageLifetimeValue) : "—"}</bdi>
          </dd>
        </div>
        <div className="sc-figure">
          <dt>{ar ? "محظورين" : "Blocked"}</dt>
          <dd>{stats?.blocked ?? "—"}</dd>
        </div>
      </dl>

      <div className="sc-tabs-row">
        <ListStatusTabs<DashboardCustomerFilter>
          label="Customer status"
          value={filter}
          disabled={pending && !stats}
          onChange={change(setFilter)}
          tabs={[
            { value: "all", label: ar ? "الكل" : "All customers", count: stats?.total ?? null },
            { value: "vip", label: ar ? "مميزون" : "VIP customers", count: stats?.vip ?? null },
            {
              value: "repeat",
              label: ar ? "رجعوا اشتروا" : "Bought again",
              count: stats?.repeat ?? null,
            },
            {
              value: "blocked",
              label: ar ? "محظورون" : "Blocked customers",
              count: stats?.blocked ?? null,
            },
          ]}
        />
      </div>

      <div className="sc-tools">
        <label className="sc-search">
          <span className="sr-only">{searchName}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => change(setSearch)(event.target.value)}
            placeholder={ar ? (phone ? "الاسم أو الهاتف" : "الاسم، الهاتف أو الإيميل") : searchName}
          />
        </label>
        <FilterPanel label={ar ? "فلترة" : "Filters"} count={filterCount}>
          {field(
            ar ? "الترتيب" : "Sort by",
            sort,
            sortOptions,
            change(setSort),
            "sc-customers-only-narrow",
          )}
          {field(ar ? "المدينة" : "City", city, names(stats?.cities, city), change(setCity))}
          {field(ar ? "الوسم" : "Tag", tag, names(stats?.tags, tag), change(setTag))}
          {field(
            t("Last order"),
            lastOrder,
            [
              { value: "all", label: everything },
              { value: "30", label: ar ? "آخر 30 يوم" : "Last 30 days" },
              { value: "90", label: ar ? "آخر 90 يوم" : "Last 90 days" },
              { value: "older", label: ar ? "من أكتر من 90 يوم" : "More than 90 days ago" },
              { value: "never", label: ar ? "ولا طلب" : "No orders" },
            ],
            change(setLastOrder),
          )}
          {field(
            t("Email"),
            email,
            [
              { value: "all", label: everything },
              { value: "with", label: ar ? "عندهم إيميل" : "With an email" },
              { value: "without", label: ar ? "بلا إيميل" : "Without an email" },
            ],
            change(setEmail),
          )}
          {hasFilters ? (
            <button type="button" className="sc-link" onClick={clearFilters}>
              {t("Clear filters")}
            </button>
          ) : null}
        </FilterPanel>
        <div className="sc-only-wide">
          <FilterSelect
            label={ar ? "ترتيب العملاء" : "Sort customers"}
            value={sort}
            options={sortOptions}
            onChange={change(setSort)}
          />
        </div>
      </div>

      {error ? (
        <div className="sc-notice" data-tone="bad" role="alert">
          <span className="grow break-words">{localizeMessage(error, lang)}</span>
          <button
            type="button"
            className="sc-btn"
            disabled={pending}
            onClick={() => void load(true)}
          >
            {t("Retry")}
          </button>
        </div>
      ) : null}

      <div
        aria-busy={pending}
        className={`sc-split${wide && selectedId ? " has-side" : ""}`}
        data-updating={(pending && Boolean(result)) || undefined}
      >
        <div className="min-w-0">
          {pending ? (
            <span className="sr-only" role="status">
              {ar ? "جارٍ تحميل العملاء…" : "Loading customers…"}
            </span>
          ) : null}
          <div className="sc-box sc-table-box">
            {pending && !result ? (
              <div className="sc-customers-skeleton" aria-hidden="true">
                {Array.from({ length: 5 }, (_, index) => (
                  <div key={index} className="animate-pulse">
                    <i />
                    <span />
                    <span />
                  </div>
                ))}
              </div>
            ) : customers.length ? (
              phone ? (
                <ul className="sc-customer-rows">
                  {customers.map((customer) => (
                    <li key={customer.id}>
                      <button
                        type="button"
                        aria-disabled={pending || undefined}
                        onClick={() => openCustomer(customer)}
                      >
                        <CustomerAvatar name={customer.name} size={40} />
                        <span className="grow">
                          <span className="sc-customer-line">
                            <span className="grow sc-one-line sc-customer-row-name">
                              <bdi>{customer.name}</bdi>
                            </span>
                            <bdi dir="ltr" className="sc-customer-row-name">
                              {formatMoney(customer.totalSpent)}
                            </bdi>
                          </span>
                          <span className="sc-customer-line">
                            <span className="grow sc-sub-line">
                              {orderCount(customer.totalOrders)} · {t("Last order")}{" "}
                              {lastOrderLabel(customer)}
                            </span>
                            {customer.isBlocked ? (
                              <BlockedPill />
                            ) : (
                              <CustomerTags
                                isVip={customer.isVip}
                                tags={customer.isVip ? [] : customer.tags.slice(0, 1)}
                              />
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="overflow-x-auto">
                  <table className="sc-table">
                    <thead>
                      <tr>
                        <th>{t("Customer")}</th>
                        <th>{t("Orders")}</th>
                        <th>{ar ? "الإنفاق" : t("Total spent")}</th>
                        <th>{t("Last order")}</th>
                        <th>{t("Tags")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customers.map((customer) => (
                        <tr
                          key={customer.id}
                          data-open
                          aria-selected={wide ? customer.id === selectedId : undefined}
                          onClick={() => openCustomer(customer)}
                        >
                          <td className="sc-customer-cell">
                            <span className="sc-side-row">
                              <CustomerAvatar name={customer.name} />
                              <span className="min-w-0">
                                <button
                                  type="button"
                                  className="sc-row-button"
                                  aria-disabled={pending || undefined}
                                  title={customer.email || t("No email")}
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openCustomer(customer);
                                  }}
                                >
                                  <bdi>{customer.name}</bdi>
                                </button>
                                <span className="sc-sub-line">
                                  <bdi dir="ltr">{phoneLabel(customer.phone)}</bdi>
                                </span>
                              </span>
                              {customer.isBlocked ? <BlockedPill /> : null}
                            </span>
                          </td>
                          <td>{customer.totalOrders}</td>
                          <td className="sc-strong whitespace-nowrap">
                            <bdi dir="ltr">{formatMoney(customer.totalSpent)}</bdi>
                          </td>
                          <td
                            className="sc-ink2 whitespace-nowrap"
                            title={
                              customer.lastOrderAt
                                ? formatDate(customer.lastOrderAt, lang)
                                : undefined
                            }
                          >
                            {lastOrderLabel(customer)}
                          </td>
                          <td>
                            <span className="sc-customer-tags">
                              <CustomerTags isVip={customer.isVip} tags={customer.tags} max={2} />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : !error ? (
              <div className="sc-empty">
                <Users className="size-8" aria-hidden="true" />
                <div>
                  <p className="sc-strong text-foreground">
                    {hasFilters ? t("No customers match these filters.") : t("No customers yet.")}
                  </p>
                  <p className="sc-muted">
                    {t(
                      "Customers are created automatically from orders, or you can add one manually.",
                    )}
                  </p>
                </div>
                {hasFilters ? (
                  <button type="button" className="sc-btn" onClick={clearFilters}>
                    {t("Clear filters")}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="sc-foot mt-3">
            <span>
              {t("Showing")} {total ? (page - 1) * pageSize + 1 : 0}–
              {Math.min(page * pageSize, total)} {t("of")} {total}
            </span>
            <button
              type="button"
              className="sc-btn is-ghost"
              disabled={pending}
              onClick={() => {
                void load(true);
                setPanelRefresh((count) => count + 1);
              }}
            >
              <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
              {refreshing ? t("Refreshing…") : t("Refresh")}
            </button>
            {totalPages > 1 ? (
              <div className="sc-foot-end">
                <span>
                  {t("Page")} {page} {t("of")} {totalPages}
                </span>
                <button
                  type="button"
                  aria-label={t("Previous page")}
                  disabled={pending || page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="sc-btn is-icon"
                >
                  <ChevronLeft className="dashboard-directional" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={t("Next page")}
                  disabled={pending || page >= totalPages}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  className="sc-btn is-icon"
                >
                  <ChevronRight className="dashboard-directional" aria-hidden="true" />
                </button>
              </div>
            ) : null}
            {/* Phones have no row of figures; the average stands here. */}
            <span className="sc-customers-only-narrow">
              {t("Avg. lifetime value")}:{" "}
              <bdi dir="ltr" className="sc-strong text-foreground">
                {stats ? formatMoney(stats.averageLifetimeValue) : "—"}
              </bdi>
            </span>
          </div>
          <div className="mt-2">
            <DashboardListViews
              scope="customers"
              keys={["filter", "sort", "city", "tag", "email", "last"]}
            />
          </div>
        </div>

        {wide && selectedId ? (
          <CustomerSidePanel
            customerId={selectedId}
            refreshKey={panelRefresh}
            onOpenFull={(id) => navigate(`/dashboard/customers/${id}`)}
            onOpenOrder={(id) => navigate(`/dashboard/orders/${id}`)}
            onOpenMessages={(account) =>
              navigate(`/dashboard/messages?customer=${encodeURIComponent(account)}`)
            }
            onDirtyChange={(dirty) => {
              panelDirty.current = dirty;
            }}
            onChanged={() => void load(false)}
          />
        ) : null}
      </div>
    </div>
  );
}

/** The "new customer" button with its dialog; the new record opens when it is saved. */
function CreateCustomer({ onCreated }: { onCreated: (customerId: string) => void }) {
  const { t, lang } = useLanguage();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const lock = useRef(false);
  const mounted = useRef(true);
  const formId = useId();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const dirty =
    open && Object.values(draft).some((value) => (Array.isArray(value) ? value.length : value));
  const markSaved = useDashboardUnsavedChanges(dirty);
  const set =
    <K extends keyof typeof EMPTY_DRAFT>(key: K) =>
    (value: (typeof EMPTY_DRAFT)[K]) =>
      setDraft((current) => ({ ...current, [key]: value }));
  const close = () => {
    if (lock.current) return;
    if (dirty && !window.confirm(t("Discard unsaved changes?"))) return;
    setOpen(false);
    setDraft(EMPTY_DRAFT);
  };

  const create = async () => {
    if (lock.current) return;
    if (draft.name.trim().length < 2 || draft.phone.replace(/\D/g, "").length < 6) {
      toast.error("Enter a valid customer name and phone.");
      return;
    }
    lock.current = true;
    setCreating(true);
    try {
      const customer = await createDashboardCustomer(draft);
      if (!mounted.current) return;
      if (!customer) throw new Error(t("Customer creation could not be confirmed."));
      toast.success(t("Customer created."));
      markSaved();
      setOpen(false);
      setDraft(EMPTY_DRAFT);
      onCreated(customer.id);
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : t("Customer creation failed."));
    } finally {
      lock.current = false;
      if (mounted.current) setCreating(false);
    }
  };

  return (
    <>
      <button type="button" className="sc-btn is-primary" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        {lang === "ar" ? "عميل جديد" : t("Add customer")}
      </button>
      {open ? (
        <Dialog
          title={lang === "ar" ? "عميل جديد" : t("Add customer")}
          busy={creating}
          typed={dirty}
          onClose={close}
          footer={
            <>
              <button type="button" className="sc-btn" disabled={creating} onClick={close}>
                {t("Cancel")}
              </button>
              <button type="submit" form={formId} className="sc-btn is-primary" disabled={creating}>
                {creating ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {t("Create customer")}
              </button>
            </>
          }
        >
          <form
            id={formId}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <fieldset disabled={creating} className="sc-customer-form">
              <CustomerField
                label={t("Name")}
                value={draft.name}
                onChange={set("name")}
                autoComplete="name"
              />
              <CustomerField
                label={t("Phone")}
                type="tel"
                ltr
                value={draft.phone}
                onChange={set("phone")}
                autoComplete="tel"
              />
              <CustomerField
                label={t("Email")}
                type="email"
                ltr
                value={draft.email}
                onChange={set("email")}
                autoComplete="email"
              />
              <CustomerField label={t("City")} value={draft.city} onChange={set("city")} />
              <CustomerField
                label={t("Address")}
                wide
                value={draft.defaultAddress}
                onChange={set("defaultAddress")}
              />
              <div className="sc-customer-field is-wide">
                <span className="sc-customer-field-name">{t("Tags")}</span>
                <CustomerTagEditor tags={draft.tags} onChange={set("tags")} />
              </div>
              <CustomerNote
                label={t("Internal notes")}
                value={draft.internalNotes}
                onChange={set("internalNotes")}
              />
              <label className="sc-customer-check">
                <input
                  type="checkbox"
                  className="sc-check"
                  checked={draft.isVip}
                  onChange={(event) => set("isVip")(event.target.checked)}
                />
                {t("VIP customer")}
              </label>
              <label className="sc-customer-check">
                <input
                  type="checkbox"
                  className="sc-check"
                  checked={draft.isBlocked}
                  onChange={(event) => set("isBlocked")(event.target.checked)}
                />
                {t("Block customer")}
              </label>
            </fieldset>
          </form>
        </Dialog>
      ) : null}
    </>
  );
}
