import { PageTitle } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import DashboardModal from "@/dashboard/components/DashboardModal";
import {
  Check,
  ChevronDown,
  Eye,
  Download,
  Globe2,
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
import { toast } from "sonner";
import { useLocation } from "wouter";
import BrandAssignmentDialog from "@/dashboard/components/brands/BrandAssignmentDialog";
import BrandForm, { type BrandImageChange } from "@/dashboard/components/brands/BrandForm";
import BrandKpiCards from "@/dashboard/components/brands/BrandKpiCards";
import BrandList from "@/dashboard/components/brands/BrandList";
import BrandMark from "@/dashboard/components/brands/BrandMark";
import BrandPreview from "@/dashboard/components/brands/BrandPreview";
import BrandToolbar from "@/dashboard/components/brands/BrandToolbar";
import BrandRelationshipPanel from "@/dashboard/components/brands/BrandRelationshipPanel";
import { BrandCatalogAlerts, BrandImportDialog, BrandSalesPanel, BrandWorkspaceInsights, downloadBrandsCsv } from "@/dashboard/components/brands/BrandWorkspaceInsights";
import {
  assignProductsToDashboardBrand,
  countProductsAssignedToValidBrands,
  createDashboardBrand,
  createUniqueBrandSlug,
  deleteDashboardBrand,
  getBrandProductCount,
  getProductsForBrand,
  loadBrandsWorkspace,
  reorderDashboardBrands,
  updateDashboardBrand,
  updateDashboardBrandVisibility,
  importDashboardBrands,
  type BrandBulkPatch,
  uploadDashboardBrandImage,
  type CatalogBrand,
} from "@/dashboard/data/brands";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { moveBrand } from "@/dashboard/lib/brandWorkspace";

type EditState = {
  mode: "create" | "edit";
  brand: CatalogBrand;
};

function ProductStatus({ status }: { status: DashboardProduct["status"] }) {
  const { t } = useLanguage();
  const classes =
    status === "Active"
      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
      : status === "Draft"
        ? "bg-amber-500/10 text-amber-700 dark:text-amber-300 dark:bg-amber-500/100/15 dark:text-amber-300"
        : "bg-muted text-muted-foreground";

  return (
    <span className={"rounded-full px-2 py-1 text-xs font-black " + classes}>{t(status)}</span>
  );
}

function Toggle({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      role="switch"
      aria-checked={checked}
      aria-label={t(title)}
      className="flex w-full items-center justify-between gap-4 rounded-xl border border-border bg-card px-3.5 py-3 text-start transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span className="min-w-0">
        <span className="block text-sm font-bold text-foreground">{t(title)}</span>
        <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">{t(description)}</span>
      </span>
      <span
        className={
          "relative h-6 w-11 shrink-0 rounded-full transition " +
          (checked ? "bg-primary" : "bg-muted-foreground/30")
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

export default function BrandsPage() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [brands, setBrands] = useState<CatalogBrand[]>([]);
  const [products, setProducts] = useState<DashboardProduct[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [homepageFilter, setHomepageFilter] = useState("all");
  const [sortMode, setSortMode] = useState("order");
  const [editing, setEditing] = useState<EditState | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CatalogBrand | null>(null);
  const [deleteDestination, setDeleteDestination] = useState("unbranded");
  const [deleting, setDeleting] = useState(false);
  const [moveProduct, setMoveProduct] = useState<DashboardProduct | null>(null);
  const [moveDestination, setMoveDestination] = useState("");
  const [productMenuId, setProductMenuId] = useState<string | null>(null);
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
        setSelectedId((current) =>
          current && workspace.brands.some((brand) => brand.id === current)
            ? current
            : workspace.brands[0]?.id || "",
        );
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

  const productIndex = useMemo(() => {
    const index = new Map<string, { count: number; terms: string[] }>();
    for (const product of products) {
      if (!product.brandId) continue;
      const entry = index.get(product.brandId) ?? { count: 0, terms: [] };
      entry.count += 1;
      entry.terms.push([product.name, product.sku, product.category].filter(Boolean).join(" ").toLowerCase());
      index.set(product.brandId, entry);
    }
    return index;
  }, [products]);

  const filteredBrands = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const next = brands.filter((brand) => {
      const matchesSearch =
        !needle ||
        (brand.name + " " + brand.slug + " " + brand.description).toLowerCase().includes(needle) ||
        (productIndex.get(brand.id)?.terms.some((term) => term.includes(needle)) ?? false);
      const matchesStatus =
        statusFilter === "all" || (statusFilter === "active" ? brand.active : !brand.active);
      const matchesHomepage =
        homepageFilter === "all" ||
        (homepageFilter === "featured" ? brand.featured : !brand.featured);
      return matchesSearch && matchesStatus && matchesHomepage;
    });

    return [...next].sort((a, b) => {
      if (sortMode === "name") return a.name.localeCompare(b.name);
      if (sortMode === "products") {
        return (productIndex.get(b.id)?.count ?? 0) - (productIndex.get(a.id)?.count ?? 0);
      }
      if (sortMode === "updated") {
        return (
          new Date(b.updatedAt || b.createdAt || 0).getTime() -
          new Date(a.updatedAt || a.createdAt || 0).getTime()
        );
      }
      return a.order - b.order;
    });
  }, [brands, productIndex, query, statusFilter, homepageFilter, sortMode]);

  const listBrands = reorderMode ? reorderDraft : filteredBrands;
  const selected = listBrands.find((brand) => brand.id === selectedId) ?? listBrands[0];
  const assignedProducts = useMemo(
    () => (selected ? getProductsForBrand(products, selected) : []),
    [products, selected],
  );
  const [productPagination, setProductPagination] = useState({ brandId: "", page: 0 });
  const productBrandId = selected?.id ?? "";
  if (productPagination.brandId !== productBrandId) setProductPagination({ brandId: productBrandId, page: 0 });
  const productPageCount = Math.max(1, Math.ceil(assignedProducts.length / 12));
  const productPage = Math.min(productPagination.brandId === productBrandId ? productPagination.page : 0, productPageCount - 1);
  const visibleProducts = assignedProducts.slice(productPage * 12, (productPage + 1) * 12);
  const changeProductPage = (page: number) => { setProductMenuId(null); setProductPagination({ brandId: productBrandId, page }); };
  const selectFromOverview = (brand: CatalogBrand) => {
    if (!filteredBrands.some((item) => item.id === brand.id)) resetFilters();
    setSelectedId(brand.id);
    setProductMenuId(null);
    window.requestAnimationFrame(() => document.getElementById("brand-details")?.scrollIntoView({ block: "start", behavior: "smooth" }));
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
    setSelectedId(brand.id);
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
    try {
      let saved =
        editing?.mode === "create"
          ? await createDashboardBrand(nextBrand)
          : await updateDashboardBrand(nextBrand);

      const optimized: string[] = [];

      if (imageChange.logoFile) {
        const uploaded = await uploadDashboardBrandImage(
          imageChange.logoFile,
          "logo",
          imageChange.logoBackgroundRemoval,
        );
        saved = await updateDashboardBrand({ ...saved, logo: uploaded.url });
        optimized.push(
          `logo ${Math.round(uploaded.conversion.source.bytes / 1024)} KB → ${Math.round(uploaded.conversion.output.bytes / 1024)} KB`,
        );
      }

      if (imageChange.coverFile) {
        const uploaded = await uploadDashboardBrandImage(imageChange.coverFile, "cover");
        saved = await updateDashboardBrand({ ...saved, coverImage: uploaded.url });
        optimized.push(
          `cover ${Math.round(uploaded.conversion.source.bytes / 1024)} KB → ${Math.round(uploaded.conversion.output.bytes / 1024)} KB`,
        );
      }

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
      if (editing?.mode === "create") resetFilters();
      setSelectedId(saved.id);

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
      setBrands((current) => [...current, ...created.filter((brand) => !current.some((item) => item.id === brand.id))]);
      if (created.length) { resetFilters(); setSelectedId(created[0].id); }
      if (created.length !== rows.length) { toast.error(lang === "ar" ? "تحقق من نتائج الاستيراد قبل المحاولة مرة أخرى" : "Check import results before retrying."); return false; }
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
        toast.error(lang === "ar" ? "لم يتم تحديث جميع العلامات. تحقق من الصلاحيات." : "Some brands were not updated. Check permissions.");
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
      resetFilters();
      setSelectedId(created.id);
      toast.success("Brand duplicated in Supabase without copying product assignments.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Brand duplication failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const requestDelete = (brand: CatalogBrand, destinationId = "unbranded") => {
    if (mutationLock.current) return;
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
      setSelectedId((current) =>
        current === deletedBrandId || !remainingBrands.some((brand) => brand.id === current)
          ? remainingBrands[0]?.id || ""
          : current,
      );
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
    if (!selected || mutationLock.current) return;
    mutationLock.current = true;
    setBusy(true);
    try {
      await assignProductsToDashboardBrand(productIds, selected.id);
      patchProductBrandAssignments(productIds, selected);
      setAssignmentOpen(false);
      toast.success(
        productIds.length === 1
          ? "Product assigned to " + selected.name + " in Supabase."
          : productIds.length + " products assigned to " + selected.name + " in Supabase.",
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
      setProductMenuId(null);
      toast.success(product.name + " moved to Unbranded in Supabase.");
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
      toast.success(moveProduct.name + " moved to " + destinationName + " in Supabase.");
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
        current.map((brand) => ({
          ...brand,
          order: positions.get(brand.id) ?? brand.order,
        })).sort((a, b) => a.order - b.order),
      );
      setReorderMode(false);
      setReorderDraft([]);
      setSortMode("order");
      toast.success("Brand order saved to Supabase.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Saving brand order failed.");
    } finally {
      mutationLock.current = false;
      setBusy(false);
    }
  };

  const scrollToProducts = (brand?: CatalogBrand) => {
    if (brand) setSelectedId(brand.id);
    window.setTimeout(() => {
      document
        .getElementById("brand-products")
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
      <div role="status" aria-label={lang === "ar" ? "جارٍ تحميل العلامات التجارية" : "Loading brands"} className="grid min-h-[360px] place-items-center rounded-2xl border border-border bg-card">
        <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
      </div>
    );
  }

  if (error) {
    return (
      <div role="alert" className="rounded-2xl border border-destructive/30 bg-destructive/10 p-6 text-sm text-destructive dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
        <p>{error}</p>
        <button type="button" onClick={() => setLoadVersion((current) => current + 1)} className="mt-4 min-h-10 rounded-xl border border-current px-4 font-semibold">
          {lang === "ar" ? "إعادة المحاولة" : "Retry"}
        </button>
      </div>
    );
  }

  if (!brands.length) {
    return (
      <div>
        <div className="mb-6">
          <PageTitle eyebrow="Commerce / Catalog" title="Brands Management" description="Manage Space Call brands, identity, visibility, order, SEO, and product assignments." />
        </div>
        <div className="grid min-h-[320px] place-items-center rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <div>
            <Globe2 className="mx-auto size-8 text-muted-foreground" />
            <h2 className="mt-4 text-[14px] font-black text-foreground">{t("No brands yet")}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Create the first brand for the Space Call catalog.")}
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
            >
              <Plus className="size-4" />
              {t("Add Brand")}
            </button>
          </div>
        </div>
        {editing && (
          <BrandForm
            brand={editing.brand}
            brands={brands}
            mode={editing.mode}
            onClose={() => {
              if (!mutationLock.current) setEditing(null);
            }}
            onSave={saveBrand}
          />
        )}
        <button type="button" onClick={() => setImportOpen(true)} className="mt-3 rounded-lg border border-border px-3 py-2 text-sm">{lang === "ar" ? "استيراد CSV" : "Import CSV"}</button>
        {importOpen && <BrandImportDialog brands={brands} onClose={() => setImportOpen(false)} onImport={importBrands} />}
      </div>
    );
  }

  return (
    <div className="pb-4 sm:pb-8" aria-busy={busy}>
      {busy && (
        <p role="status" className="mb-3 flex items-center gap-2 rounded-xl border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {lang === "ar" ? "جارٍ حفظ التعديلات…" : "Saving changes…"}
        </p>
      )}
      <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
      {!reorderMode && (
        <button
          type="button"
          onClick={openCreate}
          aria-label={t("Add Brand")}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] end-4 z-40 flex h-12 items-center gap-2 rounded-full bg-primary px-5 text-[12px] font-bold text-white shadow-[0_10px_24px_rgba(89,104,234,.35)] transition active:scale-95 lg:hidden"
        >
          <Plus className="size-4" /> {t("Add Brand")}
        </button>
      )}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <PageTitle eyebrow="Commerce / Catalog" title="Brands Management" description="Manage Space Call brands, identity, visibility, order, SEO, and product assignments." />
        </div>

        <div className={"grid w-full shrink-0 gap-2 sm:flex sm:w-auto sm:flex-wrap " + (reorderMode ? "grid-cols-2" : "grid-cols-1") }>
          {!reorderMode ? (
            <>
              <button
                type="button"
                onClick={startReorder}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground transition hover:bg-muted/50 sm:w-auto"
              >
                <GripVertical className="size-4" />
                {t("Reorder")}
              </button>
              <button
                type="button"
                onClick={openCreate}
                className="hidden min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground shadow-sm sm:w-auto lg:flex"
              >
                <Plus className="size-4" />
                {t("Add Brand")}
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
                className="h-10 w-full rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground sm:w-auto"
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={saveReorder}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground sm:w-auto"
              >
                <Check className="size-4" />
                {t("Save Order")}
              </button>
            </>
          )}
        </div>
      </div>

      <BrandKpiCards
        total={brands.length}
        active={activeCount}
        featured={featuredCount}
        assignedProducts={assignedValidCount}
      />

      {!reorderMode && (
        <BrandToolbar
          query={query}
          onQueryChange={setQuery}
          status={statusFilter}
          onStatusChange={setStatusFilter}
          homepage={homepageFilter}
          onHomepageChange={setHomepageFilter}
          sort={sortMode}
          onSortChange={setSortMode}
          onReset={resetFilters}
        />
      )}

      {!reorderMode && (
        <div className="mb-3 space-y-2">
          <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => setImportOpen(true)} className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted"><Plus className="size-4" />{lang === "ar" ? "استيراد CSV" : "Import CSV"}</button><button type="button" disabled={!filteredBrands.length} onClick={() => downloadBrandsCsv(filteredBrands, (brand) => productIndex.get(brand.id)?.count ?? 0)} className="flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-40"><Download className="size-4" />{lang === "ar" ? "تصدير النتائج CSV" : "Export results CSV"}</button></div>
          <BrandCatalogAlerts brands={brands} counts={(brand) => productIndex.get(brand.id)?.count ?? 0} onSelect={selectFromOverview} onMerge={(source, destination) => requestDelete(source, destination.id)} />
          <BrandSalesPanel onSelect={(id) => { const brand = brands.find((item) => item.id === id); if (!brand) { toast.error(lang === "ar" ? "العلامة غير موجودة في الكتالوج الحالي" : "Brand is not in the current catalog"); return; } selectFromOverview(brand); }} />
        </div>
      )}

      {reorderMode && (
        <div className="mb-3 flex items-start gap-3 rounded-2xl border border-primary/20 bg-primary/5 p-3.5">
          <GripVertical className="mt-0.5 size-4 shrink-0 text-primary" />
          <div>
            <div className="text-sm font-bold text-foreground">{t("Reorder Brands")}</div>
            <div className="mt-0.5 text-xs leading-4 text-primary">
              {t("Use Up and Down controls on any screen size. Save Order normalizes positions.")} {lang === "ar" ? "أو اسحب المقبض لترتيب العلامات." : "Or drag the handle to reorder."}
            </div>
          </div>
        </div>
      )}

      <div className={reorderMode ? "space-y-4" : "grid min-w-0 gap-4 xl:grid-cols-[minmax(0,0.7fr)_minmax(0,1fr)] xl:items-start"}>
        <section
          id="brand-list"
          className="min-w-0 scroll-mt-[6.5rem] rounded-2xl border border-border bg-card p-2.5 shadow-[0_8px_24px_rgba(33,47,82,.04)] sm:p-3"
        >
          {listBrands.length ? (
            <BrandList
              brands={listBrands}
              filterKey={JSON.stringify([query, statusFilter, homepageFilter, sortMode, reorderMode])}
              selectedId={selected?.id || ""}
              getProductCount={(brand) => productIndex.get(brand.id)?.count ?? 0}
              reorderMode={reorderMode}
              onSelect={(brand) => {
                setSelectedId(brand.id);
                setProductMenuId(null);
                if (typeof window !== "undefined" && !reorderMode && window.innerWidth < 1280) {
                  window.requestAnimationFrame(() => {
                    document.getElementById("brand-details")?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                  });
                }
              }}
              onEdit={openEdit}
              onViewProducts={scrollToProducts}
              onAddProduct={(brand) => {
                setSelectedId(brand.id);
                setAssignmentOpen(true);
              }}
              onToggleFeatured={(brand) => toggleBrand(brand, { featured: !brand.featured })}
              onToggleActive={(brand) => toggleBrand(brand, { active: !brand.active })}
              onDuplicate={duplicateBrand}
              onDelete={requestDelete}
              onMove={moveReorderItem}
              onBulkUpdate={bulkUpdate}
              onDropBrand={dropReorderItem}
            />
          ) : (
            <div className="grid min-h-56 place-items-center p-5 text-center">
              <div>
                <SearchX className="mx-auto size-7 text-muted-foreground" />
                <div className="mt-3 text-sm font-bold text-foreground">
                  {t("No brands match these filters")}
                </div>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-primary"
                >
                  <RotateCcw className="size-3.5" />
                  {t("Reset filters")}
                </button>
              </div>
            </div>
          )}
        </section>

        {selected && !reorderMode && (
          <div id="brand-details" className="min-w-0 scroll-mt-[6.5rem] space-y-4">
            <div className="xl:hidden">
              <button
                type="button"
                onClick={() =>
                  document.getElementById("brand-list")?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  })
                }
                className="flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3 text-xs font-bold text-foreground shadow-sm"
              >
                <ChevronDown className="size-3.5 rotate-90 rtl:-rotate-90" />
                {t("Back to brands")}
              </button>
            </div>
            <section className="rounded-2xl border border-border bg-card p-4 shadow-[0_8px_24px_rgba(33,47,82,.04)] sm:p-5">
              <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
                <div className="flex min-w-0 items-start gap-3">
                  <BrandMark brand={selected} className="size-12" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="min-w-0 break-words text-lg font-semibold tracking-tight text-foreground">
                        {selected.name}
                      </h2>
                      <span
                        className={
                          "rounded-full px-2 py-1 text-xs font-black " +
                          (selected.active
                            ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                            : "bg-muted text-muted-foreground")
                        }
                      >
                        {selected.active ? t("Active") : t("Hidden")}
                      </span>
                      {selected.featured && (
                        <span className="rounded-full bg-violet-500/10 px-2 py-1 text-xs font-black text-violet-700 dark:text-violet-300">
                          {t("Featured")}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 break-all text-xs text-muted-foreground">
                      /{selected.slug} · {assignedProducts.length} {t("assigned products")}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => requestDelete(selected)}
                    className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3 text-xs font-bold text-destructive transition hover:bg-destructive/15 active:scale-[.98]"
                  >
                    <Trash2 className="size-3.5" />
                    {t("Delete Brand")}
                  </button>
                </div>
              </div>

              <div className="mt-5 grid min-w-0 gap-3 2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,.8fr)]">
                <div className="rounded-2xl border border-border bg-muted/30 p-4">
                  <div className="text-xs font-black uppercase tracking-[.13em] text-muted-foreground">
                    {t("Description")}
                  </div>
                  <p className="mt-2 text-sm leading-5 text-foreground">
                    {selected.description || t("No description has been added for this brand yet.")}
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                        {t("Status")}
                      </div>
                      <div className="mt-1 text-xs font-bold text-foreground">
                        {selected.active ? t("Active") : t("Hidden")}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                        {t("Homepage")}
                      </div>
                      <div className="mt-1 text-xs font-bold text-foreground">
                        {selected.featured ? t("Featured") : t("Not Featured")}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                        {t("Sort Order")}
                      </div>
                      <div className="mt-1 text-xs font-bold text-foreground">
                        {selected.order}
                      </div>
                    </div>
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                        {t("Website")}
                      </div>
                      <div className="mt-1 truncate text-xs font-bold text-foreground">
                        {selected.website || "—"}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <Toggle
                    checked={selected.active}
                    onChange={(active) => toggleBrand(selected, { active })}
                    title={t("Active")}
                    description="Available for storefront brand browsing"
                  />
                  <Toggle
                    checked={selected.featured}
                    onChange={(featured) => toggleBrand(selected, { featured })}
                    title={t("Featured")}
                    description="Show this brand in homepage sections"
                  />
                  {!selected.active && selected.featured && (
                    <div className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs leading-4 text-amber-700 dark:text-amber-300">
                      {t(
                        "Hidden status takes precedence. Featured remains saved but is not effectively visible.",
                      )}
                    </div>
                  )}
                </div>
              </div>
            </section>

            <nav aria-label={lang === "ar" ? "أدوات العلامة السريعة" : "Brand quick actions"} className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-card p-3 sm:grid-cols-3">
              {[
                { label: lang === "ar" ? "تعديل وSEO" : "Edit & SEO", action: () => openEdit(selected) },
                { label: lang === "ar" ? "ربط المنتجات" : "Assign products", action: () => setAssignmentOpen(true) },
                { label: lang === "ar" ? "المخزون والاكتمال" : "Stock & health", action: () => document.getElementById("brand-insights")?.scrollIntoView({ block: "start", behavior: "smooth" }) },
                { label: lang === "ar" ? "المبيعات" : "Sales", action: () => { const panel = document.getElementById("brand-sales"); if (panel instanceof HTMLDetailsElement) panel.open = true; panel?.scrollIntoView({ block: "start", behavior: "smooth" }); } },
                { label: lang === "ar" ? "المجموعات والموردون" : "Collections & suppliers", action: () => { const details = document.getElementById("brand-relationships-details"); if (details instanceof HTMLDetailsElement) details.open = true; document.getElementById("brand-relationships")?.scrollIntoView({ block: "start", behavior: "smooth" }); } },
                { label: lang === "ar" ? "المعاينة" : "Preview", action: () => document.getElementById("brand-homepage-preview")?.scrollIntoView({ block: "start", behavior: "smooth" }) },
                { label: lang === "ar" ? "تصدير" : "Export CSV", action: () => downloadBrandsCsv([selected], () => assignedProducts.length) },
              ].map(({ label, action }) => <button type="button" key={label} onClick={action} className="min-h-11 min-w-0 break-words rounded-lg border border-border px-2 text-sm font-medium text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">{label}</button>)}
            </nav>
            <BrandRelationshipPanel key={selected.id} brand={selected} products={assignedProducts} />
            <BrandWorkspaceInsights brand={selected} products={assignedProducts} onEdit={() => openEdit(selected)} onExport={() => downloadBrandsCsv([selected], () => assignedProducts.length)} />

            <section
              id="brand-products"
              className="@container min-w-0 scroll-mt-[6.5rem] rounded-2xl border border-border bg-card shadow-[0_8px_24px_rgba(33,47,82,.04)]"
            >
              <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div>
                  <div className="text-[13px] font-black text-foreground">
                    {t("Products by")} {selected.name}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {t(
                      "Brand assignment uses store_products.brand_id in Supabase as the single source of truth.",
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAssignmentOpen(true)}
                  className="flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-bold text-primary-foreground"
                >
                  <Plus className="size-3.5" />
                  {t("Assign Products")}
                </button>
              </div>

              {assignedProducts.length ? (
                <div className="divide-y divide-border">
                  {visibleProducts.map((product) => (
                    <div
                      key={product.id}
                      className="relative grid gap-3 p-4 @min-[720px]:grid-cols-[minmax(0,1.5fr)_minmax(90px,.8fr)_80px_80px_82px_36px] @min-[720px]:items-center @min-[720px]:px-5"
                    >
                      <div className="flex min-w-0 items-center gap-3 pe-12 @min-[720px]:pe-0">
                        <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-muted/50 @min-[720px]:size-11 @min-[720px]:rounded-xl">
                          {product.image ? (
                            <img
                              src={product.image}
                              loading="lazy"
                              decoding="async"
                              alt=""
                              className="h-full w-full object-contain p-1.5 @min-[720px]:p-1"
                            />
                          ) : (
                            <div className="text-xs font-bold text-muted-foreground">
                              {t("No image")}
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="line-clamp-2 text-[13px] font-black leading-5 text-foreground @min-[720px]:truncate @min-[720px]:text-sm @min-[720px]:leading-normal">
                            {product.name}
                          </div>
                          <div className="mt-1 truncate text-xs font-medium text-muted-foreground @min-[720px]:text-xs">
                            {product.category || t("Uncategorized")}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-2xl bg-muted/30 p-3 @min-[720px]:contents">
                        <div className="min-w-0">
                          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground @min-[720px]:hidden">
                            {t("SKU")}
                          </div>
                          <div className="mt-1 truncate font-mono text-xs font-semibold text-foreground @min-[720px]:mt-0 @min-[720px]:text-xs @min-[720px]:font-normal @min-[720px]:text-muted-foreground">
                            {product.sku || "—"}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground @min-[720px]:hidden">
                            {t("Price")}
                          </div>
                          <div className="mt-1 text-sm font-black text-foreground @min-[720px]:mt-0 @min-[720px]:text-xs @min-[720px]:font-bold">
                            {"$" + product.price.toLocaleString()}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground @min-[720px]:hidden">
                            {t("Stock")}
                          </div>
                          <div
                            className={
                              "mt-1 text-sm font-black @min-[720px]:mt-0 @min-[720px]:text-xs @min-[720px]:font-bold " +
                              (product.stock < 10 ? "text-rose-600 dark:text-rose-300" : "text-foreground")
                            }
                          >
                            {product.stock}
                          </div>
                        </div>

                        <div className="min-w-0">
                          <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground @min-[720px]:hidden">
                            {t("Status")}
                          </div>
                          <div className="mt-1 @min-[720px]:mt-0">
                            <ProductStatus status={product.status} />
                          </div>
                        </div>
                      </div>

                      <div className="absolute end-3 top-3 @min-[720px]:static">
                        <button
                          type="button"
                          aria-label={lang === "ar" ? "إجراءات " + product.name : "Actions for " + product.name}
                          onClick={() =>
                            setProductMenuId((current) =>
                              current === product.id ? null : product.id,
                            )
                          }
                          className="grid size-11 place-items-center rounded-xl text-muted-foreground transition hover:bg-muted lg:size-8 lg:rounded-lg"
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
                              className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[80] max-h-[70dvh] overflow-y-auto rounded-2xl border border-border bg-card p-2 shadow-2xl lg:absolute lg:inset-x-auto lg:bottom-auto lg:end-12 lg:top-1/2 lg:z-50 lg:max-h-none lg:w-44 lg:-translate-y-1/2 lg:overflow-hidden lg:rounded-xl lg:p-1.5 lg:shadow-xl"
                            >
                              <div className="px-2.5 pb-2 pt-1 lg:hidden">
                                <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-muted-foreground/30" />
                                <div className="truncate text-sm font-black text-foreground">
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
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-semibold text-foreground hover:bg-muted/50 lg:min-h-0 lg:gap-2 lg:rounded-lg lg:px-2.5 lg:py-2 lg:text-xs"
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
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-semibold text-foreground hover:bg-muted/50 lg:min-h-0 lg:gap-2 lg:rounded-lg lg:px-2.5 lg:py-2 lg:text-xs"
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
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-semibold text-foreground hover:bg-muted/50 lg:min-h-0 lg:gap-2 lg:rounded-lg lg:px-2.5 lg:py-2 lg:text-xs"
                              >
                                <MoveRight className="size-4 text-muted-foreground lg:size-3.5" />
                                {t("Move to Brand")}
                              </button>

                              <div className="my-1 border-t border-border" />

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => removeProductFromBrand(product)}
                                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-start text-sm font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 lg:min-h-0 lg:gap-2 lg:rounded-lg lg:px-2.5 lg:py-2 lg:text-xs"
                              >
                                <X className="size-4 lg:size-3.5" />
                                {t("Remove from Brand")}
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
                    <BrandMark brand={selected} className="mx-auto size-12" />
                    <div className="mt-3 text-sm font-bold text-foreground">
                      {t("No products are assigned to")} {selected.name} {t("yet.")}
                    </div>
                    <button
                      type="button"
                      onClick={() => setAssignmentOpen(true)}
                      className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-primary/30 bg-primary/10 px-3 text-xs font-bold text-primary"
                    >
                      <Plus className="size-3.5" />
                      {t("Assign Products")}
                    </button>
                  </div>
                </div>
              )}
              {productPageCount > 1 && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-3 text-sm text-muted-foreground">
                <span>{productPage * 12 + 1}–{Math.min((productPage + 1) * 12, assignedProducts.length)} / {assignedProducts.length}</span>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={productPage === 0} onClick={() => changeProductPage(productPage - 1)} className="min-h-11 rounded-lg border border-border px-3 disabled:opacity-40">{lang === "ar" ? "السابق" : "Previous"}</button>
                  <span aria-live="polite">{productPage + 1} / {productPageCount}</span>
                  <button type="button" disabled={productPage + 1 >= productPageCount} onClick={() => changeProductPage(productPage + 1)} className="min-h-11 rounded-lg border border-border px-3 disabled:opacity-40">{lang === "ar" ? "التالي" : "Next"}</button>
                </div>
              </div>}
            </section>

            <BrandPreview brand={selected} products={assignedProducts} />
          </div>
        )}
      </div>

      </fieldset>

      {editing && (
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
      )}

      {importOpen && <BrandImportDialog brands={brands} onClose={() => setImportOpen(false)} onImport={importBrands} />}

      {assignmentOpen && selected && (
        <BrandAssignmentDialog
          brand={selected}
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
          subtitle={t(
            "This permanently removes the brand record. Products are never deleted and can be reassigned first.",
          )}
          onClose={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        >
          {getBrandProductCount(products, deleteTarget) > 0 ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-amber-500/10 p-3 text-xs leading-5 text-amber-800 dark:text-amber-300">
                <b>
                  {getBrandProductCount(products, deleteTarget)} {t("products")}
                </b>{" "}
                {t("currently use this brand. Choose where they should move before deletion.")}
              </div>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-foreground">
                  {t("Move products to")}
                </span>
                <div className="relative">
                  <select
                    value={deleteDestination}
                    onChange={(event) => setDeleteDestination(event.target.value)}
                    disabled={deleting}
                    className="h-11 w-full appearance-none rounded-xl border border-border bg-card ps-3 pe-9 text-sm text-foreground outline-none disabled:cursor-not-allowed disabled:opacity-60"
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
                  <ChevronDown className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                </div>
              </label>
            </div>
          ) : (
            <div className="rounded-xl bg-muted/50 p-3 text-xs leading-5 text-foreground">
              {t("This brand has no assigned products, so no reassignment is required.")}
            </div>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
              className="h-10 rounded-xl border border-border px-4 text-sm font-bold text-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={deleting}
              aria-busy={deleting}
              className="flex min-h-11 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Trash2 className="size-4" />
              )}
              {deleting ? t("Deleting…") : t("Delete Brand")}
            </button>
          </div>
        </DashboardModal>
      )}

      {moveProduct && (
        <DashboardModal
          title={t("Move Product")}
          subtitle={moveProduct.name + " stays intact; only its Supabase brand assignment changes."}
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
                disabled={busy}
                onChange={(event) => setMoveDestination(event.target.value)}
                className="h-11 w-full appearance-none rounded-xl border border-border bg-card ps-3 pe-9 text-sm text-foreground outline-none"
              >
                <option value="">{t("Choose brand")}</option>
                {brands
                  .filter((brand) => brand.id !== selected?.id)
                  .map((brand) => (
                    <option key={brand.id} value={brand.id}>
                      {brand.name}
                    </option>
                  ))}
                <option value="unbranded">{t("Unbranded")}</option>
              </select>
              <ChevronDown className="pointer-events-none absolute end-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          </label>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (mutationLock.current) return;
                setMoveProduct(null);
                setMoveDestination("");
              }}
              className="h-10 rounded-xl border border-border px-4 text-sm font-bold text-foreground"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              disabled={!moveDestination || busy}
              aria-busy={busy}
              onClick={confirmMoveProduct}
              className="flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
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
