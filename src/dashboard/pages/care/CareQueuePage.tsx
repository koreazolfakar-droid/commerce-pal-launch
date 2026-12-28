import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ClipboardPlus,
  Loader2,
  RefreshCw,
  Search,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { Link, useLocation } from "wouter";

import DashboardResponsiveTable from "@/dashboard/components/DashboardResponsiveTable";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { CarePriorityBadge, CareStatusBadge } from "@/dashboard/components/care/CareBadges";
import { CareGate } from "@/dashboard/components/care/CareGate";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import {
  CARE_HREFS,
  CARE_TABS,
  canUseCareArea,
  careDeviceLabel,
  careRepairHref,
  hasCareCapability,
  statusesForTab,
  type CareTab,
} from "@/dashboard/care/domain";
import { CARE_PRIORITIES, type CarePriority } from "@/dashboard/care/intake";
import { CARE_PRIORITY_LABELS, CARE_SORT_LABELS, CARE_TAB_LABELS } from "@/dashboard/care/labels";
import { careErrorMessage } from "@/dashboard/care/messages";
import {
  CareError,
  countCareTabs,
  getCareSettings,
  listCareRepairs,
  listCareStaff,
  loadCareCatalog,
  type CareCategory,
  type CareRepairPage,
  type CareSort,
} from "@/dashboard/data/care";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useCareText } from "@/dashboard/care/useCareText";

const PAGE_SIZE = 25;
const PRIORITY_FILTERS = ["", ...CARE_PRIORITIES] as const;
const SORTS: CareSort[] = ["created_desc", "created_asc", "updated_desc", "priority"];

export default function CareQueuePage() {
  return (
    <CareGate area="queue">
      <CareQueue />
    </CareGate>
  );
}

function CareQueue() {
  const { t, lang } = useCareText();
  const locale = lang === "ar" ? "ar" : "en-US";
  const [, navigate] = useLocation();
  const { capabilities } = useCareAccess();
  const [tab, setTab] = useDashboardQueryState<CareTab>("tab", "active", CARE_TABS);
  const [search, setSearch] = useDashboardQueryState<string>("search", "");
  const [priority, setPriority] = useDashboardQueryState<string>("priority", "", PRIORITY_FILTERS);
  const [category, setCategory] = useDashboardQueryState<string>("category", "");
  const [from, setFrom] = useDashboardQueryState<string>("from", "");
  const [to, setTo] = useDashboardQueryState<string>("to", "");
  const [sort, setSort] = useDashboardQueryState<CareSort>("sort", "created_desc", SORTS);
  const [page, setPage] = useDashboardQueryState<number>("page", 1);

  const [result, setResult] = useState<CareRepairPage | null>(null);
  const [resultKey, setResultKey] = useState("");
  const [counts, setCounts] = useState<Partial<Record<CareTab, number>>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [categories, setCategories] = useState<CareCategory[]>([]);
  const [staffNames, setStaffNames] = useState<Map<string, string> | null>(null);
  const [careEnabled, setCareEnabled] = useState<boolean | null>(null);
  const requestVersion = useRef(0);

  const filters = useMemo(
    () => ({
      search,
      priority: (priority || null) as CarePriority | null,
      categoryId: category || null,
      from,
      to,
    }),
    [category, from, priority, search, to],
  );
  const queryKey = JSON.stringify([tab, filters, sort, page]);
  const currentKey = useRef(queryKey);
  currentKey.current = queryKey;

  // Reference data: categories for the filter, names for assigned technicians
  // (only staff who may read the team list get names) and the on/off switch.
  useEffect(() => {
    let active = true;
    void loadCareCatalog()
      .then((catalog) => active && setCategories(catalog.categories))
      .catch(() => undefined);
    void listCareStaff()
      .then(
        (staff) => active && setStaffNames(new Map(staff.map((m) => [m.user_id, m.display_name]))),
      )
      .catch(() => active && setStaffNames(null));
    void getCareSettings()
      .then((settings) => active && setCareEnabled(settings?.care_enabled ?? null))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const load = useCallback(
    async (manual = false) => {
      const version = ++requestVersion.current;
      const requested = queryKey;
      if (manual) setRefreshing(true);
      else setLoading(true);
      try {
        const [list, totals] = await Promise.all([
          listCareRepairs({ ...filters, statuses: statusesForTab(tab), sort }, page, PAGE_SIZE),
          countCareTabs(CARE_TABS, filters),
        ]);
        if (version !== requestVersion.current || currentKey.current !== requested) return;
        const lastPage = Math.max(1, Math.ceil(list.total / PAGE_SIZE));
        if (page > lastPage) {
          setPage(lastPage);
          return;
        }
        setResult(list);
        setResultKey(requested);
        setCounts(totals);
        setError("");
        if (manual) toast.success(t("Repairs refreshed."));
      } catch (cause) {
        if (version !== requestVersion.current || currentKey.current !== requested) return;
        const code = cause instanceof CareError ? cause.code : "care_unexpected";
        const message = careErrorMessage(code, lang);
        setError(message);
        if (manual) toast.error(message);
      } finally {
        if (version === requestVersion.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [filters, lang, page, queryKey, setPage, sort, t, tab],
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

  const active = resultKey === queryKey ? result : null;
  const rows = active?.rows ?? [];
  const pending = loading || refreshing || (!active && !error);
  const totalPages = Math.max(1, Math.ceil((active?.total ?? 0) / PAGE_SIZE));
  const filtered = Boolean(search || priority || category || from || to);
  const canReceive = canUseCareArea(capabilities, "intake");
  const isCareAdmin = hasCareCapability(capabilities, "care.admin");
  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString(locale, { year: "numeric", month: "short", day: "numeric" });
  const technician = (id: string | null) => (!id ? "—" : (staffNames?.get(id) ?? t("Assigned")));
  const resetPage = () => setPage(1);

  return (
    <div>
      <PageHeader
        eyebrow="Care / Repairs"
        title="Repairs queue"
        description="Every device in for service, by stage."
      >
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="dashboard-button"
        >
          <RefreshCw
            className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          {t("Refresh")}
        </button>
        {canReceive ? (
          <Link href={CARE_HREFS.intake} className="dashboard-button dashboard-button-primary">
            <ClipboardPlus className="size-4" aria-hidden="true" />
            {t("Receive a device")}
          </Link>
        ) : null}
      </PageHeader>

      {careEnabled === false ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            {t(
              "Repair intake is switched off. Staff cannot receive devices until it is turned on.",
            )}
          </span>
          {isCareAdmin ? (
            <Link href={CARE_HREFS.settings} className="dashboard-button">
              {t("Open repair settings")}
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="dashboard-catalog-panel overflow-hidden rounded-2xl border border-border bg-card">
        <div
          role="tablist"
          aria-label={t("Repair stages")}
          className="flex gap-1 overflow-x-auto border-b border-border px-3 pt-3 scrollbar-none"
        >
          {CARE_TABS.map((value) => {
            const selected = tab === value;
            const count = counts[value];
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => {
                  setTab(value);
                  resetPage();
                }}
                className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3 pb-3 pt-1 text-[12px] font-semibold ${
                  selected
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                {t(CARE_TAB_LABELS[value])}
                <span
                  data-count
                  className="min-w-6 rounded-full bg-muted px-1.5 py-0.5 text-center text-[10px] tabular-nums text-muted-foreground"
                >
                  {count === undefined ? "–" : count.toLocaleString(locale)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="grid gap-3 border-b border-border p-4 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))] xl:grid-cols-[minmax(0,1.6fr)_repeat(3,minmax(0,1fr))_repeat(2,minmax(0,1.25fr))]">
          <div className="relative min-w-0 md:col-span-4 xl:col-span-1">
            <Search
              className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                resetPage();
              }}
              maxLength={120}
              aria-label={t("Search repairs")}
              placeholder={t("Reference, name, phone, serial or IMEI")}
              className="h-10 w-full rounded-xl border border-border bg-background ps-9 pe-3 text-[12px] outline-none focus:border-indigo-400"
            />
          </div>
          <select
            aria-label={t("Priority")}
            value={priority}
            onChange={(event) => {
              setPriority(event.target.value);
              resetPage();
            }}
            className="h-10 min-w-0 rounded-xl border border-border bg-background px-3 text-[12px] font-semibold text-foreground"
          >
            <option value="">{t("All priorities")}</option>
            {CARE_PRIORITIES.map((value) => (
              <option key={value} value={value}>
                {t(CARE_PRIORITY_LABELS[value])}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Device category")}
            value={category}
            onChange={(event) => {
              setCategory(event.target.value);
              resetPage();
            }}
            className="h-10 min-w-0 rounded-xl border border-border bg-background px-3 text-[12px] font-semibold text-foreground"
          >
            <option value="">{t("All categories")}</option>
            {categories.map((item) => (
              <option key={item.id} value={item.id}>
                {lang === "ar" ? item.name_ar : item.name_en}
              </option>
            ))}
          </select>
          <select
            aria-label={t("Sort repairs")}
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as CareSort);
              resetPage();
            }}
            className="h-10 min-w-0 rounded-xl border border-border bg-background px-3 text-[12px] font-semibold text-foreground"
          >
            {SORTS.map((value) => (
              <option key={value} value={value}>
                {t(CARE_SORT_LABELS[value])}
              </option>
            ))}
          </select>
          <label className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
            <span className="shrink-0">{t("From")}</span>
            <input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => {
                setFrom(event.target.value);
                resetPage();
              }}
              className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-2 text-[12px] text-foreground"
            />
          </label>
          <label className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
            <span className="shrink-0">{t("To")}</span>
            <input
              type="date"
              value={to}
              min={from || undefined}
              onChange={(event) => {
                setTo(event.target.value);
                resetPage();
              }}
              className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-background px-2 text-[12px] text-foreground"
            />
          </label>
        </div>

        {pending ? (
          <div
            role="status"
            className="flex items-center gap-2 border-b border-border px-5 py-4 text-sm text-muted-foreground"
          >
            <Loader2 className="size-4 animate-spin text-primary" aria-hidden="true" />
            {t("Loading repairs…")}
          </div>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-amber-50 px-5 py-4 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
          >
            <span className="min-w-0 flex-1 break-words">{error}</span>
            <button
              type="button"
              disabled={pending}
              onClick={() => void load(true)}
              className="dashboard-button"
            >
              {t("Retry")}
            </button>
          </div>
        ) : null}

        <div className="overflow-x-auto" aria-busy={pending}>
          <DashboardResponsiveTable>
            <table className="w-full min-w-[880px] text-start">
              <thead className="bg-muted/40">
                <tr className="border-b border-border text-[10px] uppercase tracking-[.12em] text-slate-400">
                  <th className="px-5 py-3 text-start">{t("Reference")}</th>
                  <th className="px-3 py-3 text-start">{t("Device")}</th>
                  <th className="px-3 py-3 text-start">{t("Customer")}</th>
                  <th className="px-3 py-3 text-start">{t("Status")}</th>
                  <th className="px-3 py-3 text-start">{t("Priority")}</th>
                  <th className="px-3 py-3 text-start">{t("Technician")}</th>
                  <th className="px-5 py-3 text-start">{t("Created on")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => navigate(careRepairHref(row.id))}
                    className="cursor-pointer border-b border-border hover:bg-muted max-md:!grid-cols-1"
                  >
                    <td className="px-5 py-4">
                      <Link
                        href={careRepairHref(row.id)}
                        onClick={(event) => event.stopPropagation()}
                        className="whitespace-nowrap font-mono text-[12px] font-bold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        dir="ltr"
                      >
                        {row.reference}
                      </Link>
                    </td>
                    <td className="px-3 py-4 text-[12px] font-semibold text-foreground md:max-w-[240px]">
                      <span className="line-clamp-2 break-words">
                        {careDeviceLabel(row.device, lang)}
                      </span>
                    </td>
                    <td className="px-3 py-4 text-[12px] text-muted-foreground md:max-w-[200px]">
                      <span className="line-clamp-2 break-words">{row.contact_name}</span>
                    </td>
                    <td className="px-3 py-4">
                      <CareStatusBadge status={row.status} />
                    </td>
                    <td className="px-3 py-4">
                      <CarePriorityBadge priority={row.priority} />
                    </td>
                    <td className="px-3 py-4 text-[12px] text-muted-foreground">
                      {technician(row.assigned_technician_id)}
                    </td>
                    <td className="px-5 py-4 text-[11px] text-muted-foreground">
                      {formatDate(row.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DashboardResponsiveTable>
        </div>

        {!rows.length && !pending && !error ? (
          <div className="px-6 py-14 text-center">
            <Wrench className="mx-auto size-8 text-slate-300" aria-hidden="true" />
            <div className="mt-3 text-sm font-bold text-foreground">
              {filtered ? t("No repairs match these filters.") : t("No repairs at this stage.")}
            </div>
            <div className="mx-auto mt-1 max-w-md text-[12px] text-muted-foreground">
              {t("Devices received at the counter and customer requests appear here.")}
            </div>
            {filtered ? (
              <button
                type="button"
                className="dashboard-button mt-4"
                onClick={() => {
                  setSearch("");
                  setPriority("");
                  setCategory("");
                  setFrom("");
                  setTo("");
                  resetPage();
                }}
              >
                {t("Clear filters")}
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3">
          <span className="text-[11px] text-muted-foreground">
            {t("Page")} {page.toLocaleString(locale)} / {totalPages.toLocaleString(locale)} ·{" "}
            {(active?.total ?? 0).toLocaleString(locale)} {t("repairs")}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={t("Previous page")}
              disabled={pending || page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              className="dashboard-button"
            >
              <ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={t("Next page")}
              disabled={pending || page >= totalPages}
              onClick={() => setPage((value) => value + 1)}
              className="dashboard-button"
            >
              <ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
