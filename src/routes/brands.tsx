import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import { BrandLogo } from "@/components/BrandLogo";
import { CatalogLoadError } from "@/components/CatalogLoadError";
import { StoreLayout } from "@/components/StoreLayout";
import { applyCmsBrands, buildStoreBrands } from "@/lib/brandDirectory";
import { cmsSeoPage, fetchCmsSnapshot } from "@/lib/cms";
import { useLanguage } from "@/lib/i18n";
import { catalogQueryOptions } from "@/lib/queries";
import { absoluteUrl, canonicalLink } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";

export const Route = createFileRoute("/brands")({
  errorComponent: CatalogLoadError,
  loader: async ({ context }) => {
    const [, cms] = await Promise.all([
      context.queryClient.ensureQueryData(catalogQueryOptions()),
      fetchCmsSnapshot(),
    ]);
    return { cms };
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
  const { data: catalog } = useSuspenseQuery(catalogQueryOptions());
  const { cms } = Route.useLoaderData();
  const { language } = useLanguage();
  const brands = applyCmsBrands(buildStoreBrands(catalog.brands, undefined), cms.brands);

  return (
    <StoreLayout>
      <div className="mx-auto w-full max-w-7xl px-4 py-7 sm:px-5 sm:py-10 lg:px-6">
        <header className="mb-6 max-w-2xl sm:mb-8">
          <h1 className="text-[2rem] font-bold leading-[1.15] tracking-[-0.025em] sm:text-4xl">
            {language === "ar" ? "العلامات التجارية" : "Brands"}
          </h1>
        </header>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {brands.map((brand) => {
            const href = brand.href || `/brand/${brand.slug}`;
            return (
              <a
                key={brand.slug}
                href={href}
                className="group flex flex-col rounded-lg border border-border bg-card p-3 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 sm:p-4"
                aria-label={brand.label}
              >
                <span className="grid h-[6.25rem] w-full place-items-center overflow-hidden rounded-md bg-white p-3 sm:h-[6.75rem] sm:p-3.5 dark:bg-white">
                  <span className="flex h-full w-full items-center justify-center overflow-hidden">
                    <BrandLogo
                      slug={brand.slug}
                      label={brand.label}
                      size={56}
                      wordmark
                      className="!h-[3.5rem] !w-full !max-w-[10rem] !rounded-none !bg-transparent [&>img]:!h-full [&>img]:!w-full [&>img]:!object-contain"
                      {...(brand.image ? { imageUrl: brand.image } : {})}
                    />
                  </span>
                </span>

                <span className="mt-3 flex w-full items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate text-[0.95rem] font-semibold leading-tight text-foreground">
                    {brand.label}
                  </span>
                  {brand.count ? (
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {brand.count}
                    </span>
                  ) : null}
                </span>
              </a>
            );
          })}
        </div>
      </div>
    </StoreLayout>
  );
}
