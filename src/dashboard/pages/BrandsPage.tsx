import "@/dashboard/styles/categories-brands.css";
import BrandForm, { type BrandImageChange } from "@/dashboard/components/brands/BrandForm";
import BrandList from "@/dashboard/components/brands/BrandList";
import BrandMark from "@/dashboard/components/brands/BrandMark";
import BrandRelationshipPanel from "@/dashboard/components/brands/BrandRelationshipPanel";
import {
  BrandDuplicates,
  BrandImportDialog,
  BrandSalesPanel,
  BrandWorkspaceInsights,
  downloadBrandsCsv,
} from "@/dashboard/components/brands/BrandWorkspaceInsights";
import AssignProductsDialog from "@/dashboard/components/catalog/AssignProductsDialog";
import { CatalogFacts, HomepagePreview } from "@/dashboard/components/catalog/CatalogDetails";
import CatalogProducts from "@/dashboard/components/catalog/CatalogProducts";
import { useRecordActions } from "@/dashboard/components/catalog/CatalogRow";
import {
  CatalogLoadError,
  CatalogSaving,
  CatalogSkeleton,
} from "@/dashboard/components/catalog/CatalogStates";
import CatalogSwitch from "@/dashboard/components/catalog/CatalogSwitch";
import { CatalogFilterChip, CatalogTools } from "@/dashboard/components/catalog/CatalogTools";
import MoveProductDialog from "@/dashboard/components/catalog/MoveProductDialog";
import ReorderList from "@/dashboard/components/catalog/ReorderList";
import { useCatalogRecord } from "@/dashboard/components/catalog/useCatalogRecord";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import {
  assignProductsToDashboardBrand,
  countProductsAssignedToValidBrands,
  createDashboardBrand,
  createUniqueBrandSlug,
  deleteDashboardBrand,
  getBrandProductCount,
  getProductsForBrand,
  importDashboardBrands,
  loadBrandsWorkspace,
  productBelongsToBrand,
  reorderDashboardBrands,
  updateDashboardBrand,
  updateDashboardBrandVisibility,
  uploadDashboardBrandImage,
  removeDashboardBrandImage,
  type BrandBulkPatch,
  type CatalogBrand,
} from "@/dashboard/data/brands";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import {
  buildBrandProductIndex,
  filterAndSortBrands,
  getBrandHealth,
  moveBrand,
} from "@/dashboard/lib/brandWorkspace";
import {
  CATALOG_HOMEPAGE,
  CATALOG_SORTS,
  CATALOG_STATUSES,
  type CatalogHomepage,
  type CatalogSort,
  type CatalogStatus,
  type CatalogView,
  productCategoryName,
  productCountText,
} from "@/dashboard/lib/catalogRecords";
import { readPreference, writePreference } from "@/dashboard/lib/preferenceStorage";
import { toast } from "@/dashboard/lib/toast";
import {
  ArrowLeft,
  Check,
  Download,
  Globe2,
  GripVertical,
  Loader2,
  Pencil,
  Plus,
  Star,
  Trash2,
  TriangleAlert,
  Upload,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

type EditState = {
  mode: "create" | "edit";
  brand: CatalogBrand;
};
type Tab = "products" | "health" | "relations" | "sales" | "details";
const TABS: readonly Tab[] = ["products", "health", "relations", "sales", "details"];
type Health = "all" | "review";
const HEALTH: readonly Health[] = ["all", "review"];
const VIEW_KEY = "dashboard:brands-view";

export default function BrandsPage() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const { role } = useDashboardIdentity();
  const canDelete = role === "admin";
  const [brands, setBrands] = useState<CatalogBrand[]>([]);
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
  const [healthFilter, setHealthFilter] = useDashboardQueryState<Health>("health", "all", HEALTH);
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
  const [importOpen, setImportOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState<CatalogBrand | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CatalogBrand | null>(null);
  const [deleteDestination, setDeleteDestination] = useState("unbranded");
  const [deleting, setDeleting] = useState(false);
  const [moveProduct, setMoveProduct] = useState<DashboardProduct | null>(null);
  const [moveDestination, setMoveDestination] = useState("");
  const [reorderMode, setReorderMode] = useState(false);
  const [reorderDraft, setReorderDraft] = useState<CatalogBrand[]>([]);
  const mutationLock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadBrandsWorkspace()
      .then((workspace) => {
        if (cancelled) return;
        setBrands(workspace.brands);
        setProducts(workspace.products);
        setError("");
      })
      .catch((cause) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Unable to load brands.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadVersion]);

  const patchProductBrandAssignments = (productIds: string[], destination: CatalogBrand | null) => {
    const ids = new Set(productIds);
    if (!ids.size) return;
    setProducts((current) =>
      current.map((product) =>
        ids.has(product.id)
          ? {
              ...product,
              brandId: destination?.id ?? null,
              brand: destination?.name ?? "",
            }
          : product,
      ),
    );
  };

  const reassignProductsFromBrand = (sourceBrandId: string, destination: CatalogBrand | null) => {
    setProducts((current) =>
      current.map((product) =>
        product.brandId === sourceBrandId
          ? {
              ...product,
              brandId: destination?.id ?? null,
              brand: destination?.name ?? "",
            }
          : product,
      ),
    );
  };

  const activeCount = useMemo(() => brands.filter((brand) => brand.active).length, [brands]);
  const featuredCount = useMemo(() => brands.filter((brand) => brand.featured).length, [brands]);
  const assignedValidCount = useMemo(
    () => countProductsAssignedToValidBrands(products, brands),
    [products, brands],
  );

  const productIndex = useMemo(() => buildBrandProductIndex(products), [products]);

  const needsReview = useMemo(
    () =>
      new Set(
        brands
          .filter((brand) =>
            getBrandHealth(brand, productIndex.get(brand.id)?.count ?? 0).some(
              (item) => !item.complete,
            ),
          )
          .map((brand) => brand.id),
      ),
    [brands, productIndex],
  );
  const filteredBrands = useMemo(() => {
    const rows = filterAndSortBrands(
      brands,
      productIndex,
      query,
      statusFilter,
      homepageFilter,
      sortMode,
    );
    return healthFilter === "review" ? rows.filter((brand) => needsReview.has(brand.id)) : rows;
  }, [
    brands,
    productIndex,
    query,
    statusFilter,
    homepageFilter,
    sortMode,
    healthFilter,
    needsReview,
  ]);

  const record = useCatalogRecord(view === "grid", (id) => brands.some((brand) => brand.id === id));
  // One view at a time shows what was opened; beside the list, the first match
  // stands in until something is chosen.
  const selected = record.single
    ? brands.find((brand) => brand.id === record.item)
    : (filteredBrands.find((brand) => brand.id === record.item) ?? filteredBrands[0]);
  const assignedProducts = useMemo(
    () => (selected ? getProductsForBrand(products, selected) : []),
    [products, selected],
  );
  /** Another brand, opened from a ranking or a notice: also when a filter hides it. */
  const openBrand = (id: string) => {
    if (!brands.some((brand) => brand.id === id)) {
      toast.error(ar ? "هالعلامة مش موجودة بالكتالوج هلّق." : "Brand is not in the current catalog");
      return;
    }
    if (!filteredBrands.some((brand) => brand.id === id)) resetFilters();
    record.select(id);
  };

  const openCreate = () => {
    if (mutationLock.current) return;
    const nextOrder = brands.reduce((max, brand) => Math.max(max, brand.order), 0) + 1;
    setEditing({
      mode: "create",
      brand: {
        id: "",
        name: "",
        slug: "",
        description: "",
        active: true,
        featured: false,
        order: nextOrder,
      },
    });
  };

  const openEdit = (brand: CatalogBrand) => {
    if (mutationLock.current) return;
    if (!record.single) record.select(brand.id);
    setEditing({ mode: "edit", brand: { ...brand } });
  };

  const saveBrand = async (nextBrand: CatalogBrand, imageChange: BrandImageChange) => {
    if (mutationLock.current) return false;
    const duplicateSlug = brands.some(
      (brand) =>
        brand.id !== nextBrand.id && brand.slug.toLowerCase() === nextBrand.slug.toLowerCase(),
    );
    if (duplicateSlug) {
      toast.error("That brand slug is already in use.");
      return false;
    }

    mutationLock.current = true;
    setBusy(true);
    const newlyUploaded: string[] = [];
    try {
      // Pictures go up first and the brand is written once, so a refused upload
      // cannot leave half a brand behind.
      let brandToSave = { ...nextBrand };
      const optimized: string[] = [];

      if (imageChange.logoFile) {
        const uploaded = await uploadDashboardBrandImage(
          imageChange.logoFile,
          "logo",
          imageChange.logoBackgroundRemoval,
        );
        newlyUploaded.push(uploaded.url);
        brandToSave = { ...brandToSave, logo: uploaded.url };
        optimized.push(
          `logo ${Math.round(uploaded.conversion.source.bytes / 1024)} KB → ${Math.round(uploaded.conversion.output.bytes / 1024)} KB`,
        );
      }

      if (imageChange.coverFile) {
        const uploaded = await uploadDashboardBrandImage(imageChange.coverFile, "cover");
        newlyUploaded.push(uploaded.url);
        brandToSave = { ...brandToSave, coverImage: uploaded.url };
        optimized.push(
          `cover ${Math.round(uploaded.conversion.source.bytes / 1024)} KB → ${Math.round(uploaded.conversion.output.bytes / 1024)} KB`,
        );
      }

      const saved =
        editing?.mode === "create"
          ? await createDashboardBrand(brandToSave)
          : await updateDashboardBrand(brandToSave);

      setBrands((current) => {
        const exists = current.some((brand) => brand.id === saved.id);
        const next = exists
          ? current.map((brand) => (brand.id === saved.id ? saved : brand))
          : [...current, saved];
        return next.sort((a, b) => a.order - b.order);
      });
      setProducts((current) =>
        current.map((product) =>
          product.brandId === saved.id ? { ...product, brand: saved.name } : product,
        ),
      );
      if (editing?.mode === "create") showRecord(saved.id);

      toast.success(
        optimized.length
          ? `Brand saved. WebP optimized: ${optimized.join(" · ")}.`
          : editing?.mode === "create"
            ? "Brand created successfully."
            : imageChange.removeLogo || imageChange.removeCover
              ? "Brand image removed and changes saved."
              : "Brand changes saved.",
      );
      return true;
    } catch (cause) {
      // Nothing points at the new pictures, so they do not stay in storage.
      await Promise.all(
        newlyUploaded.map((url) => removeDashboardBrandImage(url).catch(() => undefined)),
      );
      toast.error(cause instanceof Error ? cause.message : "Brand save failed.");
      return false;
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const toggleBrand = async (brand: CatalogBrand, patch: Partial<CatalogBrand>) => {
    if (mutationLock.current) return;
    mutationLock.current = true;
    setBusy(true);
    try {
      const saved = await updateDashboardBrand({ ...brand, ...patch });
      setBrands((current) => current.map((item) => (item.id === saved.id ? saved : item)));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Brand update failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const importBrands = async (rows: CatalogBrand[]) => {
    if (mutationLock.current) return false;
    mutationLock.current = true;
    setBusy(true);
    try {
      const created = await importDashboardBrands(rows);
      setBrands((current) => [
        ...current,
        ...created.filter((brand) => !current.some((item) => item.id === brand.id)),
      ]);
      if (created.length) showRecord(created[0].id);
      if (created.length !== rows.length) {
        toast.error(
          lang === "ar"
            ? "تحقق من نتائج الاستيراد قبل المحاولة مرة أخرى"
            : "Check import results before retrying.",
        );
        return false;
      }
      toast.success(lang === "ar" ? "تم استيراد العلامات" : "Brands imported successfully");
      return true;
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Import failed.");
      return false;
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const bulkUpdate = async (ids: string[], patch: BrandBulkPatch) => {
    if (mutationLock.current || !ids.length) return false;
    mutationLock.current = true;
    setBusy(true);
    try {
      const saved = await updateDashboardBrandVisibility(ids, patch);
      const byId = new Map(saved.map((brand) => [brand.id, brand]));
      setBrands((current) => current.map((brand) => byId.get(brand.id) ?? brand));
      if (saved.length !== ids.length) {
        toast.error(
          lang === "ar"
            ? "لم يتم تحديث جميع العلامات. تحقق من الصلاحيات."
            : "Some brands were not updated. Check permissions.",
        );
      } else {
        toast.success(lang === "ar" ? "تم تحديث العلامات المحددة" : "Selected brands updated");
      }
      return saved.length === ids.length;
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Bulk update failed.");
      return false;
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const duplicateBrand = async (brand: CatalogBrand) => {
    if (mutationLock.current) return;
    const now = new Date().toISOString();
    const duplicate: CatalogBrand = {
      ...brand,
      id: "",
      name: brand.name + " Copy",
      slug: createUniqueBrandSlug(brand.slug + "-copy", brands),
      active: false,
      featured: false,
      order: brands.reduce((max, item) => Math.max(max, item.order), 0) + 1,
      createdAt: now,
      updatedAt: now,
    };

    mutationLock.current = true;
    setBusy(true);
    try {
      const created = await createDashboardBrand(duplicate);
      setBrands((current) => [...current, created].sort((a, b) => a.order - b.order));
      showRecord(created.id);
      toast.success("Brand duplicated without its products.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Brand duplication failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const requestDelete = (brand: CatalogBrand, destinationId = "unbranded") => {
    if (mutationLock.current || !canDelete) return;
    if (brands.length <= 1) {
      toast.error("Keep at least one brand in the catalog.");
      return;
    }
    setDeleting(false);
    setDeleteTarget(brand);
    setDeleteDestination(destinationId);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting || mutationLock.current) return;
    const destinationId = deleteDestination === "unbranded" ? null : deleteDestination || null;

    mutationLock.current = true;
    setBusy(true);
    setDeleting(true);
    try {
      const deletedBrandId = deleteTarget.id;
      const destination =
        destinationId === null
          ? null
          : (brands.find((brand) => brand.id === destinationId) ?? null);
      const remainingBrands = brands.filter((brand) => brand.id !== deletedBrandId);

      await deleteDashboardBrand(deletedBrandId, destinationId);

      setBrands(remainingBrands);
      reassignProductsFromBrand(deletedBrandId, destination);
      if (record.item === deletedBrandId) record.close();
      setDeleteTarget(null);
      toast.success("Brand deleted safely. Product assignments were preserved.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Brand deletion failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
      setDeleting(false);
    }
  };

  const assignProducts = async (productIds: string[]) => {
    if (!assignTarget || mutationLock.current) return;
    mutationLock.current = true;
    setBusy(true);
    try {
      await assignProductsToDashboardBrand(productIds, assignTarget.id);
      patchProductBrandAssignments(productIds, assignTarget);
      setAssignTarget(null);
      toast.success(
        productIds.length === 1
          ? "Product assigned to " + assignTarget.name + "."
          : productIds.length + " products assigned to " + assignTarget.name + ".",
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Product assignment failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const removeProductFromBrand = async (product: DashboardProduct) => {
    if (mutationLock.current) return;
    mutationLock.current = true;
    setBusy(true);
    try {
      await assignProductsToDashboardBrand([product.id], null);
      patchProductBrandAssignments([product.id], null);
      toast.success(product.name + " moved to Unbranded.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Removing product from brand failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const confirmMoveProduct = async () => {
    if (!moveProduct || !moveDestination || mutationLock.current) return;
    const destinationId = moveDestination === "unbranded" ? null : moveDestination;
    const destination = brands.find((brand) => brand.id === moveDestination);
    const destinationName = destinationId === null ? "Unbranded" : destination?.name;

    if (!destinationName) {
      toast.error("Choose a destination brand.");
      return;
    }

    mutationLock.current = true;
    setBusy(true);
    try {
      await assignProductsToDashboardBrand([moveProduct.id], destinationId);
      patchProductBrandAssignments([moveProduct.id], destination ?? null);
      toast.success(moveProduct.name + " moved to " + destinationName + ".");
      setMoveProduct(null);
      setMoveDestination("");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Moving product failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const startReorder = () => {
    if (mutationLock.current) return;
    setReorderDraft([...brands].sort((a, b) => a.order - b.order));
    setReorderMode(true);
  };

  const moveReorderItem = (brandId: string, direction: -1 | 1) => {
    if (mutationLock.current) return;
    setReorderDraft((current) => {
      const index = current.findIndex((brand) => brand.id === brandId);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current;

      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  };

  const dropReorderItem = (sourceId: string, destinationId: string) => {
    if (mutationLock.current || sourceId === destinationId) return;
    setReorderDraft((current) => moveBrand(current, sourceId, destinationId));
  };

  const saveReorder = async () => {
    if (!reorderMode || mutationLock.current) return;
    const normalized = reorderDraft.map((brand, index) => ({
      ...brand,
      order: index + 1,
      updatedAt: new Date().toISOString(),
    }));
    mutationLock.current = true;
    setBusy(true);
    try {
      await reorderDashboardBrands(normalized);
      const positions = new Map(normalized.map((brand) => [brand.id, brand.order]));
      // Reordering changes positions only; edits made since opening the draft stay intact.
      setBrands((current) =>
        current
          .map((brand) => ({
            ...brand,
            order: positions.get(brand.id) ?? brand.order,
          }))
          .sort((a, b) => a.order - b.order),
      );
      setReorderMode(false);
      setReorderDraft([]);
      setSortMode("order");
      toast.success("Brand order saved.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Saving brand order failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const resetFilters = () => {
    setQuery("");
    setStatusFilter("all");
    setHomepageFilter("all");
    setHealthFilter("all");
    setSortMode("order");
  };
  /** A new brand is shown even when the filters would hide it from the list. */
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
  const known = !loading && !error;
  const listing = known && brands.length > 0;
  const productCount = (brand: CatalogBrand) => productIndex.get(brand.id)?.count ?? 0;
  const actions = {
    canDelete,
    onEdit: openEdit,
    onViewProducts: (brand: CatalogBrand) => {
      setTab("products");
      record.select(brand.id);
    },
    onAddProduct: setAssignTarget,
    onToggleFeatured: (brand: CatalogBrand) =>
      void toggleBrand(brand, { featured: !brand.featured }),
    onToggleActive: (brand: CatalogBrand) => void toggleBrand(brand, { active: !brand.active }),
    onDuplicate: (brand: CatalogBrand) => void duplicateBrand(brand),
    onDelete: (brand: CatalogBrand) => requestDelete(brand),
  };
  const deleteCount = deleteTarget ? getBrandProductCount(products, deleteTarget) : 0;
  const filterCount = Number(homepageFilter !== "all") + Number(healthFilter !== "all");
  const summary = ar
    ? `${assignedValidCount} منتج مرتبط · ${featuredCount} مميّزة`
    : `${assignedValidCount} products assigned · ${featuredCount} featured`;
  const importButton = (
    <button
      type="button"
      className="sc-btn is-ghost"
      disabled={!known}
      onClick={() => setImportOpen(true)}
    >
      <Upload aria-hidden="true" />
      {ar ? "استيراد" : "Import CSV"}
    </button>
  );

  return (
    <>
      {busy ? <CatalogSaving label={ar ? "عم نحفظ…" : "Saving changes…"} /> : null}
      <fieldset
        disabled={busy}
        aria-busy={loading || busy}
        className={`sc-page sc-products cb-page${reorderMode ? "" : " has-late-actions"}`}
        data-reorder={reorderMode || undefined}
        data-record={(record.single && record.open) || undefined}
      >
        <PageHeader
          eyebrow="Commerce / Catalog"
          title="Brands"
          description="Manage Space Call brands, identity, visibility, order, SEO, and product assignments."
          count={known ? brands.length : null}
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
              {importButton}
              <button
                type="button"
                className="sc-btn is-ghost"
                disabled={!listing || !filteredBrands.length}
                aria-label={ar ? "تصدير النتائج CSV" : "Export results CSV"}
                onClick={() => downloadBrandsCsv(filteredBrands, productCount)}
              >
                <Download aria-hidden="true" />
                {t("Export")}
              </button>
              <button
                type="button"
                className="sc-btn is-primary cb-add"
                disabled={!known}
                onClick={openCreate}
              >
                <Plus aria-hidden="true" />
                {t("Add Brand")}
              </button>
            </>
          )}
        </PageHeader>

        {loading ? (
          <CatalogSkeleton label={ar ? "عم نحمّل العلامات التجارية" : "Loading brands"} />
        ) : error ? (
          <CatalogLoadError
            title={ar ? "ما قدرنا نحمّل العلامات التجارية." : "Brands could not be loaded."}
            error={error}
            onRetry={() => setLoadVersion((current) => current + 1)}
          />
        ) : !brands.length ? (
          <div className="sc-box sc-empty">
            <Globe2 className="size-8" aria-hidden="true" />
            <p className="sc-strong">{t("No brands yet")}</p>
            <p>{t("Create the first brand for the Space Call catalog.")}</p>
            <button type="button" className="sc-btn is-tall is-primary" onClick={openCreate}>
              <Plus aria-hidden="true" />
              {t("Add Brand")}
            </button>
          </div>
        ) : reorderMode ? (
          <>
            <p role="status" className="sc-muted cb-order-note">
              {ar
                ? "اسحب المسكة أو استعمل السهمين. هيك بيصير ترتيب العلامات بالمتجر."
                : "Drag the handle, or use the Up and Down controls. Customers see this order in the store."}
            </p>
            <section id="brand-list" className="sc-box" aria-label={t("Reorder Brands")}>
              <ReorderList
                items={reorderDraft}
                nameOf={(brand) => brand.name}
                mark={(brand) => <BrandMark brand={brand} size={36} />}
                onMove={moveReorderItem}
                onDrop={dropReorderItem}
              />
            </section>
          </>
        ) : (
          <>
            <div className="sc-tabs-row">
              <ListStatusTabs<CatalogStatus>
                label={ar ? "حالة العلامات التجارية" : "Brand status"}
                value={statusFilter}
                onChange={setStatusFilter}
                tabs={[
                  { value: "all", label: "All", count: brands.length },
                  { value: "active", label: "Active", count: activeCount },
                  { value: "hidden", label: "Hidden", count: brands.length - activeCount },
                ]}
              />
              <DashboardListViews
                quiet
                scope="brands"
                keys={["search", "status", "homepage", "health", "sort"]}
                presets={[
                  {
                    name: ar ? "ناقصها بيانات" : "Need review",
                    query: "health=review",
                    icon: TriangleAlert,
                    count: needsReview.size,
                  },
                  {
                    name: "Featured on homepage",
                    label: ar ? "مميّزة بالرئيسية" : undefined,
                    query: "homepage=featured",
                    icon: Star,
                    count: featuredCount,
                  },
                ]}
              />
            </div>

            <CatalogTools
              searchLabel={t("Search Brands")}
              placeholder={ar ? "ابحث عن علامة، منتج أو SKU" : "Search brands, products or SKU"}
              query={query}
              onQueryChange={setQuery}
              homepage={homepageFilter}
              onHomepageChange={setHomepageFilter}
              sort={sortMode}
              onSortChange={setSortMode}
              filterCount={filterCount}
              extraFilters={
                <label className="sc-field-line">
                  <span>{ar ? "بيانات العلامة" : "Brand details"}</span>
                  <select
                    value={healthFilter}
                    onChange={(event) => setHealthFilter(event.target.value as Health)}
                  >
                    <option value="all">{ar ? "الكل" : "All"}</option>
                    <option value="review">
                      {ar ? "ناقصها بيانات أو منتجات" : "Missing details or products"}
                    </option>
                  </select>
                </label>
              }
              addLabel={t("Add Brand")}
              onAdd={openCreate}
            />

            {query || statusFilter !== "all" || filterCount ? (
              <div className="sc-chips">
                {homepageFilter !== "all" ? (
                  <CatalogFilterChip onRemove={() => setHomepageFilter("all")}>
                    {t("Homepage")}:{" "}
                    {homepageFilter === "featured" ? t("Featured") : t("Not Featured")}
                  </CatalogFilterChip>
                ) : null}
                {healthFilter !== "all" ? (
                  <CatalogFilterChip onRemove={() => setHealthFilter("all")}>
                    {ar ? "ناقصها بيانات" : "Need review"}
                  </CatalogFilterChip>
                ) : null}
                <button type="button" onClick={resetFilters} className="sc-link">
                  {t("Clear filters")}
                </button>
                <span role="status" className="sc-muted sc-chips-end">
                  {ar
                    ? `${filteredBrands.length} من ${brands.length}`
                    : `${filteredBrands.length} of ${brands.length} shown`}
                </span>
              </div>
            ) : null}

            <BrandDuplicates
              brands={brands}
              canMerge={canDelete}
              onSelect={(brand) => openBrand(brand.id)}
              onMerge={(source, destination) => requestDelete(source, destination.id)}
            />

            <div className="cb-split" data-view={view} data-open={record.open || undefined}>
              <section id="brand-list" className="sc-box cb-master" aria-label={t("Brands")}>
                {filteredBrands.length ? (
                  <BrandList
                    brands={filteredBrands}
                    selectedId={selected?.id ?? ""}
                    summary={summary}
                    filterKey={JSON.stringify([
                      query,
                      statusFilter,
                      homepageFilter,
                      healthFilter,
                      sortMode,
                    ])}
                    view={view}
                    sort={sortMode}
                    getProductCount={productCount}
                    actions={actions}
                    onView={changeView}
                    onSort={setSortMode}
                    onSelect={(brand) => record.select(brand.id)}
                    onBulkUpdate={bulkUpdate}
                  />
                ) : (
                  <div className="sc-empty cb-empty-small">
                    <p>{t("No brands match these filters")}</p>
                    <button type="button" onClick={resetFilters} className="sc-btn">
                      {t("Reset filters")}
                    </button>
                  </div>
                )}
              </section>

              {selected ? (
                <section id="brand-details" className="sc-box cb-record">
                  <button type="button" className="sc-link cb-back" onClick={record.close}>
                    <ArrowLeft className="dashboard-directional" aria-hidden="true" />
                    {t("Back to brands")}
                  </button>
                  <div className="cb-record-head">
                    <BrandMark brand={selected} size={48} />
                    <div className="grow">
                      <h2 id="catalog-record-name" tabIndex={-1} className="cb-record-name">
                        <bdi>{selected.name}</bdi>
                      </h2>
                      <p className="sc-muted cb-cut">
                        {productCountText(assignedProducts.length, ar)} ·{" "}
                        <bdi dir="ltr">/{selected.slug}</bdi>
                      </p>
                    </div>
                  </div>
                  <nav
                    aria-label={ar ? "أدوات العلامة السريعة" : "Brand quick actions"}
                    className="cb-quick"
                  >
                    <div className="cb-record-actions">
                      <button type="button" className="sc-btn" onClick={() => openEdit(selected)}>
                        <Pencil aria-hidden="true" />
                        {ar ? "تعديل وSEO" : "Edit & SEO"}
                      </button>
                      <MoreMenu
                        label={ar ? "إجراءات العلامة" : "Brand actions"}
                        triggerClassName="sc-btn is-icon"
                        items={recordActions({
                          record: selected,
                          addLabel: t("Assign Products"),
                          storeHref: `/brand/${encodeURIComponent(selected.slug)}`,
                          deleteLabel: t("Delete Brand"),
                          canDelete,
                          onAddProduct: () => setAssignTarget(selected),
                          onDuplicate: () => actions.onDuplicate(selected),
                          onDelete: () => requestDelete(selected),
                          extra: {
                            key: "export",
                            label: ar ? "تصدير CSV" : "Export CSV",
                            icon: Download,
                            onSelect: () =>
                              downloadBrandsCsv([selected], () => assignedProducts.length),
                          },
                        })}
                      />
                    </div>
                    <div className="cb-switches is-row">
                      <CatalogSwitch
                        title={t("Active")}
                        description={
                          ar ? "بتبيّن بين علامات المتجر" : "Available for storefront brand browsing"
                        }
                        checked={selected.active}
                        onChange={(active) => void toggleBrand(selected, { active })}
                      />
                      <CatalogSwitch
                        title={t("Featured")}
                        description={
                          ar ? "بتبيّن بأقسام الرئيسية" : "Show this brand in homepage sections"
                        }
                        checked={selected.featured}
                        onChange={(featured) => void toggleBrand(selected, { featured })}
                      />
                    </div>
                    {!selected.active && selected.featured ? (
                      <p className="sc-notice cb-record-notice">
                        {t(
                          "Hidden status takes precedence. Featured remains saved but is not effectively visible.",
                        )}
                      </p>
                    ) : null}
                    <div className="cb-tabs">
                      {(
                        [
                          ["products", t("Products"), assignedProducts.length],
                          ["health", ar ? "المخزون والاكتمال" : "Stock & health", null],
                          [
                            "relations",
                            ar ? "المجموعات والموردون" : "Collections & suppliers",
                            null,
                          ],
                          ["sales", ar ? "المبيعات" : "Sales", null],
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
                    </div>
                  </nav>
                  <div className="cb-record-body">
                    {tab === "products" ? (
                      <CatalogProducts
                        id="brand-products"
                        ownerId={selected.id}
                        note={t("Each product belongs to one brand.")}
                        emptyText={`${t("No products are assigned to")} ${selected.name} ${t("yet.")}`}
                        moveLabel={t("Move to Brand")}
                        removeLabel={t("Remove from Brand")}
                        products={assignedProducts}
                        detail={(product) => productCategoryName(product, ar) || t("Uncategorized")}
                        onAssign={() => setAssignTarget(selected)}
                        onMove={(product) => {
                          setMoveProduct(product);
                          setMoveDestination("");
                        }}
                        onRemove={(product) => void removeProductFromBrand(product)}
                      />
                    ) : tab === "health" ? (
                      <BrandWorkspaceInsights
                        brand={selected}
                        products={assignedProducts}
                        onEdit={() => openEdit(selected)}
                      />
                    ) : tab === "relations" ? (
                      <BrandRelationshipPanel
                        key={selected.id}
                        brand={selected}
                        products={assignedProducts}
                      />
                    ) : tab === "sales" ? (
                      <BrandSalesPanel brandId={selected.id} onSelect={openBrand} />
                    ) : (
                      <>
                        <CatalogFacts
                          description={selected.description}
                          emptyDescription={t("No description has been added for this brand yet.")}
                          facts={[
                            {
                              label: t("Website"),
                              value: selected.website ? (
                                <a
                                  className="sc-link"
                                  href={selected.website}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  <bdi dir="ltr" className="cb-cut">
                                    {selected.website}
                                  </bdi>
                                </a>
                              ) : null,
                            },
                            { label: t("Sort Order"), value: selected.order },
                            {
                              label: t("SEO Title"),
                              value: selected.seoTitle ? <bdi>{selected.seoTitle}</bdi> : null,
                            },
                            {
                              label: t("Meta Description"),
                              value: selected.seoDescription ? (
                                <bdi>{selected.seoDescription}</bdi>
                              ) : null,
                            },
                          ]}
                        />
                        <HomepagePreview
                          id="brand-homepage-preview"
                          title={t("Brand Preview on Homepage")}
                          active={selected.active}
                          featured={selected.featured}
                          hiddenText={t("This brand is currently hidden from homepage sections.")}
                          featureText={t(
                            "Enable Featured to include it in homepage brand sections.",
                          )}
                          mark={<BrandMark brand={selected} size={56} />}
                          cover={selected.coverImage}
                          name={selected.name}
                          description={
                            selected.description ||
                            t("Explore products from this Space Call brand.")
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
        <BrandForm
          key={editing.brand.id}
          brand={editing.brand}
          brands={brands}
          mode={editing.mode}
          onClose={() => {
            if (!mutationLock.current) setEditing(null);
          }}
          onSave={saveBrand}
        />
      ) : null}

      {importOpen ? (
        <BrandImportDialog
          brands={brands}
          onClose={() => setImportOpen(false)}
          onImport={importBrands}
        />
      ) : null}

      {assignTarget ? (
        <AssignProductsDialog
          kind="brand"
          name={assignTarget.name}
          products={products}
          belongs={(product) => productBelongsToBrand(product, assignTarget)}
          busy={busy}
          onClose={() => setAssignTarget(null)}
          onAssign={(ids) => void assignProducts(ids)}
        />
      ) : null}

      {deleteTarget ? (
        <Dialog
          title={ar ? `حذف ${deleteTarget.name}؟` : `Delete ${deleteTarget.name}?`}
          subtitle={t(
            "This permanently removes the brand record. Products are never deleted and can be reassigned first.",
          )}
          busy={deleting}
          onClose={() => setDeleteTarget(null)}
          footer={
            <>
              <button
                type="button"
                className="sc-btn is-tall"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="sc-btn is-tall is-danger"
                onClick={() => void confirmDelete()}
                disabled={deleting}
                aria-busy={deleting}
              >
                {deleting ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 aria-hidden="true" />
                )}
                {deleting ? t("Deleting…") : t("Delete Brand")}
              </button>
            </>
          }
        >
          {deleteCount > 0 ? (
            <div className="cb-stack">
              <p className="sc-notice">
                <span>
                  {ar
                    ? `فيها ${productCountText(deleteCount, true)}. اختار لوين بينتقلوا قبل ما تحذفها.`
                    : `${productCountText(deleteCount, false)} currently use this brand. Choose where they should move before deletion.`}
                </span>
              </p>
              <label className="sc-field-line">
                <span>{t("Move products to")}</span>
                <select
                  value={deleteDestination}
                  onChange={(event) => setDeleteDestination(event.target.value)}
                  disabled={deleting}
                >
                  <option value="unbranded">{t("Unbranded")}</option>
                  {brands
                    .filter((brand) => brand.id !== deleteTarget.id)
                    .map((brand) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                      </option>
                    ))}
                </select>
              </label>
            </div>
          ) : (
            <p className="sc-ink2">
              {t("This brand has no assigned products, so no reassignment is required.")}
            </p>
          )}
        </Dialog>
      ) : null}

      {moveProduct ? (
        <MoveProductDialog
          productName={moveProduct.name}
          kind="brand"
          value={moveDestination}
          busy={busy}
          options={[
            ...brands
              .filter((brand) => brand.id !== moveProduct.brandId)
              .map((brand) => ({ value: brand.id, label: brand.name })),
            { value: "unbranded", label: t("Unbranded") },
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
