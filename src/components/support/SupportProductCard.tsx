import { Link } from "@tanstack/react-router";
import { ExternalLink, Package } from "lucide-react";
import { ProductImage } from "@/components/ProductImage";
import { formatPrice } from "@/lib/productPricing";
import { supportProductTitle, type SupportProductContext } from "@/lib/supportChat";

export function SupportProductCard({ product, ar, preview = false, onNavigate }: { product: SupportProductContext; ar: boolean; preview?: boolean; onNavigate?: () => void }) {
  const title = supportProductTitle(product, ar);
  const options = Object.entries(product.options ?? {}).filter(([, value]) => typeof value === "string" && value.trim() && !/^default( title)?$/i.test(value)).map(([name, value]) => name + ": " + String(value));
  return <div data-testid="support-product-card" className="w-full min-w-0 rounded-xl border border-border bg-card p-2.5 text-card-foreground shadow-sm">
    <div className="flex items-start gap-2.5">
      {product.image ? <ProductImage url={product.image} alt={title} size={96} className="size-16 shrink-0 rounded-lg bg-muted" /> : <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-muted"><Package className="size-6 text-muted-foreground"/></span>}
      <div className="min-w-0 flex-1">
        <p dir="auto" className="break-words text-sm font-semibold leading-snug">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground break-words">{[product.brand, product.category].filter(Boolean).join(" · ")}</p>
        <p className="mt-1 text-sm font-semibold"><bdi>{formatPrice(String(product.price), product.currency)}</bdi>{product.compare_at != null && product.compare_at > product.price && <del className="ms-2 text-xs font-normal text-muted-foreground"><bdi>{formatPrice(String(product.compare_at), product.currency)}</bdi></del>}</p>
        <p dir="auto" className="text-xs text-muted-foreground break-words">{options.join(" · ") || product.variant}</p>
        <p className={"mt-1 text-xs font-medium " + (product.available ? "text-success" : "text-destructive")}>{product.available ? (ar ? "متوفر" : "Available") : (ar ? "غير متوفر" : "Unavailable")}</p>
      </div>
    </div>
    {!preview && <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2"><span className="text-[10px] text-muted-foreground">{ar ? "وقت الإرسال" : "At time of sending"}</span><Link to="/product/$handle" params={{ handle: product.handle }} onClick={onNavigate} className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-primary"><ExternalLink className="size-3.5"/>{ar ? "عرض المنتج" : "View product"}</Link></div>}
  </div>;
}
