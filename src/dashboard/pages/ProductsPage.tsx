import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { downloadCsv } from "@/dashboard/lib/exportCsv";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import Dialog from "@/dashboard/components/page/Dialog";
import FilterPanel from "@/dashboard/components/page/FilterPanel";
import FilterSelect from "@/dashboard/components/page/FilterSelect";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import { useLanguage } from "@/dashboard/i18n";
import { readPreference, writePreference } from "@/dashboard/lib/preferenceStorage";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  LayoutGrid,
  Link2,
  List,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  TriangleAlert,
  Upload,
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";

import {
  listDashboardBrands,
  listDashboardCategories,
  listDashboardProducts,
  type DashboardProduct,
} from "@/dashboard/data/catalog";
import {
  duplicateDashboardProduct,
  setDashboardProductsStatus,
} from "@/dashboard/data/productManagement";
import { MONEY_LOCALE } from "@/dashboard/lib/format";

type ProductStatus = DashboardProduct["status"];
type StatusFilter = "All" | ProductStatus;
type StockFilter = "all" | "low" | "out" | "available";
type SortMode = "updated" | "name" | "price-asc" | "price-desc" | "stock-asc" | "stock-desc";

const ProductCsvImport = lazy(() => import("@/dashboard/components/products/ProductCsvImport"));
const BulkPriceDialog = lazy(() =>
  import("@/dashboard/components/products/ProductBulkDialogs").then((module) => ({
    default: module.BulkPriceDialog,
  })),
);
const BulkStockDialog = lazy(() =>
  import("@/dashboard/components/products/ProductBulkDialogs").then((module) => ({
    default: module.BulkStockDialog,
  })),
);

const VIEW_KEY = "dashboard:products-view";
const STATUS_TONES = { Active: "good", Draft: "warn", Archived: "neutral" } as const;

function StatusPill({ status }: { status: ProductStatus }) {
  const { t } = useLanguage();
  return <Pill tone={STATUS_TONES[status]}>{t(status)}</Pill>;
}

/** The count with a small bar: a scale for the eye, full from about 32 units. */
function StockCell({ stock }: { stock: number }) {
  const { lang } = useLanguage();
  const state = stock <= 0 ? "out" : stock <= 10 ? "low" : "good";
  return (
    <span className="sc-stock" data-stock={state}>
      <b>{stock}</b>
      <span className="sc-bar" aria-hidden="true">
        <i style={{ width: `${Math.min(100, Math.max(0, stock) * 3 + 4)}%` }} />
      </span>
      {state === "good" ? null : (
        <span className="sc-stock-word">
          {state === "out" ? (lang === "ar" ? "نفد" : "Out") : lang === "ar" ? "منخفض" : "Low"}
        </span>
      )}
    </span>
  );
}

export default function ProductsPage() {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  // Categories keep an Arabic name in the store; show it on the Arabic screen.
  const categoryLabel = (product: DashboardProduct) =>
    lang === "ar" && product.categoryAr ? product.categoryAr : product.category;
  const money = (value: number) =>
    new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency: "USD",
    }).format(value);
  const [catalog, setCatalog] = useState<DashboardProduct[]>([]);
  const [brands, setBrands] = useState<Awaited<ReturnType<typeof listDashboardBrands>>>([]);
  const [categories, setCategories] = useState<Awaited<ReturnType<typeof listDashboardCategories>>>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const mutationLock = useRef(false);
  const mounted = useRef(true);
  const [pendingBulk, setPendingBulk] = useState<{ ids: string[]; status: ProductStatus } | null>(
    null,
  );
  const [error, setError] = useState("");
  const [bulkEdit, setBulkEdit] = useState<{
    kind: "price" | "stock";
    products: DashboardProduct[];
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [view, setView] = useState<"list" | "grid">("list");
  useEffect(() => {
    if (readPreference(VIEW_KEY) === "grid") setView("grid");
  }, []);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useDashboardQueryState<string>("search", "");
  const [status, setStatus] = useDashboardQueryState<StatusFilter>("status", "All", [
    "All",
    "Active",
    "Draft",
    "Archived",
  ]);
  // Several brands at once, kept in the address as a comma list. A link or a
  // saved view with one brand still works.
  const [brandParam, setBrandParam] = useDashboardQueryState<string>("brand", "");
  const brandIds = useMemo(() => brandParam.split(",").filter(Boolean), [brandParam]);
  const setBrandIds = (ids: string[]) => setBrandParam(ids.join(","));
  const [categoryId, setCategoryId] = useDashboardQueryState<string>("category", "");
  const [stock, setStock] = useDashboardQueryState<StockFilter>("stock", "all", [
    "all",
    "low",
    "out",
    "available",
  ]);
  const [sort, setSort] = useDashboardQueryState<SortMode>("sort", "updated", [
    "updated",
    "name",
    "price-asc",
    "price-desc",
    "stock-asc",
    "stock-desc",
  ]);

  const [page, setPage] = useDashboardQueryState<number>("page", 1);
  const [pageSize, setPageSize] = useDashboardQueryState<number>("pageSize", 20, [20, 50, 100]);
  const requestId = useRef(0);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const mobileSelectAllRef = useRef<HTMLInputElement>(null);

  /** `quiet` keeps the list on screen: used after a change saved from it. */
  const load = useCallback(async (quiet = false) => {
    const request = ++requestId.current;
    if (!quiet) setLoading(true);
    try {
      const [products, brandRows, categoryRows] = await Promise.all([
        listDashboardProducts(),
        listDashboardBrands(),
        listDashboardCategories(),
      ]);
      if (request !== requestId.current) return;
      setCatalog(products);
      setBrands(brandRows);
      setCategories(categoryRows);
      const productIds = new Set(products.map((product) => product.id));
      setSelected((current) => new Set([...current].filter((id) => productIds.has(id))));
      setError("");
    } catch (cause) {
      if (request !== requestId.current) return;
      if (!quiet) setError(cause instanceof Error ? cause.message : "Unable to load products.");
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      requestId.current += 1;
    };
  }, [load]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const rows = catalog.filter((product) => {
      if (
        needle &&
        !`${product.name} ${product.brand} ${product.sku} ${product.barcode} ${product.handle} ${product.category}`
          .toLowerCase()
          .includes(needle)
      )
        return false;
      if (status !== "All" && product.status !== status) return false;
      if (brandIds.length && !brandIds.includes(product.brandId ?? "")) return false;
      if (categoryId && product.categoryId !== categoryId) return false;
      if (stock === "out" && product.stock > 0) return false;
      if (stock === "low" && !(product.stock > 0 && product.stock <= 10)) return false;
      if (stock === "available" && product.stock <= 0) return false;
      return true;
    });

    return rows.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "price-asc") return a.price - b.price;
      if (sort === "price-desc") return b.price - a.price;
      if (sort === "stock-asc") return a.stock - b.stock;
      if (sort === "stock-desc") return b.stock - a.stock;
      return 0;
    });
  }, [brandIds, catalog, categoryId, search, sort, status, stock]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const allVisibleSelected =
    visible.length > 0 && visible.every((product) => selected.has(product.id));
  const someVisibleSelected = visible.some((product) => selected.has(product.id));
  useEffect(() => {
    for (const checkbox of [selectAllRef.current, mobileSelectAllRef.current]) {
      if (checkbox) checkbox.indeterminate = someVisibleSelected && !allVisibleSelected;
    }
  }, [someVisibleSelected, allVisibleSelected, loading]);
  const hasFilters = Boolean(
    search || status !== "All" || brandIds.length || categoryId || stock !== "all",
  );
  const resetFilters = () => {
    setSearch("");
    setStatus("All");
    setBrandParam("");
    setCategoryId("");
    setStock("all");
    setPage(1);
  };
  const toggleAll = () => {
    if (mutationLock.current || loading || error || pendingBulk) return;
    setSelected((current) => {
      const next = new Set(current);
      visible.forEach((product) => {
        if (allVisibleSelected) next.delete(product.id);
        else next.add(product.id);
      });
      return next;
    });
  };
  const exportResults = () =>
    downloadCsv("space-call-products.csv", [
      ["Product", "SKU", "Barcode", "Brand", "Category", "Price (USD)", "Stock", "Status"],
      ...filtered.map((product) => [
        product.name,
        product.sku,
        product.barcode,
        product.brand,
        product.category,
        product.price,
        product.stock,
        product.status,
      ]),
    ]);

  const requestBulkStatus = (nextStatus: ProductStatus) => {
    if (mutationLock.current || loading || error || !selected.size) return;
    // Freeze the exact set the user reviews, including selections on other pages.
    setPendingBulk({ ids: [...selected], status: nextStatus });
  };

  const bulkStatus = async () => {
    if (!pendingBulk || mutationLock.current || loading || error) return;
    const { ids, status: nextStatus } = pendingBulk;
    mutationLock.current = true;
    setWorking(true);
    try {
      const count = await setDashboardProductsStatus(ids, nextStatus);
      if (!mounted.current) return;
      toast.success(
        lang === "ar"
          ? `تم تحديث حالة ${count} منتج إلى ${t(nextStatus)}.`
          : `${count} product${count === 1 ? "" : "s"} moved to ${nextStatus}.`,
      );
      setPendingBulk(null);
      setSelected(new Set());
      await load();
    } catch (cause) {
      if (!mounted.current) return;
      toast.error(cause instanceof Error ? cause.message : t("Bulk product update failed."));
    } finally {
      mutationLock.current = false;
      if (mounted.current) setWorking(false);
    }
  };

  const duplicate = async (product: DashboardProduct) => {
    if (mutationLock.current || loading || error || pendingBulk) return;
    mutationLock.current = true;
    setWorking(true);
    try {
      const newId = await duplicateDashboardProduct(product.id);
      if (!mounted.current) return;
      toast.success(
        lang === "ar"
          ? "تم إنشاء نسخة مسودة بمخزون صفر ومعرّفات جديدة."
          : "Draft copy created with zero stock and fresh identifiers.",
      );
      navigate(`/dashboard/products/${newId}`);
    } catch (cause) {
      if (!mounted.current) return;
      toast.error(cause instanceof Error ? cause.message : t("Product duplicate failed."));
    } finally {
      mutationLock.current = false;
      if (mounted.current) setWorking(false);
    }
  };

  const active = catalog.filter((product) => product.status === "Active").length;
  const drafts = catalog.filter((product) => product.status === "Draft").length;
  const archived = catalog.filter((product) => product.status === "Archived").length;
  const lowStock = catalog.filter((product) => product.stock > 0 && product.stock <= 10).length;
  const outOfStock = catalog.filter((product) => product.stock <= 0).length;

  const ar = lang === "ar";
  const known = !loading && !error;
  const locked = working || loading || Boolean(error) || pendingBulk !== null;
  const categoryName = (id: string) => {
    const category = categories.find((row) => row.id === id);
    return category ? (ar && category.nameAr ? category.nameAr : category.name) : "—";
  };
  const stockName: Record<StockFilter, string> = {
    all: t("All stock"),
    available: t("In stock"),
    low: t("Low stock"),
    out: t("Out of stock"),
  };
  const filterCount =
    Number(brandIds.length > 0) + Number(Boolean(categoryId)) + Number(stock !== "all");
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const changeView = (next: "list" | "grid") => {
    setView(next);
    writePreference(VIEW_KEY, next);
  };
  const clearSelection = () => {
    setSelected(new Set());
    setSelecting(false);
  };
  const editSelected = (kind: "price" | "stock") =>
    setBulkEdit({ kind, products: catalog.filter((product) => selected.has(product.id)) });
  const copyLink = (product: DashboardProduct) =>
    navigator.clipboard
      .writeText(`${window.location.origin}/product/${encodeURIComponent(product.handle)}`)
      .then(() => toast.success(ar ? "انتسخ رابط المنتج." : "Product link copied."))
      .catch(() => toast.error(ar ? "ما قدرنا ننسخ الرابط." : "The link could not be copied."));
  /** "3 colours", or the number of versions when no colour is named. */
  const versions = (product: DashboardProduct) => {
    const colors = product.colorCount ?? 0;
    const count = colors || product.variantCount;
    if (ar) {
      if (colors) return count === 1 ? "لون واحد" : count <= 10 ? `${count} ألوان` : `${count} لون`;
      return count <= 1 ? "نسخة واحدة" : count <= 10 ? `${count} نسخ` : `${count} نسخة`;
    }
    const word = colors ? "colour" : "version";
    return `${count} ${count === 1 ? word : `${word}s`}`;
  };
  const versionsTitle = (product: DashboardProduct) => `${product.variantCount} ${t("variants")}`;

  const checkbox = (product: DashboardProduct) => (
    <input
      type="checkbox"
      className="sc-check"
      aria-label={`${t("Select product")}: ${product.name}`}
      disabled={locked}
      checked={selected.has(product.id)}
      onChange={() => toggle(product.id)}
    />
  );
  const rowMenu = (product: DashboardProduct) => (
    <MoreMenu
      label={ar ? `إجراءات ${product.name}` : `Actions for ${product.name}`}
      triggerClassName="sc-btn is-icon is-ghost"
      items={[
        {
          key: "edit",
          label: t("Edit"),
          icon: Pencil,
          onSelect: () => navigate(`/dashboard/products/${product.id}`),
        },
        {
          key: "duplicate",
          label: t("Duplicate"),
          icon: Copy,
          disabled: locked,
          onSelect: () => void duplicate(product),
        },
        product.status === "Active" && {
          key: "view",
          label: ar ? "افتحو بالمتجر" : "View in store",
          icon: ExternalLink,
          href: `/product/${encodeURIComponent(product.handle)}`,
          external: true,
        },
        {
          key: "link",
          label: ar ? "انسخ رابط المنتج" : "Copy product link",
          icon: Link2,
          title: product.handle,
          onSelect: () => void copyLink(product),
        },
      ]}
    />
  );
  const filterFields = (
    <>
      <fieldset className="sc-choices">
        <legend>{t("Brand")}</legend>
        <div className="sc-choices-list">
          {brands.map((brand) => (
            <label key={brand.id}>
              <input
                type="checkbox"
                className="sc-check"
                checked={brandIds.includes(brand.id)}
                onChange={() => {
                  setBrandIds(
                    brandIds.includes(brand.id)
                      ? brandIds.filter((id) => id !== brand.id)
                      : [...brandIds, brand.id],
                  );
                  setPage(1);
                }}
              />
              <bdi>{brand.name}</bdi>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="sc-field-line">
        <span>{t("Category")}</span>
        <select
          aria-label={t("Category")}
          value={categoryId}
          onChange={(event) => {
            setCategoryId(event.target.value);
            setPage(1);
          }}
        >
          <option value="">{t("All categories")}</option>
          {categories.map((category) => (
            <option key={category.id} value={category.id}>
              {ar && category.nameAr ? category.nameAr : category.name}
            </option>
          ))}
        </select>
      </label>
      <label className="sc-field-line">
        <span>{t("Stock")}</span>
        <select
          aria-label={t("Stock")}
          value={stock}
          onChange={(event) => {
            setStock(event.target.value as StockFilter);
            setPage(1);
          }}
        >
          <option value="all">{t("All stock")}</option>
          <option value="available">{t("In stock")}</option>
          <option value="low">
            {t("Low stock")}
            {known ? ` (${lowStock})` : ""}
          </option>
          <option value="out">
            {t("Out of stock")}
            {known ? ` (${outOfStock})` : ""}
          </option>
        </select>
      </label>
    </>
  );
  const sortSelect = (
    <FilterSelect<SortMode>
      label={t("Sort by")}
      value={sort}
      options={[
        { value: "updated", label: t("Recently updated") },
        { value: "name", label: t("Name A–Z") },
        { value: "price-asc", label: t("Price ↑") },
        { value: "price-desc", label: t("Price ↓") },
        { value: "stock-asc", label: t("Stock ↑") },
        { value: "stock-desc", label: t("Stock ↓") },
      ]}
      onChange={setSort}
    />
  );
  const emptyState = (
    <div className="sc-empty">
      <Package className="size-8" aria-hidden="true" />
      <p>
        {t(
          hasFilters
            ? "No products match the current filters."
            : "Your catalog is ready for its first product.",
        )}
      </p>
      <div className="sc-inline">
        {hasFilters && (
          <button type="button" onClick={resetFilters} className="sc-btn is-tall">
            {t("Clear filters")}
          </button>
        )}
        <button type="button" onClick={() => void load()} className="sc-btn is-tall">
          <RefreshCw aria-hidden="true" /> {t("Refresh")}
        </button>
        <button
          type="button"
          onClick={() => navigate("/dashboard/products/new")}
          className="sc-btn is-tall is-primary"
        >
          <Plus aria-hidden="true" /> {t("Add product")}
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="sc-page has-late-actions sc-products"
      aria-busy={loading || working}
      data-selecting={selecting || selected.size > 0 || undefined}
    >
      <DashboardConfirmDialog
        open={pendingBulk !== null}
        title={ar ? "تأكيد تحديث حالة المنتجات" : "Confirm product status update"}
        description={
          pendingBulk
            ? ar
              ? `سيتم تغيير حالة ${pendingBulk.ids.length} منتج محدّد إلى ${t(pendingBulk.status)}، بما فيها التحديدات في الصفحات الأخرى. المنتجات النشطة تظهر في المتجر، والمسودات والمؤرشفة مخفية.`
              : `${pendingBulk.ids.length} selected products will move to ${pendingBulk.status}, including selections on other pages. Active products appear in the store; drafts and archived products stay hidden.`
            : ""
        }
        confirmLabel={ar ? "تحديث الحالة" : "Update status"}
        pending={working}
        destructive={pendingBulk?.status === "Archived"}
        onClose={() => {
          if (!mutationLock.current) setPendingBulk(null);
        }}
        onConfirm={() => void bulkStatus()}
      />
      <Suspense fallback={null}>
        {bulkEdit?.kind === "price" ? (
          <BulkPriceDialog
            products={bulkEdit.products}
            onClose={() => setBulkEdit(null)}
            onSaved={() => void load(true)}
          />
        ) : null}
        {bulkEdit?.kind === "stock" ? (
          <BulkStockDialog
            products={bulkEdit.products}
            onClose={() => setBulkEdit(null)}
            onSaved={() => void load(true)}
          />
        ) : null}
        {importing ? (
          <Dialog
            wide
            title={ar ? "استيراد منتجات" : "Import products"}
            onClose={() => setImporting(false)}
          >
            <ProductCsvImport categories={categories} onImported={() => void load(true)} />
          </Dialog>
        ) : null}
      </Suspense>

      <PageHeader
        eyebrow="Commerce / Product management"
        title="Products"
        description="Products, variants, stock and how they appear in your store."
        count={known ? catalog.length : null}
      >
        <button
          type="button"
          className="sc-btn is-ghost"
          disabled={!known}
          onClick={() => setImporting(true)}
        >
          <Upload aria-hidden="true" />
          {ar ? "استيراد" : "Import"}
        </button>
        <button
          type="button"
          onClick={exportResults}
          disabled={!known || !filtered.length}
          aria-label={t("Export results")}
          className="sc-btn is-ghost"
        >
          <Download aria-hidden="true" />
          {t("Export")}
        </button>
        <button
          type="button"
          onClick={() => navigate("/dashboard/products/new")}
          className="sc-btn is-primary"
        >
          <Plus aria-hidden="true" /> {t("New product")}
        </button>
      </PageHeader>

      <div className="sc-tabs-row dashboard-filter-panel">
        <ListStatusTabs<StatusFilter>
          label="Product status"
          value={status}
          onChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
          tabs={[
            { value: "All", label: "All", count: known ? catalog.length : null },
            { value: "Active", label: "Active", count: known ? active : null },
            { value: "Draft", label: "Draft", count: known ? drafts : null },
            { value: "Archived", label: "Archived", count: known ? archived : null },
          ]}
        />
        <DashboardListViews
          quiet
          scope="products"
          keys={["status", "brand", "category", "stock", "sort", "pageSize"]}
          presets={[
            {
              name: "Low stock",
              query: "stock=low",
              icon: TriangleAlert,
              count: known ? lowStock : null,
            },
            {
              name: "Out of stock",
              label: ar ? "نفد" : undefined,
              query: "stock=out",
              icon: X,
              count: known ? outOfStock : null,
            },
          ]}
        />
      </div>

      <div className="sc-tools dashboard-catalog-filters">
        <label className="sc-search dashboard-catalog-search">
          <span className="sr-only">{t("Search products...")}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder={
              ar ? "ابحث بالاسم، العلامة، SKU أو الباركود" : "Name, brand, SKU or barcode"
            }
          />
        </label>
        <FilterPanel label={ar ? "فلترة" : "Filters"} count={filterCount}>
          {filterFields}
        </FilterPanel>
        <div className="sc-only-wide">{sortSelect}</div>
        <div
          className="sc-seg is-icons sc-only-wide"
          role="group"
          aria-label={ar ? "طريقة العرض" : "Layout"}
        >
          <button
            type="button"
            aria-pressed={view === "list"}
            aria-label={ar ? "لائحة" : "List"}
            title={ar ? "لائحة" : "List"}
            onClick={() => changeView("list")}
          >
            <List aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={view === "grid"}
            aria-label={ar ? "شبكة" : "Grid"}
            title={ar ? "شبكة" : "Grid"}
            onClick={() => changeView("grid")}
          >
            <LayoutGrid aria-hidden="true" />
          </button>
        </div>
      </div>

      {hasFilters ? (
        <div className="sc-chips">
          {brandIds.length ? (
            <FilterChip onRemove={() => setBrandIds([])}>
              {ar ? "العلامة" : t("Brand")}:{" "}
              {brandIds
                .map((id) => brands.find((brand) => brand.id === id)?.name ?? "—")
                .join(ar ? "، " : ", ")}
            </FilterChip>
          ) : null}
          {categoryId ? (
            <FilterChip onRemove={() => setCategoryId("")}>
              {t("Category")}: {categoryName(categoryId)}
            </FilterChip>
          ) : null}
          {stock !== "all" ? (
            <FilterChip onRemove={() => setStock("all")}>
              {t("Stock")}: {stockName[stock]}
            </FilterChip>
          ) : null}
          <button type="button" onClick={resetFilters} className="sc-link">
            {t("Clear filters")}
          </button>
          <span role="status" className="sc-muted sc-chips-end">
            {filtered.length} {t("results")}
          </span>
        </div>
      ) : null}

      {/* Phones: the count, choosing several, and the order of the list. */}
      <div className="sc-phone-line">
        <span className="sc-muted">
          {filtered.length} {t("products")}
        </span>
        <button
          type="button"
          className="sc-link"
          aria-pressed={selecting || selected.size > 0}
          disabled={locked && !selecting}
          onClick={() => (selecting || selected.size ? clearSelection() : setSelecting(true))}
        >
          {selecting || selected.size ? t("Cancel") : ar ? "تحديد" : "Select"}
        </button>
        {sortSelect}
      </div>

      {loading ? (
        <div className="sc-box dashboard-catalog-panel">
          <div role="status" className="sc-empty">
            <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
            <span>{t("Loading products...")}</span>
          </div>
        </div>
      ) : error ? (
        <div role="alert" className="sc-notice" data-tone="bad">
          <span className="grow">{error}</span>
          <button type="button" onClick={() => void load()} className="sc-btn">
            {t("Retry")}
          </button>
        </div>
      ) : (
        <div className="sc-box sc-table-box dashboard-catalog-panel" data-view={view}>
          {selected.size ? (
            <div className="sc-bulk">
              <button
                type="button"
                className="sc-check-button"
                aria-label={ar ? "شيل التحديد عن الكل" : "Unselect all"}
                disabled={locked}
                onClick={clearSelection}
              >
                <Check aria-hidden="true" />
              </button>
              <b role="status">
                {selected.size} {ar ? "محدّدين" : "selected"}
                <span className="sr-only"> {t("selected across pages")}</span>
              </b>
              <BulkStatusMenu disabled={locked} onPick={requestBulkStatus} />
              <button
                type="button"
                className="sc-btn"
                disabled={locked}
                onClick={() => editSelected("price")}
              >
                {ar ? "تعديل السعر" : "Edit price"}
              </button>
              <button
                type="button"
                className="sc-btn"
                disabled={locked}
                onClick={() => editSelected("stock")}
              >
                {ar ? "تعديل المخزون" : "Edit stock"}
              </button>
              <button
                type="button"
                className="sc-btn"
                disabled={locked}
                onClick={() => requestBulkStatus("Archived")}
              >
                {t("Archive")}
              </button>
              <button
                type="button"
                className="sc-link sc-bulk-end"
                disabled={locked}
                onClick={clearSelection}
              >
                {t("Clear selection")}
              </button>
            </div>
          ) : null}

          {visible.length && view === "list" ? (
            <div
              className="sc-wide-list overflow-x-auto"
              role="region"
              aria-label={t("Products")}
              tabIndex={0}
            >
              <table className="sc-table">
                <thead>
                  <tr>
                    <th className="sc-check-cell">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        className="sc-check"
                        aria-label={t("Select visible")}
                        checked={allVisibleSelected}
                        onChange={toggleAll}
                        disabled={locked}
                      />
                    </th>
                    <th>{t("Product")}</th>
                    <th>{t("Category")}</th>
                    <th>{t("Stock")}</th>
                    <th>{ar ? "النسخ" : "Versions"}</th>
                    <th>{t("Status")}</th>
                    <th className="is-end">{t("Price")}</th>
                    <th>
                      <span className="sr-only">{ar ? "إجراءات" : "Actions"}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((product) => (
                    <tr key={product.id} aria-selected={selected.has(product.id)}>
                      <td className="sc-check-cell">{checkbox(product)}</td>
                      <td className="sc-product-cell">
                        <button
                          type="button"
                          onClick={() => navigate(`/dashboard/products/${product.id}`)}
                          className="sc-side-row"
                          title={product.handle}
                        >
                          <Thumb src={product.image} size={44} />
                          <span className="grow">
                            <span dir="auto" className="sc-one-line sc-strong">
                              {product.name}
                            </span>
                            <span className="sc-sub-line">
                              <bdi dir={product.brand ? "ltr" : undefined}>
                                {[product.brand || t("No brand"), product.sku]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </bdi>
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="sc-ink2 whitespace-nowrap">{categoryLabel(product) || "—"}</td>
                      <td>
                        <StockCell stock={product.stock} />
                      </td>
                      <td
                        className="sc-ink2 whitespace-nowrap text-[12px]"
                        title={versionsTitle(product)}
                      >
                        {versions(product)}
                      </td>
                      <td>
                        <StatusPill status={product.status} />
                      </td>
                      <td className="is-end sc-strong whitespace-nowrap">
                        <bdi dir="ltr">{money(product.price)}</bdi>
                      </td>
                      <td className="sc-menu-cell">{rowMenu(product)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {visible.length ? (
            <>
              <label className="sc-select-all">
                <input
                  ref={mobileSelectAllRef}
                  type="checkbox"
                  className="sc-check"
                  checked={allVisibleSelected}
                  onChange={toggleAll}
                  disabled={locked}
                />
                {t("Select visible")}
              </label>
              <ul className={view === "grid" ? "sc-product-grid" : "sc-product-rows"}>
                {visible.map((product) => (
                  <li key={product.id} data-selected={selected.has(product.id) || undefined}>
                    <span className="sc-row-check">{checkbox(product)}</span>
                    <button
                      type="button"
                      onClick={() =>
                        selecting
                          ? toggle(product.id)
                          : navigate(`/dashboard/products/${product.id}`)
                      }
                      className="sc-product-open"
                    >
                      <Thumb src={product.image} size={56} />
                      <span className="grow">
                        <span dir="auto" className="sc-one-line sc-strong">
                          {product.name}
                        </span>
                        <span className="sc-sub-line">
                          <bdi>{product.brand || t("No brand")}</bdi> ·{" "}
                          {categoryLabel(product) || t("Uncategorized")}
                          {product.variantCount > 1 ? ` · ${versions(product)}` : ""}
                        </span>
                        <span className="sc-product-facts" title={versionsTitle(product)}>
                          <bdi dir="ltr" className="font-semibold">
                            {money(product.price)}
                          </bdi>
                          <span
                            className="sc-stock-text"
                            data-stock={
                              product.stock <= 0 ? "out" : product.stock <= 10 ? "low" : undefined
                            }
                          >
                            {product.stock <= 0
                              ? ar
                                ? "نفد"
                                : "Out of stock"
                              : ar
                                ? `${product.stock} بالمخزون`
                                : `${product.stock} in stock`}
                          </span>
                          {product.status === "Active" ? null : (
                            <StatusPill status={product.status} />
                          )}
                        </span>
                      </span>
                    </button>
                    {rowMenu(product)}
                  </li>
                ))}
              </ul>
              <div className="sc-foot is-inside dashboard-catalog-footer">
                <span role="status">
                  {t("Showing")} {(currentPage - 1) * pageSize + 1}–
                  {Math.min(currentPage * pageSize, filtered.length)} {t("of")} {filtered.length}
                </span>
                <button
                  type="button"
                  className="sc-btn is-ghost"
                  disabled={loading || working}
                  onClick={() => void load()}
                >
                  <RefreshCw aria-hidden="true" /> {t("Refresh")}
                </button>
                <div className="sc-foot-end">
                  <label className="sc-page-size">
                    <select
                      aria-label={t("Rows per page")}
                      value={pageSize}
                      onChange={(event) => {
                        setPageSize(Number(event.target.value));
                        setPage(1);
                      }}
                    >
                      <option value={20}>20</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                    </select>
                    {ar ? "بالصفحة" : "per page"}
                  </label>
                  {pageCount > 1 ? (
                    <>
                      <button
                        type="button"
                        className="sc-btn is-icon"
                        aria-label={t("Previous page")}
                        disabled={currentPage <= 1}
                        onClick={() => setPage(currentPage - 1)}
                      >
                        <ChevronLeft className="dashboard-directional" aria-hidden="true" />
                      </button>
                      <span dir="ltr">
                        {currentPage} / {pageCount}
                      </span>
                      <button
                        type="button"
                        className="sc-btn is-icon"
                        aria-label={t("Next page")}
                        disabled={currentPage >= pageCount}
                        onClick={() => setPage(currentPage + 1)}
                      >
                        <ChevronRight className="dashboard-directional" aria-hidden="true" />
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            emptyState
          )}
        </div>
      )}
    </div>
  );
}

function FilterChip({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  const { lang } = useLanguage();
  return (
    <span className="sc-chip">
      <span className="sc-chip-text">{children}</span>
      <button
        type="button"
        onClick={onRemove}
        aria-label={lang === "ar" ? "شيل هالفلتر" : "Remove this filter"}
      >
        <X aria-hidden="true" />
      </button>
    </span>
  );
}

/** "Change status": live or draft. Archiving has its own button beside it. */
function BulkStatusMenu({
  disabled,
  onPick,
}: {
  disabled: boolean;
  onPick: (status: ProductStatus) => void;
}) {
  const { t, lang } = useLanguage();
  return (
    <MoreMenu
      label={lang === "ar" ? "تغيير الحالة" : "Change status"}
      text={lang === "ar" ? "تغيير الحالة" : "Change status"}
      triggerClassName="sc-btn"
      align="start"
      disabled={disabled}
      items={[
        { key: "active", label: t("Activate"), onSelect: () => onPick("Active") },
        { key: "draft", label: t("Move to draft"), onSelect: () => onPick("Draft") },
      ]}
    />
  );
}
