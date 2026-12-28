import "@/dashboard/styles/storefront.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import DashboardResponsiveTable from "@/dashboard/components/DashboardResponsiveTable";
import { Loader2, Pencil, Plus, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";

import {
  createDashboardNavigationItem,
  deleteDashboardNavigationItem,
  loadDashboardNavigationWorkspace,
  updateDashboardNavigationItem,
  type DashboardNavigationInput,
  type DashboardNavigationItem,
  type NavigationArea,
  type NavigationIconType,
} from "@/dashboard/data/navigation";

const EMPTY: DashboardNavigationInput = {
  area: "bottom",
  label: "",
  labelEn: "",
  labelAr: "",
  iconType: "lucide",
  iconValue: "House",
  href: "/",
  sortOrder: 10,
  isVisible: true,
};

const AREAS: NavigationArea[] = ["header", "bottom", "footer", "mobile_menu", "trust"];
const ICON_TYPES: NavigationIconType[] = ["lucide", "image", "svg", "none"];

export default function NavigationPage() {
  const { t, lang } = useLanguage();
  const [items, setItems] = useState<DashboardNavigationItem[]>([]);
  const [canDelete, setCanDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const operationLock = useRef(false);
  const requestVersion = useRef(0);
  const mounted = useRef(true);
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [area, setArea] = useDashboardQueryState<"all" | NavigationArea>("area", "all");
  const [editing, setEditing] = useState<DashboardNavigationItem | null>(null);
  const [draft, setDraft] = useState<DashboardNavigationInput>(EMPTY);
  const [modalOpen, setModalOpen] = useState(false);

  const formGuard = useDashboardFormGuard(modalOpen, draft, saving, () => setModalOpen(false));
  const modalRef = useDashboardModal(formGuard.close, modalOpen);

  const load = useCallback(async () => {
    if (operationLock.current) return;
    const request = ++requestVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      const workspace = await loadDashboardNavigationWorkspace();
      if (request !== requestVersion.current || !mounted.current) return;
      setItems(workspace.items);
      setCanDelete(workspace.role === "admin");
    } catch (cause) {
      if (request === requestVersion.current && mounted.current) {
        setLoadError(cause instanceof Error ? cause.message : "Navigation load failed.");
      }
    } finally {
      if (request === requestVersion.current && mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      requestVersion.current += 1;
    };
  }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      const matchesArea = area === "all" || item.area === area;
      const matchesQuery =
        !needle ||
        [item.label, item.labelEn, item.labelAr, item.href, item.iconValue]
          .join(" ")
          .toLowerCase()
          .includes(needle);
      return matchesArea && matchesQuery;
    });
  }, [area, items, query]);

  const openCreate = () => {
    if (operationLock.current || loading || loadError) return;
    setEditing(null);
    setDraft({ ...EMPTY, sortOrder: (items.length + 1) * 10 });
    setModalOpen(true);
  };

  const openEdit = (item: DashboardNavigationItem) => {
    if (operationLock.current || loading || loadError) return;
    setEditing(item);
    setDraft({
      area: item.area,
      label: item.label,
      labelEn: item.labelEn,
      labelAr: item.labelAr,
      iconType: item.iconType,
      iconValue: item.iconValue,
      href: item.href,
      sortOrder: item.sortOrder,
      isVisible: item.isVisible,
    });
    setModalOpen(true);
  };

  const save = async () => {
    if (operationLock.current || loading || loadError) return;
    operationLock.current = true;
    setSaving(true);
    try {
      const saved = editing
        ? await updateDashboardNavigationItem(editing.id, draft)
        : await createDashboardNavigationItem(draft);
      if (!mounted.current) return;
      setItems((current) =>
        [...current.filter((item) => item.id !== saved.id), saved].sort(
          (a, b) => a.area.localeCompare(b.area) || a.sortOrder - b.sortOrder,
        ),
      );
      formGuard.markSaved();
      setModalOpen(false);
      toast.success(editing ? "Navigation item updated." : "Navigation item created.");
    } catch (cause) {
      if (mounted.current) toast.error(cause instanceof Error ? cause.message : "Navigation save failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const remove = async (item: DashboardNavigationItem) => {
    if (operationLock.current || loading || loadError) return;
    if (!canDelete) return toast.error("Only admins can delete navigation items.");
    if (!window.confirm(localizeMessage(`Delete "${item.label}" from managed navigation?`))) return;
    operationLock.current = true;
    setSaving(true);
    try {
      await deleteDashboardNavigationItem(item.id);
      if (!mounted.current) return;
      setItems((current) => current.filter((row) => row.id !== item.id));
      toast.success("Navigation item deleted.");
    } catch (cause) {
      if (mounted.current) toast.error(cause instanceof Error ? cause.message : "Navigation delete failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const toggle = async (item: DashboardNavigationItem) => {
    if (operationLock.current || loading || loadError) return;
    operationLock.current = true;
    setSaving(true);
    const input: DashboardNavigationInput = {
      area: item.area,
      label: item.label,
      labelEn: item.labelEn,
      labelAr: item.labelAr,
      iconType: item.iconType,
      iconValue: item.iconValue,
      href: item.href,
      sortOrder: item.sortOrder,
      isVisible: !item.isVisible,
    };
    try {
      const saved = await updateDashboardNavigationItem(item.id, input);
      if (!mounted.current) return;
      setItems((current) => current.map((row) => (row.id === saved.id ? saved : row)));
    } catch (cause) {
      if (mounted.current) toast.error(cause instanceof Error ? cause.message : "Visibility update failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const ar = lang === "ar";
  const areaLabel = (value: NavigationArea) => {
    const labels: Record<NavigationArea, [string, string]> = {
      header: ["Header", "الشريط العلوي"],
      bottom: ["Bottom bar", "الشريط السفلي"],
      footer: ["Footer", "التذييل"],
      mobile_menu: ["Mobile menu", "قائمة الجوال"],
      trust: ["Trust badges", "شارات الثقة"],
    };
    const [en, arLabel] = labels[value] ?? [value, value];
    return ar ? arLabel : en;
  };

  return (
    <div className="sc-list-page sc-sf" aria-busy={loading || saving}>
      {saving && <p role="status" className="mb-3 text-xs text-muted-foreground">{ar ? "جارٍ حفظ التغييرات…" : "Saving changes…"}</p>}
      {loadError && (
        <DashboardLoadError message={loadError} busy={loading} onRetry={() => void load()} />
      )}
      <PageHeader
        eyebrow="Store content / Live CMS"
        title="Navigation"
        description={lang === "ar" ? "روابط الشريط العلوي والشريط السفلي والتذييل وقائمة الجوال في المتجر." : "Links in the storefront header, bottom bar, footer and mobile menu."}
      >
        <button
          onClick={() => void load()}
          disabled={loading || saving}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> {t("Refresh")}
        </button>
        <button
          onClick={openCreate}
          disabled={loading || saving || Boolean(loadError)}
          className="dashboard-button dashboard-button-primary"
        >
          <Plus className="size-4" /> {t("Add item")}
        </button>
      </PageHeader>

      <div className="sc-list-panel">
        <ListStatusTabs<"all" | NavigationArea>
          label={ar ? "مكان الرابط" : "Link area"}
          value={area}
          onChange={setArea}
          tabs={[
            { value: "all", label: ar ? "كل الروابط" : "All links", count: loading ? null : items.length },
            ...AREAS.map((value) => ({
              value,
              label: areaLabel(value),
              count: loading ? null : items.filter((item) => item.area === value).length,
            })),
          ]}
        />
        <div className="sc-list-toolbar">
          <label className="sc-list-search">
            <span className="sr-only">{t("Search navigation...")}</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("Search navigation...")}
              aria-label={t("Search navigation...")}
              className="sc-list-control"
            />
          </label>
        </div>
        {area !== "all" || query.trim() ? (
          <div className="sc-list-statusbar">
            <span role="status" className="tabular-nums">
              {ar ? `${filtered.length} من ${items.length} رابط` : `${filtered.length} of ${items.length} links`}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              {query.trim() ? (
                <button type="button" onClick={() => setQuery("")} className="sc-list-text-button">
                  {ar ? "مسح البحث" : "Clear search"}
                </button>
              ) : null}
              {area !== "all" ? (
                <button type="button" onClick={() => setArea("all")} className="sc-list-text-button">
                  {t("Clear area filter")}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        {loading ? (
          <div role="status" aria-label={ar ? "جارٍ تحميل الروابط" : "Loading links"} className="grid min-h-64 place-items-center border-t border-border">
            <Loader2 className="size-5 animate-spin text-primary" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <DashboardResponsiveTable>
              <table className="w-full min-w-[860px] text-start">
                <thead>
                  <tr className="sc-list-thead-row">
                    <th className="px-5 py-3">{t("Label")}</th>
                    <th className="px-3 py-3">{t("Area")}</th>
                    <th className="px-3 py-3">{t("Arabic")}</th>
                    <th className="px-3 py-3">{t("Icon")}</th>
                    <th className="px-3 py-3">{t("URL")}</th>
                    <th className="px-3 py-3">{t("Order")}</th>
                    <th className="px-3 py-3">{t("Visible")}</th>
                    <th className="px-5 py-3">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((item) => (
                    <tr key={item.id}>
                      <td className="px-5 py-3">
                        <span className="sc-sf-cell-strong">{item.labelEn || item.label}</span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="sc-sf-pill">{areaLabel(item.area)}</span>
                      </td>
                      <td className="px-3 py-3 text-[13px] text-foreground">
                        <span dir="rtl">{item.labelAr || "—"}</span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="sc-sf-code" dir="ltr">
                          {item.iconType === "none" ? "—" : `${item.iconType}:${item.iconValue || "—"}`}
                        </span>
                      </td>
                      <td className="max-w-[230px] truncate px-3 py-3">
                        <span className="sc-sf-code" dir="ltr">{item.href || "—"}</span>
                      </td>
                      <td className="px-3 py-3 text-[13px] tabular-nums text-muted-foreground">
                        {item.sortOrder}
                      </td>
                      <td className="px-3 py-3">
                        <button
                          onClick={() => void toggle(item)}
                          role="switch"
                          aria-checked={item.isVisible}
                          aria-label={`${t("Visible on storefront")}: ${item.label}`}
                          disabled={saving || Boolean(loadError)}
                          className="sc-sf-switch-hit"
                        >
                          <span aria-hidden="true" className="sc-sf-switch" data-on={item.isVisible ? "true" : "false"} />
                          <span aria-hidden="true">{item.isVisible ? (ar ? "ظاهر" : "Shown") : ar ? "مخفي" : "Hidden"}</span>
                        </button>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex gap-1">
                          <button
                            onClick={() => openEdit(item)}
                            disabled={saving || Boolean(loadError)}
                            aria-label={`${t("Edit navigation item")}: ${item.label}`}
                            title={t("Edit navigation item")}
                            className="sc-sf-icon-button"
                          >
                            <Pencil />
                          </button>
                          {canDelete ? (
                            <button
                              onClick={() => void remove(item)}
                              disabled={saving || Boolean(loadError)}
                              aria-label={`${t("Delete")}: ${item.label}`}
                              title={t("Delete")}
                              data-tone="danger"
                              className="sc-sf-icon-button"
                            >
                              <Trash2 />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </DashboardResponsiveTable>
            {!filtered.length ? (
              <div className="sc-sf-empty border-t border-border">
                <div>
                  <div className="sc-sf-empty-title">
                    {items.length ? t("No navigation items match this filter.") : ar ? "لا توجد روابط بعد" : "No links yet"}
                  </div>
                  <p className="sc-sf-empty-text">
                    {items.length
                      ? ar ? "غيّر المكان أو كلمات البحث." : "Pick another area or change the search."
                      : ar ? "ابدأ بروابط الشريط السفلي التي يراها الزبائن على الجوال." : "Start with the bottom bar links customers see on their phones."}
                  </p>
                  {items.length ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuery("");
                        setArea("all");
                      }}
                      className="dashboard-button"
                    >
                      {ar ? "إظهار كل الروابط" : "Show all links"}
                    </button>
                  ) : loadError ? null : (
                    <button type="button" onClick={openCreate} disabled={saving} className="dashboard-button dashboard-button-primary">
                      <Plus className="size-4" /> {ar ? "أضف أول رابط" : "Add the first link"}
                    </button>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>

      {modalOpen ? (
        <div
          className="fixed inset-0 z-[80] grid place-items-center overflow-y-auto bg-slate-950/40 p-4"
          onClick={formGuard.close}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label={editing ? t("Edit navigation item") : t("Add navigation item")}
            tabIndex={-1}
            className="w-full max-w-2xl rounded-2xl border border-border bg-card p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="sc-sf-dialog-title">
                  {editing ? t("Edit navigation item") : t("Add navigation item")}
                </div>
                <div className="sc-sf-dialog-text">
                  {t("Saved changes appear on the storefront after it reloads.")}
                </div>
              </div>
              <button
                onClick={formGuard.close}
                disabled={saving}
                aria-label={t("Close")}
                className="sc-sf-icon-button"
              >
                <X />
              </button>
            </div>
            <fieldset disabled={saving} className="min-w-0 grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="sc-sf-label">{t("Area")}</span>
                <select
                  value={draft.area}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, area: e.target.value as NavigationArea }))
                  }
                  className="sc-sf-input"
                >
                  {AREAS.map((v) => (
                    <option key={v} value={v}>
                      {areaLabel(v)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="sc-sf-label">{t("Sort order")}</span>
                <input
                  type="number"
                  value={draft.sortOrder}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, sortOrder: Number(e.target.value) || 0 }))
                  }
                  className="sc-sf-input"
                />
              </label>
              <Field
                label={t("Primary label")}
                value={draft.label}
                onChange={(value) => setDraft((d) => ({ ...d, label: value }))}
              />
              <Field
                label={t("English label")}
                value={draft.labelEn}
                onChange={(value) => setDraft((d) => ({ ...d, labelEn: value }))}
              />
              <Field
                label={t("Arabic label")}
                value={draft.labelAr}
                onChange={(value) => setDraft((d) => ({ ...d, labelAr: value }))}
                dir="rtl"
              />
              <Field
                label={t("URL / path")}
                value={draft.href}
                onChange={(value) => setDraft((d) => ({ ...d, href: value }))}
                dir="ltr"
              />
              <label className="block">
                <span className="sc-sf-label">{t("Icon type")}</span>
                <select
                  value={draft.iconType}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, iconType: e.target.value as NavigationIconType }))
                  }
                  className="sc-sf-input"
                >
                  {ICON_TYPES.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                label={t("Icon value")}
                value={draft.iconValue}
                onChange={(value) => setDraft((d) => ({ ...d, iconValue: value }))}
                placeholder={t("House / image URL")}
              />
              <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 py-2 text-[13px] text-foreground sm:col-span-2">
                <input
                  type="checkbox"
                  checked={draft.isVisible}
                  onChange={(e) => setDraft((d) => ({ ...d, isVisible: e.target.checked }))}
                />{" "}
                {t("Visible on storefront")}
              </label>
            </fieldset>
            <div className="sc-sf-dialog-actions">
              <button
                onClick={formGuard.close}
                disabled={saving}
                className="dashboard-button"
              >
                {t("Cancel")}
              </button>
              <button
                onClick={() => void save()}
                disabled={saving}
                className="dashboard-button dashboard-button-primary"
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : null} {t("Save")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  dir,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  dir?: "ltr" | "rtl";
  placeholder?: string;
}) {
  const { t } = useLanguage();
  return (
    <label className="block">
      <span className="sc-sf-label">{t(label)}</span>
      <input
        value={value}
        dir={dir}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="sc-sf-input"
      />
    </label>
  );
}
