import { useLanguage } from "@/dashboard/i18n";
import { EyeOff } from "lucide-react";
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
      className="sc-brand-panel scroll-mt-24 p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {t("Brand Preview on Homepage")}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("Visual preview only — no duplicate homepage data is created.")}
          </p>
        </div>
        <span
          className={
            "sc-catalog-status " + (visible ? "is-on" : "is-off")
          }
        >
          {visible ? t("Featured") : t("Not visible")}
        </span>
      </div>

      {visible ? (
        <div className="overflow-hidden rounded-lg border border-border bg-muted/30">
          {brand.coverImage && (
            <div className="h-20 overflow-hidden border-b border-border">
              <img src={brand.coverImage} loading="lazy" decoding="async" alt="" className="size-full object-cover" />
            </div>
          )}
          <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
            <BrandMark brand={brand} className="size-14" />
            <div className="min-w-0 flex-1">
              <h4 className="truncate text-[15px] font-semibold text-foreground">
                <bdi>{brand.name}</bdi>
              </h4>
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
                  className="size-10 rounded-lg border-2 border-card bg-card object-cover"
                />
              ))}
              {!products.length && (
                <div className="rounded-lg border border-dashed border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                  {t("No products yet")}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-start gap-3 rounded-lg border border-dashed border-border bg-muted/30 p-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-card text-muted-foreground" aria-hidden="true">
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
