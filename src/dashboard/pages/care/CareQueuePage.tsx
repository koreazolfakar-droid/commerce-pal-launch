import FilterPanel from "@/dashboard/components/page/FilterPanel";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import { CareNotice } from "@/dashboard/components/care/CareNotice";
import { dashboardLocale } from "@/dashboard/lib/format";
import {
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
  const locale = dashboardLocale(lang);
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
  const filterCount = [priority, category, from, to].filter(Boolean).length;
  const clearFilters = () => {
    setSearch("");
    setPriority("");
    setCategory("");
    setFrom("");
    setTo("");
    resetPage();
  };

  return (
    <div className="sc-page" aria-busy={pending}>
      <PageHeader eyebrow="Care / Repairs" title="Repairs queue" count={counts.all}>
        <button
          type="button"
          onClick={() => void load(true)}
          disabled={pending}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
          {t("Refresh")}
        </button>
        {canReceive ? (
          <Link href={CARE_HREFS.intake} className="sc-btn is-primary">
            <ClipboardPlus aria-hidden="true" />
            {t("Receive a device")}
          </Link>
        ) : null}
      </PageHeader>

      {careEnabled === false ? (
        <CareNotice
          action={
            isCareAdmin ? (
              <Link href={CARE_HREFS.settings} className="sc-link">
                {t("Open repair settings")}
              </Link>
            ) : null
          }
        >
          {t("Repair intake is switched off. Staff cannot receive devices until it is turned on.")}
        </CareNotice>
      ) : null}

      <div role="tablist" aria-label={t("Repair stages")} className="cr-tabs">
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
              className={`sc-list-tab${selected ? " is-active" : ""}`}
            >
              {t(CARE_TAB_LABELS[value])}
              <span data-count className="sc-list-tab-count">
                {count === undefined ? "–" : count.toLocaleString(locale)}
              </span>
            </button>
          );
        })}
      </div>

      <div className="sc-tools">
        <label className="sc-search">
          <span className="sr-only">{t("Search repairs")}</span>
          <Search aria-hidden="true" />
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
          />
        </label>
        <FilterPanel label={t("Filters")} count={filterCount}>
          <label className="sc-field-line">
            <span>{t("Priority")}</span>
            <select
              aria-label={t("Priority")}
              value={priority}
              onChange={(event) => {
                setPriority(event.target.value);
                resetPage();
              }}
            >
              <option value="">{t("All priorities")}</option>
              {CARE_PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {t(CARE_PRIORITY_LABELS[value])}
                </option>
              ))}
            </select>
          </label>
          <label className="sc-field-line">
            <span>{t("Device category")}</span>
            <select
              aria-label={t("Device category")}
              value={category}
              onChange={(event) => {
                setCategory(event.target.value);
                resetPage();
              }}
            >
              <option value="">{t("All categories")}</option>
              {categories.map((item) => (
                <option key={item.id} value={item.id}>
                  {lang === "ar" ? item.name_ar : item.name_en}
                </option>
              ))}
            </select>
          </label>
          <label className="sc-field-line">
            <span>{t("From")}</span>
            <input
              type="date"
              className="cr-input"
              value={from}
              max={to || undefined}
              onChange={(event) => {
                setFrom(event.target.value);
                resetPage();
              }}
            />
          </label>
          <label className="sc-field-line">
            <span>{t("To")}</span>
            <input
              type="date"
              className="cr-input"
              value={to}
              min={from || undefined}
              onChange={(event) => {
                setTo(event.target.value);
                resetPage();
              }}
            />
          </label>
          <label className="sc-field-line cr-only-phone">
            <span>{t("Sort repairs")}</span>
            <select
              aria-label={t("Sort repairs")}
              value={sort}
              onChange={(event) => {
                setSort(event.target.value as CareSort);
                resetPage();
              }}
            >
              {SORTS.map((value) => (
                <option key={value} value={value}>
                  {t(CARE_SORT_LABELS[value])}
                </option>
              ))}
            </select>
          </label>
          {filterCount ? (
            <button type="button" className="sc-btn" onClick={clearFilters}>
              {t("Clear filters")}
            </button>
          ) : null}
        </FilterPanel>
        <div className="sc-only-wide">
          <FilterSelect
            label={t("Sort repairs")}
            value={sort}
            options={SORTS.map((value) => ({ value, label: t(CARE_SORT_LABELS[value]) }))}
            onChange={(value) => {
              setSort(value);
              resetPage();
            }}
          />
        </div>
      </div>

      {error ? (
        <CareNotice
          tone="bad"
          action={
            <button
              type="button"
              disabled={pending}
              onClick={() => void load(true)}
              className="sc-link"
            >
              {t("Retry")}
            </button>
          }
        >
          {error}
        </CareNotice>
      ) : null}
      {pending ? (
        <p role="status" className={rows.length ? "sr-only" : "sc-box cr-loading"}>
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {t("Loading repairs…")}
        </p>
      ) : null}

      {rows.length ? (
        <div className="sc-box sc-table-box cr-edge">
          <div className="hidden overflow-x-auto lg:block">
            <table className="sc-table">
              <thead>
                <tr>
                  <th scope="col">{t("Reference")}</th>
                  <th scope="col">{t("Device")}</th>
                  <th scope="col">{t("Customer")}</th>
                  <th scope="col">{t("Status")}</th>
                  <th scope="col">{t("Priority")}</th>
                  <th scope="col">{t("Technician")}</th>
                  <th scope="col">{t("Created on")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} data-open onClick={() => navigate(careRepairHref(row.id))}>
                    <td>
                      <Link
                        href={careRepairHref(row.id)}
                        onClick={(event) => event.stopPropagation()}
                        className="sc-row-button w-fit"
                      >
                        <bdi dir="ltr">{row.reference}</bdi>
                      </Link>
                    </td>
                    <td className="max-w-[260px]">
                      <span className="line-clamp-2 break-words">
                        {careDeviceLabel(row.device, lang)}
                      </span>
                    </td>
                    <td className="max-w-[220px]">
                      <bdi className="line-clamp-2 break-words">{row.contact_name}</bdi>
                    </td>
                    <td>
                      <CareStatusBadge status={row.status} />
                    </td>
                    <td>
                      <CarePriorityBadge priority={row.priority} />
                    </td>
                    <td className="sc-ink2">
                      <bdi>{technician(row.assigned_technician_id)}</bdi>
                    </td>
                    <td className="sc-ink2 whitespace-nowrap">{formatDate(row.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="cr-rows lg:hidden">
            {rows.map((row) => (
              <li key={row.id}>
                <Link href={careRepairHref(row.id)}>
                  <span className="sc-card-row">
                    <span className="grow sc-one-line sc-strong">
                      <bdi>{careDeviceLabel(row.device, lang)}</bdi>
                    </span>
                    <CareStatusBadge status={row.status} />
                  </span>
                  <span className="sc-card-row mt-1">
                    <span className="grow sc-sub-line">
                      <bdi>{row.contact_name}</bdi> · <bdi dir="ltr">{row.reference}</bdi>
                      <br />
                      {formatDate(row.created_at)} ·{" "}
                      {row.assigned_technician_id ? (
                        <bdi>{technician(row.assigned_technician_id)}</bdi>
                      ) : (
                        t("Not assigned")
                      )}
                    </span>
                    <CarePriorityBadge priority={row.priority} />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {!rows.length && !pending && !error ? (
        <div className="sc-box sc-empty">
          <Wrench className="size-8" aria-hidden="true" />
          <div>
            <h2 className="sc-side-title">
              {filtered ? t("No repairs match these filters.") : t("No repairs at this stage.")}
            </h2>
            <p>{t("Devices received at the counter and customer requests appear here.")}</p>
          </div>
          {filtered ? (
            <button type="button" className="sc-btn" onClick={clearFilters}>
              {t("Clear filters")}
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="sc-foot">
        <span>
          {t("Page")} {page.toLocaleString(locale)} / {totalPages.toLocaleString(locale)} ·{" "}
          {(active?.total ?? 0).toLocaleString(locale)} {t("repairs")}
        </span>
        <div className="sc-foot-end">
          <button
            type="button"
            aria-label={t("Previous page")}
            disabled={pending || page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
            className="sc-btn is-icon"
          >
            <ChevronLeft className="dashboard-directional" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t("Next page")}
            disabled={pending || page >= totalPages}
            onClick={() => setPage((value) => value + 1)}
            className="sc-btn is-icon"
          >
            <ChevronRight className="dashboard-directional" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
