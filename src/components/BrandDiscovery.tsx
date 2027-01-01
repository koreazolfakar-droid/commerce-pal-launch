import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { BrandLink } from "@/components/BrandLink";
import { BrandLogo } from "@/components/BrandLogo";
import { ProductRail } from "@/components/ProductRail";
import { useHydrated } from "@/hooks/useHydrated";
import { otherBrands, relatedProductIds } from "@/lib/brandDiscovery";
import { brandCountLabel } from "@/lib/brandDirectory";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { productInStock } from "@/lib/productPricing";
import { navigationCatalogQueryOptions } from "@/lib/queries";
import { fetchSectionProducts } from "@/lib/storefrontData";
import type { CatalogFacet } from "@/lib/taxonomy";

/** Read a few more than the rail shows, so sold out ones can be left out. */
const RELATED_READ_LIMIT = 20;
const BRAND_LIMIT = 10;

const headingClass = "text-lg font-bold tracking-[-0.01em] sm:text-xl";

/** Where to go after a brand: more of its main category when it is small, and other brands. */
export function BrandDiscovery({
  brandSlug,
  category,
  showRelated,
}: {
  brandSlug: string;
  /** Main category of the brand, if its products have one. */
  category: CatalogFacet | undefined;
  showRelated: boolean;
}) {
  const { t, language } = useLanguage();
  const ar = language === "ar";
  // The server holds the index before the browser does: wait, so both first paints match.
  const hydrated = useHydrated();
  const { data } = useQuery(navigationCatalogQueryOptions());
  const navigation = hydrated ? data : undefined;
  const { data: cms } = useQuery(cmsQueryOptions());

  const relatedIds =
    showRelated && category
      ? relatedProductIds(navigation?.members ?? null, brandSlug, category.slug).slice(
          0,
          RELATED_READ_LIMIT,
        )
      : [];
  const { data: related } = useQuery({
    queryKey: ["supabase", "section-products", relatedIds],
    queryFn: () => fetchSectionProducts(relatedIds),
    enabled: relatedIds.length > 0,
    staleTime: 60_000,
  });
  const products = (related ?? []).filter(productInStock);
  const brands = navigation
    ? otherBrands(navigation, cms?.brands ?? [], brandSlug, category?.slug).slice(0, BRAND_LIMIT)
    : [];
  const label = category ? categoryLabel(category, language) : "";

  return (
    <>
      {category && products.length > 0 ? (
        <section aria-labelledby="brand-related-title" data-testid="brand-related">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="brand-related-title" className={headingClass}>
              {ar ? `المزيد من ${label}` : `More in ${label}`}
            </h2>
            <Link
              to="/category/$slug"
              params={{ slug: category.slug }}
              aria-label={`${t("viewAll")}: ${label}`}
              className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
            >
              {t("viewAll")}
            </Link>
          </div>
          <ProductRail products={products} storageKey="brand-related" />
        </section>
      ) : null}

      {brands.length > 0 ? (
        <section aria-labelledby="other-brands-title" data-testid="other-brands">
          <h2 id="other-brands-title" className={`mb-3 ${headingClass}`}>
            {ar ? "علامات تجارية أخرى" : "Other brands"}
          </h2>
          <ul className="scroll-rail -me-3 flex gap-2.5 pe-3 min-[390px]:-me-4 min-[390px]:pe-4 sm:me-0 sm:pe-0">
            {brands.map((brand) => (
              <li key={brand.slug} className="shrink-0">
                <BrandLink
                  slug={brand.slug}
                  {...(brand.href ? { href: brand.href } : {})}
                  aria-label={`${brand.label}, ${brandCountLabel(brand.count, language)}`}
                  className="press grid h-14 w-24 place-items-center overflow-hidden rounded-xl border bg-white transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <BrandLogo
                    slug={brand.slug}
                    label={brand.label}
                    size={28}
                    wordmark
                    logoScale={brand.logoScale}
                    logoOffsetX={brand.logoOffsetX}
                    logoOffsetY={brand.logoOffsetY}
                    {...(brand.image ? { imageUrl: brand.image } : {})}
                  />
                </BrandLink>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
