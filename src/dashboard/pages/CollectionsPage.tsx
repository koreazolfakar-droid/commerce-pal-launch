import "@/dashboard/styles/catalog.css";
import "@/dashboard/styles/collections.css";
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  ExternalLink,
  Layers3,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import CollectionCreateDialog from "@/dashboard/components/collections/CollectionCreateDialog";
import { CollectionThumb } from "@/dashboard/components/collections/CollectionProductRow";
import CollectionLoadError from "@/dashboard/components/collections/CollectionLoadError";
import CollectionSkeleton from "@/dashboard/components/collections/CollectionSkeleton";
import { focusRowAction } from "@/dashboard/components/collections/focusRow";
import { useCollectionText } from "@/dashboard/components/collections/useCollectionText";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import {
  deleteDashboardCollection,
  listDashboardCollections,
  reorderDashboardCollections,
  type DashboardCollectionRow,
} from "@/dashboard/data/collections";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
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
  const focusAfter = useRef<{ id: string; action: "up" | "down" | "menu" } | null>(null);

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
    focusRowAction(table.current?.querySelector(`[data-collection="${target.id}"]`), target.action);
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
  /** Phones have no arrows in the row: the same steps are in its menu. */
  const stepsInMenu = useMediaQuery("(max-width: 1023px)");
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
    <div className="sc-page sc-col sc-col-list">
      <PageHeader
        eyebrow="Catalog / Collections"
        title="Collections"
        description={tr(
          "Organize product collections and their storefront order.",
          "نظّم مجموعات المنتجات وترتيب ظهورها في المتجر.",
        )}
        count={counts?.all ?? null}
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || busy}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={loading ? "animate-spin" : undefined} aria-hidden="true" />{" "}
          {t("Refresh")}
        </button>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          disabled={busy || loading}
          className="sc-btn is-primary"
        >
          <Plus aria-hidden="true" /> {t("New collection")}
        </button>
      </PageHeader>

      <div className="sc-tabs-row">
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
        {counts && gapLabels.some(([key]) => gaps[key] > 0 || gap === key) ? (
          <div
            className="sc-col-gaps"
            role="group"
            aria-label={tr("Collections to complete", "مجموعات تحتاج إلى إكمال")}
          >
            <span aria-hidden="true">{tr("To complete:", "بدها إكمال:")}</span>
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

      <div className="sc-tools">
        <label className="sc-search">
          <span className="sr-only">{t("Search collections")}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label={t("Search collections")}
            placeholder={tr("Search by title or handle", "ابحث بالاسم أو الرابط")}
          />
        </label>
      </div>

      {hasFilters ? (
        <div className="sc-col-filtered">
          <span role="status">
            {tr(
              `${visible.length} of ${collections.length} shown. Clear filters to change collection order.`,
              `${visible.length} من ${collections.length} ظاهرة. امسح الفلاتر لتغيير ترتيب المجموعات.`,
            )}
          </span>
          {visible.length ? (
            <button type="button" onClick={clearFilters} className="sc-link">
              {tr("Clear filters", "مسح الفلاتر")}
            </button>
          ) : null}
        </div>
      ) : null}

      {loadError ? (
        <CollectionLoadError
          message={message(loadError)}
          busy={loading}
          onRetry={() => void load()}
        />
      ) : null}

      {loadError && !collections.length ? null : (
        <div className="sc-box sc-table-box sc-list-panel">
          {loading && !collections.length ? (
            <CollectionSkeleton label={tr("Loading collections", "جارٍ تحميل المجموعات")} />
          ) : visible.length ? (
            <table ref={table} className="sc-table sc-col-table" aria-busy={loading || busy}>
              <thead>
                <tr>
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
                        <span className="sc-col-place">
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
                            className="sc-btn is-icon is-ghost"
                          >
                            <ArrowUp aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            data-action="down"
                            aria-disabled={downBlocked}
                            onClick={() => (downBlocked ? undefined : void move(item.id, 1))}
                            aria-label={`${t("Move down")}: ${name}`}
                            title={reorderHint || t("Move down")}
                            className="sc-btn is-icon is-ghost"
                          >
                            <ArrowDown aria-hidden="true" />
                          </button>
                        </span>
                      </td>
                      <td data-cell="main">
                        <Link href={href} className="sc-col-open">
                          <CollectionThumb
                            src={item.imageUrl || item.coverUrl}
                            icon={Layers3}
                            size={44}
                          />
                          <span className="grow">
                            <span className="sc-one-line sc-strong">
                              <bdi>{name}</bdi>
                            </span>
                            <span className="sc-col-row-meta">
                              {other ? <bdi>{other}</bdi> : null}
                              <bdi dir="ltr">/{item.handle}</bdi>
                            </span>
                          </span>
                        </Link>
                      </td>
                      <td data-cell="count" data-empty={item.productCount === 0}>
                        {productCount(item.productCount)}
                      </td>
                      <td data-cell="status">
                        <span className="sc-col-pills">
                          <Pill tone={item.isActive ? "good" : "warn"}>
                            {item.isActive ? t("Active") : t("Draft")}
                          </Pill>
                          {item.isFeatured ? <Pill tone="info">{t("Featured")}</Pill> : null}
                        </span>
                      </td>
                      <td data-cell="updated">
                        <time
                          dateTime={item.updatedAt}
                          title={formatDateTime(item.updatedAt, lang)}
                        >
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
                            className="sc-btn is-ghost sc-col-add"
                          >
                            <Plus aria-hidden="true" />
                            <span>{t("Add products")}</span>
                          </button>
                          <MoreMenu
                            label={`${tr("More actions", "إجراءات أخرى")}: ${name}`}
                            triggerClassName="sc-btn is-icon is-ghost"
                            items={[
                              {
                                key: "edit",
                                label: t("Edit collection"),
                                icon: Pencil,
                                onSelect: () => navigate(href),
                              },
                              stepsInMenu && {
                                key: "add",
                                label: t("Add products"),
                                icon: Plus,
                                onSelect: () => navigate(`${href}#add-products`),
                              },
                              item.isActive
                                ? {
                                    key: "store",
                                    label: tr("Open in store", "فتح في المتجر"),
                                    icon: ExternalLink,
                                    href: `/collections/${encodeURIComponent(item.handle)}`,
                                    external: true,
                                  }
                                : {
                                    key: "store",
                                    label: tr(
                                      "A draft has no store page",
                                      "المسودة بلا صفحة في المتجر",
                                    ),
                                    icon: ExternalLink,
                                    disabled: true,
                                  },
                              stepsInMenu && {
                                key: "up",
                                label: t("Move up"),
                                icon: ArrowUp,
                                disabled: upBlocked,
                                title: reorderHint || undefined,
                                onSelect: () => void move(item.id, -1),
                              },
                              stepsInMenu && {
                                key: "down",
                                label: t("Move down"),
                                icon: ArrowDown,
                                disabled: downBlocked,
                                title: reorderHint || undefined,
                                onSelect: () => void move(item.id, 1),
                              },
                              {
                                key: "top",
                                label: tr("Move to the top", "نقل إلى الأول"),
                                icon: ArrowUpToLine,
                                disabled: upBlocked,
                                title: reorderHint || undefined,
                                onSelect: () =>
                                  void reorder(moveCollectionTo(collections, item.id, 0), {
                                    id: item.id,
                                    action: "menu",
                                  }),
                              },
                              {
                                key: "end",
                                label: tr("Move to the end", "نقل إلى الأخير"),
                                icon: ArrowDownToLine,
                                disabled: downBlocked,
                                title: reorderHint || undefined,
                                onSelect: () =>
                                  void reorder(
                                    moveCollectionTo(collections, item.id, collections.length - 1),
                                    { id: item.id, action: "menu" },
                                  ),
                              },
                              {
                                key: "delete",
                                label: t("Delete"),
                                icon: Trash2,
                                danger: true,
                                disabled: busy,
                                onSelect: () => setDeleteTarget(item),
                              },
                            ]}
                          />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : !collections.length && !hasFilters ? (
            <div className="sc-empty sc-catalog-empty">
              <Layers3 className="size-8" aria-hidden="true" />
              <div>
                <p className="sc-col-empty-title">
                  {tr("No collections yet", "ما في مجموعات بعد")}
                </p>
                <p>
                  {tr(
                    "Group products for the storefront, such as new arrivals or seasonal offers.",
                    "اجمع المنتجات لواجهة المتجر، مثل الوصول الجديد أو عروض الموسم.",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(true)}
                disabled={busy || loading}
                className="sc-btn is-tall"
              >
                <Plus aria-hidden="true" /> {tr("Create your first collection", "أنشئ أول مجموعة")}
              </button>
            </div>
          ) : (
            <div className="sc-empty sc-catalog-empty">
              <Layers3 className="size-8" aria-hidden="true" />
              <p>{t("No collections match this view.")}</p>
              <button type="button" onClick={clearFilters} className="sc-btn is-tall">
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
      )}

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
