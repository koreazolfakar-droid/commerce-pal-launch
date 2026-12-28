import "@/dashboard/styles/catalog.css";
import { filterCollections, moveCollection, slugify, type CollectionFilter } from "@/dashboard/lib/collectionWorkspace";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import ContentAiAssist from "@/dashboard/components/ai/ContentAiAssist";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { useLanguage } from "@/dashboard/i18n";
import {
  ArrowDown,
  ArrowUp,
  FolderPlus,
  Layers3,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import {
  createDashboardCollection,
  deleteDashboardCollection,
  listDashboardCollections,
  reorderDashboardCollections,
  type DashboardCollectionListItem,
} from "@/dashboard/data/collections";

const emptyDraft = {
  title: "",
  handle: "",
  titleAr: "",
  description: "",
  imageUrl: "",
  isActive: true,
  isFeatured: false,
  seoTitle: "",
  seoDescription: "",
};

export default function CollectionsPage() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [collections, setCollections] = useState<DashboardCollectionListItem[]>([]);
  const [search, setSearch] = useDashboardQueryState<string>("search", "");
  const [filter, setFilter] = useDashboardQueryState<CollectionFilter>(
    "filter",
    "all",
    ["all", "active", "draft", "featured"],
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DashboardCollectionListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [draft, setDraft] = useState(emptyDraft);
  const [reordering, setReordering] = useState(false);
  const mutationLock = useRef(false);
  const loadRequest = useRef(0);

  const formGuard = useDashboardFormGuard(showCreate, draft, saving, () => setShowCreate(false));
  const modalRef = useDashboardModal(formGuard.close, showCreate);

  const load = useCallback(async () => {
    if (mutationLock.current) return;
    const request = ++loadRequest.current;
    setLoading(true);
    setLoadError("");
    try {
      const next = await listDashboardCollections();
      if (request === loadRequest.current) setCollections(next);
    } catch (cause) {
      if (request === loadRequest.current) {
        setLoadError(cause instanceof Error ? cause.message : "Unable to load collections.");
      }
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => { loadRequest.current += 1; };
  }, [load]);

  const visible = useMemo(() => filterCollections(collections, search, filter), [collections, filter, search]);

  const hasFilters = Boolean(search.trim()) || filter !== "all";
  const busy = saving || deleting || reordering;

  const move = async (id: string, direction: -1 | 1) => {
    if (mutationLock.current || loading || hasFilters) return;
    const next = moveCollection(collections, id, direction);
    if (!next) return;
    const previous = collections;
    mutationLock.current = true;
    setReordering(true);
    setCollections(next);
    try {
      await reorderDashboardCollections(
        next.map((item) => ({ id: item.id, sortOrder: item.sortOrder })),
      );
      toast.success("Collection order saved.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Reorder failed.");
      setCollections(previous);
    } finally {
      mutationLock.current = false;
      setReordering(false);
    }
  };

  const create = async () => {
    if (mutationLock.current) return;
    if (draft.title.trim().length < 2) {
      toast.error("Collection title is required.");
      return;
    }
    const handle = slugify(draft.handle || draft.title);
    if (!handle) {
      toast.error(lang === "ar" ? "أدخل رابطاً مختصراً بحروف إنجليزية، مثل summer-offers." : "Enter a handle using English letters, such as summer-offers.");
      return;
    }
    mutationLock.current = true;
    setSaving(true);
    try {
      const created = await createDashboardCollection({
        ...draft,
        title: draft.title.trim(),
        handle,
      });
      toast.success("Collection created.");
      formGuard.markSaved();
      setShowCreate(false);
      setDraft(emptyDraft);
      navigate(`/dashboard/collections/${created.id}`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Collection creation failed.");
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget || mutationLock.current || loading) return;
    const item = deleteTarget;
    mutationLock.current = true;
    setDeleting(true);
    try {
      await deleteDashboardCollection(item.id);
      setCollections((current) => current.filter((collection) => collection.id !== item.id));
      setDeleteTarget(null);
      toast.success("Collection deleted.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Collection deletion failed.");
    } finally {
      mutationLock.current = false;
      setDeleting(false);
    }
  };

  const tr = (en: string, ar: string) => (lang === "ar" ? ar : en);
  const counts = loading && !collections.length
    ? null
    : {
        all: collections.length,
        active: collections.filter((item) => item.isActive).length,
        draft: collections.filter((item) => !item.isActive).length,
        featured: collections.filter((item) => item.isFeatured).length,
      };

  return (
    <div className="sc-list-page sc-catalog">
      {loadError && (
        <DashboardLoadError message={loadError} busy={loading} onRetry={() => void load()} />
      )}
      <PageHeader
        eyebrow="Catalog / Collections"
        title="Collections"
        description={lang === "ar" ? "نظّم مجموعات المنتجات وترتيب ظهورها في المتجر." : "Organize product collections and their storefront order."}
      >
        <button
          onClick={() => void load()}
          disabled={loading || busy}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> {t("Refresh")}
        </button>
        <button
          onClick={() => setShowCreate(true)}
          disabled={busy || loading}
          className="dashboard-button dashboard-button-primary"
        >
          <FolderPlus className="size-4" /> {t("New collection")}
        </button>
      </PageHeader>

      <div className="sc-list-panel">
        <ListStatusTabs<CollectionFilter>
          label={tr("Collection status", "حالة المجموعات")}
          value={filter}
          onChange={setFilter}
          tabs={[
            { value: "all", label: t("All collections"), count: counts?.all ?? null },
            { value: "active", label: t("Active"), count: counts?.active ?? null },
            { value: "draft", label: t("Draft"), count: counts?.draft ?? null },
            { value: "featured", label: t("Featured"), count: counts?.featured ?? null },
          ]}
        />
        <div className="sc-list-toolbar">
          <label className="sc-list-search">
            <span className="sr-only">{t("Search collections")}</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t("Search collections")}
              placeholder={t("Search collections")}
              className="sc-list-control"
            />
          </label>
        </div>

        {hasFilters ? (
          <div className="sc-list-statusbar" role="status">
            <span>
              <span className="tabular-nums">{tr(`${visible.length} of ${collections.length} shown`, `${visible.length} من ${collections.length} ظاهرة`)}</span>
              {" · "}
              {lang === "ar" ? "امسح الفلاتر لتغيير ترتيب المجموعات." : "Clear filters to change collection order."}
            </span>
            <button type="button" onClick={() => { setSearch(""); setFilter("all"); }} className="sc-list-text-button">
              {lang === "ar" ? "مسح الفلاتر" : "Clear filters"}
            </button>
          </div>
        ) : null}

        {loading && !collections.length ? (
          <div role="status" aria-label={tr("Loading collections", "جارٍ تحميل المجموعات")} className="sc-catalog-skeleton">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="sc-catalog-skeleton-row">
                <span className="sc-catalog-skeleton-thumb" />
                <span className="sc-catalog-skeleton-line" />
              </div>
            ))}
          </div>
        ) : visible.length ? (
          <table className="sc-catalog-table" aria-busy={loading || busy}>
            <thead>
              <tr className="sc-list-thead-row">
                <th scope="col">{t("Collection")}</th>
                <th scope="col" className="is-num sc-catalog-w-products">{tr("Products", "المنتجات")}</th>
                <th scope="col" className="sc-catalog-w-status">{t("Status")}</th>
                <th scope="col" className="sc-catalog-w-position">{t("Position")}</th>
                <th scope="col"><span className="sr-only">{t("Actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item, index) => (
                <tr key={item.id}>
                  <td className="sc-catalog-col-main">
                    <div className="sc-catalog-cell-main">
                    <span className="sc-catalog-thumb" aria-hidden="true">
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt="" />
                      ) : (
                        <Layers3 className="size-4" />
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/dashboard/collections/${item.id}`)}
                      className="sc-catalog-name"
                    >
                      <span className="sc-catalog-title">{item.title}</span>
                      <span className="sc-catalog-meta" dir="ltr">/{item.handle}</span>
                    </button>
                    </div>
                  </td>
                  <td className="is-num" data-label={tr("Products", "المنتجات")}>
                    <span className="tabular-nums">{item.productCount}</span>
                    <span className="sc-catalog-unit"> {t("products")}</span>
                  </td>
                  <td data-label={t("Status")} className="sc-catalog-col-status">
                    <span className="sc-catalog-badges">
                      <span className={`sc-catalog-status ${item.isActive ? "is-on" : "is-off"}`}>
                        {item.isActive ? t("Active") : t("Draft")}
                      </span>
                      {item.isFeatured ? (
                        <span className="sc-catalog-flag">{t("Featured")}</span>
                      ) : null}
                    </span>
                  </td>
                  <td data-label={t("Position")} className="sc-catalog-col-position">
                    <span className="sc-catalog-position">
                      <span className="tabular-nums">
                        <span className="sr-only">{t("Position")} </span>
                        {item.sortOrder + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => void move(item.id, -1)}
                        aria-label={`${t("Move up")}: ${item.title}`}
                        title={hasFilters ? tr("Clear filters to reorder", "امسح الفلاتر لإعادة الترتيب") : t("Move up")}
                        disabled={busy || hasFilters || index === 0}
                        className="sc-catalog-icon-button"
                      >
                        <ArrowUp className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void move(item.id, 1)}
                        aria-label={`${t("Move down")}: ${item.title}`}
                        title={hasFilters ? tr("Clear filters to reorder", "امسح الفلاتر لإعادة الترتيب") : t("Move down")}
                        disabled={busy || hasFilters || index === collections.length - 1}
                        className="sc-catalog-icon-button"
                      >
                        <ArrowDown className="size-3.5" />
                      </button>
                    </span>
                  </td>
                  <td className="sc-catalog-cell-actions">
                    <span className="sc-catalog-actions">
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/collections/${item.id}#add-products`)}
                        title={t("Add products to this collection")}
                        className="sc-catalog-button"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        {t("Add products")}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate(`/dashboard/collections/${item.id}`)}
                        title={t("Edit collection")}
                        className="sc-catalog-icon-button"
                      >
                        <Pencil aria-label={t("Edit collection")} className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        aria-label={`${t("Delete")}: ${item.title}`}
                        title={t("Delete")}
                        disabled={busy}
                        className="sc-catalog-icon-button is-danger"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : !collections.length && !hasFilters && !loadError ? (
          <div className="sc-catalog-empty">
            <p className="sc-catalog-empty-title">{tr("No collections yet", "لا توجد مجموعات بعد")}</p>
            <p className="sc-catalog-empty-text">
              {tr(
                "Group products for the storefront, such as new arrivals or seasonal offers.",
                "اجمع المنتجات لواجهة المتجر، مثل الوصول الجديد أو عروض الموسم.",
              )}
            </p>
            <button
              type="button"
              onClick={() => setShowCreate(true)}
              disabled={busy || loading}
              className="dashboard-button"
            >
              <FolderPlus className="size-4" aria-hidden="true" /> {tr("Create your first collection", "أنشئ أول مجموعة")}
            </button>
          </div>
        ) : (
          <div className="sc-catalog-empty">
            <p className="sc-catalog-empty-title">{t("No collections match this view.")}</p>
            {hasFilters ? (
              <button type="button" onClick={() => { setSearch(""); setFilter("all"); }} className="sc-list-text-button">
                {lang === "ar" ? "مسح الفلاتر" : "Clear filters"}
              </button>
            ) : null}
          </div>
        )}
      </div>

      {showCreate ? (
        <div className="sc-catalog-overlay fixed inset-0 z-[80] grid place-items-center p-4">
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label={t("Create collection")}
            tabIndex={-1}
            className="sc-catalog-dialog max-h-[90dvh] w-full max-w-2xl overflow-y-auto"
          >
            <div className="sc-catalog-dialog-head">
              <div>
                <h2 className="sc-catalog-dialog-title">{t("Create collection")}</h2>
                <p className="sc-catalog-dialog-sub">
                  {lang === "ar" ? "ستفتح صفحة المجموعة بعد الإنشاء لإضافة المنتجات." : "The collection opens after it's created, so you can add products."}
                </p>
              </div>
              <button
                onClick={formGuard.close}
                disabled={saving}
                aria-label={t("Close")}
                className="sc-catalog-icon-button"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="sc-catalog-dialog-assist">
              <ContentAiAssist
                disabled={saving}
                entity="collection"
                query={draft.title}
                values={draft}
                onApply={(patch) => setDraft((current) => ({ ...current, ...patch }))}
              />
            </div>
            <fieldset disabled={saving} className="sc-catalog-form min-w-0 grid gap-4 p-5 sm:grid-cols-2">
              <label>
                <span className="sc-catalog-label">
                  {t("Title")}
                </span>
                <input
                  value={draft.title}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      title: e.target.value,
                      handle: !d.handle || d.handle === slugify(d.title) ? slugify(e.target.value) : d.handle,
                    }))
                  }
                  className="sc-catalog-input"
                />
              </label>
              <label>
                <span className="sc-catalog-label">
                  {t("Handle")}
                </span>
                <input
                  value={draft.handle}
                  placeholder="summer-offers"
                  dir="ltr"
                  onChange={(e) => setDraft((d) => ({ ...d, handle: slugify(e.target.value) }))}
                  className="sc-catalog-input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="sc-catalog-label">
                  {t("Image URL")}
                </span>
                <input
                  value={draft.imageUrl}
                  onChange={(e) => setDraft((d) => ({ ...d, imageUrl: e.target.value }))}
                  className="sc-catalog-input"
                />
              </label>
              <label className="sm:col-span-2">
                <span className="sc-catalog-label">
                  {t("Description")}
                </span>
                <textarea
                  value={draft.description}
                  onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                  className="sc-catalog-input is-area"
                />
              </label>
              <label>
                <span className="sc-catalog-label">
                  {t("SEO title")}
                </span>
                <input
                  value={draft.seoTitle}
                  onChange={(e) => setDraft((d) => ({ ...d, seoTitle: e.target.value }))}
                  className="sc-catalog-input"
                />
              </label>
              <label>
                <span className="sc-catalog-label">
                  {t("SEO description")}
                </span>
                <input
                  value={draft.seoDescription}
                  onChange={(e) => setDraft((d) => ({ ...d, seoDescription: e.target.value }))}
                  className="sc-catalog-input"
                />
              </label>
              <label className="sc-catalog-check">
                <input
                  type="checkbox"
                  checked={draft.isActive}
                  onChange={(e) => setDraft((d) => ({ ...d, isActive: e.target.checked }))}
                />{" "}
                {t("Active")}
              </label>
              <label className="sc-catalog-check">
                <input
                  type="checkbox"
                  checked={draft.isFeatured}
                  onChange={(e) => setDraft((d) => ({ ...d, isFeatured: e.target.checked }))}
                />{" "}
                {t("Featured")}
              </label>
            </fieldset>
            <div className="sc-catalog-dialog-foot">
              <button
                onClick={formGuard.close}
                disabled={saving}
                className="dashboard-button"
              >
                {t("Cancel")}
              </button>
              <button
                onClick={() => void create()}
                disabled={saving}
                className="dashboard-button dashboard-button-primary"
              >
                {saving ? t("Creating…") : t("Create collection")}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <DashboardConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `Delete "${deleteTarget.title}"?` : t("Delete collection?")}
        description="The collection will be removed, but its products stay in the catalog unchanged."
        confirmLabel="Delete collection"
        pendingLabel="Deleting..."
        pending={deleting}
        destructive
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
