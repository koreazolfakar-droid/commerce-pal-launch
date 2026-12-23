import { useMemo, useState } from "react";
import { ArrowDown, ArrowLeft, ArrowUp, Check, Plus, Search, Trash2 } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import type { DashboardProduct } from "@/dashboard/data/catalog";
import type { HomepageSection } from "@/dashboard/data/homepageSections";
import { DealPriceEditor } from "@/dashboard/components/DealPriceEditor";
import { formatMoney } from "@/dashboard/lib/format";
import { readDealsConfig } from "@/lib/homeDeals";
import { addDealProduct, moveDealProduct, dealProductStatus, matchesDealSearch } from "@/lib/dealsSelection";

export function DealsManager({ section, products, productsReady, loading, error, retry, update, save, saving, dirty, back }: {
  section: HomepageSection;
  products: DashboardProduct[];
  productsReady: boolean;
  loading: boolean;
  error: string;
  retry: () => void;
  update: (patch: Record<string, unknown>) => void;
  save: () => void;
  saving: boolean;
  dirty: boolean;
  back: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const label = (en: string, arabic: string) => ar ? arabic : en;
  const config = readDealsConfig(section.settings);
  const [picking, setPicking] = useState(true);
  const [query, setQuery] = useState("");
  const [discountedOnly, setDiscountedOnly] = useState(false);
  const [limit, setLimit] = useState(25);
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const byId = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const selected = config.ids;
  const brands = useMemo(() => [...new Set(products.map((p) => p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [products]);
  const categories = useMemo(() => [...new Set(products.map((p) => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [products]);
  const matches = useMemo(() => products
    .filter((product) => includeInactive || product.status === "Active")
    .filter((product) => !brand || product.brand === brand)
    .filter((product) => !category || product.category === category)
    .filter((product) => !discountedOnly || dealProductStatus(product) === "discounted")
    .filter((product) => matchesDealSearch(product, query)), [products, query, discountedOnly, brand, category, includeInactive]);
  const invalidDates = Boolean(config.startDate && config.endDate && config.startDate > config.endDate);
  const today = new Date().toISOString().slice(0, 10);
  const scheduled = (!config.startDate || today >= config.startDate) && (!config.endDate || today <= config.endDate);
  const selectedDiscounted = selected.filter((id) => dealProductStatus(byId.get(id)) === "discounted").length;
  const selectedNeedsDiscount = selected.filter((id) => dealProductStatus(byId.get(id)) === "needs-discount").length;

  const parentHidden = !section.enabled || !section.showOnStorefront || section.status !== "published";
  const changeIds = (ids: string[]) => update({ dealsProductIds: ids, dealsSource: "manual" });
  const control = "min-h-11 rounded-lg border border-border bg-background px-3 text-sm text-foreground";
  const action = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 text-sm font-semibold text-foreground disabled:opacity-50";
  const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50";

  function statusText(product?: DashboardProduct) {
    const status = dealProductStatus(product);
    if (status === "discounted") return label("Discounted", "مخفّض");
    if (status === "needs-discount") return label("Needs discount", "يحتاج خصماً");
    if (status === "unavailable") return label("Unavailable", "غير متاح");
    return label("Not in catalog", "غير موجود في الكتالوج");
  }

  return (
    <fieldset disabled={saving} aria-busy={saving} className="m-0 min-w-0 space-y-4 border-0 p-0">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={back} className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground"><ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />{label("Homepage builder", "إدارة الصفحة الرئيسية")}</button>
          <h1 className="dashboard-page-title text-foreground">{label("Today's deals", "عروض اليوم")}</h1>
          <p className="dashboard-page-description mt-1">{label("Select the products customers see in the offers section.", "اختر المنتجات التي يراها العملاء في قسم العروض.")}</p>
        </div>
        <button type="button" onClick={save} disabled={!dirty || invalidDates || saving} className={primary}>{saving ? label("Saving…", "جارٍ الحفظ…") : label("Save changes", "حفظ التغييرات")}</button>
      </header>
      {parentHidden && <p role="status" className="rounded-lg border border-border bg-card p-3 text-sm text-muted-foreground">{label("The parent homepage section is hidden or unpublished. Enable and publish it in Homepage Builder to show deals.", "قسم المنتجات المميزة مخفي أو غير منشور. فعّله وانشره من إدارة الصفحة الرئيسية لإظهار العروض.")}</p>}
      <section data-testid="deals-publish-readiness" aria-label={label("Storefront visibility", "حالة الظهور في المتجر")} className="min-w-0 space-y-2 rounded-xl border border-border bg-card p-4">
        <h2 className="text-base font-semibold text-foreground">{label("Storefront visibility", "حالة الظهور في المتجر")}</h2>
        {!config.enabled ? <p className="text-sm text-muted-foreground">{label("Hidden: the deals section is switched off.", "مخفي: قسم العروض غير مفعّل.")}</p>
          : parentHidden ? <p className="text-sm text-muted-foreground">{label("Hidden: the parent homepage section is not published or enabled.", "مخفي: القسم الرئيسي غير منشور أو غير مفعّل.")}</p>
          : !scheduled ? <p className="text-sm text-muted-foreground">{label("Hidden: outside the scheduled dates.", "مخفي: خارج فترة العرض المحددة.")}</p>
          : config.manual && productsReady && selectedDiscounted === 0 ? <p role="status" className="break-words text-sm text-destructive">{label("Hidden: no selected product has a catalog discount. Set a discount (%) below and save your selection.", "مخفي: لا يوجد منتج مختار بسعر مخفّض. حدّد نسبة الخصم أدناه واحفظ اختيارك.")}</p>
          : <p className="text-sm text-muted-foreground">{label("Enabled. Only eligible discounted products appear on the storefront.", "مفعّل. تظهر فقط المنتجات المخفّضة المؤهلة في المتجر.")}</p>}
        {config.manual && productsReady && <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>{selectedDiscounted}/{selected.length} {label("with catalog discount", "لديها خصم في الكتالوج")}</span>
          <span>{selectedNeedsDiscount} {label("need a discount", "تحتاج خصماً")}</span>
        </div>}
        {dirty && <p className="text-xs text-muted-foreground">{label("Selection or display settings have unsaved changes.", "اختيار المنتجات أو إعدادات العرض فيها تغييرات غير محفوظة.")}</p>}
        <p className="text-xs text-muted-foreground">{label("Actual visibility also depends on active variants and stock. Prices are not changed by saving display settings.", "الظهور الفعلي يعتمد أيضاً على الإصدارات النشطة والمخزون. حفظ إعدادات العرض لا يغيّر الأسعار.")}</p>
        <a href="/#deals" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center text-sm font-medium text-primary underline">{label("View storefront", "عرض المتجر")}</a>
      </section>
      <section className="space-y-4 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-foreground">{label("Products", "المنتجات")} <span className="text-sm font-normal text-muted-foreground">({selected.length}/10)</span></h2>
          <button type="button" className={primary} onClick={() => { setPicking(true); setQuery(""); setBrand(""); setCategory(""); setDiscountedOnly(false); setIncludeInactive(false); setLimit(25); }}>
            <Plus aria-hidden className="size-4" />{label("Add items", "إضافة منتجات")}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={action} aria-pressed={!config.manual} onClick={() => update({ dealsSource: "automatic" })}>
            {!config.manual && <Check aria-hidden className="size-4" />}{label("Automatic", "تلقائي")}
          </button>
          <button type="button" className={action} aria-pressed={config.manual} onClick={() => { update({ dealsSource: "manual" }); if (!selected.length) setPicking(true); }}>
            {config.manual && <Check aria-hidden className="size-4" />}{label("Manual", "يدوي")}
          </button>
        </div>
        {productsReady && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span className="tabular-nums">{products.length} {label("catalog products", "منتج في الكتالوج")}{label(", ", "، ")}{products.filter((p) => dealProductStatus(p) === "discounted").length} {label("discounted", "مخفّض")}</span><button type="button" disabled={loading} onClick={retry} className={action}>{label("Refresh catalog", "تحديث الكتالوج")}</button></div>}
        {!config.manual && <p className="text-xs text-muted-foreground">{label("Automatic mode shows current discounts. Adding an item switches to manual mode.", "الوضع التلقائي يعرض الخصومات الحالية. إضافة منتج تنقلك إلى الوضع اليدوي.")}</p>}
        {error ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"><span className="text-sm text-destructive">{label("Could not load products.", "تعذّر تحميل المنتجات.")} {error}</span><button type="button" className={action} disabled={loading} onClick={retry}>{label("Retry", "إعادة المحاولة")}</button></div> : !productsReady && <p role="status" className="text-sm text-muted-foreground">{label("Loading catalog…", "جارٍ تحميل الكتالوج…")}</p>}
        {config.manual && selected.length === 0 && <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">{label("No items selected. Tap Add items to choose products.", "لم تختر منتجات بعد. اضغط إضافة منتجات.")}</p>}
        {selected.length > 0 && (
          <ol className="divide-y divide-border rounded-lg border border-border">
            {selected.map((id, index) => {
              const product = byId.get(id);
              return (
                <li key={id} className="min-w-0 space-y-3 p-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-3">
                  <span className="text-xs text-muted-foreground">{index + 1}</span>
                  {product?.image && <img src={product.image} alt="" loading="lazy" className="size-12 shrink-0 rounded-md border border-border object-contain" />}
                  <div className="min-w-0 flex-[1_1_120px]">
                    <p className="break-words text-sm font-medium text-foreground">{product?.name ?? label("Product", "منتج")}</p>
                    {product && <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"><span className="tabular-nums" dir="ltr">{formatMoney(product.price)}{product.compareAt !== null && product.compareAt > product.price ? <s className="ms-1.5">{formatMoney(product.compareAt)}</s> : null}</span><span className="sc-sf-pill" data-tone={dealProductStatus(product) === "discounted" ? "success" : dealProductStatus(product) === "needs-discount" ? "warning" : undefined}>{statusText(product)}</span></p>}
                    {!product && productsReady && <p className="text-xs text-muted-foreground">{statusText()}</p>}

                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button type="button" aria-label={label("Move up", "تحريك للأعلى")} disabled={index === 0} onClick={() => changeIds(moveDealProduct(selected, index, -1))} className={action}><ArrowUp aria-hidden className="size-4" /></button>
                    <button type="button" aria-label={label("Move down", "تحريك للأسفل")} disabled={index === selected.length - 1} onClick={() => changeIds(moveDealProduct(selected, index, 1))} className={action}><ArrowDown aria-hidden className="size-4" /></button>
                    <button type="button" aria-label={label("Remove item", "إزالة المنتج")} onClick={() => changeIds(selected.filter((value) => value !== id))} className={action}><Trash2 aria-hidden className="size-4" /></button>
                  </div>
                  </div>
                  {product?.status === "Active" && <DealPriceEditor productId={id} onSaved={retry} />}
                </li>
              );
            })}
          </ol>
        )}
        {picking && (
          <div className="space-y-3 rounded-lg border border-border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-foreground">{label("Choose products", "اختيار المنتجات")}</h3>
              <button type="button" onClick={() => setPicking(false)} className={action}>{label("Done", "تم")}</button>
            </div>
            <label className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3">
              <Search aria-hidden className="size-4 text-muted-foreground" />
              <input aria-label={label("Search catalog", "بحث في الكتالوج")} placeholder={label("Name, brand, SKU…", "اسم المنتج، العلامة، SKU…")} value={query} onChange={(e) => { setQuery(e.target.value); setLimit(25); }} className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none" />
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1 text-xs text-foreground">{label("Brand", "العلامة التجارية")}<select className={control} value={brand} onChange={(e) => { setBrand(e.target.value); setLimit(25); }}><option value="">{label("All brands", "كل العلامات")}</option>{brands.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
              <label className="grid gap-1 text-xs text-foreground">{label("Category", "الفئة")}<select className={control} value={category} onChange={(e) => { setCategory(e.target.value); setLimit(25); }}><option value="">{label("All categories", "كل الفئات")}</option>{categories.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={includeInactive} onChange={(e) => { setIncludeInactive(e.target.checked); setLimit(25); }} />{label("Include inactive products", "إظهار المنتجات غير النشطة")}</label>
              <button type="button" className={action} onClick={() => { setQuery(""); setBrand(""); setCategory(""); setDiscountedOnly(false); setIncludeInactive(false); setLimit(25); }}>{label("Reset filters", "مسح الفلاتر")}</button>
            </div>
            <p role="status" className="text-xs text-muted-foreground">{matches.length} {label("matching products", "نتيجة مطابقة")}</p>
            <label className="flex items-center gap-2 text-sm text-foreground"><input type="checkbox" checked={discountedOnly} onChange={(e) => { setDiscountedOnly(e.target.checked); setLimit(25); }} />{label("Discounted products only", "المنتجات المخفّضة فقط")}</label>
            <p className="text-xs text-muted-foreground">{label("You can select any active product. Only in-stock products with a real discount will appear in the store.", "يمكنك اختيار أي منتج نشط. يظهر في المتجر فقط المنتج المتوفر الذي لديه خصم حقيقي.")}</p>
            {productsReady && !matches.length && <p className="p-3 text-sm text-muted-foreground">{label("No matching products. Change the search or filter.", "لا توجد نتائج. غيّر البحث أو الفلتر.")}</p>}
            <div className="max-h-[26rem] divide-y divide-border overflow-y-auto">
              {matches.slice(0, limit).map((product) => {
                const added = selected.includes(product.id);
                return (
                  <button key={product.id} type="button" disabled={!added && (selected.length >= 10 || product.status !== "Active")} aria-pressed={added} onClick={() => changeIds(added ? selected.filter((id) => id !== product.id) : addDealProduct(selected, product.id))} className="flex min-h-14 w-full items-center gap-3 px-2 py-2 text-start text-foreground hover:bg-muted disabled:opacity-50">
                    {product.image && <img src={product.image} alt="" loading="lazy" className="size-10 shrink-0 rounded-md object-contain" />}
                    <span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium">{product.name}</span><span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground"><span className="tabular-nums" dir="ltr">{formatMoney(product.price)}</span><span>{statusText(product)}</span><span className="tabular-nums">{label("Stock", "المخزون")}: {product.stock}</span></span></span>
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-primary">{added ? <Check aria-hidden className="size-4" /> : <Plus aria-hidden className="size-4" />}{added ? label("Added", "تمت الإضافة") : product.status !== "Active" ? label("Inactive", "غير نشط") : label("Add", "إضافة")}</span>
                  </button>
                );
              })}
            </div>
            {matches.length > limit && <button type="button" className={action} onClick={() => setLimit((n) => n + 25)}>{label("Show more products", "عرض المزيد")}</button>}
            {selected.length >= 10 && <p role="status" className="text-xs text-muted-foreground">{label("10-product limit reached.", "وصلت إلى الحد الأقصى: 10 منتجات.")}</p>}
          </div>
        )}
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4">
        <h2 className="font-semibold text-foreground">{label("Display settings", "إعدادات العرض")}</h2>
        <label className="flex min-h-11 items-center justify-between gap-2 text-sm text-foreground">{label("Show deals on homepage", "إظهار العروض على الصفحة الرئيسية")}<input type="checkbox" checked={config.enabled} onChange={(e) => update({ dealsEnabled: e.target.checked })} /></label>
        <label className="grid gap-1 text-sm text-foreground">{label("Layout", "طريقة العرض")}<select className={control} value={config.layout} onChange={(e) => update({ dealsLayout: e.target.value })}><option value="grid">{label("Grid", "شبكة")}</option><option value="carousel">{label("Carousel", "تمرير أفقي")}</option></select></label>
        {!config.manual && <label className="grid gap-1 text-sm text-foreground">{label("Maximum automatic offers", "الحد الأقصى للعروض التلقائية")}<select className={control} value={config.count} onChange={(e) => update({ dealsCount: Number(e.target.value) })}>{Array.from({length: 10}, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}</option>)}</select></label>}
        <label className="flex min-h-11 items-center justify-between gap-2 text-sm text-foreground">{label("Show countdown when scheduled", "إظهار العد التنازلي عند الجدولة")}<input type="checkbox" checked={config.countdown} onChange={(e) => update({ dealsCountdown: e.target.checked })} /></label>
        <details className="rounded-lg border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium text-foreground">{label("Schedule (optional)", "الجدولة (اختياري)")}</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm text-foreground">{label("Start date (UTC)", "تاريخ البداية (UTC)")}<input type="date" className={control} value={config.startDate} onChange={(e) => update({ dealsStartDate: e.target.value })} /></label>
            <label className="grid gap-1 text-sm text-foreground">{label("Last visible day (UTC)", "آخر يوم للظهور (UTC)")}<input type="date" className={control} value={config.endDate} onChange={(e) => update({ dealsEndDate: e.target.value })} /></label>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{label("Only controls homepage visibility, not product prices.", "تتحكم بظهور القسم فقط، لا بأسعار المنتجات.")}</p>
        </details>
        {invalidDates && <p role="alert" className="text-sm text-destructive">{label("End date must be on or after start date.", "تاريخ النهاية يجب ألا يسبق البداية.")}</p>}
      </section>
      <button type="button" disabled={!dirty || invalidDates || saving} onClick={save} className={primary + " w-full sm:w-auto"}>{saving ? label("Saving…", "جارٍ الحفظ…") : label("Save changes", "حفظ التغييرات")}</button>
    </fieldset>
  );
}
