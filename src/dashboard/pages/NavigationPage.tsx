import "@/dashboard/styles/store-content.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { Field, Switch } from "@/dashboard/components/campaignFormFields";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import {
  RowsSkeleton,
  RowSwitch,
  StoreLoadError,
} from "@/dashboard/components/store-content/StoreParts";
import { useConfirm } from "@/dashboard/components/store-content/useConfirm";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import { ListTree, Loader2, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";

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
  const [confirm, confirmDialog] = useConfirm();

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
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "Navigation save failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const remove = async (item: DashboardNavigationItem) => {
    if (operationLock.current || loading || loadError) return;
    if (!canDelete) return toast.error("Only admins can delete navigation items.");
    const sure = await confirm({
      title: lang === "ar" ? "حذف الرابط؟" : "Delete link?",
      description: `Delete "${item.label}" from managed navigation?`,
      confirmLabel: t("Delete"),
      destructive: true,
    });
    if (!sure || operationLock.current) return;
    operationLock.current = true;
    setSaving(true);
    try {
      await deleteDashboardNavigationItem(item.id);
      if (!mounted.current) return;
      setItems((current) => current.filter((row) => row.id !== item.id));
      toast.success("Navigation item deleted.");
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "Navigation delete failed.");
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
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "Visibility update failed.");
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

  const nameOf = (item: DashboardNavigationItem) =>
    (ar ? item.labelAr : item.labelEn) || item.label || item.labelEn;
  const otherNameOf = (item: DashboardNavigationItem) => (ar ? item.labelEn : item.labelAr);
  const locked = saving || loading || Boolean(loadError);
  const groups = AREAS.map((value) => ({
    area: value,
    items: filtered.filter((item) => item.area === value),
  })).filter((group) => group.items.length);
  const iconTypes: Record<NavigationIconType, string> = ar
    ? { lucide: "أيقونة جاهزة (lucide)", image: "صورة", svg: "SVG", none: "بلا أيقونة" }
    : { lucide: "lucide", image: "image", svg: "svg", none: "none" };

  return (
    <div className="sc-page st-page has-late-actions" aria-busy={loading || saving}>
      {confirmDialog}
      <PageHeader
        eyebrow="Store content / Live CMS"
        title="Navigation"
        description={
          ar
            ? "روابط الشريط العلوي والشريط السفلي والتذييل وقائمة الجوال في المتجر."
            : "Links in the storefront header, bottom bar, footer and mobile menu."
        }
        count={loading ? null : items.length}
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || saving}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
          {t("Refresh")}
        </button>
        <button type="button" onClick={openCreate} disabled={locked} className="sc-btn is-primary">
          <Plus aria-hidden="true" />
          {t("Add item")}
        </button>
      </PageHeader>

      {loadError ? (
        <StoreLoadError
          title={ar ? "ما قدرنا نحمّل الروابط." : "Links could not be loaded."}
          error={loadError}
          busy={loading}
          onRetry={() => void load()}
        />
      ) : null}

      <div className="sc-tabs-row">
        <ListStatusTabs<"all" | NavigationArea>
          label={ar ? "مكان الرابط" : "Link area"}
          value={area}
          onChange={setArea}
          tabs={[
            {
              value: "all",
              label: ar ? "كل الروابط" : "All links",
              count: loading ? null : items.length,
            },
            ...AREAS.map((value) => ({
              value,
              label: areaLabel(value),
              count: loading ? null : items.filter((item) => item.area === value).length,
            })),
          ]}
        />
      </div>

      <div className="sc-tools">
        <label className="sc-search">
          <span className="sr-only">{t("Search navigation...")}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search navigation...")}
          />
        </label>
      </div>

      {area !== "all" || query.trim() ? (
        <div className="sc-chips">
          {query.trim() ? (
            <button type="button" onClick={() => setQuery("")} className="sc-link">
              {ar ? "مسح البحث" : "Clear search"}
            </button>
          ) : null}
          {area !== "all" ? (
            <button type="button" onClick={() => setArea("all")} className="sc-link">
              {t("Clear area filter")}
            </button>
          ) : null}
          <span role="status" className="sc-muted sc-chips-end">
            {ar
              ? `${filtered.length} من ${items.length} رابط`
              : `${filtered.length} of ${items.length} links`}
          </span>
        </div>
      ) : null}

      {loading && !items.length ? (
        <RowsSkeleton label={ar ? "عم نحمّل الروابط" : "Loading links"} />
      ) : filtered.length ? (
        groups.map((group) => (
          <section key={group.area} className="st-stack st-links" data-nav-area={group.area}>
            <h2 className="st-links-title">
              {areaLabel(group.area)} <span className="sc-muted">{group.items.length}</span>
            </h2>
            <ul className="st-rows has-tools is-tight">
              {group.items.map((item) => (
                <li key={item.id} data-nav-item={item.id}>
                  <span className="st-order" title={t("Sort order")}>
                    {item.sortOrder}
                  </span>
                  <div className="st-row-text">
                    <div className="st-row-name">
                      <bdi>{nameOf(item)}</bdi>
                      {otherNameOf(item) && otherNameOf(item) !== nameOf(item) ? (
                        <bdi className="sc-muted">{otherNameOf(item)}</bdi>
                      ) : null}
                    </div>
                    <div className="st-row-facts">
                      <bdi dir="ltr" className="st-code">
                        {item.href || (ar ? "بلا رابط" : "No link")}
                      </bdi>
                      {item.iconType === "none" ? null : (
                        <bdi dir="ltr" className="st-code" title={t("Icon")}>
                          {item.iconType}:{item.iconValue || "—"}
                        </bdi>
                      )}
                    </div>
                  </div>
                  <span className="st-switch-word" data-off={item.isVisible ? undefined : ""}>
                    {item.isVisible ? (ar ? "ظاهر" : "Shown") : ar ? "مخفي" : "Hidden"}
                  </span>
                  <div className="st-row-tools">
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      disabled={locked}
                      aria-label={`${t("Edit navigation item")}: ${item.label}`}
                      className="sc-link"
                    >
                      {t("Edit")}
                    </button>
                    <MoreMenu
                      label={`${ar ? "إجراءات" : "Actions"}: ${item.label}`}
                      triggerClassName="sc-btn is-icon is-ghost"
                      disabled={locked}
                      items={[
                        {
                          key: "edit",
                          label: t("Edit"),
                          icon: Pencil,
                          onSelect: () => openEdit(item),
                        },
                        canDelete && {
                          key: "delete",
                          label: t("Delete"),
                          icon: Trash2,
                          danger: true,
                          onSelect: () => void remove(item),
                        },
                      ]}
                    />
                  </div>
                  <RowSwitch
                    label={`${t("Visible on storefront")}: ${item.label}`}
                    checked={item.isVisible}
                    disabled={locked}
                    onChange={() => void toggle(item)}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : loadError && !items.length ? null : (
        <div className="sc-box sc-empty">
          <ListTree className="size-8" aria-hidden="true" />
          <p className="sc-strong">
            {items.length
              ? t("No navigation items match this filter.")
              : ar
                ? "ما في روابط بعد"
                : "No links yet"}
          </p>
          <p>
            {items.length
              ? ar
                ? "غيّر المكان أو كلمات البحث."
                : "Pick another area or change the search."
              : ar
                ? "بلّش بروابط الشريط السفلي يلي بيشوفوها الزباين على الموبايل."
                : "Start with the bottom bar links customers see on their phones."}
          </p>
          {items.length ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setArea("all");
              }}
              className="sc-btn is-tall"
            >
              {ar ? "إظهار كل الروابط" : "Show all links"}
            </button>
          ) : (
            <button
              type="button"
              onClick={openCreate}
              disabled={locked}
              className="sc-btn is-tall is-primary"
            >
              <Plus aria-hidden="true" />
              {ar ? "ضيف أول رابط" : "Add the first link"}
            </button>
          )}
        </div>
      )}

      {saving && !modalOpen ? (
        <p role="status" className="sr-only">
          {ar ? "عم نحفظ التغييرات…" : "Saving changes…"}
        </p>
      ) : null}

      {modalOpen ? (
        <Dialog
          title={editing ? t("Edit navigation item") : t("Add navigation item")}
          subtitle={t("Saved changes appear on the storefront after it reloads.")}
          busy={saving}
          typed={formGuard.dirty}
          onClose={formGuard.close}
          footer={
            <>
              <button
                type="button"
                onClick={formGuard.close}
                disabled={saving}
                className="sc-btn is-tall"
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className="sc-btn is-tall is-primary"
              >
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {t("Save")}
              </button>
            </>
          }
        >
          <fieldset disabled={saving} className="st-fields is-two">
            <Field wide label={t("Primary label")}>
              <input
                dir="auto"
                value={draft.label}
                onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))}
              />
            </Field>
            <Field label={t("Arabic label")}>
              <input
                dir="rtl"
                value={draft.labelAr}
                onChange={(e) => setDraft((d) => ({ ...d, labelAr: e.target.value }))}
              />
            </Field>
            <Field label={t("English label")}>
              <input
                dir="ltr"
                value={draft.labelEn}
                onChange={(e) => setDraft((d) => ({ ...d, labelEn: e.target.value }))}
              />
            </Field>
            <Field wide label={t("URL / path")}>
              <input
                dir="ltr"
                value={draft.href}
                onChange={(e) => setDraft((d) => ({ ...d, href: e.target.value }))}
              />
            </Field>
            <Field label={t("Area")}>
              <select
                value={draft.area}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, area: e.target.value as NavigationArea }))
                }
              >
                {AREAS.map((v) => (
                  <option key={v} value={v}>
                    {areaLabel(v)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("Sort order")}>
              <input
                type="number"
                inputMode="numeric"
                value={draft.sortOrder}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, sortOrder: Number(e.target.value) || 0 }))
                }
              />
            </Field>
            <Field label={t("Icon type")}>
              <select
                value={draft.iconType}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, iconType: e.target.value as NavigationIconType }))
                }
              >
                {ICON_TYPES.map((v) => (
                  <option key={v} value={v}>
                    {iconTypes[v]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("Icon value")}>
              <input
                dir="ltr"
                value={draft.iconValue}
                placeholder={t("House / image URL")}
                onChange={(e) => setDraft((d) => ({ ...d, iconValue: e.target.value }))}
              />
            </Field>
            <div className="is-full">
              <Switch
                label={t("Visible on storefront")}
                checked={draft.isVisible}
                onChange={(isVisible) => setDraft((d) => ({ ...d, isVisible }))}
              />
            </div>
          </fieldset>
        </Dialog>
      ) : null}
    </div>
  );
}
