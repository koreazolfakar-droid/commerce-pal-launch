import "@/dashboard/styles/store-content.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import ContentAiAssist from "@/dashboard/components/ai/ContentAiAssist";
import { Field, Switch } from "@/dashboard/components/campaignFormFields";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import { RowsSkeleton, StoreLoadError } from "@/dashboard/components/store-content/StoreParts";
import { useConfirm } from "@/dashboard/components/store-content/useConfirm";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import { Loader2, Pencil, Plus, RefreshCw, Search, SearchCheck, Trash2 } from "lucide-react";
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
  const [confirm, confirmDialog] = useConfirm();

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
    const sure = await confirm({
      title: localizeMessage(`Delete SEO configuration for "${page.pageSlug}"?`),
      description:
        lang === "ar"
          ? "العناوين والأوصاف المحفوظة لهالصفحة بتنحذف نهائياً."
          : "The titles and descriptions saved for this page are removed for good.",
      confirmLabel: t("Delete"),
      destructive: true,
    });
    if (!sure || operationLock.current) return;
    operationLock.current = true;
    setSaving(true);
    try {
      await deleteDashboardSeoPage(page.pageSlug);
      if (!mounted.current) return;
      setPages((current) => current.filter((row) => row.pageSlug !== page.pageSlug));
      toast.success("SEO row deleted.");
    } catch (cause) {
      if (mounted.current)
        toast.error(cause instanceof Error ? cause.message : "SEO delete failed.");
    } finally {
      operationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const ar = lang === "ar";
  const connectedCount = pages.filter((page) => LIVE_ROUTES.has(page.pageSlug)).length;
  const locked = loading || saving || Boolean(loadError);
  const set = (patch: Partial<DashboardSeoInput>) =>
    setDraft((current) => ({ ...current, ...patch }));

  return (
    <div className="sc-page st-page has-late-actions" aria-busy={loading || saving}>
      {confirmDialog}
      <PageHeader
        eyebrow="Marketing / Live CMS"
        title="SEO"
        description={
          ar
            ? "عناوين وأوصاف الصفحات يلي بتظهر بنتائج البحث ولما حدا يشارك الرابط."
            : "Page titles and descriptions shown in search results and shared links."
        }
        count={loading ? null : pages.length}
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
          {t("Add SEO page")}
        </button>
      </PageHeader>

      {loadError ? (
        <StoreLoadError
          title={ar ? "ما قدرنا نحمّل صفحات البحث." : "SEO pages could not be loaded."}
          error={loadError}
          busy={loading}
          onRetry={() => void load()}
        />
      ) : null}

      <div className="sc-tools">
        <label className="sc-search">
          <span className="sr-only">{t("Search SEO pages...")}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Search SEO pages...")}
          />
        </label>
      </div>
      <div className="sc-chips">
        {query.trim() ? (
          <button type="button" onClick={() => setQuery("")} className="sc-link">
            {ar ? "مسح البحث" : "Clear search"}
          </button>
        ) : null}
        <span role="status" className="sc-muted">
          {loading
            ? ar
              ? "عم نحمّل الصفحات…"
              : "Loading pages…"
            : query.trim()
              ? ar
                ? `${filtered.length} من ${pages.length} صفحة`
                : `${filtered.length} of ${pages.length} pages`
              : ar
                ? `${pages.length} صفحة، ${connectedCount} مرتبطة بالمتجر`
                : `${pages.length} pages, ${connectedCount} connected to the storefront`}
        </span>
      </div>

      {loading && !pages.length ? (
        <RowsSkeleton label={ar ? "عم نحمّل صفحات SEO" : "Loading SEO pages"} rows={3} />
      ) : filtered.length ? (
        <ul className="st-rows has-tools is-tight st-seo">
          {filtered.map((page) => {
            const connected = LIVE_ROUTES.has(page.pageSlug);
            const titles = [
              { text: page.titleEn, dir: "ltr" },
              { text: page.titleAr, dir: "rtl" },
            ].filter((title) => title.text);
            if (ar) titles.reverse();
            return (
              <li key={page.pageSlug} data-seo-page={page.pageSlug}>
                <div className="st-row-text">
                  <div className="st-row-name">
                    <bdi dir="ltr">{page.pageSlug || "—"}</bdi>
                    <bdi dir="ltr" className="sc-muted" title={t("Robots")}>
                      {page.robots || "—"}
                    </bdi>
                  </div>
                  {titles.length ? (
                    titles.map((title) => (
                      <span key={title.dir} className="sc-one-line st-seo-title">
                        <bdi dir={title.dir}>{title.text}</bdi>
                      </span>
                    ))
                  ) : (
                    <span className="sc-muted">{ar ? "بلا عنوان" : "No title"}</span>
                  )}
                </div>
                <div className="st-seo-state">
                  <Pill tone={connected ? "good" : "plain"}>
                    {connected ? t("Connected") : t("Prepared")}
                  </Pill>
                  <Pill tone={page.isPublic ? "info" : "neutral"}>
                    {page.isPublic ? t("Public") : t("Private")}
                  </Pill>
                </div>
                <div className="st-row-tools">
                  <button
                    type="button"
                    onClick={() => openEdit(page)}
                    disabled={locked}
                    aria-label={`${t("Edit SEO page")}: ${page.pageSlug}`}
                    className="sc-link"
                  >
                    {t("Edit")}
                  </button>
                  <MoreMenu
                    label={`${ar ? "إجراءات" : "Actions"}: ${page.pageSlug}`}
                    triggerClassName="sc-btn is-icon is-ghost"
                    disabled={locked}
                    items={[
                      {
                        key: "edit",
                        label: t("Edit"),
                        icon: Pencil,
                        onSelect: () => openEdit(page),
                      },
                      canDelete &&
                        page.pageSlug !== "home" && {
                          key: "delete",
                          label: t("Delete"),
                          icon: Trash2,
                          danger: true,
                          onSelect: () => void remove(page),
                        },
                    ]}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : loadError && !pages.length ? null : (
        <div className="sc-box sc-empty">
          <SearchCheck className="size-8" aria-hidden="true" />
          <p className="sc-strong">
            {query.trim() || pages.length
              ? t("No SEO pages found.")
              : ar
                ? "ما في صفحات SEO بعد"
                : "No SEO pages yet"}
          </p>
          <p>
            {query.trim()
              ? ar
                ? "جرّب كلمة تانية أو امسح البحث."
                : "Try another word or clear the search."
              : ar
                ? "بلّش بعنوان ووصف الصفحة الرئيسية، لأنها مرتبطة بالمتجر مباشرة."
                : "Start with the home page title and description; it is connected to the storefront."}
          </p>
          {query.trim() ? (
            <button type="button" onClick={() => setQuery("")} className="sc-btn is-tall">
              {ar ? "مسح البحث" : "Clear search"}
            </button>
          ) : loadError ? null : (
            <button
              type="button"
              onClick={openCreate}
              disabled={locked}
              className="sc-btn is-tall is-primary"
            >
              <Plus aria-hidden="true" />
              {ar ? "ضيف أول صفحة" : "Add the first page"}
            </button>
          )}
        </div>
      )}

      <p className="st-note">
        {ar
          ? "صفحتا الرئيسية والماركات بتقرا هالبيانات مباشرة. فيك تجهّز صفحات تانية هون، بس ما بتظهر إلا بالصفحات المرتبطة فيها."
          : t(
              "The Home and Brands pages read this data directly. You can prepare other pages here, but it only appears on pages connected to it.",
            )}
      </p>
      {saving && !modalOpen ? (
        <p role="status" className="sr-only">
          {ar ? "عم نحفظ التغييرات…" : "Saving changes…"}
        </p>
      ) : null}

      {modalOpen ? (
        <Dialog
          wide
          title={editing ? t("Edit SEO page") : t("Add SEO page")}
          subtitle={t("Search titles and descriptions in both languages.")}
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
                {t("Save SEO")}
              </button>
            </>
          }
        >
          <div className="st-campaign">
            <div className="st-stack">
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
              <fieldset disabled={saving} className="st-fields is-two">
                <Field label={t("Page slug")}>
                  <input
                    dir="ltr"
                    value={draft.pageSlug}
                    disabled={Boolean(editing)}
                    placeholder={t("home / brands")}
                    onChange={(event) => set({ pageSlug: event.target.value })}
                  />
                </Field>
                <Field label={t("Robots")}>
                  <input
                    dir="ltr"
                    value={draft.robots}
                    placeholder={t("index,follow")}
                    onChange={(event) => set({ robots: event.target.value })}
                  />
                </Field>
                <Field label={t("Title — Arabic")}>
                  <input
                    dir="rtl"
                    value={draft.titleAr}
                    onChange={(event) => set({ titleAr: event.target.value })}
                  />
                </Field>
                <Field label={t("Title — English")}>
                  <input
                    dir="ltr"
                    value={draft.titleEn}
                    onChange={(event) => {
                      const titleEn = event.target.value;
                      setDraft((d) => ({ ...d, titleEn, title: d.title || titleEn }));
                    }}
                  />
                </Field>
                <Field label={t("Description — Arabic")}>
                  <textarea
                    dir="rtl"
                    rows={4}
                    value={draft.descriptionAr}
                    onChange={(event) => set({ descriptionAr: event.target.value })}
                  />
                </Field>
                <Field label={t("Description — English")}>
                  <textarea
                    dir="ltr"
                    rows={4}
                    value={draft.descriptionEn}
                    onChange={(event) => {
                      const descriptionEn = event.target.value;
                      setDraft((d) => ({
                        ...d,
                        descriptionEn,
                        description: d.description || descriptionEn,
                      }));
                    }}
                  />
                </Field>
                <Field wide label={t("Canonical URL")}>
                  <input
                    dir="ltr"
                    value={draft.canonicalUrl}
                    onChange={(event) => set({ canonicalUrl: event.target.value })}
                  />
                </Field>
                <Field wide label={t("Open Graph image URL")}>
                  <input
                    dir="ltr"
                    value={draft.ogImageUrl}
                    onChange={(event) => set({ ogImageUrl: event.target.value })}
                  />
                </Field>
                <div className="is-full">
                  <Switch
                    label={t("Public / active SEO configuration")}
                    checked={draft.isPublic}
                    onChange={(isPublic) => set({ isPublic })}
                  />
                </div>
                <Field wide label={t("JSON-LD object")}>
                  <textarea
                    dir="ltr"
                    rows={8}
                    spellCheck={false}
                    className="is-code"
                    value={jsonText}
                    onChange={(event) => setJsonText(event.target.value)}
                  />
                </Field>
              </fieldset>
            </div>
            <section className="st-preview-panel st-stack st-campaign-side">
              <h2 className="st-label">{ar ? "معاينة نتيجة البحث" : "Search result preview"}</h2>
              {(ar ? (["ar", "en"] as const) : (["en", "ar"] as const)).map((language) => {
                const arabic = language === "ar";
                const title = arabic ? draft.titleAr : draft.titleEn;
                const description = arabic ? draft.descriptionAr : draft.descriptionEn;
                return (
                  <figure key={language} className="st-figure" data-seo-preview={language}>
                    <div className="st-result" dir={arabic ? "rtl" : "ltr"} lang={language}>
                      <bdi dir="ltr">{draft.canonicalUrl || draft.pageSlug || "—"}</bdi>
                      <b>{title || draft.title || "Space Call"}</b>
                      <p>{description || draft.description}</p>
                    </div>
                    <figcaption className="sc-muted" role="status">
                      {ar
                        ? `${arabic ? "العربية" : "الإنجليزية"}: العنوان ${title.length} حرف، الوصف ${description.length} حرف`
                        : `${arabic ? "Arabic" : "English"}: title ${title.length} characters, description ${description.length} characters`}
                    </figcaption>
                  </figure>
                );
              })}
            </section>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
