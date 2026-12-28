import "@/dashboard/styles/catalog.css";
import { PageHeader, PageTitle } from "@/dashboard/components/layout/PageTitle";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { useLanguage } from "@/dashboard/i18n";
import DashboardModal from "@/dashboard/components/DashboardModal";
import {
  Check,
  ChevronDown,
  Eye,
  GripVertical,
  Loader2,
  MoreHorizontal,
  MoveRight,
  Pencil,
  Plus,
  RotateCcw,
  SearchX,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import { CategoryGlyph } from "@/components/CategoryGlyph";
import CategoryForm, {
  type CategoryImageChange,
} from "@/dashboard/components/categories/CategoryForm";
import { CategoryIcon } from "@/dashboard/components/categories/CategoryIcon";
import CategoryList from "@/dashboard/components/categories/CategoryList";
import CategoryPreview from "@/dashboard/components/categories/CategoryPreview";
import CategoryToolbar from "@/dashboard/components/categories/CategoryToolbar";
import ProductAssignmentDialog from "@/dashboard/components/categories/ProductAssignmentDialog";
import {
  assignProductsToDashboardCategory,
  countProductsAssignedToValidCategories,
  createDashboardCategory,
  createUniqueCategorySlug,
  deleteDashboardCategory,
  getCategoryProductCount,
  getProductsForCategory,
  loadCategoriesWorkspace,
  reorderDashboardCategories,
  updateDashboardCategory,
  uploadDashboardCategoryImage,
  type CatalogCategory,
} from "@/dashboard/data/categories";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { buildCategoryProductCounts, filterAndSortCategories } from "@/dashboard/lib/categoryWorkspace";

type EditState = {
  mode: "create" | "edit";
  category: CatalogCategory;
};

function ProductStatus({ status }: { status: DashboardProduct["status"] }) {
  const { t } = useLanguage();
  return (
    <span className={"sc-catalog-status " + (status === "Active" ? "is-on" : status === "Draft" ? "is-draft" : "is-off")}>{t(status)}</span>
  );
}

function ToggleControl({
  checked,
  onChange,
  title,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  title: string;
  description: string;
  disabled?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-lg border border-border bg-card px-3.5 py-3 text-start transition hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
    >
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-foreground">{t(title)}</span>
        <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{t(description)}</span>
      </span>
      <span
        className={
          "relative h-6 w-11 shrink-0 rounded-full transition " +
          (checked ? "bg-primary" : "bg-muted")
        }
      >
        <span
          className={
            "absolute top-1 size-4 rounded-full bg-white shadow-sm transition-all " +
            (checked ? "end-1" : "start-1")
          }
        />
      </span>
    </button>
  );
}

export default function CategoriesPage() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [products, setProducts] = useState<DashboardProduct[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [homepageFilter, setHomepageFilter] = useState("all");
  const [sortMode, setSortMode] = useState("order");
  const [editing, setEditing] = useState<EditState | null>(null);
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CatalogCategory | null>(null);
  const [deleteDestination, setDeleteDestination] = useState("uncategorized");
  const [deleting, setDeleting] = useState(false);
  const [moveProduct, setMoveProduct] = useState<DashboardProduct | null>(null);
  const [moveDestination, setMoveDestination] = useState("");
  const [productMenuId, setProductMenuId] = useState<string | null>(null);
  const [reorderMode, setReorderMode] = useState(false);
  const [reorderDraft, setReorderDraft] = useState<CatalogCategory[]>([]);
  const [reloadToken, setReloadToken] = useState(0);
  const [mutationPending, setMutationPending] = useState(false);
  const mutationLock = useRef(false);

  const withCategoryMutation = <Args extends unknown[]>(
    operation: (...args: Args) => Promise<void>,
  ) => async (...args: Args) => {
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
        setSelectedId((current) =>
          current && workspace.categories.some((category) => category.id === current)
            ? current
            : workspace.categories[0]?.id || "",
        );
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

  const selected = categories.find((category) => category.id === selectedId) || categories[0];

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
            }
          : product,
      ),
    );
  };

  const assignedProducts = useMemo(
    () => (selected ? getProductsForCategory(products, selected) : []),
    [products, selected],
  );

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
    () => filterAndSortCategories(categories, productCounts, query, statusFilter, homepageFilter, sortMode),
    [categories, productCounts, query, statusFilter, homepageFilter, sortMode],
  );

  const listCategories = reorderMode ? reorderDraft : filteredCategories;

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
    setSelectedId(category.id);
    setEditing({ mode: "edit", category: { ...category } });
  };

  const saveCategory = withCategoryMutation(async (nextCategory: CatalogCategory, imageChange: CategoryImageChange) => {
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
        setSelectedId(saved.id);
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
        toast.success(
          imageChange.remove ? "Category image removed." : "Category saved.",
        );
      }

      setCategories((current) =>
        current.map((category) => (category.id === saved.id ? saved : category)),
      );
      setProducts((current) =>
        current.map((product) =>
          product.categoryId === saved.id ? { ...product, category: saved.name } : product,
        ),
      );
      setSelectedId(saved.id);
      setEditing(null);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Category save failed.";
      toast.error(message);
      throw cause;
    }
  });

  const toggleCategory = withCategoryMutation(async (category: CatalogCategory, patch: Partial<CatalogCategory>) => {
    try {
      const saved = await updateDashboardCategory({ ...category, ...patch });
      setCategories((current) => current.map((item) => (item.id === saved.id ? saved : item)));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Category update failed.");
    }
  });

  const duplicateCategory = withCategoryMutation(async (category: CatalogCategory) => {
    const now = new Date().toISOString();
    const duplicate: CatalogCategory = {
      ...category,
      id: "",
      name: category.name + " Copy",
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
      setSelectedId(created.id);
      toast.success("Category duplicated without its products.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Category duplication failed.");
    }
  });

  const requestDelete = (category: CatalogCategory) => {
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
      setSelectedId((current) =>
        current === deletedCategoryId ||
        !remainingCategories.some((category) => category.id === current)
          ? remainingCategories[0]?.id || ""
          : current,
      );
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
      setProductMenuId(null);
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
        current.map((category) => ({
          ...category,
          order: positions.get(category.id) ?? category.order,
        })).sort((a, b) => a.order - b.order),
      );
      setReorderMode(false);
      setReorderDraft([]);
      setSortMode("order");
      toast.success("Category order saved.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Saving category order failed.");
    }
  });

  const scrollToProducts = (category?: CatalogCategory) => {
    if (category) setSelectedId(category.id);
    window.setTimeout(() => {
      document
        .getElementById("category-products")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 20);
  };

  const resetFilters = () => {
    setQuery("");
    setStatusFilter("all");
    setHomepageFilter("all");
    setSortMode("order");
  };

  if (loading) {
    return (
      <div role="status" aria-label={lang === "ar" ? "جارٍ تحميل التصنيفات" : "Loading categories"} className="sc-catalog grid min-h-[360px] place-items-center rounded-xl border border-border bg-card">
        <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
        <p className="font-semibold">{lang === "ar" ? "تعذّر تحميل التصنيفات." : "Categories could not be loaded."}</p>
        <p className="mt-1 break-words text-xs">{error}</p>
        <button type="button" onClick={() => setReloadToken((current) => current + 1)} className="mt-4 min-h-10 rounded-xl border border-current px-4 font-semibold focus-visible:outline-2 focus-visible:outline-offset-2">
          {t("Retry")}
        </button>
      </div>
    );
  }

  if (!categories.length) {
    return (
      <div className="sc-catalog">
        <div className="mb-6">
          <PageTitle eyebrow="Commerce / Catalog" title="Categories" description="Manage Space Call browsing categories, icons, visibility, order, and product assignments." />
        </div>
        <div className="grid min-h-[320px] place-items-center rounded-xl border border-dashed border-border bg-card p-8 text-center">
          <div>
            <CategoryIcon name="LayoutGrid" className="mx-auto size-8 text-muted-foreground" />
            <h2 className="mt-4 text-sm font-semibold text-foreground">{t("No categories yet")}</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">
              {t("Create the first browsing category for the Space Call catalog.")}
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="dashboard-button dashboard-button-primary mt-4"
            >
              <Plus className="size-4" />
              {t("Add Category")}
            </button>
          </div>
        </div>
        {editing && (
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
        )}
      </div>
    );
  }

  return (
    <div className="sc-catalog pb-4 sm:pb-8" aria-busy={mutationPending}>
      {mutationPending && (
        <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {lang === "ar" ? "جارٍ حفظ تغييرات التصنيفات…" : "Saving category changes…"}
        </div>
      )}
      <fieldset disabled={mutationPending} className="contents">
      <PageHeader eyebrow="Commerce / Catalog" title="Categories" description="Manage Space Call browsing categories, icons, visibility, order, and product assignments.">
          {!reorderMode ? (
            <>
              <button
                type="button"
                onClick={startReorder}
                className="dashboard-button"
              >
                <GripVertical className="size-4" aria-hidden="true" />
                {t("Reorder")}
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="dashboard-button dashboard-button-primary"
              >
                <Plus className="size-4" aria-hidden="true" />
                {t("Add Category")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setReorderMode(false);
                  setReorderDraft([]);
                }}
                className="dashboard-button"
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={saveReorder}
                className="dashboard-button dashboard-button-primary"
              >
                <Check className="size-4" aria-hidden="true" />
                {t("Save Order")}
              </button>
            </>
          )}
      </PageHeader>

      {!reorderMode && (
        <div className="sc-list-panel">
          <ListStatusTabs
            label={lang === "ar" ? "حالة التصنيفات" : "Category status"}
            value={statusFilter}
            onChange={setStatusFilter}
            tabs={[
              { value: "all", label: lang === "ar" ? "كل التصنيفات" : "All categories", count: categories.length },
              { value: "active", label: "Active", count: activeCount },
              { value: "hidden", label: "Hidden", count: categories.length - activeCount },
            ]}
          />
          <CategoryToolbar
            query={query}
            onQueryChange={setQuery}
            homepage={homepageFilter}
            onHomepageChange={setHomepageFilter}
            sort={sortMode}
            onSortChange={setSortMode}
            onReset={resetFilters}
          />
          <div className="sc-list-statusbar">
            <span className="sc-catalog-summary">
              {lang === "ar" ? (
                <>
                  <b>{assignedValidCount.toLocaleString()}</b> منتجاً مرتبطاً بالتصنيفات
                </>
              ) : (
                <>
                  <b>{assignedValidCount.toLocaleString()}</b> products assigned to categories
                </>
              )}
              {filteredCategories.length !== categories.length ? (
                <>
                  {" · "}
                  {lang === "ar"
                    ? `${filteredCategories.length} من ${categories.length} ظاهرة`
                    : `${filteredCategories.length} of ${categories.length} shown`}
                </>
              ) : null}
            </span>
          </div>
        </div>
      )}

      <details
        id="storefront-category-grid"
        className="sc-catalog-storefront sc-catalog-card mb-4"
      >
        <summary>
          <span className="min-w-0">
            <span className="sc-catalog-card-title block">
              {t("Storefront Category Grid")}{" "}
              <span className="sc-list-tab-count ms-1 inline-block">{categories.length}</span>
            </span>
            <span className="sc-catalog-card-sub block">
              {lang === "ar"
                ? "تطابق صفحة التصنيفات في المتجر. اضغط أي مربع لتعديل اسمه أو صورته أو ظهوره أو ترتيبه أو منتجاته."
                : t(
                    "This mirrors the public Categories page. Tap any tile to edit its name, image, visibility, order, or assigned products.",
                  )}
            </span>
          </span>
          <ChevronDown className="sc-catalog-chevron shrink-0" aria-hidden="true" />
        </summary>
        <div className="sc-catalog-storefront-body">
        <div className="flex justify-end py-2">
          <button
            type="button"
            onClick={openCreate}
            className="sc-catalog-button"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            {t("Add Category")}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-x-2 gap-y-4 min-[480px]:grid-cols-4 sm:grid-cols-5 lg:grid-cols-7">
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => openEdit(category)}
              className={
                "group flex min-w-0 flex-col items-center gap-2 rounded-lg px-1.5 py-2 text-center transition hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary " +
                (!category.active ? "opacity-45" : "")
              }
              title={category.active ? t("Visible in storefront") : t("Hidden from storefront")}
            >
              <span className="relative grid h-[4.6rem] w-[4.6rem] shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-card sm:h-[5.1rem] sm:w-[5.1rem]">
                {category.image ? (
                  <img
                    src={category.image}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-contain p-1.5"
                  />
                ) : (
                  <CategoryGlyph
                    slug={category.slug}
                    className="h-[4.1rem] w-[4.1rem] sm:h-[4.55rem] sm:w-[4.55rem]"
                  />
                )}
                {!category.active && (
                  <span className="absolute inset-x-1 bottom-1 rounded-md bg-slate-900/75 px-1 py-0.5 text-xs font-medium text-white">
                    {t("Hidden")}
                  </span>
                )}
              </span>
              <span className="line-clamp-2 min-h-[2rem] max-w-full text-[13px] font-medium leading-tight text-foreground">
                {category.name}
              </span>
            </button>
          ))}
        </div>
        </div>
      </details>

      {reorderMode && (
        <div role="status" className="mb-3 flex items-start gap-3 rounded-xl border border-border bg-card p-3.5">
          <GripVertical className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <div className="text-[13px] font-semibold text-foreground">{t("Reorder Categories")}</div>
            <div className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {t(
                "Use the Up and Down controls on any screen size. Save Order normalizes positions to 1, 2, 3…",
              )}
            </div>
          </div>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
        {/* A sticky panel holds its open menu's backdrop: raise both over the page beside it. */}
        <section
          id="category-list"
          className="sc-catalog-master self-start scroll-mt-[6.5rem] rounded-xl border border-border bg-card lg:sticky lg:top-[6.5rem] lg:has-[[role=menu]]:z-10"
        >
          {listCategories.length ? (
            <CategoryList
              categories={listCategories}
              selectedId={selected?.id || ""}
              getProductCount={(category) => getCategoryProductCount(products, category)}
              reorderMode={reorderMode}
              onSelect={(category) => {
                setSelectedId(category.id);
                setProductMenuId(null);
                if (typeof window !== "undefined" && window.innerWidth < 1024) {
                  window.requestAnimationFrame(() => {
                    document.getElementById("category-details")?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                  });
                }
              }}
              onEdit={openEdit}
              onViewProducts={scrollToProducts}
              onAddProduct={(category) => {
                setSelectedId(category.id);
                navigate("/dashboard/products/new");
              }}
              onToggleFeatured={(category) =>
                toggleCategory(category, { featured: !category.featured })
              }
              onToggleActive={(category) => toggleCategory(category, { active: !category.active })}
              onDuplicate={duplicateCategory}
              onDelete={requestDelete}
              onMove={moveReorderItem}
            />
          ) : (
            <div className="grid min-h-56 place-items-center p-5 text-center">
              <div>
                <SearchX className="mx-auto size-7 text-muted-foreground" aria-hidden="true" />
                <div className="mt-3 text-[13px] font-semibold text-foreground">
                  {t("No categories match these filters")}
                </div>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="sc-list-text-button mt-2 inline-flex items-center gap-1.5"
                >
                  <RotateCcw className="size-3.5" />
                  {t("Reset filters")}
                </button>
              </div>
            </div>
          )}
        </section>

        {selected && (
          <div id="category-details" className="min-w-0 scroll-mt-[6.5rem] space-y-4">
            <div className="lg:hidden">
              <button
                type="button"
                onClick={() =>
                  document.getElementById("category-list")?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  })
                }
                className="sc-catalog-button"
              >
                <ChevronDown className="size-3.5 rotate-90 rtl:-rotate-90" aria-hidden="true" />
                {t("Back to categories")}
              </button>
            </div>
            <section className="sc-catalog-card p-4 sm:p-5">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-card">
                    {selected.image ? (
                      <img src={selected.image} alt="" className="size-full object-contain p-1" />
                    ) : (
                      <CategoryGlyph slug={selected.slug} className="size-11" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-lg font-semibold text-foreground">
                        {selected.name}
                      </h2>
                      <span
                        className={
                          "sc-catalog-status " + (selected.active ? "is-on" : "is-off")
                        }
                      >
                        {selected.active ? t("Active") : t("Hidden")}
                      </span>
                      {selected.featured && (
                        <span className="sc-catalog-flag">
                          {t("Featured")}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-[13px] text-muted-foreground">
                      <bdi dir="ltr">/{selected.slug}</bdi> · <span className="tabular-nums">{assignedProducts.length}</span> {t("assigned products")}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                  <button
                    type="button"
                    onClick={() => openEdit(selected)}
                    className="sc-catalog-button"
                  >
                    <Pencil className="size-3.5" />
                    {t("Edit Category")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      document
                        .getElementById("category-homepage-preview")
                        ?.scrollIntoView({ behavior: "smooth", block: "center" })
                    }
                    className="sc-catalog-button"
                  >
                    <Eye className="size-3.5" />
                    {t("Preview")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      scrollToProducts();
                      toast.info(
                        "Product assignment and movement are available below. Custom per-category product ordering is not stored in the current Product model.",
                      );
                    }}
                    className="sc-catalog-button col-span-2 sm:col-auto"
                  >
                    <MoveRight className="size-3.5" />
                    {t("Reorder Products")}
                  </button>
                </div>
              </div>

              <div className="mt-5 grid gap-3 xl:grid-cols-[1.4fr_.8fr]">
                <div className="rounded-lg border border-border bg-muted/30 p-4">
                  <div className="sc-catalog-field-label">
                    {t("Description")}
                  </div>
                  <p className="mt-1 text-[13px] leading-5 text-foreground">
                    {selected.description ||
                      t("No description has been added for this category yet.")}
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <div className="sc-catalog-field-label">
                        {t("Status")}
                      </div>
                      <div className="sc-catalog-field-value">
                        {selected.active ? t("Active") : t("Hidden")}
                      </div>
                    </div>
                    <div>
                      <div className="sc-catalog-field-label">
                        {t("Homepage")}
                      </div>
                      <div className="sc-catalog-field-value">
                        {selected.featured ? t("Featured") : t("Not Featured")}
                      </div>
                    </div>
                    <div>
                      <div className="sc-catalog-field-label">
                        {t("Sort Order")}
                      </div>
                      <div className="sc-catalog-field-value">
                        {selected.order}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <ToggleControl
                    checked={selected.active}
                    onChange={(active) => toggleCategory(selected, { active })}
                    title={t("Active")}
                    description="Visible in the storefront"
                  />
                  <ToggleControl
                    checked={selected.featured}
                    onChange={(featured) => toggleCategory(selected, { featured })}
                    title={t("Featured")}
                    description="Show this category in homepage sections"
                  />
                  {!selected.active && selected.featured && (
                    <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs leading-5 text-amber-800 dark:text-amber-300">
                      {t(
                        "Hidden status takes precedence. Featured remains saved but is not effectively visible.",
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>

            <section
              id="category-products"
              className="sc-catalog-card scroll-mt-5"
            >
              <div className="sc-catalog-card-head">
                <div>
                  <h3 className="sc-catalog-card-title">
                    {t("Products in")} {selected.name}{" "}
                    <span className="sc-list-tab-count ms-1 inline-block">{assignedProducts.length}</span>
                  </h3>
                  <div className="sc-catalog-card-sub">
                    {t(
                      "Each product belongs to one category.",
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAssignmentOpen(true)}
                  className="sc-catalog-button is-primary"
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t("Assign Products")}
                </button>
              </div>

              {assignedProducts.length ? (
                <div className="divide-y divide-border">
                  {assignedProducts.map((product) => (
                    <div
                      key={product.id}
                      className="relative grid gap-3 p-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(90px,.8fr)_80px_80px_82px_36px] xl:items-center xl:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-3 pe-12 xl:pe-0">
                        <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-muted/40 xl:size-10">
                          {product.image ? (
                            <img
                              src={product.image}
                              alt=""
                              className="h-full w-full object-contain p-1.5 xl:p-1"
                            />
                          ) : (
                            <div className="text-xs font-bold text-muted-foreground">
                              {t("No image")}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-2 text-[13px] font-medium leading-5 text-foreground xl:truncate xl:leading-normal">
                            {product.name}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-muted-foreground">
                            {product.brand || "—"}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg bg-muted/40 p-3 xl:contents">
                        <div className="min-w-0">
                          <div className="sc-catalog-field-label xl:hidden">
                            {t("SKU")}
                          </div>
                          <div className="mt-1 truncate text-xs tabular-nums text-muted-foreground xl:mt-0" dir="ltr">
                            {product.sku || "—"}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="sc-catalog-field-label xl:hidden">
                            {t("Price")}
                          </div>
                          <div className="mt-1 text-[13px] font-medium tabular-nums text-foreground xl:mt-0">
                            {"$" + product.price.toLocaleString()}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="sc-catalog-field-label xl:hidden">
                            {t("Stock")}
                          </div>
                          <div
                            className={
                              "mt-1 text-[13px] font-medium tabular-nums xl:mt-0 " +
                              (product.stock < 10 ? "text-rose-600 dark:text-rose-400" : "text-foreground")
                            }
                          >
                            {product.stock}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="sc-catalog-field-label xl:hidden">
                            {t("Status")}
                          </div>
                          <div className="mt-1 xl:mt-0">
                            <ProductStatus status={product.status} />
                          </div>
                        </div>
                      </div>

                      <div className="absolute end-3 top-3 xl:static">
                        <button
                          type="button"
                          aria-label={"Actions for " + product.name}
                          onClick={() =>
                            setProductMenuId((current) =>
                              current === product.id ? null : product.id,
                            )
                          }
                          className="grid size-11 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted lg:size-8"
                        >
                          <MoreHorizontal className="size-4" />
                        </button>

                        {productMenuId === product.id && (
                          <>
                            <button
                              aria-label={t("Close product actions")}
                              className="fixed inset-0 z-[70] cursor-default bg-slate-950/20 lg:bg-transparent"
                              onClick={() => setProductMenuId(null)}
                            />

                            <div
                              role="menu"
                              aria-label={"Actions for " + product.name}
                              className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[80] max-h-[70dvh] overflow-y-auto rounded-2xl border border-border bg-card p-2 shadow-2xl lg:absolute lg:inset-x-auto lg:bottom-auto lg:end-12 lg:top-1/2 lg:max-h-none lg:w-52 lg:-translate-y-1/2 lg:overflow-hidden lg:rounded-xl lg:p-1.5 lg:shadow-xl"
                            >
                              <div className="px-2.5 pb-2 pt-1 lg:hidden">
                                <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-muted" />
                                <div className="truncate text-[13px] font-semibold text-foreground">
                                  {product.name}
                                </div>
                                <div className="mt-0.5 text-xs text-muted-foreground">
                                  {t("Product actions")}
                                </div>
                              </div>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setProductMenuId(null);
                                  navigate("/dashboard/products/" + product.id);
                                }}
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-[13px] font-semibold text-foreground hover:bg-muted lg:min-h-0 lg:gap-2 lg:rounded-lg lg:px-2.5 lg:py-2 lg:text-[13px]"
                              >
                                <Eye className="size-4 text-muted-foreground lg:size-3.5" />
                                {t("View Product")}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setProductMenuId(null);
                                  navigate("/dashboard/products/" + product.id);
                                }}
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-[13px] font-semibold text-foreground hover:bg-muted lg:min-h-0 lg:gap-2 lg:rounded-lg lg:px-2.5 lg:py-2 lg:text-[13px]"
                              >
                                <Pencil className="size-4 text-muted-foreground lg:size-3.5" />
                                {t("Edit Product")}
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setProductMenuId(null);
                                  setMoveProduct(product);
                                  setMoveDestination("");
                                }}
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-[13px] font-semibold text-foreground hover:bg-muted lg:min-h-0 lg:gap-2 lg:rounded-lg lg:px-2.5 lg:py-2 lg:text-[13px]"
                              >
                                <MoveRight className="size-4 text-muted-foreground lg:size-3.5" />
                                {t("Move to Category")}
                              </button>

                              <div className="my-1 border-t border-border" />

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => removeProductFromCategory(product)}
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-[13px] font-semibold text-amber-700 hover:bg-amber-50 lg:min-h-0 lg:gap-2 lg:rounded-lg lg:px-2.5 lg:py-2 lg:text-[13px]"
                              >
                                <X className="size-4 lg:size-3.5" />
                                {t("Remove from Category")}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="grid min-h-52 place-items-center p-6 text-center">
                  <div>
                    <CategoryIcon name={selected.icon} className="mx-auto size-7 text-muted-foreground" />
                    <div className="mt-3 text-[13px] font-semibold text-foreground">
                      {t("No products are assigned to")} {selected.name} {t("yet.")}
                    </div>
                    <button
                      type="button"
                      onClick={() => setAssignmentOpen(true)}
                      className="sc-catalog-button mt-3"
                    >
                      <Plus className="size-3.5" />
                      {t("Assign Products")}
                    </button>
                  </div>
                </div>
              )}
            </section>

            <CategoryPreview category={selected} products={assignedProducts} />
          </div>
        )}
      </div>

      </fieldset>

      {editing && (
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
      )}

      {assignmentOpen && selected && (
        <ProductAssignmentDialog
          category={selected}
          products={products}
          onClose={() => {
            if (!mutationLock.current) setAssignmentOpen(false);
          }}
          onAssign={assignProducts}
        />
      )}

      {deleteTarget && (
        <DashboardModal
          title={"Delete " + deleteTarget.name + "?"}
          subtitle={t("The category can be removed, but products are never deleted.")}
          onClose={() => {
            if (!mutationLock.current) setDeleteTarget(null);
          }}
        >
          {getCategoryProductCount(products, deleteTarget) > 0 ? (
            <div className="space-y-4">
              <div className="rounded-lg bg-amber-500/10 p-3 text-xs leading-5 text-amber-800 dark:text-amber-300">
                <b>
                  {getCategoryProductCount(products, deleteTarget)} {t("products")}
                </b>{" "}
                {t(
                  "currently belong to this category. Choose where they should move before deletion.",
                )}
              </div>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-foreground">
                  {t("Move products to")}
                </span>
                <div className="relative">
                  <select
                    value={deleteDestination}
                    onChange={(event) => setDeleteDestination(event.target.value)}
                    disabled={mutationPending || deleting}
                    className="h-11 w-full appearance-none rounded-xl border border-border bg-card ps-3 pe-9 text-[13px] text-foreground outline-none disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <option value="uncategorized">{t("Uncategorized")}</option>
                    {categories
                      .filter((category) => category.id !== deleteTarget.id)
                      .map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                </div>
              </label>
            </div>
          ) : (
            <div className="rounded-xl bg-muted/50 p-3 text-xs leading-5 text-foreground">
              {t("This category is empty, so no product reassignment is required.")}
            </div>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={mutationPending || deleting}
              className="h-10 rounded-xl border border-border px-4 text-[13px] font-bold text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={mutationPending || deleting}
              aria-busy={deleting}
              className="flex h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-[13px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              {deleting ? t("Deleting...") : t("Delete Category")}
            </button>
          </div>
        </DashboardModal>
      )}

      {moveProduct && (
        <DashboardModal
          title={t("Move Product")}
          subtitle={
            moveProduct.name + " will stay intact; only its category changes."
          }
          onClose={() => {
            if (mutationLock.current) return;
            setMoveProduct(null);
            setMoveDestination("");
          }}
        >
          <label className="block">
            <span className="mb-1.5 block text-xs font-bold text-foreground">
              {t("Destination")}
            </span>
            <div className="relative">
              <select
                value={moveDestination}
                disabled={mutationPending}
                onChange={(event) => setMoveDestination(event.target.value)}
                className="h-11 w-full appearance-none rounded-xl border border-border bg-card ps-3 pe-9 text-[13px] text-foreground outline-none"
              >
                <option value="">{t("Choose category")}</option>
                {categories
                  .filter((category) => category.id !== selected?.id)
                  .map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                <option value="uncategorized">{t("Uncategorized")}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          </label>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              disabled={mutationPending}
              onClick={() => {
                if (mutationLock.current) return;
                setMoveProduct(null);
                setMoveDestination("");
              }}
              className="h-10 rounded-xl border border-border px-4 text-[13px] font-bold text-foreground"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              disabled={mutationPending || !moveDestination}
              aria-busy={mutationPending}
              onClick={confirmMoveProduct}
              className="flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <MoveRight className="size-4" />
              {t("Move Product")}
            </button>
          </div>
        </DashboardModal>
      )}
    </div>
  );
}
