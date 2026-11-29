import { useLanguage } from "@/dashboard/i18n";
import { EyeOff, Sparkles } from "lucide-react";
import BrandMark from "@/dashboard/components/brands/BrandMark";
import type { CatalogBrand } from "@/dashboard/data/brands";
import type { DashboardProduct } from "@/dashboard/data/catalog";

export default function BrandPreview({
  brand,
  products,
}: {
  brand: CatalogBrand;
  products: DashboardProduct[];
}) {
  const { t } = useLanguage();
  const visible = brand.active && brand.featured;

  return (
    <section
      id="brand-homepage-preview"
      className="rounded-2xl border border-border bg-card p-4 shadow-[0_8px_24px_rgba(33,47,82,.04)] sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-sm font-semibold text-foreground">
            {t("Brand Preview on Homepage")}
          </div>
          <div className="mt-1 text-xs text-muted-foreground">
            {t("Visual preview only — no duplicate homepage data is created.")}
          </div>
        </div>
        <span
          className={
            "rounded-full px-2.5 py-1 text-xs font-bold " +
            (visible ? "bg-violet-500/10 text-violet-700 dark:text-violet-300" : "bg-muted text-muted-foreground")
          }
        >
          {visible ? t("Featured") : t("Not visible")}
        </span>
      </div>

      {visible ? (
        <div className="overflow-hidden rounded-2xl border border-border bg-muted/30">
          {brand.coverImage && (
            <div className="h-20 overflow-hidden border-b border-border">
              <img src={brand.coverImage} loading="lazy" decoding="async" alt="" className="size-full object-cover" />
            </div>
          )}
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
            <BrandMark brand={brand} className="size-14" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h3 className="truncate text-[15px] font-black tracking-[-.03em] text-foreground">
                  {brand.name}
                </h3>
                <Sparkles className="size-3.5 text-violet-500" />
              </div>
              <p className="mt-1 line-clamp-2 text-xs leading-4 text-muted-foreground">
                {brand.description || t("Explore products from this Space Call brand.")}
              </p>
            </div>
            <div className="flex shrink-0 -space-x-2 rtl:space-x-reverse">
              {products.slice(0, 4).map((product) => (
                <img
                  key={product.id}
                  src={product.image || undefined}
                  loading="lazy"
                  decoding="async"
                  alt={product.name}
                  title={product.name}
                  className="size-10 rounded-xl border-2 border-card bg-card object-cover shadow-sm"
                />
              ))}
              {!products.length && (
                <div className="rounded-xl border border-dashed border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                  {t("No products yet")}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-2xl border border-dashed border-border bg-muted/30 p-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-card text-muted-foreground">
            <EyeOff className="size-4" />
          </span>
          <div>
            <div className="text-sm font-semibold text-foreground">
              {t("This brand is currently hidden from homepage sections.")}
            </div>
            <div className="mt-1 text-xs leading-4 text-muted-foreground">
              {brand.active
                ? t("Enable Featured to include it in homepage brand sections.")
                : t("Hidden storefront status takes precedence even if Featured is enabled.")}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
