import { Link } from "@tanstack/react-router";
import { ChevronRight, ExternalLink, Package } from "lucide-react";
import { ProductImage } from "@/components/ProductImage";
import { formatPrice } from "@/lib/productPricing";
import { supportProductTitle, type SupportProductContext } from "@/lib/supportChat";

export function SupportSearchResult({ product, ar }: { product: SupportProductContext; ar: boolean }) {
  const title = supportProductTitle(product, ar);
  const variant = product.variant && !/^default( title)?$/i.test(product.variant.trim()) ? product.variant : "";
  return <>
    <span className="block size-12 shrink-0 overflow-hidden rounded-xl border border-border/50 bg-muted">
      {product.image ? <ProductImage url={product.image} alt="" size={96} sizes="48px" className="size-full" /> : <span className="grid size-full place-items-center"><Package aria-hidden="true" className="size-5 text-muted-foreground"/></span>}
    </span>
    <span className="min-w-0 flex-1">
      <span dir="auto" className="block text-sm font-semibold leading-snug">{title}</span>
      {variant && <span dir="auto" className="mt-0.5 block text-xs text-muted-foreground">{variant}</span>}
      <span className="mt-1 flex flex-wrap items-center gap-2 text-xs"><bdi className="font-semibold text-primary">{formatPrice(String(product.price), product.currency)}</bdi><span className={product.available ? "text-success" : "text-destructive"}>{product.available ? (ar ? "متوفر" : "Available") : (ar ? "غير متوفر" : "Unavailable")}</span></span>
    </span>
    <ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden="true"/>
  </>;
}

export function SupportProductCard({ product, ar, preview = false, onNavigate }: { product: SupportProductContext; ar: boolean; preview?: boolean; onNavigate?: () => void }) {
  const title = supportProductTitle(product, ar);
  const options = Object.entries(product.options ?? {}).filter(([, value]) => typeof value === "string" && value.trim() && !/^default( title)?$/i.test(value)).map(([name, value]) => name + ": " + String(value));
  const variant = product.variant && !/^default( title)?$/i.test(product.variant.trim()) ? product.variant : "";
  const variantLabel = options.join(" · ") || variant;
  return <div data-testid="support-product-card" className="w-full min-w-0 rounded-xl border border-border/70 bg-card p-2.5 text-card-foreground">
    <div className="flex items-start gap-2.5">
      <div className="size-[68px] shrink-0 overflow-hidden rounded-lg border border-border/50 bg-muted">{product.image ? <ProductImage url={product.image} alt={title} size={128} sizes="68px" className="size-full"/> : <span className="grid size-full place-items-center"><Package className="size-6 text-muted-foreground"/></span>}</div>
      <div className="min-w-0 flex-1">
        <p dir="auto" title={title} className="line-clamp-2 break-words text-sm font-semibold leading-snug">{title}</p>
        <p className="mt-0.5 truncate text-[11px] text-muted-foreground">{[product.brand, product.category].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 text-sm font-semibold"><bdi>{formatPrice(String(product.price), product.currency)}</bdi>{product.compare_at != null && product.compare_at > product.price && <del className="ms-2 text-xs font-normal text-muted-foreground"><bdi>{formatPrice(String(product.compare_at), product.currency)}</bdi></del>}</p>
        {variantLabel && <p dir="auto" className="line-clamp-2 text-xs text-muted-foreground break-words">{variantLabel}</p>}
        <p className={"mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium " + (product.available ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>{product.available ? (ar ? "متوفر" : "Available") : (ar ? "غير متوفر" : "Unavailable")}</p>
      </div>
    </div>
    {!preview && <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2"><span className="text-[10px] text-muted-foreground">{ar ? "وقت الإرسال" : "At time of sending"}</span><Link to="/product/$handle" params={{ handle: product.handle }} onClick={onNavigate} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary/10 px-2 text-xs font-semibold text-primary hover:bg-primary/15"><ExternalLink className="size-3.5"/>{ar ? "عرض المنتج" : "View product"}</Link></div>}
  </div>;
}
