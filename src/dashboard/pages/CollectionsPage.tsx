import "@/dashboard/styles/catalog.css";
import "@/dashboard/styles/collections.css";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ExternalLink,
  FolderPlus,
  Layers3,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import CollectionCreateDialog from "@/dashboard/components/collections/CollectionCreateDialog";
import { CollectionThumb } from "@/dashboard/components/collections/CollectionProductRow";
import { useCollectionText } from "@/dashboard/components/collections/useCollectionText";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import {
  deleteDashboardCollection,
  listDashboardCollections,
  reorderDashboardCollections,
  type DashboardCollectionRow,
} from "@/dashboard/data/collections";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { collectionErrorCode } from "@/dashboard/lib/collectionErrors";
import {
  countCollectionGaps,
  filterCollections,
  moveCollection,
  moveCollectionTo,
  type CollectionFilter,
  type CollectionGapFilter,
} from "@/dashboard/lib/collectionWorkspace";
import { formatDateTime, formatShortTime } from "@/dashboard/lib/format";
import { toast } from "@/dashboard/lib/toast";

const FILTERS: readonly CollectionFilter[] = ["all", "active", "draft", "featured"];
const GAPS: readonly CollectionGapFilter[] = ["", "products", "arabic", "image"];

export default function CollectionsPage() {
  const { t, tr, lang, message, products: productCount } = useCollectionText();
  const [, navigate] = useLocation();
  const [collections, setCollections] = useState<DashboardCollectionRow[]>([]);
  const [search, setSearch] = useDashboardQueryState<string>("search", "");
  const [filter, setFilter] = useDashboardQueryState<CollectionFilter>("filter", "all", FILTERS);
  const [gap, setGap] = useDashboardQueryState<CollectionGapFilter>("missing", "", GAPS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DashboardCollectionRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [reordering, setReordering] = useState(false);
  const mutationLock = useRef(false);
  // The order on screen while it is being saved, null otherwise.
  const wantedOrder = useRef<DashboardCollectionRow[] | null>(null);
  const loadRequest = useRef(0);
  const table = useRef<HTMLTableElement>(null);
  const focusAfter = useRef<{ id: string; action: "up" | "down" } | null>(null);

  /** The list as the database has it now, or null when it could not be read. */
  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    setLoading(true);
    setLoadError("");
    try {
      const next = await listDashboardCollections();
      if (request === loadRequest.current) setCollections(next);
      return next;
    } catch (cause) {
      if (request === loadRequest.current) {
        setLoadError(cause instanceof Error ? cause.message : "Unable to load collections.");
      }
      return null;
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      loadRequest.current += 1;
    };
  }, [load]);

  // A row that moves drops the keyboard focus: give it back to the same arrow.
  useLayoutEffect(() => {
    const target = focusAfter.current;
    if (!target || (document.activeElement && document.activeElement !== document.body)) return;
    focusAfter.current = null;
    table.current
      ?.querySelector<HTMLElement>(
        `[data-collection="${target.id}"] [data-action="${target.action}"]`,
      )
      ?.focus({ preventScroll: true });
  }, [collections]);

  const visible = useMemo(
    () => filterCollections(collections, search, filter, gap),
    [collections, filter, gap, search],
  );
  const gaps = useMemo(() => countCollectionGaps(collections), [collections]);
  const handles = useMemo(
    () => new Set(collections.map((item) => item.handle.toLowerCase())),
    [collections],
  );
  const hasFilters = Boolean(search.trim()) || filter !== "all" || gap !== "";
  const clearFilters = () => {
    setSearch("");
    setFilter("all");
    setGap("");
  };
  const busy = deleting || reordering;

  /**
   * The row moves on screen at once. Presses while an order is being saved are
   * saved right after it: on a slow connection no press may be lost.
   */
  const reorder = async (
    next: DashboardCollectionRow[] | null,
    focus: typeof focusAfter.current = null,
  ) => {
    if (!next || loading || hasFilters || (mutationLock.current && !wantedOrder.current)) return;
    focusAfter.current = focus;
    setCollections(next);
    const saving = Boolean(wantedOrder.current);
    wantedOrder.current = next;
    if (saving) return;
    mutationLock.current = true;
    setReordering(true);
    let stored = collections;
    let sent = next;
    try {
      do {
        sent = wantedOrder.current;
        await reorderDashboardCollections(
          sent.map((item) => ({ id: item.id, sortOrder: item.sortOrder })),
          stored.map((item) => item.id),
        );
        stored = sent;
      } while (wantedOrder.current !== sent);
      toast.success("Collection order saved.");
    } catch (cause) {
      // Refused or not confirmed: show the order the database has, never a guess.
      const wanted = wantedOrder.current;
      wantedOrder.current = null;
      const current = await load();
      if (!current) setCollections(stored);
      const arrived =
        current?.map((item) => item.id).join() === wanted.map((item) => item.id).join();
      if (collectionErrorCode(cause) === "unconfirmed" && arrived) {
        toast.success("Collection order saved.");
      } else toast.error(cause instanceof Error ? cause.message : "Reorder failed.");
    } finally {
      wantedOrder.current = null;
      mutationLock.current = false;
      setReordering(false);
    }
  };
  const move = (id: string, direction: -1 | 1) =>
    reorder(moveCollection(collections, id, direction), {
      id,
      action: direction < 0 ? "up" : "down",
    });

  const remove = async () => {
    if (!deleteTarget || mutationLock.current || loading) return;
    const item = deleteTarget;
    const gone = () => {
      setCollections((current) => current.filter((collection) => collection.id !== item.id));
      setDeleteTarget(null);
      toast.success("Collection deleted.");
    };
    mutationLock.current = true;
    setDeleting(true);
    try {
      await deleteDashboardCollection(item.id);
      gone();
    } catch (cause) {
      const code = collectionErrorCode(cause);
      const current = code === "unconfirmed" || code === "missing" ? await load() : null;
      if (current && !current.some((collection) => collection.id === item.id)) gone();
      else toast.error(cause instanceof Error ? cause.message : "Collection deletion failed.");
    } finally {
      mutationLock.current = false;
      setDeleting(false);
    }
  };

  const counts =
    loading && !collections.length
      ? null
      : {
          all: collections.length,
          active: collections.filter((item) => item.isActive).length,
          draft: collections.filter((item) => !item.isActive).length,
          featured: collections.filter((item) => item.isFeatured).length,
        };
  const gapLabels = [
    ["products", tr("No products", "بلا منتجات")],
    ["arabic", tr("No Arabic title", "بلا عنوان عربي")],
    ["image", tr("No own image", "بلا صورة خاصة")],
  ] as const;
  const reorderHint = hasFilters
    ? tr("Clear filters to reorder", "امسح الفلاتر لإعادة الترتيب")
    : "";

  return (
    <div className="sc-list-page sc-catalog sc-col">
      {loadError && (
        <DashboardLoadError
          message={message(loadError)}
          busy={loading}
          onRetry={() => void load()}
        />
      )}
      <PageHeader
        eyebrow="Catalog / Collections"
        title="Collections"
        description={tr(
          "Organize product collections and their storefront order.",
          "نظّم مجموعات المنتجات وترتيب ظهورها في المتجر.",
        )}
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || busy}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />{" "}
          {t("Refresh")}
        </button>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          disabled={busy || loading}
          className="dashboard-button dashboard-button-primary"
        >
          <FolderPlus className="size-4" aria-hidden="true" /> {t("New collection")}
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
              onChange={(event) => setSearch(event.target.value)}
              aria-label={t("Search collections")}
              placeholder={tr("Search by title or handle", "ابحث بالعنوان أو معرّف الرابط")}
              className="sc-list-control"
            />
          </label>
          {counts && gapLabels.some(([key]) => gaps[key] > 0) ? (
            <div
              className="sc-col-gaps"
              role="group"
              aria-label={tr("Collections to complete", "مجموعات تحتاج إلى إكمال")}
            >
              <span aria-hidden="true">{tr("To complete:", "تحتاج إلى إكمال:")}</span>
              {gapLabels.map(([key, label]) =>
                gaps[key] || gap === key ? (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={gap === key}
                    onClick={() => setGap(gap === key ? "" : key)}
                  >
                    {label} <bdi>{gaps[key]}</bdi>
                  </button>
                ) : null,
              )}
            </div>
          ) : null}
        </div>

        {hasFilters ? (
          <div className="sc-list-statusbar" role="status">
            <span>
              {tr(
                `${visible.length} of ${collections.length} shown. Clear filters to change collection order.`,
                `${visible.length} من ${collections.length} ظاهرة. امسح الفلاتر لتغيير ترتيب المجموعات.`,
              )}
            </span>
            <button type="button" onClick={clearFilters} className="sc-list-text-button">
              {tr("Clear filters", "مسح الفلاتر")}
            </button>
          </div>
        ) : null}

        {loading && !collections.length ? (
          <div
            role="status"
            aria-label={tr("Loading collections", "جارٍ تحميل المجموعات")}
            className="sc-catalog-skeleton"
          >
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="sc-catalog-skeleton-row">
                <span className="sc-catalog-skeleton-thumb" />
                <span className="sc-catalog-skeleton-line" />
              </div>
            ))}
          </div>
        ) : visible.length ? (
          <table ref={table} className="sc-catalog-table sc-col-table" aria-busy={loading || busy}>
            <thead>
              <tr className="sc-list-thead-row">
                <th scope="col">{t("Position")}</th>
                <th scope="col">{t("Collection")}</th>
                <th scope="col">{tr("Products", "المنتجات")}</th>
                <th scope="col">{t("Status")}</th>
                <th scope="col">{tr("Updated", "آخر تحديث")}</th>
                <th scope="col">
                  <span className="sr-only">{t("Actions")}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => {
                const place = collections.findIndex((row) => row.id === item.id);
                const name = tr(item.title, item.titleAr || item.title);
                const other = tr(item.titleAr, item.titleAr && item.title);
                const href = `/dashboard/collections/${item.id}`;
                const stepBlocked = deleting || loading || hasFilters;
                const upBlocked = stepBlocked || place === 0;
                const downBlocked = stepBlocked || place === collections.length - 1;
                return (
                  <tr key={item.id} data-collection={item.id}>
                    <td data-cell="place">
                      <span className="sc-catalog-position">
                        <span>
                          <span className="sr-only">{t("Position")} </span>
                          <bdi>{place + 1}</bdi>
                        </span>
                        <button
                          type="button"
                          data-action="up"
                          aria-disabled={upBlocked}
                          onClick={() => (upBlocked ? undefined : void move(item.id, -1))}
                          aria-label={`${t("Move up")}: ${name}`}
                          title={reorderHint || t("Move up")}
                          className="sc-catalog-icon-button"
                        >
                          <ArrowUp className="size-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          data-action="down"
                          aria-disabled={downBlocked}
                          onClick={() => (downBlocked ? undefined : void move(item.id, 1))}
                          aria-label={`${t("Move down")}: ${name}`}
                          title={reorderHint || t("Move down")}
                          className="sc-catalog-icon-button"
                        >
                          <ArrowDown className="size-4" aria-hidden="true" />
                        </button>
                      </span>
                    </td>
                    <td data-cell="main">
                      <div className="sc-catalog-cell-main">
                        <CollectionThumb src={item.imageUrl || item.coverUrl} icon={Layers3} />
                        <Link href={href} className="sc-catalog-name">
                          <span className="sc-catalog-title">
                            <bdi>{name}</bdi>
                          </span>
                          <span className="sc-col-row-meta">
                            {other ? (
                              <span className="sc-catalog-meta">
                                <bdi>{other}</bdi>
                              </span>
                            ) : null}
                            <span className="sc-catalog-meta">
                              <bdi dir="ltr">/{item.handle}</bdi>
                            </span>
                          </span>
                        </Link>
                      </div>
                    </td>
                    <td data-cell="count" data-empty={item.productCount === 0}>
                      {productCount(item.productCount)}
                    </td>
                    <td data-cell="status">
                      <span className="sc-catalog-badges">
                        <span className={`sc-catalog-status ${item.isActive ? "is-on" : "is-off"}`}>
                          {item.isActive ? t("Active") : t("Draft")}
                        </span>
                        {item.isFeatured ? (
                          <span className="sc-catalog-flag">{t("Featured")}</span>
                        ) : null}
                      </span>
                    </td>
                    <td data-cell="updated">
                      <time dateTime={item.updatedAt} title={formatDateTime(item.updatedAt, lang)}>
                        {formatShortTime(item.updatedAt, lang)}
                      </time>
                    </td>
                    <td data-cell="actions">
                      <span className="sc-catalog-actions">
                        <button
                          type="button"
                          onClick={() => navigate(`${href}#add-products`)}
                          aria-label={`${t("Add products")}: ${name}`}
                          title={t("Add products to this collection")}
                          className="sc-catalog-button"
                        >
                          <Plus className="size-4" aria-hidden="true" />
                          <span>{t("Add products")}</span>
                        </button>
                        <Link
                          href={href}
                          aria-label={`${t("Edit collection")}: ${name}`}
                          title={t("Edit collection")}
                          className="sc-catalog-icon-button sc-col-edit"
                        >
                          <Pencil className="size-4" aria-hidden="true" />
                        </Link>
                        <DropdownMenu modal={false} dir={lang === "ar" ? "rtl" : "ltr"}>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              disabled={busy}
                              aria-label={`${tr("More actions", "إجراءات أخرى")}: ${name}`}
                              title={tr("More actions", "إجراءات أخرى")}
                              className="sc-catalog-icon-button"
                            >
                              <MoreHorizontal className="size-4" aria-hidden="true" />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="sc-col-menu">
                            <DropdownMenuItem asChild>
                              <Link href={href}>
                                <Pencil aria-hidden="true" />
                                {t("Edit collection")}
                              </Link>
                            </DropdownMenuItem>
                            {item.isActive ? (
                              <DropdownMenuItem asChild>
                                <a
                                  href={`/collections/${encodeURIComponent(item.handle)}`}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  <ExternalLink aria-hidden="true" />
                                  {tr("Open in store", "فتح في المتجر")}
                                </a>
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem disabled>
                                <ExternalLink aria-hidden="true" />
                                {tr("A draft has no store page", "المسودة بلا صفحة في المتجر")}
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              disabled={upBlocked}
                              onSelect={() =>
                                void reorder(moveCollectionTo(collections, item.id, 0))
                              }
                            >
                              <ArrowUpToLine aria-hidden="true" />
                              {tr("Move to the top", "نقل إلى الأول")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={downBlocked}
                              onSelect={() =>
                                void reorder(
                                  moveCollectionTo(collections, item.id, collections.length - 1),
                                )
                              }
                            >
                              <ArrowDownToLine aria-hidden="true" />
                              {tr("Move to the end", "نقل إلى الأخير")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="is-danger"
                              onSelect={() => setDeleteTarget(item)}
                            >
                              <Trash2 aria-hidden="true" />
                              {t("Delete")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : !collections.length && !hasFilters ? (
          loadError ? null : (
            <div className="sc-catalog-empty">
              <p className="sc-catalog-empty-title">
                {tr("No collections yet", "لا توجد مجموعات بعد")}
              </p>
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
                className="dashboard-button dashboard-button-primary"
              >
                <FolderPlus className="size-4" aria-hidden="true" />{" "}
                {tr("Create your first collection", "أنشئ أول مجموعة")}
              </button>
            </div>
          )
        ) : (
          <div className="sc-catalog-empty">
            <p className="sc-catalog-empty-title">{t("No collections match this view.")}</p>
            <button type="button" onClick={clearFilters} className="sc-list-text-button">
              {tr("Clear filters", "مسح الفلاتر")}
            </button>
          </div>
        )}
        {reordering ? (
          <p role="status" className="sc-col-reordering">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {tr("Saving the new order…", "جارٍ حفظ الترتيب الجديد…")}
          </p>
        ) : null}
      </div>

      {showCreate ? (
        <CollectionCreateDialog
          handles={handles}
          onClose={() => setShowCreate(false)}
          onCreated={(created) => {
            setShowCreate(false);
            navigate(`/dashboard/collections/${created.id}`);
          }}
        />
      ) : null}

      <DashboardConfirmDialog
        open={deleteTarget !== null}
        title={
          deleteTarget
            ? tr(`Delete "${deleteTarget.title}"?`, `حذف «${deleteTarget.title}»؟`)
            : t("Delete collection?")
        }
        description={tr(
          "The collection will be removed, but its products stay in the catalog unchanged.",
          "ستُحذف المجموعة، وتبقى منتجاتها في الكتالوج كما هي.",
        )}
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
