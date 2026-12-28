import "@/dashboard/styles/storefront.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import ContentAiAssist from "@/dashboard/components/ai/ContentAiAssist";
import { useLanguage } from "@/dashboard/i18n";
import DashboardResponsiveTable from "@/dashboard/components/DashboardResponsiveTable";
import {
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";

import {
  deleteDashboardSeoPage,
  loadDashboardSeoWorkspace,
  saveDashboardSeoPage,
  type DashboardSeoInput,
  type DashboardSeoPage,
} from "@/dashboard/data/seo";

const EMPTY: DashboardSeoInput = {
  pageSlug: "",
  title: "",
  titleEn: "",
  titleAr: "",
  description: "",
  descriptionEn: "",
  descriptionAr: "",
  ogImageUrl: "",
  canonicalUrl: "",
  robots: "index,follow",
  jsonLd: {},
  isPublic: true,
};

const LIVE_ROUTES = new Set(["home", "brands"]);

export default function SeoPage() {
  const { t, lang } = useLanguage();
  const [pages, setPages] = useState<DashboardSeoPage[]>([]);
  const [canDelete, setCanDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const operationLock = useRef(false);
  const requestVersion = useRef(0);
  const mounted = useRef(true);
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [editing, setEditing] = useState<DashboardSeoPage | null>(null);
  const [draft, setDraft] = useState<DashboardSeoInput>(EMPTY);
  const [jsonText, setJsonText] = useState("{}");
  const [modalOpen, setModalOpen] = useState(false);

  const formGuard = useDashboardFormGuard(modalOpen, { draft, jsonText }, saving, () =>
    setModalOpen(false),
  );
  const modalRef = useDashboardModal(formGuard.close, modalOpen);

  const load = useCallback(async () => {
    if (operationLock.current) return;
    const request = ++requestVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      const workspace = await loadDashboardSeoWorkspace();
      if (request !== requestVersion.current || !mounted.current) return;
      setPages(workspace.pages);
      setCanDelete(workspace.role === "admin");
    } catch (cause) {
      if (request === requestVersion.current && mounted.current) {
        setLoadError(cause instanceof Error ? cause.message : "SEO load failed.");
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
    return !needle
      ? pages
      : pages.filter((page) =>
          [page.pageSlug, page.titleEn, page.titleAr, page.descriptionEn]
            .join(" ")
            .toLowerCase()
            .includes(needle),
        );
  }, [pages, query]);

  const openCreate = () => {
    if (operationLock.current || loading || loadError) return;
    setEditing(null);
    setDraft(EMPTY);
    setJsonText("{}");
    setModalOpen(true);
  };

  const openEdit = (page: DashboardSeoPage) => {
    if (operationLock.current || loading || loadError) return;
    setEditing(page);
    setDraft({
      pageSlug: page.pageSlug,
      title: page.title,
      titleEn: page.titleEn,
      titleAr: page.titleAr,
      description: page.description,
      descriptionEn: page.descriptionEn,
      descriptionAr: page.descriptionAr,
      ogImageUrl: page.ogImageUrl,
      canonicalUrl: page.canonicalUrl,
      robots: page.robots,
      jsonLd: page.jsonLd,
      isPublic: page.isPublic,
    });
    setJsonText(JSON.stringify(page.jsonLd, null, 2));
    setModalOpen(true);
  };

  const save = async () => {
    if (operationLock.current || loading || loadError) return;
    let jsonLd: Record<string, unknown>;
    try {
      const parsed = JSON.parse(jsonText || "{}");
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
      jsonLd = parsed as Record<string, unknown>;
    } catch {
      return toast.error("JSON-LD must be a valid JSON object.");
    }
    operationLock.current = true;
    setSaving(true);
    try {
      const saved = await saveDashboardSeoPage({ ...draft, jsonLd });
      if (!mounted.current) return;
      setPages((current) =>
        [...current.filter((page) => page.pageSlug !== saved.pageSlug), saved].sort((a, b) =>
          a.pageSlug.localeCompare(b.pageSlug),
        ),
      );
      formGuard.markSaved();
      setModalOpen(false);
      toast.success("SEO metadata saved.");
    } catch (cause) {
      if (mounted.current) toast.error(cause instanceof Error ? cause.message : "SEO save failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const remove = async (page: DashboardSeoPage) => {
    if (operationLock.current || loading || loadError) return;
    if (!canDelete) return toast.error("Only admins can delete SEO pages.");
    if (!window.confirm(localizeMessage(`Delete SEO configuration for "${page.pageSlug}"?`))) return;
    operationLock.current = true;
    setSaving(true);
    try {
      await deleteDashboardSeoPage(page.pageSlug);
      if (!mounted.current) return;
      setPages((current) => current.filter((row) => row.pageSlug !== page.pageSlug));
      toast.success("SEO row deleted.");
    } catch (cause) {
      if (mounted.current) toast.error(cause instanceof Error ? cause.message : "SEO delete failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const ar = lang === "ar";
  const connectedCount = pages.filter((page) => LIVE_ROUTES.has(page.pageSlug)).length;

  return (
    <div className="sc-list-page sc-sf" aria-busy={loading || saving}>
      {saving && <p role="status" className="mb-3 text-xs text-muted-foreground">{ar ? "جارٍ حفظ التغييرات…" : "Saving changes…"}</p>}
      {loadError && (
        <DashboardLoadError message={loadError} busy={loading} onRetry={() => void load()} />
      )}
      <PageHeader
        eyebrow="Marketing / Live CMS"
        title="SEO"
        description={lang === "ar" ? "عناوين وأوصاف الصفحات بالعربية والإنجليزية، والروابط الأساسية وتعليمات محركات البحث وبيانات JSON-LD." : "Manage bilingual metadata, canonical URLs, robots and JSON-LD stored in cms_seo_pages."}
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
          <Plus className="size-4" /> {t("Add SEO page")}
        </button>
      </PageHeader>

      <div className="sc-sf-note">
        <p>
          <strong>{t("Live now:")}</strong>{" "}
          {ar
            ? "صفحتا الرئيسية والماركات تقرآن هذه البيانات مباشرة. يمكنك تجهيز صفحات أخرى هنا، لكنها لا تظهر إلا في الصفحات المربوطة بها."
            : t(
                "Home and Brands routes consume cms_seo_pages directly. Other page slugs can be prepared here, but only affect routes that explicitly call cmsSeoPage.",
              )}
        </p>
      </div>

      <div className="sc-list-panel">
        <div className="sc-list-toolbar">
          <label className="sc-list-search">
            <span className="sr-only">{t("Search SEO pages...")}</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search SEO pages...")}
              aria-label={t("Search SEO pages...")}
              className="sc-list-control"
            />
          </label>
        </div>
        <div className="sc-list-statusbar">
          <span role="status" className="tabular-nums">
            {loading
              ? ar ? "جارٍ تحميل الصفحات…" : "Loading pages…"
              : query.trim()
                ? ar ? `${filtered.length} من ${pages.length} صفحة` : `${filtered.length} of ${pages.length} pages`
                : ar ? `${pages.length} صفحة، ${connectedCount} مرتبطة بالمتجر` : `${pages.length} pages, ${connectedCount} connected to the storefront`}
          </span>
          {query.trim() ? (
            <button type="button" onClick={() => setQuery("")} className="sc-list-text-button">
              {ar ? "مسح البحث" : "Clear search"}
            </button>
          ) : null}
        </div>
        {loading ? (
          <div role="status" aria-label={ar ? "جارٍ تحميل صفحات SEO" : "Loading SEO pages"} className="grid min-h-64 place-items-center border-t border-border">
            <Loader2 className="size-5 animate-spin text-primary" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <DashboardResponsiveTable>
              <table className="w-full min-w-[900px] text-start">
                <thead>
                  <tr className="sc-list-thead-row">
                    <th className="px-5 py-3">{t("Page")}</th>
                    <th className="px-3 py-3">{t("English title")}</th>
                    <th className="px-3 py-3">{t("Arabic title")}</th>
                    <th className="px-3 py-3">{t("Robots")}</th>
                    <th className="px-3 py-3">{t("Public")}</th>
                    <th className="px-3 py-3">{t("Route use")}</th>
                    <th className="px-5 py-3">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((page) => (
                    <tr key={page.pageSlug}>
                      <td className="px-5 py-3">
                        <span className="sc-sf-cell-strong" dir="ltr">{page.pageSlug || "—"}</span>
                      </td>
                      <td className="max-w-[260px] truncate px-3 py-3 text-[13px] text-foreground">
                        <span dir="auto">{page.titleEn || "—"}</span>
                      </td>
                      <td className="max-w-[260px] truncate px-3 py-3 text-[13px] text-foreground">
                        <span dir="rtl">{page.titleAr || "—"}</span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="sc-sf-code" dir="ltr">{page.robots || "—"}</span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                          {page.isPublic ? (
                            <Eye aria-hidden="true" className="size-3.5 text-emerald-600" />
                          ) : (
                            <EyeOff aria-hidden="true" className="size-3.5" />
                          )}
                          {page.isPublic ? t("Public") : ar ? "خاص" : t("Private")}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className="sc-sf-pill"
                          data-tone={LIVE_ROUTES.has(page.pageSlug) ? "success" : undefined}
                        >
                          {LIVE_ROUTES.has(page.pageSlug) ? t("Connected") : t("Prepared")}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex gap-1">
                          <button
                            onClick={() => openEdit(page)}
                            disabled={saving || Boolean(loadError)}
                            aria-label={`${t("Edit SEO page")}: ${page.pageSlug}`}
                            title={t("Edit SEO page")}
                            className="sc-sf-icon-button"
                          >
                            <Pencil />
                          </button>
                          {canDelete && page.pageSlug !== "home" ? (
                            <button
                              onClick={() => void remove(page)}
                              disabled={saving || Boolean(loadError)}
                              aria-label={`${t("Delete")}: ${page.pageSlug}`}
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
                    {query.trim() || pages.length ? t("No SEO pages found.") : ar ? "لا توجد صفحات SEO بعد" : "No SEO pages yet"}
                  </div>
                  <p className="sc-sf-empty-text">
                    {query.trim()
                      ? ar ? "جرّب كلمة أخرى أو امسح البحث." : "Try another word or clear the search."
                      : ar ? "أضف عنوان ووصف الصفحة الرئيسية أولاً، فهي مرتبطة بالمتجر مباشرة." : "Start with the home page title and description; it is connected to the storefront."}
                  </p>
                  {query.trim() ? (
                    <button type="button" onClick={() => setQuery("")} className="dashboard-button">
                      {ar ? "مسح البحث" : "Clear search"}
                    </button>
                  ) : loadError ? null : (
                    <button type="button" onClick={openCreate} disabled={saving} className="dashboard-button dashboard-button-primary">
                      <Plus className="size-4" /> {ar ? "أضف أول صفحة" : "Add the first page"}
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
          className="fixed inset-0 z-[80] overflow-y-auto bg-slate-950/40 p-4 sm:p-8"
          onClick={formGuard.close}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label={editing ? t("Edit SEO page") : t("Add SEO page")}
            tabIndex={-1}
            className="mx-auto w-full max-w-4xl rounded-2xl border border-border bg-card p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="sc-sf-dialog-title">
                  {editing ? t("Edit SEO page") : t("Add SEO page")}
                </div>
                <div className="sc-sf-dialog-text">
                  {t("Search titles and descriptions in both languages.")}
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
            <div className="mb-4">
              <ContentAiAssist
                disabled={saving}
                entity="seo_page"
                query={[draft.pageSlug, draft.titleEn || draft.title || "Space Call"]
                  .filter(Boolean)
                  .join(" ")}
                pageSlug={draft.pageSlug}
                entityId={editing?.pageSlug ?? ""}
                values={draft}
                onApply={(patch) =>
                  setDraft((current) => ({
                    ...current,
                    ...patch,
                    title: patch.titleEn ?? current.title,
                    description: patch.descriptionEn ?? current.description,
                  }))
                }
              />
            </div>
            <div className="mb-4 rounded-xl border border-border bg-muted/40 p-3 text-xs text-muted-foreground" role="status">
              <p className="font-semibold text-foreground">{ar ? "معاينة عنوان البحث" : "Search title preview"}</p>
              <p className="mt-1 break-words text-[13px] text-foreground">{(ar ? draft.titleAr : draft.titleEn) || draft.title || "Space Call"}</p>
              <p className="mt-2 tabular-nums">{ar ? "حروف العنوان والوصف الإنجليزي" : "English title and description characters"}: {draft.titleEn.length} / {draft.descriptionEn.length}</p>
            </div>
            <fieldset disabled={saving} className="min-w-0 grid gap-4 sm:grid-cols-2">
              <Field
                label={t("Page slug")}
                value={draft.pageSlug}
                onChange={(value) => setDraft((d) => ({ ...d, pageSlug: value }))}
                disabled={Boolean(editing)}
                placeholder={t("home / brands")}
              />
              <Field
                label={t("Robots")}
                value={draft.robots}
                onChange={(value) => setDraft((d) => ({ ...d, robots: value }))}
                placeholder={t("index,follow")}
              />
              <Field
                label={t("Title — English")}
                value={draft.titleEn}
                onChange={(value) =>
                  setDraft((d) => ({ ...d, titleEn: value, title: d.title || value }))
                }
              />
              <Field
                label={t("Title — Arabic")}
                value={draft.titleAr}
                onChange={(value) => setDraft((d) => ({ ...d, titleAr: value }))}
                dir="rtl"
              />
              <TextArea
                label={t("Description — English")}
                value={draft.descriptionEn}
                onChange={(value) =>
                  setDraft((d) => ({
                    ...d,
                    descriptionEn: value,
                    description: d.description || value,
                  }))
                }
              />
              <TextArea
                label={t("Description — Arabic")}
                value={draft.descriptionAr}
                onChange={(value) => setDraft((d) => ({ ...d, descriptionAr: value }))}
                dir="rtl"
              />
              <Field
                label={t("Open Graph image URL")}
                value={draft.ogImageUrl}
                onChange={(value) => setDraft((d) => ({ ...d, ogImageUrl: value }))}
                dir="ltr"
              />
              <Field
                label={t("Canonical URL")}
                value={draft.canonicalUrl}
                onChange={(value) => setDraft((d) => ({ ...d, canonicalUrl: value }))}
                dir="ltr"
              />
              <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 py-2 text-[13px] text-foreground sm:col-span-2">
                <input
                  type="checkbox"
                  checked={draft.isPublic}
                  onChange={(e) => setDraft((d) => ({ ...d, isPublic: e.target.checked }))}
                />{" "}
                {t("Public / active SEO configuration")}
              </label>
              <label className="block sm:col-span-2">
                <span className="sc-sf-label">{t("JSON-LD object")}</span>
                <textarea
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  rows={8}
                  spellCheck={false}
                  dir="ltr"
                  className="sc-sf-input font-mono text-xs"
                />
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
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{" "}
                {t("Save SEO")}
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
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  dir?: "ltr" | "rtl";
  placeholder?: string;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <label className="block">
      <span className="sc-sf-label">{t(label)}</span>
      <input
        value={value}
        disabled={disabled}
        dir={dir}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="sc-sf-input"
      />
    </label>
  );
}
function TextArea({
  label,
  value,
  onChange,
  dir,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  dir?: "ltr" | "rtl";
}) {
  const { t } = useLanguage();
  return (
    <label className="block">
      <span className="sc-sf-label">{t(label)}</span>
      <textarea
        value={value}
        dir={dir}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        className="sc-sf-input"
      />
    </label>
  );
}
