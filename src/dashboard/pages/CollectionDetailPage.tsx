import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import "@/dashboard/styles/catalog.css";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import ContentAiAssist from "@/dashboard/components/ai/ContentAiAssist";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import {
  ArrowDown,
  ArrowUp,
  Loader2,
  Package,
  Plus,
  Save,
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { Link, useLocation } from "wouter";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import {
  deleteDashboardCollection,
  getDashboardCollection,
  saveDashboardCollectionProducts,
  updateDashboardCollection,
  type DashboardCollectionDetail,
  type DashboardCollectionProduct,
  type DashboardCollectionInput,
} from "@/dashboard/data/collections";

function collectionForm(collection: DashboardCollectionInput): DashboardCollectionInput {
  return {
    title: collection.title,
    handle: collection.handle,
    titleAr: collection.titleAr,
    description: collection.description,
    imageUrl: collection.imageUrl,
    isActive: collection.isActive,
    isFeatured: collection.isFeatured,
    seoTitle: collection.seoTitle,
    seoDescription: collection.seoDescription,
  };
}

export default function CollectionDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [collection, setCollection] = useState<DashboardCollectionDetail | null>(null);
  useDashboardRecordLabel(collection?.title);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const loadRequest = useRef(0);
  const activeId = useRef(id);
  const mutationLock = useRef(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingProducts, setSavingProducts] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [form, setForm] = useState({
    title: "",
    handle: "",
    titleAr: "",
    description: "",
    imageUrl: "",
    isActive: true,
    isFeatured: false,
    seoTitle: "",
    seoDescription: "",
  });

  const load = useCallback(async () => {
    const request = ++loadRequest.current;
    setLoading(true);
    setLoadError("");
    setCollection((current) => current?.id === id ? current : null);
    try {
      const next = await getDashboardCollection(id);
      if (request !== loadRequest.current || activeId.current !== id) return;
      setCollection(next);
      if (next) setForm(collectionForm(next));
    } catch (cause) {
      if (request === loadRequest.current && activeId.current === id) {
        setLoadError(cause instanceof Error ? cause.message : "Unable to load collection.");
      }
    } finally {
      if (request === loadRequest.current) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    activeId.current = id;
    setProductSearch("");
    setDeleteOpen(false);
    void load();
    return () => { loadRequest.current += 1; activeId.current = ""; };
  }, [id, load]);

  useEffect(() => {
    if (loading || !collection) return;
    if (typeof window === "undefined" || window.location.hash !== "#add-products") return;
    window.requestAnimationFrame(() => {
      document.getElementById("add-products")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, [loading, collection]);

  const dirty = useMemo(() => {
    if (!collection || collection.id !== id) return false;
    return (
      form.title !== collection.title ||
      form.handle !== collection.handle ||
      form.titleAr !== collection.titleAr ||
      form.description !== collection.description ||
      form.imageUrl !== collection.imageUrl ||
      form.isActive !== collection.isActive ||
      form.isFeatured !== collection.isFeatured ||
      form.seoTitle !== collection.seoTitle ||
      form.seoDescription !== collection.seoDescription
    );
  }, [collection, form, id]);
  const busy = savingProfile || savingProducts || deleting;
  const validProfile = form.title.trim().length >= 2 && Boolean(form.handle.trim());
  const markSaved = useDashboardUnsavedChanges(dirty || savingProfile || savingProducts);

  const saveProfile = async () => {
    if (!collection || collection.id !== id || mutationLock.current || !validProfile) {
      return;
    }

    const targetId = collection.id;
    mutationLock.current = true;
    setSavingProfile(true);
    try {
      const next = await updateDashboardCollection(targetId, form);
      if (activeId.current !== targetId) return;
      setForm(collectionForm(next));
      setCollection((current) =>
        current?.id === targetId
          ? {
              ...current,
              ...next,
              productCount: current.products.length,
              products: current.products,
              availableProducts: current.availableProducts,
            }
          : current,
      );
      toast.success("Collection saved.");
    } catch (cause) {
      if (activeId.current === targetId) toast.error(cause instanceof Error ? cause.message : "Save failed.");
    } finally {
      mutationLock.current = false;
      setSavingProfile(false);
    }
  };

  const saveProducts = async (products: DashboardCollectionProduct[]) => {
    if (!collection || collection.id !== id || mutationLock.current) return;
    const targetId = collection.id;

    const normalized = products.map((product, index) => ({
      ...product,
      sortOrder: index,
    }));
    const productById = new Map(
      [...collection.products, ...collection.availableProducts].map((product) => [
        product.id,
        product,
      ]),
    );
    const memberIds = new Set(normalized.map((product) => product.id));
    const nextAvailableProducts = [...productById.values()]
      .filter((product) => !memberIds.has(product.id))
      .map((product) => ({ ...product, sortOrder: 0 }));

    mutationLock.current = true;
    setSavingProducts(true);
    try {
      await saveDashboardCollectionProducts(
        targetId,
        normalized.map((product) => product.id),
      );
      if (activeId.current !== targetId) return;
      setCollection((current) =>
        current?.id === targetId
          ? {
              ...current,
              products: normalized,
              availableProducts: nextAvailableProducts,
              productCount: normalized.length,
            }
          : current,
      );
      toast.success("Collection products saved.");
    } catch (cause) {
      if (activeId.current === targetId) toast.error(cause instanceof Error ? cause.message : "Products update failed.");
    } finally {
      mutationLock.current = false;
      setSavingProducts(false);
    }
  };

  const addProduct = (product: DashboardCollectionProduct) => {
    if (!collection) return;
    void saveProducts([
      ...collection.products,
      { ...product, sortOrder: collection.products.length },
    ]);
  };

  const removeProduct = (productId: string) => {
    if (!collection) return;
    void saveProducts(collection.products.filter((product) => product.id !== productId));
  };

  const moveProduct = (productId: string, direction: -1 | 1) => {
    if (!collection) return;
    const next = [...collection.products];
    const index = next.findIndex((product) => product.id === productId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    void saveProducts(next);
  };

  const matchingAvailable = useMemo(() => {
    const term = productSearch.trim().toLowerCase();
    if (!collection) return [];
    return collection.availableProducts.filter(
      (product) => !term || product.title.toLowerCase().includes(term),
    );
  }, [collection, productSearch]);
  const available = matchingAvailable.slice(0, 40);

  const removeCollection = async () => {
    if (!collection || collection.id !== id || mutationLock.current) return;
    const targetId = collection.id;
    mutationLock.current = true;
    setDeleting(true);
    try {
      await deleteDashboardCollection(targetId);
      if (activeId.current !== targetId) return;
      markSaved();
      setDeleteOpen(false);
      toast.success("Collection deleted.");
      navigate(dashboardListHref("/dashboard/collections"));
    } catch (cause) {
      if (activeId.current === targetId) toast.error(cause instanceof Error ? cause.message : "Delete failed.");
    } finally {
      mutationLock.current = false;
      setDeleting(false);
    }
  };

  const tr = (en: string, ar: string) => (lang === "ar" ? ar : en);
  const productStatus = (status: string) =>
    t(status ? status.charAt(0).toUpperCase() + status.slice(1).toLowerCase() : "—");
  const field = (label: string, key: keyof typeof form, options: { dir?: "ltr"; placeholder?: string; hint?: string } = {}) => (
    <label key={key}>
      <span className="sc-catalog-label">{t(label)}</span>
      <input
        value={form[key] as string}
        dir={options.dir}
        placeholder={options.placeholder}
        onChange={(e) => setForm((current) => ({ ...current, [key]: e.target.value }))}
        className="sc-catalog-input"
      />
      {options.hint ? <span className="sc-catalog-hint block">{options.hint}</span> : null}
    </label>
  );

  if (loading && (!collection || collection.id !== id))
    return (
      <div role="status" aria-label={tr("Loading collection", "جارٍ تحميل المجموعة")} className="grid min-h-[420px] place-items-center">
        <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
      </div>
    );
  if (loadError)
    return (
      <div className="space-y-4">
        <DashboardLoadError message={loadError} busy={loading} onRetry={() => void load()} />
        <button type="button" onClick={() => navigate(dashboardListHref("/dashboard/collections"))} className="text-sm font-semibold text-primary hover:underline">
          {t("Back to collections")}
        </button>
      </div>
    );
  if (!collection || collection.id !== id)
    return (
      <div className="sc-catalog">
        <div className="sc-catalog-card sc-catalog-empty">
          <p className="sc-catalog-empty-title">{t("Collection not found.")}</p>
          <button type="button" onClick={() => navigate(dashboardListHref("/dashboard/collections"))} className="sc-list-text-button">
            {t("Back to collections")}
          </button>
        </div>
      </div>
    );

  return (
    <div className="sc-catalog pb-20">
      <div className="sc-catalog-detail-head">
        <div className="min-w-0">
          <h1 className="sc-catalog-detail-title">{collection.title}</h1>
          <div className="sc-catalog-detail-meta">
            <span className={`sc-catalog-status ${collection.isActive ? "is-on" : "is-off"}`}>
              {collection.isActive ? t("Active") : t("Draft")}
            </span>
            {collection.isFeatured ? <span className="sc-catalog-flag">{t("Featured")}</span> : null}
            <span>
              <span className="tabular-nums">{collection.products.length}</span> {t("products")}
            </span>
            <span aria-hidden="true">·</span>
            <bdi dir="ltr">/{collection.handle}</bdi>
          </div>
        </div>
        <div className="sc-catalog-detail-actions">
          <ContentAiAssist
            disabled={busy}
            entity="collection"
            query={form.title}
            values={form}
            entityId={id}
            onApply={(patch) => setForm((current) => ({ ...current, ...patch }))}
          />
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            disabled={busy}
            className="sc-catalog-button is-danger"
          >
            <Trash2 className="size-3.5" aria-hidden="true" /> {t("Delete")}
          </button>
          <button
            type="button"
            onClick={() => void saveProfile()}
            disabled={!dirty || !validProfile || busy}
            className="dashboard-button dashboard-button-primary"
          >
            {savingProfile ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-3.5" aria-hidden="true" />
            )}{" "}
            {savingProfile ? t("Saving...") : t("Save")}
          </button>
        </div>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
        <div className="min-w-0 space-y-4">
          <section className="sc-catalog-card">
            <div className="sc-catalog-card-head">
              <h2 className="sc-catalog-card-title">{t("Collection details")}</h2>
            </div>
            <fieldset disabled={busy} className="grid min-w-0 gap-4 p-4 sm:grid-cols-2">
              {field("Title", "title")}
              {field("Arabic title", "titleAr")}
              <div className="sm:col-span-2">{field("Handle", "handle", { dir: "ltr", placeholder: "summer-offers" })}</div>
              <label className="sm:col-span-2">
                <span className="sc-catalog-label">{t("Description")}</span>
                <textarea
                  value={form.description}
                  onChange={(e) =>
                    setForm((current) => ({ ...current, description: e.target.value }))
                  }
                  className="sc-catalog-input is-area min-h-28"
                />
              </label>
              <div className="sm:col-span-2">{field("Image URL", "imageUrl", { dir: "ltr" })}</div>
              {!validProfile ? (
                <p role="status" className="text-[13px] text-amber-700 dark:text-amber-300 sm:col-span-2">
                  {lang === "ar" ? "أدخل اسماً من حرفين على الأقل ورابطاً مختصراً قبل الحفظ." : "Enter a title with at least two characters and a handle before saving."}
                </p>
              ) : null}
            </fieldset>
          </section>

          <section className="sc-catalog-card">
            <div className="sc-catalog-card-head">
              <div>
                <h2 className="sc-catalog-card-title">
                  {t("Products in collection")}{" "}
                  <span className="sc-list-tab-count ms-1 inline-block">{collection.products.length}</span>
                </h2>
                <p className="sc-catalog-card-sub">{t("Order here controls storefront order.")}</p>
              </div>
              <button
                type="button"
                onClick={() =>
                  document
                    .getElementById("add-products")
                    ?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                className="sc-catalog-button"
              >
                <Plus className="size-3.5" aria-hidden="true" /> {t("Add products")}
              </button>
            </div>
            {collection.products.length ? (
              <ol className="sc-catalog-rows" aria-busy={savingProducts}>
                {collection.products.map((product, index) => (
                  <li key={product.id} className="sc-catalog-row">
                    <span className="flex items-center gap-3">
                      <span className="w-6 text-end text-xs tabular-nums text-muted-foreground">{index + 1}</span>
                      <span className="sc-catalog-thumb" aria-hidden="true">
                        {product.imageUrl ? (
                          <img src={product.imageUrl} alt="" />
                        ) : (
                          <Package className="size-4" />
                        )}
                      </span>
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={`/dashboard/products/${product.id}`}
                        className="sc-catalog-title block hover:text-primary hover:underline"
                      >
                        {product.title}
                      </Link>
                      <div className="sc-catalog-meta mt-0.5">
                        {productStatus(product.status)} {t("· Stock")} <span className="tabular-nums">{product.stockQuantity}</span>
                      </div>
                    </div>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => moveProduct(product.id, -1)}
                        aria-label={`${t("Move up")}: ${product.title}`}
                        title={t("Move up")}
                        disabled={busy || index === 0}
                        className="sc-catalog-icon-button"
                      >
                        <ArrowUp className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveProduct(product.id, 1)}
                        aria-label={`${t("Move down")}: ${product.title}`}
                        title={t("Move down")}
                        disabled={busy || index === collection.products.length - 1}
                        className="sc-catalog-icon-button"
                      >
                        <ArrowDown className="size-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeProduct(product.id)}
                        aria-label={`${t("Remove")}: ${product.title}`}
                        title={t("Remove")}
                        disabled={busy}
                        className="sc-catalog-icon-button is-danger"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="sc-catalog-empty">
                <p className="sc-catalog-empty-title">{t("No products in this collection.")}</p>
                <p className="sc-catalog-empty-text">
                  {tr("Pick products from the list to add them. Their order here is the storefront order.", "اختر منتجات من القائمة لإضافتها. ترتيبها هنا هو ترتيبها في المتجر.")}
                </p>
              </div>
            )}
          </section>

          <section className="sc-catalog-card">
            <div className="sc-catalog-card-head">
              <div>
                <h2 className="sc-catalog-card-title">{tr("Search engine listing", "الظهور في محركات البحث")}</h2>
                <p className="sc-catalog-card-sub">{tr("How this collection appears in search results.", "كيف تظهر هذه المجموعة في نتائج البحث.")}</p>
              </div>
            </div>
            <fieldset disabled={busy} className="grid min-w-0 gap-4 p-4">
              {field("SEO title", "seoTitle")}
              {field("SEO description", "seoDescription")}
            </fieldset>
          </section>
        </div>

        <div className="min-w-0 space-y-4 xl:sticky xl:top-[5.5rem]">
          <section className="sc-catalog-card">
            <div className="sc-catalog-card-head">
              <h2 className="sc-catalog-card-title">{t("Status")}</h2>
            </div>
            <fieldset disabled={busy} className="grid gap-1 px-4 py-3">
              <label className="sc-catalog-check">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm((current) => ({ ...current, isActive: e.target.checked }))
                  }
                />{" "}
                {t("Active")}
              </label>
              <label className="sc-catalog-check">
                <input
                  type="checkbox"
                  checked={form.isFeatured}
                  onChange={(e) =>
                    setForm((current) => ({ ...current, isFeatured: e.target.checked }))
                  }
                />{" "}
                {t("Featured")}
              </label>
            </fieldset>
          </section>

          <section
            id="add-products"
            className="sc-catalog-card scroll-mt-24"
          >
            <div className="sc-catalog-card-head">
              <h2 className="sc-catalog-card-title">{t("Add products")}</h2>
            </div>
            <div className="p-3">
              <label className="sc-list-search mb-2 block">
                <span className="sr-only">{t("Search catalog products")}</span>
                <Search aria-hidden="true" />
                <input
                  type="search"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  aria-label={t("Search catalog products")}
                  placeholder={t("Search catalog products")}
                  className="sc-list-control"
                />
              </label>
              {matchingAvailable.length > available.length ? (
                <p role="status" className="mb-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">{available.length} / {matchingAvailable.length}</span> · {lang === "ar" ? "ابحث لتضييق النتائج والعثور على بقية المنتجات." : "Search to narrow the results and find more products."}
                </p>
              ) : null}
              <ul className="sc-catalog-rows max-h-[560px] overflow-y-auto">
                {available.map((product) => (
                  <li key={product.id} className="sc-catalog-row !px-1">
                    <span className="sc-catalog-thumb" aria-hidden="true">
                      {product.imageUrl ? (
                        <img src={product.imageUrl} alt="" />
                      ) : (
                        <Package className="size-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <Link
                        href={`/dashboard/products/${product.id}`}
                        className="sc-catalog-title block hover:text-primary hover:underline"
                      >
                        {product.title}
                      </Link>
                      <div className="sc-catalog-meta mt-0.5">
                        {productStatus(product.status)} · <span className="tabular-nums">{product.stockQuantity}</span> {t("stock")}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => addProduct(product)}
                      aria-label={`${t("Add products")}: ${product.title}`}
                      title={t("Add products")}
                      disabled={busy}
                      className="sc-catalog-icon-button"
                    >
                      <Plus className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
              {!available.length ? (
                <div className="sc-catalog-empty !py-8">
                  <p className="sc-catalog-empty-text">{t("No available products match.")}</p>
                </div>
              ) : null}
            </div>
          </section>

          {form.imageUrl ? (
            <section className="sc-catalog-card">
              <div className="sc-catalog-card-head">
                <h2 className="sc-catalog-card-title">{t("Collection image preview")}</h2>
              </div>
              <div className="p-4">
                <div className="grid aspect-[16/9] place-items-center overflow-hidden rounded-lg border border-border bg-muted/40">
                  <img
                    src={form.imageUrl}
                    alt=""
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {dirty ? (
        <div className="dashboard-save-bar sc-catalog-savebar fixed left-1/2 z-40 flex w-max max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 px-4 py-2.5">
          <span className="font-medium">
            {t("Unsaved collection changes")}
          </span>
          <button
            type="button"
            onClick={() => void saveProfile()}
            disabled={!validProfile || busy}
            className="sc-catalog-button is-primary"
          >
            {savingProfile ? t("Saving...") : t("Save")}
          </button>
        </div>
      ) : null}

      <DashboardConfirmDialog
        open={deleteOpen}
        title={`Delete "${collection.title}"?`}
        description="The collection will be permanently removed, but all products remain in the catalog unchanged."
        confirmLabel="Delete collection"
        pendingLabel="Deleting..."
        pending={deleting}
        destructive
        onClose={() => {
          if (!deleting) setDeleteOpen(false);
        }}
        onConfirm={() => void removeCollection()}
      />
    </div>
  );
}
