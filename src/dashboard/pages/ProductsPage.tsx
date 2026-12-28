import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import DashboardListViews from "@/dashboard/components/layout/DashboardListViews";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { downloadCsv } from "@/dashboard/lib/exportCsv";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import {
  Archive,
  Download,
  ChevronLeft,
  ChevronRight,
  Copy,
  Filter,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

function StatusPill({ status }: { status: DashboardProduct["status"] }) {
  const { t } = useLanguage();
  const tone =
    status === "Active"
      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
      : status === "Draft"
        ? "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300"
        : "bg-muted text-muted-foreground";
  return (
    <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${tone}`}>{t(status)}</span>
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
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useDashboardQueryState<string>("search", "");
  const [status, setStatus] = useDashboardQueryState<StatusFilter>("status", "All", [
    "All",
    "Active",
    "Draft",
    "Archived",
  ]);
  const [brandId, setBrandId] = useDashboardQueryState<string>("brand", "");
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

  const load = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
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
      setError(cause instanceof Error ? cause.message : "Unable to load products.");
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
      if (brandId && product.brandId !== brandId) return false;
      if (categoryId && product.categoryId !== categoryId) return false;
      if (stock === "out" && product.stock !== 0) return false;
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
  }, [brandId, catalog, categoryId, search, sort, status, stock]);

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
    search || status !== "All" || brandId || categoryId || stock !== "all",
  );
  const resetFilters = () => {
    setSearch("");
    setStatus("All");
    setBrandId("");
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

  return (
    <div className="sc-list-page" aria-busy={loading || working}>
      <DashboardConfirmDialog
        open={pendingBulk !== null}
        title={lang === "ar" ? "تأكيد تحديث حالة المنتجات" : "Confirm product status update"}
        description={
          pendingBulk
            ? lang === "ar"
              ? `سيتم تغيير حالة ${pendingBulk.ids.length} منتج محدّد إلى ${t(pendingBulk.status)}، بما فيها التحديدات في الصفحات الأخرى. المنتجات النشطة تظهر في المتجر، والمسودات والمؤرشفة مخفية.`
              : `${pendingBulk.ids.length} selected products will move to ${pendingBulk.status}, including selections on other pages. Active products appear in the store; drafts and archived products stay hidden.`
            : ""
        }
        confirmLabel={lang === "ar" ? "تحديث الحالة" : "Update status"}
        pending={working}
        destructive={pendingBulk?.status === "Archived"}
        onClose={() => {
          if (!mutationLock.current) setPendingBulk(null);
        }}
        onConfirm={() => void bulkStatus()}
      />
      <PageHeader
        eyebrow="Commerce / Product management"
        title="Products"
        description="Products, variants, stock and how they appear in your store."
      >
        <button
          onClick={() => void load()}
          disabled={loading || working}
          className="dashboard-button"
        >
          <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> {t("Refresh")}
        </button>
        <button
          type="button"
          onClick={exportResults}
          disabled={loading || Boolean(error) || !filtered.length}
          className="dashboard-button"
        >
          <Download className="size-4" />
          {t("Export results")}
        </button>
        <button
          onClick={() => navigate("/dashboard/products/new")}
          // Below 1024px the floating "Add product" button covers this.
          className="dashboard-button dashboard-button-primary max-lg:hidden"
        >
          <Plus className="size-4" /> {t("Add product")}
        </button>
      </PageHeader>

      <button
        onClick={() => navigate("/dashboard/products/new")}
        aria-label={t("Add product")}
        className="dashboard-mobile-create dashboard-bottom-float fixed bottom-[calc(5.5rem+env(safe-area-inset-bottom))] end-4 z-40 flex min-h-12 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-lg transition-colors hover:bg-primary/90 lg:hidden"
      >
        <Plus className="size-4" /> {t("Add product")}
      </button>

      <div className="sc-list-panel is-attached dashboard-filter-panel">
        <ListStatusTabs<StatusFilter>
          label="Product status"
          value={status}
          onChange={setStatus}
          tabs={[
            { value: "All", label: "All", count: loading || error ? null : catalog.length },
            { value: "Active", label: "Active", count: loading || error ? null : active },
            { value: "Draft", label: "Draft", count: loading || error ? null : drafts },
            { value: "Archived", label: "Archived", count: loading || error ? null : archived },
          ]}
        />
        <div className="sc-list-toolbar dashboard-catalog-filters">
          <label className="sc-list-search dashboard-catalog-search">
            <span className="sr-only">{t("Search products...")}</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={t("Product, brand, SKU, barcode or handle")}
              className="sc-list-control"
            />
          </label>
          <div className="sc-list-filters overflow-x-auto">
            <Select label={t("Brand")} value={brandId} onChange={setBrandId}>
              <option value="">{t("All brands")}</option>
              {brands.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name}
                </option>
              ))}
            </Select>
            <Select label={t("Category")} value={categoryId} onChange={setCategoryId}>
              <option value="">{t("All categories")}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {lang === "ar" && category.nameAr ? category.nameAr : category.name}
                </option>
              ))}
            </Select>
            <Select
              label={t("Stock")}
              value={stock}
              onChange={(value) => setStock(value as StockFilter)}
            >
              <option value="all">{t("All stock")}</option>
              <option value="available">{t("In stock")}</option>
              <option value="low">
                {t("Low stock")}
                {loading || error ? "" : ` (${lowStock})`}
              </option>
              <option value="out">{t("Out of stock")}</option>
            </Select>
            <Select
              label={t("Sort by")}
              value={sort}
              onChange={(value) => setSort(value as SortMode)}
            >
              <option value="updated">{t("Recently updated")}</option>
              <option value="name">{t("Name A–Z")}</option>
              <option value="price-asc">{t("Price ↑")}</option>
              <option value="price-desc">{t("Price ↓")}</option>
              <option value="stock-asc">{t("Stock ↑")}</option>
              <option value="stock-desc">{t("Stock ↓")}</option>
            </Select>
          </div>
          <DashboardListViews
            scope="products"
            keys={["status", "brand", "category", "stock", "sort", "pageSize"]}
            presets={[
              { name: "Drafts", query: "status=Draft" },
              { name: "Low stock", query: "stock=low" },
              { name: "Out of stock", query: "stock=out" },
            ]}
          />
        </div>
        <div className="sc-list-statusbar">
          <div className="dashboard-selection-note text-xs text-muted-foreground">
            <span role="status">
              <Filter className="inline size-3.5" /> {filtered.length} {t("results")} ·{" "}
              {selected.size} {t("selected across pages")}
            </span>
            {hasFilters && (
              <button type="button" onClick={resetFilters} className="dashboard-inline-action">
                {t("Clear filters")}
              </button>
            )}
            {!!selected.size && (
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                disabled={working || loading || Boolean(error) || pendingBulk !== null}
                className="dashboard-inline-action"
              >
                {t("Clear selection")}
              </button>
            )}
          </div>
          {selected.size ? (
            <div className="flex flex-wrap gap-2">
              <BulkButton
                disabled={working || loading || Boolean(error) || pendingBulk !== null}
                onClick={() => requestBulkStatus("Active")}
              >
                {t("Activate")}
              </BulkButton>
              <BulkButton
                disabled={working || loading || Boolean(error) || pendingBulk !== null}
                onClick={() => requestBulkStatus("Draft")}
              >
                {t("Move to draft")}
              </BulkButton>
              <BulkButton
                disabled={working || loading || Boolean(error) || pendingBulk !== null}
                onClick={() => requestBulkStatus("Archived")}
              >
                <Archive className="size-3.5" /> {t("Archive")}
              </BulkButton>
            </div>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="grid min-h-72 place-items-center rounded-2xl border border-border bg-card">
          <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
            <span>{t("Loading products...")}</span>
          </div>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="rounded-2xl border border-rose-100 bg-rose-50 p-5 text-sm font-semibold text-rose-700"
        >
          <p>{error}</p>
          <button onClick={() => void load()} className="dashboard-button mt-3">
            {t("Retry")}
          </button>
        </div>
      ) : (
        <div className="dashboard-catalog-panel overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
          <div
            className="hidden overflow-x-auto md:block"
            role="region"
            aria-label={t("Products")}
            tabIndex={0}
          >
            <table className="w-full min-w-[980px] text-start">
              <thead>
                <tr className="sc-list-thead-row">
                  <th className="px-4 py-3">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label={t("Select visible")}
                      checked={allVisibleSelected}
                      onChange={toggleAll}
                      disabled={working || loading || Boolean(error) || pendingBulk !== null}
                    />
                  </th>
                  <th className="px-3 py-3">{t("Product")}</th>
                  <th className="px-3 py-3">{t("SKU")}</th>
                  <th className="px-3 py-3">{t("Category")}</th>
                  <th className="whitespace-nowrap px-3 py-3">{t("Variants")}</th>
                  <th className="px-3 py-3">{t("Price")}</th>
                  <th className="px-3 py-3">{t("Stock")}</th>
                  <th className="px-3 py-3">{t("Status")}</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {visible.map((product) => (
                  <tr
                    key={product.id}
                    className="border-b border-border/50 transition-colors hover:bg-muted/55"
                  >
                    <td className="px-4 py-3.5">
                      <input
                        type="checkbox"
                        aria-label={`${t("Select product")}: ${product.name}`}
                        disabled={working || loading || Boolean(error) || pendingBulk !== null}
                        checked={selected.has(product.id)}
                        onChange={() =>
                          setSelected((current) => {
                            const next = new Set(current);
                            if (next.has(product.id)) next.delete(product.id);
                            else next.add(product.id);
                            return next;
                          })
                        }
                      />
                    </td>
                    <td className="w-full min-w-64 max-w-0 px-3 py-3.5">
                      <button
                        onClick={() => navigate(`/dashboard/products/${product.id}`)}
                        className="flex w-full min-w-0 items-center gap-3 text-start"
                      >
                        <div className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100">
                          {product.image ? (
                            <img
                              src={product.image}
                              alt=""
                              className="size-full object-contain"
                              loading="lazy"
                              decoding="async"
                            />
                          ) : (
                            <Package className="size-4 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div
                            dir="auto"
                            className="truncate text-sm font-semibold text-foreground rtl:text-right"
                          >
                            {product.name}
                          </div>
                          <div
                            dir="auto"
                            className="mt-0.5 truncate text-xs text-muted-foreground rtl:text-right"
                          >
                            {product.brand || t("No brand")} · {product.handle}
                          </div>
                        </div>
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5 font-mono text-xs text-muted-foreground">
                      {product.sku || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5 text-[13px] text-muted-foreground">
                      {categoryLabel(product) || "—"}
                    </td>
                    <td className="px-3 py-3.5 text-[13px] tabular-nums text-foreground">
                      {product.variantCount}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3.5 text-[13px] font-semibold tabular-nums text-foreground">
                      {money(product.price)}
                    </td>
                    <td
                      className={`px-3 py-3.5 text-[13px] font-semibold tabular-nums ${product.stock === 0 ? "text-rose-600" : product.stock <= 10 ? "text-amber-600" : "text-foreground"}`}
                    >
                      {product.stock}
                    </td>
                    <td className="px-3 py-3.5">
                      <StatusPill status={product.status} />
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex justify-end gap-1">
                        <button
                          onClick={() => void duplicate(product)}
                          disabled={working || loading || Boolean(error) || pendingBulk !== null}
                          aria-label={`${t("Duplicate")}: ${product.name}`}
                          className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
                          title={t("Duplicate")}
                        >
                          <Copy className="size-3.5" />
                        </button>
                        <button
                          onClick={() => navigate(`/dashboard/products/${product.id}`)}
                          className="grid size-8 place-items-center rounded-lg text-indigo-600 hover:bg-indigo-50"
                          title={t("Edit")}
                          aria-label={`${t("Edit")}: ${product.name}`}
                        >
                          <Pencil className="size-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-border/70 md:hidden">
            <div className="flex items-center justify-between px-4 py-3 text-[10px] text-slate-400">
              <label className="flex items-center gap-2">
                <input
                  ref={mobileSelectAllRef}
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={toggleAll}
                  disabled={working || pendingBulk !== null}
                />{" "}
                {t("Select visible")}
              </label>
              <span>
                {filtered.length} {t("products")}
              </span>
            </div>
            {visible.map((product) => (
              <div key={product.id} className="p-4">
                <div className="flex items-start gap-3">
                  <label className="dashboard-check-hit mt-3">
                    <input
                      type="checkbox"
                      aria-label={`${t("Select product")}: ${product.name}`}
                      disabled={working || loading || Boolean(error) || pendingBulk !== null}
                      checked={selected.has(product.id)}
                      onChange={() =>
                        setSelected((current) => {
                          const next = new Set(current);
                          if (next.has(product.id)) next.delete(product.id);
                          else next.add(product.id);
                          return next;
                        })
                      }
                    />
                  </label>
                  <button
                    onClick={() => navigate(`/dashboard/products/${product.id}`)}
                    className="flex min-w-0 flex-1 items-start gap-3 text-start"
                  >
                    <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100">
                      {product.image ? (
                        <img
                          src={product.image}
                          alt=""
                          className="size-full object-contain"
                          loading="lazy"
                          decoding="async"
                        />
                      ) : (
                        <Package className="size-5 text-slate-400" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div
                        dir="auto"
                        className="line-clamp-2 text-sm font-semibold text-foreground rtl:text-right"
                      >
                        {product.name}
                      </div>
                      <div className="mt-1 truncate text-[10px] text-slate-400">
                        {product.brand || t("No brand")} ·{" "}
                        {categoryLabel(product) || t("Uncategorized")}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[10px]">
                        <StatusPill status={product.status} />
                        <span className="font-bold text-slate-700">{money(product.price)}</span>
                        <span
                          className={
                            product.stock <= 10 ? "font-bold text-rose-600" : "text-slate-500"
                          }
                        >
                          {product.stock} {t("stock")}
                        </span>
                        <span className="text-slate-400">
                          {product.variantCount} {t("variants")}
                        </span>
                      </div>
                    </div>
                  </button>
                  <button
                    onClick={() => void duplicate(product)}
                    disabled={working || loading || Boolean(error) || pendingBulk !== null}
                    aria-label={`${t("Duplicate")}: ${product.name}`}
                    className="grid size-9 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-500"
                  >
                    <Copy className="size-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          {filtered.length > 0 && (
            <div className="dashboard-catalog-footer">
              <span role="status">
                {(currentPage - 1) * pageSize + 1}–
                {Math.min(currentPage * pageSize, filtered.length)} {t("of")} {filtered.length}{" "}
                {t("products")}
              </span>
              <label>
                {t("Rows per page")}
                <select
                  value={pageSize}
                  onChange={(event) => setPageSize(Number(event.target.value))}
                >
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
              <div>
                <button
                  type="button"
                  className="dashboard-button"
                  aria-label={t("Previous page")}
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  <ChevronLeft className="dashboard-directional size-4" />
                </button>
                <span>
                  {currentPage} / {pageCount}
                </span>
                <button
                  type="button"
                  className="dashboard-button"
                  aria-label={t("Next page")}
                  disabled={currentPage >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  <ChevronRight className="dashboard-directional size-4" />
                </button>
              </div>
            </div>
          )}
          {!filtered.length ? (
            <div className="flex flex-col items-center gap-3 p-10 text-center text-sm text-slate-400">
              <Package className="size-8 opacity-50" />
              {t(
                hasFilters
                  ? "No products match the current filters."
                  : "Your catalog is ready for its first product.",
              )}
              {hasFilters && (
                <button type="button" onClick={resetFilters} className="dashboard-button">
                  {t("Clear filters")}
                </button>
              )}
              <button
                onClick={() => navigate("/dashboard/products/new")}
                className="dashboard-button dashboard-button-primary flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-semibold"
              >
                <Plus className="size-4" /> {t("Add product")}
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="sc-list-select is-plain">
      <span className="sr-only">{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="sc-list-control"
      >
        {children}
      </select>
    </label>
  );
}

function BulkButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button onClick={onClick} disabled={disabled} className="sc-list-bulk-button">
      {children}
    </button>
  );
}
