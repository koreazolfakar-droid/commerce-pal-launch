import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { loadBrandInventoryCosts } from "@/dashboard/data/brandRelationships";
import { loadAnalyticsSnapshot } from "@/dashboard/data/analytics";
import { analyticsRange, type AnalyticsPeriod } from "@/dashboard/lib/analytics";
import { useLanguage } from "@/dashboard/i18n";
import { AlertTriangle, CheckCircle2, Download, Package, Pencil } from "lucide-react";
import type { CatalogBrand } from "@/dashboard/data/brands";
import type { DashboardProduct } from "@/dashboard/data/catalog";

import { csvCell, getBrandHealth, prepareBrandImport, summarizeBrandInventoryCosts } from "@/dashboard/lib/brandWorkspace";
import DashboardModal from "@/dashboard/components/DashboardModal";

export function downloadBrandsCsv(brands: CatalogBrand[], counts: (brand: CatalogBrand) => number) {
  const rows = [
    ["Name", "Slug", "Description", "Active", "Featured", "Order", "Logo", "Cover", "Website", "SEO title", "SEO description", "Products"],
    ...brands.map((brand) => [brand.name, brand.slug, brand.description, brand.active, brand.featured, brand.order, brand.logo, brand.coverImage, brand.website, brand.seoTitle, brand.seoDescription, counts(brand)]),
  ];
  const blob = new Blob(["\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "space-call-brands.csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function BrandCatalogAlerts({ brands, counts, onSelect, onMerge }: { brands: CatalogBrand[]; counts: (brand: CatalogBrand) => number; onSelect: (brand: CatalogBrand) => void; onMerge: (source: CatalogBrand, destination: CatalogBrand) => void }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const missing = brands.filter((brand) => getBrandHealth(brand, counts(brand)).some((item) => !item.complete));
  const normalize = (name: string) => name.normalize("NFKC").trim().toLocaleLowerCase().replace(/[\s_-]+/g, "");
  const groups = new Map<string, CatalogBrand[]>();
  for (const brand of brands) {
    const key = normalize(brand.name);
    if (!key) continue;
    groups.set(key, [...(groups.get(key) ?? []), brand]);
  }
  const duplicates = [...groups.values()].filter((group) => group.length > 1);
  return (
    <details className="sc-brand-panel p-4">
      <summary className="cursor-pointer text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-primary">
        {ar ? "مركز متابعة العلامات" : "Brand health center"} · {missing.length} {ar ? "تحتاج مراجعة" : "need review"}
      </summary>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div>
          <p className="mb-2 flex items-center gap-2 text-sm font-medium text-foreground"><AlertTriangle className="size-4 text-amber-600" />{ar ? "بيانات ناقصة أو لا توجد منتجات" : "Missing data or products"}</p>
          <div className="max-h-52 space-y-1 overflow-auto">
            {missing.length ? missing.map((brand) => <button type="button" key={brand.id} onClick={() => onSelect(brand)} className="block min-h-11 w-full rounded-lg px-2 py-2 text-start text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"><bdi>{brand.name}</bdi></button>) : <p className="text-xs text-muted-foreground">{ar ? "لا توجد تنبيهات" : "No alerts"}</p>}
          </div>
        </div>
        <div>
          <p className="mb-2 text-sm font-medium text-foreground">{ar ? "أسماء مكررة محتملة" : "Potential duplicate names"}</p>
          {duplicates.length ? duplicates.map((group) => <div key={group[0].id} className="mb-2 flex flex-wrap gap-1">{group.map((brand) => <button type="button" key={brand.id} onClick={() => onSelect(brand)} className="min-h-11 rounded-lg border border-border px-2 py-1 text-xs hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"><bdi>{brand.name}</bdi> <bdi dir="ltr">/{brand.slug}</bdi></button>)}<div className="w-full space-y-1">{group.slice(1).map((source) => <button type="button" key={source.id} onClick={() => onMerge(source, group[0])} className="block min-h-11 w-full rounded-lg border border-border px-2 py-2 text-start text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">{ar ? "مراجعة دمج" : "Review merge"} <bdi dir="ltr">/{source.slug} → /{group[0].slug}</bdi></button>)}</div></div>) : <p className="text-xs text-muted-foreground">{ar ? "لا توجد أسماء متطابقة بعد التطبيع" : "No matching normalized names"}</p>}
        </div>
      </div>
    </details>
  );
}

export function BrandWorkspaceInsights({ brand, products, onEdit, onExport }: { brand: CatalogBrand; products: DashboardProduct[]; onEdit: () => void; onExport: () => void }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const health = getBrandHealth(brand, products.length);
  const complete = health.filter((item) => item.complete).length;
  const stock = products.reduce((sum, product) => sum + Math.max(0, product.stock), 0);
  const outOfStock = products.filter((product) => product.stock <= 0).length;
  const active = products.filter((product) => product.status === "Active").length;
  const costQuery = useQuery({ queryKey: ["dashboard", "brand-costs", brand.id, products.map((product) => product.id + ":" + product.stock).sort().join(",")], queryFn: () => loadBrandInventoryCosts(brand.id), staleTime: 30_000, retry: false });
  const { stocked, costed, value } = summarizeBrandInventoryCosts(costQuery.data ?? []);
  const stats = [
    [ar ? "المنتجات النشطة" : "Active products", active.toLocaleString()],
    [ar ? "وحدات المخزون" : "Stock units", stock.toLocaleString()],
    [ar ? "منتجات نفد مخزونها" : "Out of stock", outOfStock.toLocaleString()],
    [ar ? "قيمة المخزون بالتكلفة المعروفة" : "Stock value at known cost", costQuery.isSuccess && (costed || !stocked) ? "$" + value.toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—"],
  ];
  return (
    <section id="brand-insights" className="sc-brand-panel scroll-mt-24 space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-foreground">{ar ? "نظرة عامة على العلامة" : "Brand overview"}</h3>
        <button type="button" onClick={onExport} className="sc-catalog-button min-h-11"><Download className="size-4" aria-hidden="true" />{ar ? "تصدير CSV" : "Export CSV"}</button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        {stats.map(([label, amount]) => <div key={label} className="min-w-0 rounded-lg border border-border bg-muted/30 p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{amount}</p></div>)}
      </div>
      {costQuery.isPending && <p role="status" className="text-xs text-muted-foreground">{ar ? "جارٍ تحميل تكلفة المخزون…" : "Loading inventory cost…"}</p>}
      {costQuery.isError && <p role="alert" className="text-xs text-muted-foreground">{ar ? "تعذر تحميل تكلفة المخزون" : "Unable to load inventory cost"} <button type="button" onClick={() => void costQuery.refetch()} className="underline">{ar ? "إعادة المحاولة" : "Retry"}</button></p>}
      {costQuery.isSuccess && costed < stocked && <p className="text-xs text-muted-foreground">{ar ? "القيمة جزئية؛ التكلفة متوفرة لـ" : "Partial value; known cost for"} {costed}/{stocked} {ar ? "من المنتجات المتوفرة" : "stocked products"}.</p>}
      <div className="flex items-center justify-between gap-2"><h4 className="text-sm font-semibold text-foreground">{ar ? "اكتمال بيانات العلامة" : "Brand completeness"} · <span className="tabular-nums">{Math.round(complete / health.length * 100)}%</span></h4><button type="button" onClick={onEdit} className="sc-catalog-button min-h-11"><Pencil className="size-4" aria-hidden="true" />{ar ? "تعديل" : "Edit"}</button></div>
      <progress value={complete} max={health.length} aria-label={ar ? "اكتمال البيانات" : "Brand completeness"} className="h-2 w-full accent-primary" />
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {health.map((item) => <div key={item.key} className="flex items-center gap-2 text-sm text-muted-foreground">{item.complete ? <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-300" aria-hidden="true" /> : <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-300" aria-hidden="true" />}<span>{ar ? item.ar : item.en}</span><span className="sr-only">{item.complete ? (ar ? "مكتمل" : "Complete") : (ar ? "ناقص" : "Missing")}</span></div>)}
      </div>
    </section>
  );
}

export function BrandSalesPanel({ onSelect }: { onSelect: (id: string) => void }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [expanded, setExpanded] = useState(false);
  const [period, setPeriod] = useState<AnalyticsPeriod>("30D");
  const result = useQuery({
    queryKey: ["dashboard", "brand-sales", period, "USD"],
    queryFn: ({ signal }) => loadAnalyticsSnapshot(analyticsRange(period), false, "USD", signal),
    enabled: expanded,
    staleTime: 60_000,
    retry: false,
  });
  return (
    <details id="brand-sales" onToggle={(event) => setExpanded(event.currentTarget.open)} className="sc-brand-panel scroll-mt-24 p-4">
      <summary className="cursor-pointer text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-primary">{ar ? "أفضل العلامات مبيعاً" : "Top selling brands"}</summary>
      {expanded && <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">{ar ? "قيمة المبيعات المكتملة بالدولار حسب تصنيف المنتج الحالي" : "Completed sales value in USD, by current product brand"}</p>
          <select aria-label={ar ? "الفترة" : "Period"} value={period} onChange={(event) => setPeriod(event.target.value as AnalyticsPeriod)} className="sc-catalog-input w-auto min-h-11">
            <option value="7D">7 {ar ? "أيام" : "days"}</option><option value="30D">30 {ar ? "يوماً" : "days"}</option><option value="90D">90 {ar ? "يوماً" : "days"}</option><option value="12M">12 {ar ? "شهراً" : "months"}</option>
          </select>
        </div>
        {result.isPending ? <p role="status" className="text-sm text-muted-foreground">{ar ? "جارٍ تحميل المبيعات…" : "Loading sales…"}</p> : result.isError ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">{ar ? "تعذر تحميل التحليلات" : "Unable to load analytics"}<button type="button" onClick={() => void result.refetch()} className="rounded-lg border border-border px-3 py-2">{ar ? "إعادة المحاولة" : "Retry"}</button></div> : result.data?.topBrands.length ? <div className="divide-y divide-border">
          {result.data.topBrands.map((brand, index) => <button type="button" key={brand.brandId} onClick={() => onSelect(brand.brandId)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 py-3 text-start hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary"><span className="text-sm font-medium"><span className="tabular-nums">{index + 1}.</span> <bdi>{brand.name}</bdi></span><span className="text-sm tabular-nums">{new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(brand.revenue)}</span></button>)}
        </div> : <p className="text-sm text-muted-foreground">{ar ? "لا توجد مبيعات مكتملة لهذه الفترة" : "No completed sales in this period"}</p>}
      </div>}
    </details>
  );
}

export function BrandImportDialog({ brands, onClose, onImport }: { brands: CatalogBrand[]; onClose: () => void; onImport: (rows: CatalogBrand[]) => Promise<boolean> }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [rows, setRows] = useState<CatalogBrand[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const readFile = async (file?: File) => {
    setRows([]); setError("");
    if (!file) return;
    if (file.size > 250_000) { setError(ar ? "حجم الملف كبير جداً" : "CSV is too large."); return; }
    setBusy(true);
    try { setRows(prepareBrandImport(await file.text(), brands)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Invalid CSV"); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!rows.length || busy) return;
    setBusy(true);
    try { if (await onImport(rows)) onClose(); }
    finally { setBusy(false); }
  };
  return <DashboardModal title={ar ? "استيراد علامات من CSV" : "Import brands from CSV"} subtitle={ar ? "إضافة علامات جديدة فقط (مخفية افتراضياً)، دون تعديل أي علامة أو ربط منتجات أو استيراد صور." : "Create new hidden brands only. Existing brands, product assignments and images are not modified."} onClose={() => { if (!busy) onClose(); }}>
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{ar ? "الأعمدة الإلزامية Name وSlug، وحتى 100 علامة. يمكنك إضافة Description وSEO title وSEO description." : "Required columns: Name and Slug. Up to 100 brands. Optional: Description, SEO title, SEO description."}</p>
      <button type="button" disabled={busy} onClick={() => downloadBrandsCsv([], () => 0)} className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted">{ar ? "تنزيل نموذج CSV" : "Download CSV template"}</button>
      <input type="file" accept=".csv,text/csv" aria-label={ar ? "ملف CSV" : "CSV file"} disabled={busy} onChange={(event) => void readFile(event.target.files?.[0])} className="block w-full rounded-lg border border-border p-3 text-sm" />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {rows.length > 0 && <div><p className="mb-2 text-sm font-semibold">{rows.length} {ar ? "علامة جديدة" : "new brands"}</p><ul className="max-h-48 divide-y divide-border overflow-auto">{rows.map((brand) => <li key={brand.slug} className="py-2 text-sm">{brand.name} <span className="text-xs text-muted-foreground">/{brand.slug}</span></li>)}</ul></div>}
      <div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={onClose} className="min-h-10 rounded-lg border border-border px-4 text-sm">{ar ? "إلغاء" : "Cancel"}</button><button type="button" disabled={busy || !rows.length} onClick={() => void save()} className="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">{ar ? "تأكيد الاستيراد" : "Confirm import"}</button></div>
    </div>
  </DashboardModal>;
}
