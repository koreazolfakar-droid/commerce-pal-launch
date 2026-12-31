import { BrandLink } from "@/components/BrandLink";
import { createFileRoute } from "@tanstack/react-router";

import { BrandLogo } from "@/components/BrandLogo";
import { CatalogLoadError } from "@/components/CatalogLoadError";
import { StoreLayout } from "@/components/StoreLayout";
import {
  applyCmsBrands,
  brandCountLabel,
  brandsForDirectory,
  buildStoreBrands,
} from "@/lib/brandDirectory";
import { cmsSeoPage } from "@/lib/cms";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { sectionNavigation } from "@/lib/sectionCatalog";
import { useLanguage } from "@/lib/i18n";
import { catalogQueryOptions } from "@/lib/queries";
import { absoluteUrl, canonicalLink } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";

export const Route = createFileRoute("/brands")({
  errorComponent: CatalogLoadError,
  loader: async ({ context }) => {
    const [navigation, cms] = await Promise.all([
      sectionNavigation(context.queryClient),
      context.queryClient.fetchQuery(cmsQueryOptions()),
    ]);
    const catalog = navigation ?? await context.queryClient.fetchQuery(catalogQueryOptions());
    return { cms, brands: catalog.brands };
  },
  head: ({ loaderData }) => {
    const seo = loaderData ? cmsSeoPage(loaderData.cms, "brands") : undefined;
    const title = seo?.title?.trim() || `Brands — ${STORE_NAME}`;
    const description = seo?.description?.trim() || `Browse all brands available at ${STORE_NAME}.`;
    const canonical = seo?.canonical_url?.trim();
    const image = seo?.og_image_url?.trim();

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "robots", content: seo?.robots?.trim() || "index,follow" },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: canonical || absoluteUrl("/brands") },
        ...(image ? [{ property: "og:image", content: image }] : []),
      ],
      links: [canonical ? { rel: "canonical", href: canonical } : canonicalLink("/brands")],
    };
  },
  component: BrandsPage,
});

function BrandsPage() {
  const catalog = Route.useLoaderData();
  const { cms } = catalog;
  const { language } = useLanguage();
  const brands = brandsForDirectory(
    applyCmsBrands(buildStoreBrands(catalog.brands, undefined), cms.brands),
  );

  return (
    <StoreLayout>
      <div className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-5 sm:py-9 lg:px-6">
        <header className="mb-4 max-w-2xl sm:mb-7">
          <h1 className="text-[1.625rem] font-bold leading-[1.2] tracking-[-0.025em] sm:text-4xl">
            {language === "ar" ? "العلامات التجارية" : "Brands"}
          </h1>
        </header>

        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-4 md:grid-cols-5 lg:grid-cols-6">
          {brands.map((brand) => {
            const countLabel = brand.count ? brandCountLabel(brand.count, language) : undefined;
            return (
              <BrandLink
                key={brand.slug}
                slug={brand.slug}
                href={brand.href}
                className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card text-center transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                aria-label={countLabel ? `${brand.label}, ${countLabel}` : brand.label}
              >
                {/* Logos are drawn for white, so this plate stays white in dark mode. */}
                <span className="grid flex-1 place-items-center bg-white px-2.5 py-3 sm:px-4 sm:py-5">
                  {/* The name shows here only when the brand has no usable logo. */}
                  <BrandLogo
                    slug={brand.slug}
                    label={brand.label}
                    size={56}
                    wordmark
                    logoScale={brand.logoScale}
                    logoOffsetX={brand.logoOffsetX}
                    logoOffsetY={brand.logoOffsetY}
                    className="!w-full max-w-[9.5rem] !rounded-none [&>span]:!text-[clamp(0.875rem,4.3vw,1.0625rem)] [&>span]:!font-bold [&>span]:tracking-[-0.02em]"
                    {...(brand.image ? { imageUrl: brand.image } : {})}
                  />
                </span>

                {countLabel ? (
                  <span className="px-1 pb-2.5 pt-1 text-xs leading-tight tabular-nums text-muted-foreground dark:pt-2">
                    {countLabel}
                  </span>
                ) : null}
              </BrandLink>
            );
          })}
        </div>
      </div>
    </StoreLayout>
  );
}
