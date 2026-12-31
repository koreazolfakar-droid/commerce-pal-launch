import Dialog from "@/dashboard/components/page/Dialog";
import type { CatalogBrand } from "@/dashboard/data/brands";
import { createBrandCollection, loadBrandRelationships } from "@/dashboard/data/brandRelationships";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { useLanguage } from "@/dashboard/i18n";
import { toast } from "@/dashboard/lib/toast";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FolderPlus, Loader2, RefreshCw, Search } from "lucide-react";
import { useRef, useState } from "react";
import { useLocation } from "wouter";

/** The collections that hold this brand's products, and who they were bought from. */
export default function BrandRelationshipPanel({
  brand,
  products,
}: {
  brand: CatalogBrand;
  products: DashboardProduct[];
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [, navigate] = useLocation();
  const [creating, setCreating] = useState(false);
  const query = useQuery({
    queryKey: [
      "dashboard",
      "brand-relationships",
      brand.id,
      products
        .map((product) => product.id)
        .sort()
        .join(","),
    ],
    queryFn: () => loadBrandRelationships(brand.id),
    staleTime: 30_000,
    retry: false,
  });
  const count = (value: number, arabic: string, one: string, many: string) =>
    `${value} ${ar ? arabic : value === 1 ? one : many}`;

  return (
    <section
      id="brand-relationships"
      aria-label={ar ? "المجموعات والموردون" : "Collections & suppliers"}
    >
      <div className="cb-section-line">
        <h3 className="cb-section-title grow">
          {ar ? "المجموعات" : "Product collections"}{" "}
          <span className="sc-muted">{query.data?.collections.length ?? ""}</span>
        </h3>
        <button
          type="button"
          className="sc-btn is-icon is-ghost"
          aria-label={ar ? "تحديث" : "Refresh"}
          title={ar ? "تحديث" : "Refresh"}
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          <RefreshCw className={query.isFetching ? "animate-spin" : undefined} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="sc-btn"
          disabled={!products.length}
          onClick={() => setCreating(true)}
        >
          <FolderPlus aria-hidden="true" />
          {ar ? "إنشاء مجموعة" : "Create collection"}
        </button>
      </div>
      {query.isPending ? (
        <p role="status" className="sc-inline sc-muted py-6">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t("Loading…")}
        </p>
      ) : query.isError ? (
        <div role="alert" className="sc-notice" data-tone="bad">
          <span className="grow">
            {ar ? "ما قدرنا نحمّل الارتباطات." : "Unable to load relationships."}
          </span>
          <button type="button" className="sc-link" onClick={() => void query.refetch()}>
            {t("Retry")}
          </button>
        </div>
      ) : (
        <>
          <p className="sc-muted">
            {ar
              ? "مجموعات فيها منتجات من هالعلامة، وممكن يكون فيها علامات تانية."
              : "Collections containing this brand’s products; may also contain other brands."}
          </p>
          {query.data.collections.length ? (
            <ul className="cb-links">
              {query.data.collections.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() =>
                      navigate("/dashboard/collections/" + encodeURIComponent(item.id))
                    }
                  >
                    <span className="grow">
                      <bdi className="sc-one-line sc-strong">{(ar && item.title_ar) || item.title}</bdi>
                      <span className="sc-sub-line">
                        {count(
                          item.brandProductCount,
                          "منتج من العلامة",
                          "brand product",
                          "brand products",
                        )}{" "}
                        · {item.is_active ? t("Active") : t("Hidden")}
                      </span>
                    </span>
                    <ChevronRight className="dashboard-directional" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="cb-none">{ar ? "ما في مجموعات مرتبطة." : "No linked collections."}</p>
          )}
          <div className="cb-section-line is-next">
            <h3 className="cb-section-title grow">
              {ar ? "الموردون" : "Suppliers from purchase history"}{" "}
              <span className="sc-muted">{query.data.suppliers.length}</span>
            </h3>
            <button
              type="button"
              className="sc-link"
              onClick={() => navigate("/dashboard/suppliers")}
            >
              {ar ? "إدارة الموردين" : "Manage suppliers"}
            </button>
          </div>
          <p className="sc-muted">
            {ar
              ? "من أوامر الشراء المؤكدة لمنتجات العلامة، مش اتفاق توريد حصري."
              : "Inferred from confirmed purchase orders for current brand products, not an exclusive supplier agreement."}
          </p>
          {query.data.suppliers.length ? (
            <ul className="cb-links">
              {query.data.suppliers.map((supplier) => (
                <li key={supplier.id} className="is-plain">
                  <span className="grow">
                    <bdi className="sc-one-line sc-strong">{supplier.name}</bdi>
                    <span className="sc-sub-line">
                      {count(supplier.productCount, "منتج", "product", "products")} ·{" "}
                      {count(supplier.orderCount, "أمر شراء", "purchase order", "purchase orders")}
                      {supplier.is_active ? "" : ` · ${ar ? "غير نشط" : "Inactive"}`}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="cb-none">
              {ar ? "ما في أوامر شراء مؤكدة." : "No confirmed linked purchase orders."}
            </p>
          )}
        </>
      )}
      {creating ? (
        <BrandCollectionDialog
          brand={brand}
          products={products}
          onClose={() => setCreating(false)}
        />
      ) : null}
    </section>
  );
}

/** A hidden collection from this brand's products, opened after it is made. */
function BrandCollectionDialog({
  brand,
  products,
  onClose,
}: {
  brand: CatalogBrand;
  products: DashboardProduct[];
  onClose: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [, navigate] = useLocation();
  const [firstTitle] = useState(() =>
    (brand.name + (ar ? " - مجموعة" : " collection")).slice(0, 160),
  );
  const [firstHandle] = useState(() => brand.slug.slice(0, 149).replace(/-+$/, "") + "-collection");
  const [title, setTitle] = useState(firstTitle);
  const [handle, setHandle] = useState(firstHandle);
  const [ids, setIds] = useState<string[]>(() => products.map((product) => product.id));
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);

  const needle = search.trim().toLowerCase();
  const visible = products.filter((product) =>
    [product.name, product.sku, product.category].join(" ").toLowerCase().includes(needle),
  );
  const productIdSet = new Set(products.map((product) => product.id));
  const selectedIds = ids.filter((id) => productIdSet.has(id));
  const handleOk = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) && handle.length <= 160;
  const valid = title.trim().length >= 2 && handleOk && selectedIds.length > 0;
  const allVisible = visible.length > 0 && visible.every((product) => ids.includes(product.id));

  const create = async () => {
    if (!valid || lock.current) return;
    lock.current = true;
    setSaving(true);
    try {
      const result = await createBrandCollection(brand.id, title, handle, selectedIds);
      onClose();
      if (result.assigned) {
        toast.success(
          ar
            ? "تم إنشاء المجموعة المخفية وربط المنتجات"
            : "Hidden collection created with products",
        );
      } else {
        toast.error(
          ar
            ? "تم إنشاء مسودة مخفية لكن تعذر ربط المنتجات. أكمل الربط في صفحة المجموعة."
            : "Hidden draft created, but product assignment failed. Complete it in the collection editor.",
        );
      }
      navigate("/dashboard/collections/" + encodeURIComponent(result.collection.id));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Collection creation failed.");
      setSaving(false);
    } finally {
      lock.current = false;
    }
  };

  return (
    <Dialog
      title={ar ? "إنشاء مجموعة للعلامة" : "Create brand collection"}
      subtitle={
        ar
          ? "المجموعة بتضل مخفية لحد ما تراجعها وتنشرها."
          : "The new collection is hidden until you review and publish it."
      }
      busy={saving}
      typed={title !== firstTitle || handle !== firstHandle || ids.length !== products.length}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" disabled={saving} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="sc-btn is-tall is-primary"
            disabled={!valid || saving}
            onClick={() => void create()}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {saving
              ? ar
                ? "عم ننشئها…"
                : "Creating…"
              : ar
                ? "إنشاء المجموعة"
                : "Create collection"}
          </button>
        </>
      }
    >
      <div className="cb-form cb-stack">
        <label className="cb-field">
          <span>{ar ? "اسم المجموعة" : "Collection name"}</span>
          <input
            value={title}
            maxLength={160}
            disabled={saving}
            dir="auto"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="cb-field">
          <span>{ar ? "الرابط (بالإنكليزي)" : "Handle"}</span>
          <input
            value={handle}
            maxLength={160}
            disabled={saving}
            dir="ltr"
            aria-invalid={!handleOk || undefined}
            onChange={(event) => setHandle(event.target.value.toLowerCase())}
          />
        </label>
        <label className="sc-search cb-search-alone">
          <span className="sr-only">{ar ? "بحث المنتجات" : "Search products"}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={search}
            disabled={saving}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={ar ? "ابحث بالمنتجات" : "Search products"}
          />
        </label>
        <div>
          <label className="cb-tick is-all">
            <input
              type="checkbox"
              className="sc-check"
              disabled={saving || !visible.length}
              checked={allVisible}
              onChange={(event) =>
                setIds((previous) =>
                  event.target.checked
                    ? [...new Set([...previous, ...visible.map((product) => product.id)])]
                    : previous.filter((id) => !visible.some((product) => product.id === id)),
                )
              }
            />
            {ar ? "تحديد النتائج" : "Select results"} ({selectedIds.length})
          </label>
          {visible.map((product) => (
            <label key={product.id} className="cb-tick">
              <input
                type="checkbox"
                className="sc-check"
                disabled={saving}
                checked={ids.includes(product.id)}
                onChange={(event) =>
                  setIds((previous) =>
                    event.target.checked
                      ? [...new Set([...previous, product.id])]
                      : previous.filter((id) => id !== product.id),
                  )
                }
              />
              <bdi className="grow">{product.name}</bdi>
              <bdi dir="ltr" className="sc-muted">
                {product.sku}
              </bdi>
            </label>
          ))}
        </div>
      </div>
    </Dialog>
  );
}
