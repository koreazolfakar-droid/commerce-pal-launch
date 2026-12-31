import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FolderPlus, Truck, ExternalLink, RefreshCw } from "lucide-react";
import { useLocation } from "wouter";
import { toast } from "@/dashboard/lib/toast";
import DashboardModal from "@/dashboard/components/DashboardModal";
import { useLanguage } from "@/dashboard/i18n";
import type { CatalogBrand } from "@/dashboard/data/brands";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import { createBrandCollection, loadBrandRelationships } from "@/dashboard/data/brandRelationships";

export default function BrandRelationshipPanel({ brand, products }: { brand: CatalogBrand; products: DashboardProduct[] }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [, navigate] = useLocation();
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [handle, setHandle] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const query = useQuery({
    queryKey: ["dashboard", "brand-relationships", brand.id, products.map((product) => product.id).sort().join(",")],
    queryFn: () => loadBrandRelationships(brand.id),
    enabled: expanded,
    staleTime: 30_000,
    retry: false,
  });
  const start = () => {
    setTitle((brand.name + (ar ? " - مجموعة" : " collection")).slice(0, 160));
    setHandle(brand.slug.slice(0, 149).replace(/-+$/, "") + "-collection");
    setIds(products.map((product) => product.id));
    setSearch("");
    setOpen(true);
  };
  const visible = products.filter((product) => [product.name, product.sku, product.category].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const productIdSet = new Set(products.map((product) => product.id));
  const selectedIds = ids.filter((id) => productIdSet.has(id));
  const valid = title.trim().length >= 2 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) && handle.length <= 160 && selectedIds.length > 0;
  const create = async () => {
    if (!valid || lock.current) return;
    lock.current = true;
    setSaving(true);
    try {
      const result = await createBrandCollection(brand.id, title, handle, selectedIds);
      setOpen(false);
      if (result.assigned) {
        toast.success(ar ? "تم إنشاء المجموعة المخفية وربط المنتجات" : "Hidden collection created with products");
      } else {
        toast.error(ar ? "تم إنشاء مسودة مخفية لكن تعذر ربط المنتجات. أكمل الربط في صفحة المجموعة." : "Hidden draft created, but product assignment failed. Complete it in the collection editor.");
      }
      navigate("/dashboard/collections/" + encodeURIComponent(result.collection.id));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Collection creation failed.");
    } finally {
      lock.current = false;
      setSaving(false);
    }
  };
  return <section id="brand-relationships" className="sc-brand-panel scroll-mt-24 space-y-3 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-base font-semibold text-foreground">{ar ? "المجموعات والموردون" : "Collections & suppliers"}</h3>
      <button type="button" onClick={start} disabled={!products.length} className="sc-catalog-button is-primary min-h-11"><FolderPlus className="size-4" aria-hidden="true" />{ar ? "إنشاء مجموعة" : "Create collection"}</button>
    </div>
    <details id="brand-relationships-details" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary">{ar ? "عرض الارتباطات الفعلية" : "View existing relationships"}</summary>
      {expanded && <div className="mt-3 space-y-3">
        {query.isPending ? <p role="status" className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p> : query.isError ? <p role="alert" className="text-sm text-muted-foreground">{ar ? "تعذر تحميل الارتباطات" : "Unable to load relationships"} <button type="button" onClick={() => void query.refetch()} className="underline">{ar ? "إعادة المحاولة" : "Retry"}</button></p> : query.data && <>
          <div className="flex justify-end"><button type="button" disabled={query.isFetching} onClick={() => void query.refetch()} className="sc-catalog-button min-h-11"><RefreshCw className="size-4" aria-hidden="true" />{ar ? "تحديث" : "Refresh"}</button></div>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-border p-3">
              <h4 className="mb-2 text-sm font-semibold">{ar ? "مجموعات المنتجات" : "Product collections"} ({query.data.collections.length})</h4>
              <p className="mb-2 text-xs text-muted-foreground">{ar ? "المجموعات التي تحتوي على منتجات العلامة؛ قد تضم علامات أخرى أيضاً." : "Collections containing this brand’s products; may also contain other brands."}</p>
              {query.data.collections.length ? query.data.collections.map((item) => <button type="button" key={item.id} onClick={() => navigate("/dashboard/collections/" + encodeURIComponent(item.id))} className="flex min-h-11 w-full items-center justify-between gap-2 border-t border-border py-3 text-start text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"><span><bdi>{item.title}</bdi><span className="block text-xs text-muted-foreground"><span className="tabular-nums">{item.brandProductCount}</span> {ar ? "منتج من العلامة" : "brand products"} · {item.is_active ? (ar ? "نشطة" : "Active") : (ar ? "مخفية" : "Hidden")}</span></span><ExternalLink className="size-4 shrink-0" aria-hidden="true" /></button>) : <p className="text-xs text-muted-foreground">{ar ? "لا توجد مجموعات مرتبطة حالياً" : "No linked collections"}</p>}
            </div>
            <div className="rounded-lg border border-border p-3">
              <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold"><Truck className="size-4" />{ar ? "الموردون من سجل الشراء" : "Suppliers from purchase history"} ({query.data.suppliers.length})</h4>
              <p className="mb-2 text-xs text-muted-foreground">{ar ? "ارتباط مستنتج من أوامر الشراء المؤكدة لمنتجات العلامة الحالية، وليس عقد توريد حصرياً." : "Inferred from confirmed purchase orders for current brand products, not an exclusive supplier agreement."}</p>
              {query.data.suppliers.length ? query.data.suppliers.map((supplier) => <div key={supplier.id} className="border-t border-border py-3 text-sm"><span className="font-medium"><bdi>{supplier.name}</bdi></span> <span className="text-xs text-muted-foreground">{supplier.is_active ? (ar ? "نشط" : "Active") : (ar ? "غير نشط" : "Inactive")}</span><p className="text-xs text-muted-foreground"><span className="tabular-nums">{supplier.productCount}</span> {ar ? "منتج" : "products"} · <span className="tabular-nums">{supplier.orderCount}</span> {ar ? "أمر شراء" : "purchase orders"}</p></div>) : <p className="text-xs text-muted-foreground">{ar ? "لا توجد أوامر شراء مؤكدة مرتبطة" : "No confirmed linked purchase orders"}</p>}
              <button type="button" onClick={() => navigate("/dashboard/suppliers")} className="sc-catalog-button mt-2 min-h-11"><ExternalLink className="size-4" aria-hidden="true" />{ar ? "إدارة الموردين" : "Manage suppliers"}</button>
            </div>
          </div>
        </>}
      </div>}
    </details>
    {open && <DashboardModal title={ar ? "إنشاء مجموعة للعلامة" : "Create brand collection"} subtitle={ar ? "تُنشأ المجموعة مخفية حتى تراجعها وتنشرها." : "The new collection is hidden until you review and publish it."} onClose={() => { if (!saving) setOpen(false); }}>
      <div className="space-y-3">
        <label className="block text-sm">{ar ? "اسم المجموعة" : "Collection name"}<input value={title} maxLength={160} disabled={saving} onChange={(event) => setTitle(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3" /></label>
        <label className="block text-sm">Handle<input value={handle} maxLength={160} disabled={saving} onChange={(event) => setHandle(event.target.value.toLowerCase())} className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3" /></label>
        <input aria-label={ar ? "بحث المنتجات" : "Search products"} value={search} disabled={saving} onChange={(event) => setSearch(event.target.value)} placeholder={ar ? "بحث المنتجات" : "Search products"} className="min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={saving || !visible.length} checked={visible.length > 0 && visible.every((product) => ids.includes(product.id))} onChange={(event) => setIds((previous) => event.target.checked ? [...new Set([...previous, ...visible.map((product) => product.id)])] : previous.filter((id) => !visible.some((product) => product.id === id)))} className="size-4 shrink-0 accent-primary" />{ar ? "تحديد النتائج" : "Select results"} ({selectedIds.length})</label>
        <div className="max-h-52 divide-y divide-border overflow-auto">{visible.map((product) => <label key={product.id} className="flex min-h-11 items-center gap-2 py-2 text-sm"><input type="checkbox" disabled={saving} checked={ids.includes(product.id)} onChange={(event) => setIds((previous) => event.target.checked ? [...new Set([...previous, product.id])] : previous.filter((id) => id !== product.id))} className="accent-primary" /><span className="min-w-0 break-words">{product.name} <span className="text-xs text-muted-foreground">{product.sku}</span></span></label>)}</div>
        <button type="button" disabled={!valid || saving} onClick={() => void create()} className="min-h-11 w-full rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{saving ? (ar ? "جارٍ الإنشاء…" : "Creating…") : (ar ? "إنشاء المجموعة" : "Create collection")}</button>
      </div>
    </DashboardModal>}
  </section>;
}
