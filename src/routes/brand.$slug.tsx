import { CatalogPending } from "@/components/CatalogPending";
import { createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { BrandDiscovery } from "@/components/BrandDiscovery";
import { BrandLogo } from "@/components/BrandLogo";
import { CatalogView, SMALL_CATALOG_SIZE } from "@/components/CatalogView";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { CatalogLoadError } from "@/components/CatalogLoadError";
import { StoreLayout } from "@/components/StoreLayout";
import { publicSupabase } from "@/integrations/supabase/publicClient";
import { brandCountLabel } from "@/lib/brandDirectory";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { applyFilters, parseProductSearch, type ProductFilters } from "@/lib/filters";
import { quickBrandOptions, quickCategoryOptions } from "@/lib/quickChoices";
import { sectionCatalog, sectionNavigation } from "@/lib/sectionCatalog";
import { breadcrumbJsonLd, canonicalLink, itemListJsonLd, jsonLd, socialMeta } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";
import { buildCatalogIndex } from "@/lib/taxonomy";
import type { StoreProduct } from "@/lib/storeTypes";

export const Route = createFileRoute("/brand/$slug")({
  validateSearch: parseProductSearch,
  errorComponent: CatalogLoadError,
  pendingComponent: CatalogPending,
  pendingMs: 150,
  pendingMinMs: 0,
  loader: async ({ context, params }) => {
    const [catalog, managedBrandResult] = await Promise.all([
      sectionNavigation(context.queryClient).then((navigation) =>
        sectionCatalog(context.queryClient, navigation, { kind: "brand", slug: params.slug }),
      ),
      context.queryClient.fetchQuery({
        queryKey: ["supabase", "brand-metadata", params.slug],
        staleTime: 60_000,
        queryFn: async () =>
          publicSupabase
            .from("cms_brands")
            .select("name,slug,description,seo_title,seo_description")
            .eq("slug", params.slug)
            .eq("is_visible", true)
            .maybeSingle(),
      }),
    ]);
    const brand = catalog.brands.find((entry) => entry.slug === params.slug);
    if (!brand) throw notFound();
    if (managedBrandResult.error) {
      console.warn("Loading optional storefront brand metadata failed.", managedBrandResult.error);
    }
    const managedBrand = managedBrandResult.error ? null : managedBrandResult.data;

    const indexedProducts = catalog.products.filter(
      (product) => catalog.brandOf.get(product.node.handle)?.slug === params.slug,
    );

    return {
      label: managedBrand?.name?.trim() || brand.label,
      description: managedBrand?.description?.trim() || null,
      seoTitle: managedBrand?.seo_title?.trim() || null,
      seoDescription: managedBrand?.seo_description?.trim() || null,
      // Catalog facets contain React icon components. Only plain product data
      // may cross the loader serialization boundary; rebuild facets in the page.
      products: indexedProducts,
      categoryNames: quickCategoryOptions(buildCatalogIndex(indexedProducts)).map(
        (category) => category.label,
      ),
    };
  },
  head: ({ params, loaderData }) => {
    if (!loaderData) {
      return {
        meta: [
          { title: `Brand unavailable — ${STORE_NAME}` },
          { name: "robots", content: "noindex, follow" },
        ],
      };
    }
    const label = loaderData.label ?? params.slug.replace(/-/g, " ");
    const title = loaderData.seoTitle || `${label} Products in Lebanon | ${STORE_NAME}`;
    const description =
      loaderData.seoDescription ||
      loaderData.description ||
      // Name only what the brand really has in the store.
      `Shop ${[label, ...(loaderData.categoryNames.length ? [`(${loaderData.categoryNames.slice(0, 4).join(", ")})`] : [])].join(" ")} in Lebanon at ${STORE_NAME}, with live stock and direct Space Call checkout.`;
    const path = `/brand/${params.slug}`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "robots", content: "index, follow, max-image-preview:large" },
        ...socialMeta({ title, description, path }),
      ],
      links: [canonicalLink(path)],
      scripts: [
        jsonLd(
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Brands", path: "/brands" },
            { name: label, path },
          ]),
        ),
        jsonLd(itemListJsonLd(`${label} products`, loaderData.products)),
      ],
    };
  },
  component: BrandPage,
});

function BrandPage() {
  const { language } = useLanguage();
  const { slug } = Route.useParams();
  const { label: brandLabel, products: brandProducts } = Route.useLoaderData();
  const catalog = useMemo(() => buildCatalogIndex(brandProducts), [brandProducts]);
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  const { data: cms } = useQuery(cmsQueryOptions());

  const inBrand = catalog.products.filter(
    (product: StoreProduct) => catalog.brandOf.get(product.node.handle)?.slug === slug,
  );
  const products = applyFilters(inBrand, catalog, filters);
  const categories = quickCategoryOptions(catalog);
  const categoryNames = categories.map((category) => categoryLabel(category, language));
  const small = inBrand.length <= SMALL_CATALOG_SIZE;
  const logo = quickBrandOptions(inBrand, catalog, cms?.brands ?? []).find(
    (brand) => brand.slug === slug,
  );
  const count = brandCountLabel(inBrand.length, language);

  return (
    <StoreLayout>
      <CatalogView
        title={language === "ar" ? `منتجات ${brandLabel}` : `${brandLabel} products`}
        description={small ? [count, ...categoryNames].join(" · ") : count}
        titleLogo={
          <span className="grid h-14 min-w-14 shrink-0 place-items-center overflow-hidden rounded-xl border bg-white px-2">
            <BrandLogo
              slug={slug}
              label={brandLabel}
              size={30}
              wordmark
              logoScale={logo?.logoScale}
              logoOffsetX={logo?.logoOffsetX}
              logoOffsetY={logo?.logoOffsetY}
              {...(logo?.image ? { imageUrl: logo.image } : {})}
            />
          </span>
        }
        products={products}
        total={inBrand.length}
        quickRow={{ kind: "category", options: categories }}
        filters={filters}
        facets={{ categories }}
        priceMin={catalog.priceMin}
        priceMax={catalog.priceMax}
        currency={catalog.currency}
        header={
          <div className="space-y-8">
            {small && categories[0] ? (
              <BrandDiscovery brandSlug={slug} category={categories[0]} />
            ) : null}
            <div>
              <h2 className="text-base font-bold tracking-tight">
                {language === "ar"
                  ? `تسوّق منتجات ${brandLabel} في لبنان`
                  : `Shop ${brandLabel} in Lebanon`}
              </h2>
              <p className="mt-1.5 max-w-3xl text-sm leading-6 text-muted-foreground">
                {language === "ar"
                  ? `منتجات ${brandLabel} لدى Space Call: ${categoryNames.join("، ")}. مخزون مباشر وأسعار واضحة وإتمام طلب آمن.`
                  : `${brandLabel} at Space Call: ${categoryNames.join(", ")}. Live availability, clear pricing and secure checkout.`}
              </p>
            </div>
          </div>
        }
        onChange={(patch: Partial<ProductFilters>) =>
          navigate({ search: (prev: ProductFilters) => ({ ...prev, ...patch }) })
        }
        onReset={() => navigate({ search: {} })}
      />
    </StoreLayout>
  );
}
