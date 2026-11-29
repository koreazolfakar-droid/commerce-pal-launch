import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Check, ChevronRight, Loader2, Search, ShoppingBag, X } from "lucide-react";
import { searchStorefront } from "@/lib/storefrontData";
import { formatPrice, productPrimaryVariant } from "@/lib/productPricing";
import { supportProductPreview, supportProductTitle, type SupportProductContext } from "@/lib/supportChat";
import { SupportSearchResult } from "./SupportProductCard";
import type { StoreProduct } from "@/lib/storeTypes";

function variantsOf(item: StoreProduct) {
  const variants = item.node.variants.edges.map(edge => edge.node);
  return (variants.length ? variants : [productPrimaryVariant(item) ?? undefined]).map(variant => supportProductPreview(item, variant));
}

export function SupportCatalogSearch({viewerId, ar, disabled, onClose, onSelect}: {viewerId:string;ar:boolean;disabled:boolean;onClose:()=>void;onSelect:(product:SupportProductContext)=>void}) {
  const [term,setTerm] = useState("");
  const [submittedTerm,setSubmittedTerm] = useState("");
  const [inStock,setInStock] = useState(false);
  const [brand,setBrand] = useState("");
  const [category,setCategory] = useState("");
  const [sort,setSort] = useState<"relevance"|"available">("relevance");
  const [limit,setLimit] = useState(20);
  const [expanded,setExpanded] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement;
    input.current?.focus();
    return () => { window.requestAnimationFrame(() => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); }); };
  }, []);
  useEffect(() => {
    const next = term.trim();
    if (next.length < 2) { setSubmittedTerm(""); return; }
    const timeout = window.setTimeout(() => setSubmittedTerm(next), 250);
    return () => window.clearTimeout(timeout);
  }, [term]);
  const query = useQuery({
    queryKey: ["support-catalog-search",viewerId,submittedTerm],
    queryFn: () => searchStorefront(submittedTerm, { productsOnly: true }),
    enabled: submittedTerm.length >= 2 && submittedTerm === term.trim(),
    staleTime: 60_000, gcTime: 120_000, retry: false, refetchOnWindowFocus: false,
  });
  const current = submittedTerm === term.trim() && submittedTerm.length >= 2;
  const groups = useMemo(() => (query.data?.products ?? []).map(item => ({
    id:item.node.id, brand:item.node.vendor ?? "", category:item.node.categoryName ?? "", variants:variantsOf(item),
  })),[query.data]);
  const brands = useMemo(() => [...new Set(groups.map(group=>group.brand).filter(Boolean))].sort((a,b)=>a.localeCompare(b)),[groups]);
  const categories = useMemo(() => [...new Set(groups.map(group=>group.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b)),[groups]);
  const filtered = useMemo(() => {
    const rows=groups.filter(group=>(!brand || group.brand===brand) && (!category || group.category===category)).map(group=>({...group,variants:group.variants.filter(v=>!inStock || v.available)})).filter(group=>group.variants.length>0);
    if(sort==="available") rows.sort((a,b)=>Number(b.variants.some(v=>v.available))-Number(a.variants.some(v=>v.available)));
    return rows;
  },[groups,brand,category,inStock,sort]);
  function changeTerm(value:string) {setTerm(value);setExpanded("");setBrand("");setCategory("");setLimit(20);scroll.current?.scrollTo({top:0});}
  function resetFilters() {setBrand("");setCategory("");setInStock(false);setSort("relevance");setExpanded("");setLimit(20);}
  function choose(product:SupportProductContext) { if(!disabled && current && !query.isError) onSelect(product); }
  return <section ref={panel} data-testid="support-customer-catalog" role="dialog" aria-modal="true" aria-label={ar?"البحث عن منتج":"Find a product"} className="absolute inset-0 z-20 flex min-h-0 min-w-0 flex-col bg-background text-foreground" onKeyDown={event=>{
    if(event.key==="Escape"){event.preventDefault();event.stopPropagation();onClose();}
    if(event.key==="Tab"){const elements=Array.from(panel.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled])")??[]).filter(el=>el.getClientRects().length>0);if(!elements.length)return;const first=elements[0],last=elements[elements.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}}
  }}>
    <header className="shrink-0 space-y-3 border-b border-border bg-card p-3">
      <div className="flex items-center gap-2"><button type="button" onClick={onClose} aria-label={ar?"العودة للمحادثة":"Back to conversation"} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="size-5 rtl:rotate-180"/></button><div className="min-w-0"><h3 className="text-base font-semibold">{ar?"البحث عن منتج":"Find a product"}</h3><p className="text-xs text-muted-foreground">{ar?"اختر منتجاً للاستفسار أو الإضافة إلى طلب":"Choose a product to ask about or add to an order"}</p></div></div>
      <div className="flex min-w-0 items-center gap-2 rounded-xl border border-input bg-background px-3"><Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true"/><input ref={input} value={term} onChange={e=>changeTerm(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing){e.preventDefault();setSubmittedTerm(term.trim());}}} aria-label={ar?"بحث في الكتالوج":"Search catalog"} placeholder={ar?"اسم، موديل أو SKU…":"Name, model or SKU…"} maxLength={100} autoComplete="off" className="min-h-12 min-w-0 flex-1 bg-transparent text-base outline-none"/>{term && <button type="button" onClick={()=>{changeTerm("");input.current?.focus();}} aria-label={ar?"مسح البحث":"Clear search"} className="grid size-9 shrink-0 place-items-center rounded-full hover:bg-muted"><X className="size-4"/></button>}</div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" aria-pressed={inStock} onClick={()=>{setInStock(v=>!v);setExpanded("");setLimit(20);}} className={"flex min-h-10 items-center gap-1 rounded-full border px-3 text-xs font-medium "+(inStock?"border-primary bg-primary/10 text-primary":"border-border")}>{inStock&&<Check className="size-3.5"/>}{ar?"متوفر فقط":"In stock only"}</button>
        {current&&brands.length>0&&<select aria-label={ar?"العلامة التجارية":"Brand"} value={brand} onChange={e=>{setBrand(e.target.value);setExpanded("");setLimit(20);}} className="min-h-10 min-w-0 max-w-40 rounded-full border border-border bg-background px-2 text-xs"><option value="">{ar?"كل العلامات":"All brands"}</option>{brands.map(value=><option key={value} value={value}>{value}</option>)}</select>}
        {current&&categories.length>0&&<select aria-label={ar?"الفئة":"Category"} value={category} onChange={e=>{setCategory(e.target.value);setExpanded("");setLimit(20);}} className="min-h-10 min-w-0 max-w-40 rounded-full border border-border bg-background px-2 text-xs"><option value="">{ar?"كل الفئات":"All categories"}</option>{categories.map(value=><option key={value} value={value}>{value}</option>)}</select>}
        <select aria-label={ar?"ترتيب النتائج":"Sort results"} value={sort} onChange={e=>{setSort(e.target.value==="available"?"available":"relevance");setExpanded("");setLimit(20);}} className="min-h-10 rounded-full border border-border bg-background px-2 text-xs"><option value="relevance">{ar?"الأكثر صلة":"Relevance"}</option><option value="available">{ar?"المتوفر أولاً":"Available first"}</option></select>
      </div>
    </header>
    <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3" aria-busy={term.trim().length>=2&&(!current||query.isPending)}>
      {term.trim().length<2 ? <div className="grid justify-items-center gap-2 py-12 text-center"><ShoppingBag className="size-8 text-muted-foreground"/><p className="text-sm font-medium">{ar?"ابحث عن أي منتج":"Search the catalog"}</p><p className="max-w-xs text-xs text-muted-foreground">{ar?"اكتب حرفين على الأقل. يمكنك البحث بالاسم أو الموديل أو رمز المنتج.":"Enter at least two characters. Try a name, model or SKU."}</p></div> : !current||query.isPending ? <div role="status" className="space-y-3"><span className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="size-4 animate-spin motion-reduce:animate-none"/>{ar?"جارٍ البحث…":"Searching…"}</span>{[0,1,2,3].map(n=><div key={n} className="flex items-center gap-3 rounded-xl border border-border p-3"><span className="size-12 rounded-lg bg-muted motion-safe:animate-pulse"/><span className="flex-1 space-y-2"><span className="block h-3 w-3/4 rounded bg-muted motion-safe:animate-pulse"/><span className="block h-3 w-1/3 rounded bg-muted"/></span></div>)}</div> : query.isError ? <div role="alert" className="space-y-3 py-6 text-center text-sm"><p>{ar?"تعذر البحث. تحقق من الاتصال.":"Search failed. Check your connection."}</p><button type="button" onClick={()=>void query.refetch()} className="min-h-11 rounded-xl border border-border px-4 text-primary">{ar?"إعادة المحاولة":"Retry"}</button></div> : <>
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted-foreground"><span role="status">{filtered.length} {ar?"منتج":"products"}</span>{(brand||category||inStock||sort!=="relevance")&&<button type="button" onClick={resetFilters} className="min-h-9 font-medium text-primary">{ar?"إعادة ضبط الفلاتر":"Reset filters"}</button>}</div>
        {!filtered.length&&<p className="py-8 text-center text-sm text-muted-foreground">{ar?"لا توجد نتائج مطابقة. جرّب كلمات أو فلاتر مختلفة.":"No matching products. Try different words or filters."}</p>}
        <div className="space-y-2">{filtered.slice(0,limit).map(group=>{
          const first=group.variants.find(v=>v.available)??group.variants[0];
          const multiple=group.variants.length>1;
          const sameCurrency=group.variants.every(v=>v.currency===first.currency);
          const minPrice=Math.min(...group.variants.map(v=>v.price));
          return <div key={group.id} className="overflow-hidden rounded-xl border border-border bg-card">
            {multiple ? <button type="button" aria-expanded={expanded===group.id} disabled={disabled} onClick={()=>setExpanded(value=>value===group.id?"":group.id)} className="flex min-h-16 w-full items-center gap-2 p-3 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><span className="min-w-0 flex-1"><span className="flex items-center gap-2"><SupportSearchResult product={{...first,variant:null,options:{}}} ar={ar} hideChevron hidePrice/></span><span className="mt-1 block text-xs text-primary">{group.variants.length} {ar?"خيارات":"options"}{sameCurrency&&<span className="ms-2 text-muted-foreground">{ar?"ابتداءً من":"From"} <bdi>{formatPrice(String(minPrice),first.currency)}</bdi></span>}</span></span><ChevronRight className={"size-4 shrink-0 text-muted-foreground transition-transform "+(expanded===group.id?"rotate-90":"rtl:rotate-180")}/></button> : <button type="button" data-testid="support-catalog-item" disabled={disabled} onClick={()=>choose(first)} className="flex min-h-16 w-full items-center gap-2 p-3 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><SupportSearchResult product={first} ar={ar}/></button>}
            {multiple&&expanded===group.id&&<div className="space-y-1 border-t border-border bg-muted/20 p-2" aria-label={supportProductTitle(first,ar)}>{group.variants.map(candidate=><button type="button" data-testid="support-catalog-item" key={candidate.variant_id??candidate.product_id} disabled={disabled} onClick={()=>choose(candidate)} className="flex min-h-14 w-full items-center gap-2 rounded-lg bg-card p-2 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><SupportSearchResult product={candidate} ar={ar}/></button>)}</div>}
          </div>;
        })}</div>
        {filtered.length>limit&&<button type="button" onClick={()=>setLimit(value=>value+20)} className="mt-3 min-h-11 w-full rounded-xl border border-border text-sm font-medium text-primary">{ar?"عرض المزيد":"Show more"}</button>}
      </>}
    </div>
    <footer className="shrink-0 border-t border-border bg-card p-2 text-center text-xs text-muted-foreground">{ar?"الاختيار لا يضيف المنتج أو يرسل رسالة تلقائياً.":"Selecting a product does not send a message or change an order."}</footer>
  </section>;
}
