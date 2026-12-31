import "@/dashboard/styles/categories-brands.css";
import CatalogProducts from "@/dashboard/components/catalog/CatalogProducts";
import { CatalogFacts, HomepagePreview } from "@/dashboard/components/catalog/CatalogDetails";
import AssignProductsDialog from "@/dashboard/components/catalog/AssignProductsDialog";
import { useRecordActions } from "@/dashboard/components/catalog/CatalogRow";
import {
  CatalogLoadError,
  CatalogSaving,
  CatalogSkeleton,
} from "@/dashboard/components/catalog/CatalogStates";
import CatalogSwitch from "@/dashboard/components/catalog/CatalogSwitch";
import {
  CatalogFilterChip,
  CatalogSortSelect,
  CatalogTools,
  CatalogViewToggle,
} from "@/dashboard/components/catalog/CatalogTools";
import MoveProductDialog from "@/dashboard/components/catalog/MoveProductDialog";
import ReorderList from "@/dashboard/components/catalog/ReorderList";
import { useCatalogRecord } from "@/dashboard/components/catalog/useCatalogRecord";
import CategoryForm, {
  type CategoryImageChange,
} from "@/dashboard/components/categories/CategoryForm";
import CategoryList from "@/dashboard/components/categories/CategoryList";
import CategoryMark from "@/dashboard/components/categories/CategoryMark";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import {
  assignProductsToDashboardCategory,
  countProductsAssignedToValidCategories,
  createDashboardCategory,
  createUniqueCategorySlug,
  deleteDashboardCategory,
  getCategoryProductCount,
  getProductsForCategory,
  loadCategoriesWorkspace,
  productBelongsToCategory,
  reorderDashboardCategories,
  updateDashboardCategory,
  uploadDashboardCategoryImage,
  type CatalogCategory,
} from "@/dashboard/data/categories";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import { moveBrand } from "@/dashboard/lib/brandWorkspace";
import {
  buildCategoryProductCounts,
  filterAndSortCategories,
} from "@/dashboard/lib/categoryWorkspace";
import {
  CATALOG_HOMEPAGE,
  CATALOG_SORTS,
  CATALOG_STATUSES,
  type CatalogHomepage,
  type CatalogSort,
  type CatalogStatus,
  type CatalogView,
  categoryLabel,
  productCountText,
} from "@/dashboard/lib/catalogRecords";
import { readPreference, writePreference } from "@/dashboard/lib/preferenceStorage";
import { toast } from "@/dashboard/lib/toast";
import {
  ArrowLeft,
  Check,
  GripVertical,
  Loader2,
  Pencil,
  Plus,
  Star,
  Tag,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";

type EditState = {
  mode: "create" | "edit";
  category: CatalogCategory;
};
type Tab = "products" | "details";
const TABS: readonly Tab[] = ["products", "details"];
const VIEW_KEY = "dashboard:categories-view";

export default function CategoriesPage() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { role } = useDashboardIdentity();
  const canDelete = role === "admin";
  const [, navigate] = useLocation();
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [products, setProducts] = useState<DashboardProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [statusFilter, setStatusFilter] = useDashboardQueryState<CatalogStatus>(
    "status",
    "all",
    CATALOG_STATUSES,
  );
  const [homepageFilter, setHomepageFilter] = useDashboardQueryState<CatalogHomepage>(
    "homepage",
    "all",
    CATALOG_HOMEPAGE,
  );
  const [sortMode, setSortMode] = useDashboardQueryState<CatalogSort>(
    "sort",
    "order",
    CATALOG_SORTS,
  );
  const [tab, setTab] = useDashboardQueryState<Tab>("tab", "products", TABS);
  const [view, setView] = useState<CatalogView>("list");
  useEffect(() => {
    if (readPreference(VIEW_KEY) === "grid") setView("grid");
  }, []);
  const [editing, setEditing] = useState<EditState | null>(null);
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CatalogCategory | null>(null);
  const [deleteDestination, setDeleteDestination] = useState("uncategorized");
  const [deleting, setDeleting] = useState(false);
  const [moveProduct, setMoveProduct] = useState<DashboardProduct | null>(null);
  const [moveDestination, setMoveDestination] = useState("");
  const [reorderMode, setReorderMode] = useState(false);
  const [reorderDraft, setReorderDraft] = useState<CatalogCategory[]>([]);
  const [reloadToken, setReloadToken] = useState(0);
  const [mutationPending, setMutationPending] = useState(false);
  const mutationLock = useRef(false);

  const withCategoryMutation =
    <Args extends unknown[]>(operation: (...args: Args) => Promise<void>) =>
    async (...args: Args) => {
      // Block same-tick repeats and overlapping writes before React disables the controls.
      if (mutationLock.current) return;
      mutationLock.current = true;
      setMutationPending(true);
      try {
        await operation(...args);
      } finally {
        mutationLock.current = false;
        setMutationPending(false);
      }
    };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadCategoriesWorkspace()
      .then((workspace) => {
        if (cancelled) return;
        setCategories(workspace.categories);
        setProducts(workspace.products);
        setError("");
      })
      .catch((cause) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Unable to load categories.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const patchProductCategoryAssignments = (
    productIds: string[],
    destination: CatalogCategory | null,
  ) => {
    const ids = new Set(productIds);
    if (!ids.size) return;
    setProducts((current) =>
      current.map((product) =>
        ids.has(product.id)
          ? {
              ...product,
              categoryId: destination?.id ?? null,
              category: destination?.name ?? "",
              categoryAr: destination?.nameAr ?? "",
            }
          : product,
      ),
    );
  };

  const reassignProductsFromCategory = (
    sourceCategoryId: string,
    destination: CatalogCategory | null,
  ) => {
    setProducts((current) =>
      current.map((product) =>
        product.categoryId === sourceCategoryId
          ? {
              ...product,
              categoryId: destination?.id ?? null,
              category: destination?.name ?? "",
              categoryAr: destination?.nameAr ?? "",
            }
          : product,
      ),
    );
  };

  const activeCount = useMemo(
    () => categories.filter((category) => category.active).length,
    [categories],
  );

  const assignedValidCount = useMemo(
    () => countProductsAssignedToValidCategories(products, categories),
    [products, categories],
  );

  const productCounts = useMemo(() => buildCategoryProductCounts(products), [products]);
  const filteredCategories = useMemo(
    () =>
      filterAndSortCategories(
        categories,
        productCounts,
        query,
        statusFilter,
        homepageFilter,
        sortMode,
      ),
    [categories, productCounts, query, statusFilter, homepageFilter, sortMode],
  );

  const record = useCatalogRecord(view === "grid", (id) =>
    categories.some((category) => category.id === id),
  );
  // One view at a time shows what was opened; beside the list, the first match
  // stands in until something is chosen.
  const selected = record.single
    ? categories.find((category) => category.id === record.item)
    : (filteredCategories.find((category) => category.id === record.item) ?? filteredCategories[0]);
  const assignedProducts = useMemo(
    () => (selected ? getProductsForCategory(products, selected) : []),
    [products, selected],
  );

  const openCreate = () => {
    const nextOrder = categories.reduce((max, category) => Math.max(max, category.order), 0) + 1;
    setEditing({
      mode: "create",
      category: {
        id: "",
        name: "",
        slug: "",
        icon: "LayoutGrid",
        description: "",
        active: true,
        order: nextOrder,
        featured: false,
        specTemplate: { sections: [] },
      },
    });
  };

  const openEdit = (category: CatalogCategory) => {
    if (!record.single) record.select(category.id);
    setEditing({ mode: "edit", category: { ...category } });
  };

  const saveCategory = withCategoryMutation(
    async (nextCategory: CatalogCategory, imageChange: CategoryImageChange) => {
      const duplicateSlug = categories.some(
        (category) =>
          category.id !== nextCategory.id &&
          category.slug.toLowerCase() === nextCategory.slug.toLowerCase(),
      );
      if (duplicateSlug) {
        const error = new Error("That category slug is already in use.");
        toast.error(error.message);
        throw error;
      }

      try {
        if (editing?.mode === "create") {
          let saved = await createDashboardCategory(
            imageChange.remove ? { ...nextCategory, image: undefined } : nextCategory,
          );

          if (imageChange.file) {
            const uploaded = await uploadDashboardCategoryImage(saved, imageChange.file);
            saved = uploaded.category;
            toast.success(
              `Category created. Image converted to WebP: ${Math.round(
                uploaded.conversion.source.bytes / 1024,
              )} KB → ${Math.round(uploaded.conversion.output.bytes / 1024)} KB.`,
            );
          } else {
            toast.success("Category created.");
          }

          setCategories((current) => [...current, saved].sort((a, b) => a.order - b.order));
          showRecord(saved.id);
          setEditing(null);
          return;
        }

        let saved = await updateDashboardCategory(
          imageChange.remove ? { ...nextCategory, image: undefined } : nextCategory,
        );

        if (imageChange.file) {
          const uploaded = await uploadDashboardCategoryImage(saved, imageChange.file);
          saved = uploaded.category;
          toast.success(
            `Category saved. Image converted to WebP: ${Math.round(
              uploaded.conversion.source.bytes / 1024,
            )} KB → ${Math.round(uploaded.conversion.output.bytes / 1024)} KB.`,
          );
        } else {
          toast.success(imageChange.remove ? "Category image removed." : "Category saved.");
        }

        setCategories((current) =>
          current.map((category) => (category.id === saved.id ? saved : category)),
        );
        setProducts((current) =>
          current.map((product) =>
            product.categoryId === saved.id
              ? { ...product, category: saved.name, categoryAr: saved.nameAr ?? "" }
              : product,
          ),
        );
        setEditing(null);
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "Category save failed.";
        toast.error(message);
        throw cause;
      }
    },
  );

  const toggleCategory = withCategoryMutation(
    async (category: CatalogCategory, patch: Partial<CatalogCategory>) => {
      try {
        const saved = await updateDashboardCategory({ ...category, ...patch });
        setCategories((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      } catch (cause) {
        toast.error(cause instanceof Error ? cause.message : "Category update failed.");
      }
    },
  );

  const duplicateCategory = withCategoryMutation(async (category: CatalogCategory) => {
    const now = new Date().toISOString();
    const duplicate: CatalogCategory = {
      ...category,
      id: "",
      name: category.name + " Copy",
      nameAr: category.nameAr ? `${category.nameAr} (نسخة)` : category.nameAr,
      slug: createUniqueCategorySlug(category.slug + "-copy", categories),
      active: false,
      featured: false,
      order: categories.reduce((max, item) => Math.max(max, item.order), 0) + 1,
      createdAt: now,
      updatedAt: now,
    };
    try {
      const created = await createDashboardCategory(duplicate);
      setCategories((current) => [...current, created].sort((a, b) => a.order - b.order));
      showRecord(created.id);
      toast.success("Category duplicated without its products.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Category duplication failed.");
    }
  });

  const requestDelete = (category: CatalogCategory) => {
    if (!canDelete) return;
    if (categories.length <= 1) {
      toast.error("Keep at least one category in the catalog.");
      return;
    }
    setDeleting(false);
    setDeleteTarget(category);
    setDeleteDestination("uncategorized");
  };

  const confirmDelete = withCategoryMutation(async () => {
    if (!deleteTarget || deleting) return;
    const destinationId = deleteDestination === "uncategorized" ? null : deleteDestination || null;
    const deletedCategoryId = deleteTarget.id;
    const destination =
      destinationId === null
        ? null
        : (categories.find((category) => category.id === destinationId) ?? null);
    const remainingCategories = categories.filter((category) => category.id !== deletedCategoryId);

    setDeleting(true);
    try {
      await deleteDashboardCategory(deletedCategoryId, destinationId);
      setCategories(remainingCategories);
      reassignProductsFromCategory(deletedCategoryId, destination);
      if (record.item === deletedCategoryId) record.close();
      setDeleteTarget(null);
      toast.success("Category deleted and its products updated.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Category deletion failed.");
    } finally {
      setDeleting(false);
    }
  });

  const assignProducts = withCategoryMutation(async (productIds: string[]) => {
    if (!selected) return;
    try {
      await assignProductsToDashboardCategory(productIds, selected);
      patchProductCategoryAssignments(productIds, selected);
      setAssignmentOpen(false);
      toast.success(
        productIds.length === 1
          ? "Product assigned to " + selected.name + "."
          : productIds.length + " products assigned to " + selected.name + ".",
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Product assignment failed.");
    }
  });

  const removeProductFromCategory = withCategoryMutation(async (product: DashboardProduct) => {
    try {
      await assignProductsToDashboardCategory([product.id], null);
      patchProductCategoryAssignments([product.id], null);
      toast.success(product.name + " moved to Uncategorized.");
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Removing product from category failed.",
      );
    }
  });

  const confirmMoveProduct = withCategoryMutation(async () => {
    if (!moveProduct || !moveDestination) return;
    if (
      moveDestination !== "uncategorized" &&
      !categories.some((category) => category.id === moveDestination)
    ) {
      toast.error(
        lang === "ar"
          ? "اختر تصنيفًا متاحًا قبل نقل المنتج."
          : "Choose an available category before moving the product.",
      );
      return;
    }
    const destination =
      moveDestination === "uncategorized"
        ? null
        : (categories.find((category) => category.id === moveDestination) ?? null);
    const destinationName = destination?.name ?? "Uncategorized";

    try {
      await assignProductsToDashboardCategory([moveProduct.id], destination);
      patchProductCategoryAssignments([moveProduct.id], destination);
      toast.success(moveProduct.name + " moved to " + destinationName + ".");
      setMoveProduct(null);
      setMoveDestination("");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Moving product failed.");
    }
  });

  const startReorder = () => {
    setReorderDraft([...categories].sort((a, b) => a.order - b.order));
    setReorderMode(true);
  };

  const moveReorderItem = (categoryId: string, direction: -1 | 1) => {
    setReorderDraft((current) => {
      const index = current.findIndex((category) => category.id === categoryId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) {
        return current;
      }
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  };

  const dropReorderItem = (sourceId: string, destinationId: string) =>
    setReorderDraft((current) => moveBrand(current, sourceId, destinationId));

  const saveReorder = withCategoryMutation(async () => {
    const normalized = reorderDraft.map((category, index) => ({
      ...category,
      order: index + 1,
      updatedAt: new Date().toISOString(),
    }));
    try {
      await reorderDashboardCategories(normalized);
      // Ordering changes positions only; retain any current category metadata.
      const positions = new Map(normalized.map((category) => [category.id, category.order]));
      setCategories((current) =>
        current
          .map((category) => ({
            ...category,
            order: positions.get(category.id) ?? category.order,
          }))
          .sort((a, b) => a.order - b.order),
      );
      setReorderMode(false);
      setReorderDraft([]);
      setSortMode("order");
      toast.success("Category order saved.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Saving category order failed.");
    }
  });

  const resetFilters = () => {
    setQuery("");
    setStatusFilter("all");
    setHomepageFilter("all");
    setSortMode("order");
  };
  /** A new category is shown even when the filters would hide it from the list. */
  const showRecord = (id: string) => {
    resetFilters();
    record.select(id);
  };
  const changeView = (next: CatalogView) => {
    setView(next);
    writePreference(VIEW_KEY, next);
    record.select("");
  };

  const recordActions = useRecordActions();
  const label = (category: CatalogCategory) => categoryLabel(category, ar);
  const known = !loading && !error;
  const listing = known && categories.length > 0;
  const actions = {
    canDelete,
    onEdit: openEdit,
    onViewProducts: (category: CatalogCategory) => {
      setTab("products");
      record.select(category.id);
    },
    onAddProduct: () => navigate("/dashboard/products/new"),
    onToggleFeatured: (category: CatalogCategory) =>
      void toggleCategory(category, { featured: !category.featured }),
    onToggleActive: (category: CatalogCategory) =>
      void toggleCategory(category, { active: !category.active }),
    onDuplicate: (category: CatalogCategory) => void duplicateCategory(category),
    onDelete: requestDelete,
  };
  const summary = ar
    ? `${assignedValidCount} منتج مرتبط بالتصنيفات`
    : `${assignedValidCount} products assigned to categories`;
  const deleteCount = deleteTarget ? getCategoryProductCount(products, deleteTarget) : 0;

  return (
    <>
      {mutationPending ? (
        <CatalogSaving label={ar ? "عم نحفظ…" : "Saving category changes…"} />
      ) : null}
      <fieldset
        disabled={mutationPending}
        aria-busy={loading || mutationPending}
        className={`sc-page sc-products cb-page${reorderMode ? "" : " has-late-actions"}`}
        data-reorder={reorderMode || undefined}
        data-record={(record.single && record.open) || undefined}
      >
        <PageHeader
          eyebrow="Commerce / Catalog"
          title="Categories"
          description="Manage Space Call browsing categories, icons, visibility, order, and product assignments."
          count={known ? categories.length : null}
        >
          {reorderMode ? (
            <>
              <button
                type="button"
                className="sc-btn"
                onClick={() => {
                  setReorderMode(false);
                  setReorderDraft([]);
                }}
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="sc-btn is-primary"
                onClick={() => void saveReorder()}
              >
                <Check aria-hidden="true" />
                {t("Save Order")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="sc-btn is-ghost"
                disabled={!listing}
                onClick={startReorder}
              >
                <GripVertical aria-hidden="true" />
                {t("Reorder")}
              </button>
              <button
                type="button"
                className="sc-btn is-primary cb-add"
                disabled={!known}
                onClick={openCreate}
              >
                <Plus aria-hidden="true" />
                {t("Add Category")}
              </button>
            </>
          )}
        </PageHeader>

        {loading ? (
          <CatalogSkeleton label={ar ? "عم نحمّل التصنيفات" : "Loading categories"} />
        ) : error ? (
          <CatalogLoadError
            title={ar ? "ما قدرنا نحمّل التصنيفات." : "Categories could not be loaded."}
            error={error}
            onRetry={() => setReloadToken((current) => current + 1)}
          />
        ) : !categories.length ? (
          <div className="sc-box sc-empty">
            <Tag className="size-8" aria-hidden="true" />
            <p className="sc-strong">{t("No categories yet")}</p>
            <p>{t("Create the first browsing category for the Space Call catalog.")}</p>
            <button type="button" className="sc-btn is-tall is-primary" onClick={openCreate}>
              <Plus aria-hidden="true" />
              {t("Add Category")}
            </button>
          </div>
        ) : reorderMode ? (
          <>
            <p role="status" className="sc-muted cb-order-note">
              {ar
                ? "اسحب المسكة أو استعمل السهمين. هيك بيصير ترتيب التصنيفات بالمتجر."
                : "Drag the handle, or use the Up and Down controls. Customers see this order in the store."}
            </p>
            <section id="category-list" className="sc-box" aria-label={t("Reorder Categories")}>
              <ReorderList
                items={reorderDraft}
                nameOf={label}
                mark={(category) => <CategoryMark category={category} size={36} />}
                onMove={moveReorderItem}
                onDrop={dropReorderItem}
              />
            </section>
          </>
        ) : (
          <>
            <div className="sc-tabs-row">
              <ListStatusTabs<CatalogStatus>
                label={ar ? "حالة التصنيفات" : "Category status"}
                value={statusFilter}
                onChange={setStatusFilter}
                tabs={[
                  { value: "all", label: "All", count: categories.length },
                  { value: "active", label: "Active", count: activeCount },
                  { value: "hidden", label: "Hidden", count: categories.length - activeCount },
                ]}
              />
              <DashboardListViews
                quiet
                scope="categories"
                keys={["search", "status", "homepage", "sort"]}
                presets={[
                  {
                    name: "Featured on homepage",
                    label: ar ? "مميّزين بالرئيسية" : undefined,
                    query: "homepage=featured",
                    icon: Star,
                    count: categories.filter((category) => category.featured).length,
                  },
                ]}
              />
            </div>

            <CatalogTools
              searchLabel={t("Search Categories")}
              placeholder={ar ? "ابحث بالتصنيفات" : t("Search Categories")}
              query={query}
              onQueryChange={setQuery}
              homepage={homepageFilter}
              onHomepageChange={setHomepageFilter}
              sort={sortMode}
              onSortChange={setSortMode}
              filterCount={Number(homepageFilter !== "all")}
              addLabel={t("Add Category")}
              onAdd={openCreate}
            />

            {query || statusFilter !== "all" || homepageFilter !== "all" ? (
              <div className="sc-chips">
                {homepageFilter !== "all" ? (
                  <CatalogFilterChip onRemove={() => setHomepageFilter("all")}>
                    {t("Homepage")}:{" "}
                    {homepageFilter === "featured" ? t("Featured") : t("Not Featured")}
                  </CatalogFilterChip>
                ) : null}
                <button type="button" onClick={resetFilters} className="sc-link">
                  {t("Clear filters")}
                </button>
                <span role="status" className="sc-muted sc-chips-end">
                  {ar
                    ? `${filteredCategories.length} من ${categories.length}`
                    : `${filteredCategories.length} of ${categories.length} shown`}
                </span>
              </div>
            ) : null}

            <div className="cb-split" data-view={view} data-open={record.open || undefined}>
              <section id="category-list" className="sc-box cb-master" aria-label={t("Categories")}>
                <div className="cb-list-head">
                  <span className="sc-muted" role="status">
                    {filteredCategories.length}{" "}
                    {ar ? "تصنيف" : filteredCategories.length === 1 ? "category" : "categories"}
                  </span>
                  <span className="cb-list-head-end">
                    <span className="cb-phone-only">
                      <CatalogSortSelect value={sortMode} onChange={setSortMode} />
                    </span>
                    <CatalogViewToggle
                      value={view}
                      gridLabel={t("Storefront Category Grid")}
                      onChange={changeView}
                    />
                  </span>
                </div>
                {!filteredCategories.length ? (
                  <div className="sc-empty cb-empty-small">
                    <p>{t("No categories match these filters")}</p>
                    <button type="button" onClick={resetFilters} className="sc-btn">
                      {t("Reset filters")}
                    </button>
                  </div>
                ) : view === "grid" ? (
                  <div id="storefront-category-grid" className="cb-store-grid">
                    <p className="sc-muted">
                      {ar
                        ? "هيك بيشوفوهن الزباين بصفحة التصنيفات. اضغط على أي تصنيف لتعدّلو."
                        : "This mirrors the public Categories page. Tap any tile to edit it."}
                    </p>
                    <ul>
                      {filteredCategories.map((category) => (
                        <li key={category.id}>
                          <button
                            type="button"
                            onClick={() => openEdit(category)}
                            data-hidden={!category.active || undefined}
                            title={
                              category.active
                                ? t("Visible in storefront")
                                : t("Hidden from storefront")
                            }
                          >
                            <CategoryMark category={category} size={88} />
                            <bdi className="cb-two-lines">{label(category)}</bdi>
                            {category.active ? null : <Pill tone="neutral">{t("Hidden")}</Pill>}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <CategoryList
                    categories={filteredCategories}
                    selectedId={selected?.id ?? ""}
                    getProductCount={(category) => productCounts.get(category.id) ?? 0}
                    actions={actions}
                    onSelect={(category) => record.select(category.id)}
                  />
                )}
                <div className="sc-foot is-inside cb-list-foot">
                  <span>{summary}</span>
                </div>
              </section>

              {selected ? (
                <section id="category-details" className="sc-box cb-record">
                  <button type="button" className="sc-link cb-back" onClick={record.close}>
                    <ArrowLeft className="dashboard-directional" aria-hidden="true" />
                    {t("Back to categories")}
                  </button>
                  <div className="cb-record-head">
                    <CategoryMark category={selected} size={48} />
                    <div className="grow">
                      <h2 id="catalog-record-name" tabIndex={-1} className="cb-record-name">
                        <bdi>{label(selected)}</bdi>
                      </h2>
                      <p className="sc-muted cb-cut">
                        {productCountText(assignedProducts.length, ar)} ·{" "}
                        <bdi dir="ltr">/{selected.slug}</bdi>
                      </p>
                    </div>
                    <div className="cb-record-actions">
                      <button type="button" className="sc-btn" onClick={() => openEdit(selected)}>
                        <Pencil aria-hidden="true" />
                        {t("Edit Category")}
                      </button>
                      <MoreMenu
                        label={ar ? "إجراءات التصنيف" : "Category actions"}
                        triggerClassName="sc-btn is-icon"
                        items={recordActions({
                          record: selected,
                          addLabel: ar ? "منتج جديد" : "Add Product",
                          storeHref: `/category/${encodeURIComponent(selected.slug)}`,
                          deleteLabel: t("Delete Category"),
                          canDelete,
                          onAddProduct: actions.onAddProduct,
                          onDuplicate: () => actions.onDuplicate(selected),
                          onDelete: () => requestDelete(selected),
                        })}
                      />
                    </div>
                  </div>
                  <div className="cb-switches is-row">
                    <CatalogSwitch
                      title={t("Active")}
                      description={ar ? "بيبيّن بالمتجر" : "Visible in the storefront"}
                      checked={selected.active}
                      onChange={(active) => void toggleCategory(selected, { active })}
                    />
                    <CatalogSwitch
                      title={t("Featured")}
                      description={
                        ar ? "بيبيّن بأقسام الرئيسية" : "Show this category in homepage sections"
                      }
                      checked={selected.featured}
                      onChange={(featured) => void toggleCategory(selected, { featured })}
                    />
                  </div>
                  {!selected.active && selected.featured ? (
                    <p className="sc-notice cb-record-notice">
                      {t(
                        "Hidden status takes precedence. Featured remains saved but is not effectively visible.",
                      )}
                    </p>
                  ) : null}
                  <nav className="cb-tabs" aria-label={ar ? "أقسام التصنيف" : "Category sections"}>
                    {(
                      [
                        ["products", t("Products"), assignedProducts.length],
                        ["details", ar ? "التفاصيل والمعاينة" : "Details & preview", null],
                      ] as const
                    ).map(([value, text, count]) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={tab === value}
                        onClick={() => setTab(value)}
                      >
                        {text}
                        {count === null ? null : <span className="sc-muted">{count}</span>}
                      </button>
                    ))}
                  </nav>
                  <div className="cb-record-body">
                    {tab === "products" ? (
                      <CatalogProducts
                        id="category-products"
                        ownerId={selected.id}
                        note={t("Each product belongs to one category.")}
                        emptyText={`${t("No products are assigned to")} ${label(selected)} ${t("yet.")}`}
                        moveLabel={t("Move to Category")}
                        removeLabel={t("Remove from Category")}
                        products={assignedProducts}
                        detail={(product) => product.brand || t("No brand")}
                        onAssign={() => setAssignmentOpen(true)}
                        onMove={(product) => {
                          setMoveProduct(product);
                          setMoveDestination("");
                        }}
                        onRemove={(product) => void removeProductFromCategory(product)}
                      />
                    ) : (
                      <>
                        <CatalogFacts
                          description={selected.description}
                          emptyDescription={t(
                            "No description has been added for this category yet.",
                          )}
                          facts={[
                            {
                              label: ar ? "الاسم بالإنكليزي" : "Arabic Name",
                              value: <bdi>{ar ? selected.name : selected.nameAr}</bdi>,
                            },
                            { label: t("Sort Order"), value: selected.order },
                            {
                              label: t("Product specifications"),
                              value: specificationCount(selected, ar),
                            },
                            {
                              label: t("SEO Title"),
                              value: selected.seoTitle ? <bdi>{selected.seoTitle}</bdi> : null,
                            },
                          ]}
                        />
                        <HomepagePreview
                          id="category-homepage-preview"
                          title={t("Category Preview on Homepage")}
                          active={selected.active}
                          featured={selected.featured}
                          hiddenText={t(
                            "This category is currently hidden from homepage sections.",
                          )}
                          featureText={t(
                            "Enable Featured to include it in homepage category sections.",
                          )}
                          mark={<CategoryMark category={selected} size={56} />}
                          name={label(selected)}
                          description={
                            selected.description ||
                            t("Explore the latest products in this Space Call category.")
                          }
                          products={assignedProducts}
                        />
                      </>
                    )}
                  </div>
                </section>
              ) : null}
            </div>
          </>
        )}
      </fieldset>

      {editing ? (
        <CategoryForm
          key={editing.category.id}
          category={editing.category}
          categories={categories}
          mode={editing.mode}
          onClose={() => {
            if (!mutationLock.current) setEditing(null);
          }}
          onSave={saveCategory}
        />
      ) : null}

      {assignmentOpen && selected ? (
        <AssignProductsDialog
          kind="category"
          name={label(selected)}
          products={products}
          belongs={(product) => productBelongsToCategory(product, selected)}
          busy={mutationPending}
          onClose={() => setAssignmentOpen(false)}
          onAssign={(ids) => void assignProducts(ids)}
        />
      ) : null}

      {deleteTarget ? (
        <Dialog
          title={ar ? `حذف ${label(deleteTarget)}؟` : `Delete ${deleteTarget.name}?`}
          subtitle={t("The category can be removed, but products are never deleted.")}
          busy={mutationPending || deleting}
          onClose={() => {
            if (!mutationLock.current) setDeleteTarget(null);
          }}
          footer={
            <>
              <button
                type="button"
                className="sc-btn is-tall"
                onClick={() => setDeleteTarget(null)}
                disabled={mutationPending || deleting}
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="sc-btn is-tall is-danger"
                onClick={() => void confirmDelete()}
                disabled={mutationPending || deleting}
                aria-busy={deleting}
              >
                {deleting ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 aria-hidden="true" />
                )}
                {deleting ? t("Deleting...") : t("Delete Category")}
              </button>
            </>
          }
        >
          {deleteCount > 0 ? (
            <div className="cb-stack">
              <p className="sc-notice">
                <span>
                  {ar
                    ? `فيه ${productCountText(deleteCount, true)}. اختار لوين بينتقلوا قبل ما تحذفو.`
                    : `${productCountText(deleteCount, false)} currently belong to this category. Choose where they should move before deletion.`}
                </span>
              </p>
              <label className="sc-field-line">
                <span>{t("Move products to")}</span>
                <select
                  value={deleteDestination}
                  onChange={(event) => setDeleteDestination(event.target.value)}
                  disabled={mutationPending || deleting}
                >
                  <option value="uncategorized">{t("Uncategorized")}</option>
                  {categories
                    .filter((category) => category.id !== deleteTarget.id)
                    .map((category) => (
                      <option key={category.id} value={category.id}>
                        {label(category)}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          ) : (
            <p className="sc-ink2">
              {t("This category is empty, so no product reassignment is required.")}
            </p>
          )}
        </Dialog>
      ) : null}

      {moveProduct ? (
        <MoveProductDialog
          productName={moveProduct.name}
          kind="category"
          value={moveDestination}
          busy={mutationPending}
          options={[
            ...categories
              .filter((category) => category.id !== moveProduct.categoryId)
              .map((category) => ({ value: category.id, label: label(category) })),
            { value: "uncategorized", label: t("Uncategorized") },
          ]}
          onChange={setMoveDestination}
          onClose={() => {
            setMoveProduct(null);
            setMoveDestination("");
          }}
          onConfirm={() => void confirmMoveProduct()}
        />
      ) : null}
    </>
  );
}

/** "36 fields": what a product of this category can be described with. */
function specificationCount(category: CatalogCategory, ar: boolean) {
  const count = category.specTemplate.sections.reduce(
    (sum, section) => sum + section.fields.length,
    0,
  );
  if (!count) return null;
  return ar
    ? `${count} ${count > 2 && count <= 10 ? "حقول" : "حقل"}`
    : `${count} ${count === 1 ? "field" : "fields"}`;
}
