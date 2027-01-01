import { CatalogPending } from "@/components/CatalogPending";
import { createFileRoute, notFound, redirect, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import { CatalogView } from "@/components/CatalogView";
import { CatalogLoadError } from "@/components/CatalogLoadError";
import { StoreLayout } from "@/components/StoreLayout";
import { publicSupabase } from "@/integrations/supabase/publicClient";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { applyFilters, parseProductSearch, type ProductFilters } from "@/lib/filters";
import { useDisplayCollections } from "@/hooks/useDisplayCollections";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { quickBrandOptions } from "@/lib/quickChoices";
import { sectionCatalog, sectionNavigation } from "@/lib/sectionCatalog";
import { collectionsQueryOptions } from "@/lib/queries";
import { buildCatalogIndex, categoryDefinition, productsInCategory } from "@/lib/taxonomy";
import { productsInManagedCategory } from "@/lib/categoryAssignments";
import { breadcrumbJsonLd, canonicalLink, itemListJsonLd, jsonLd, socialMeta } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";

type ManagedStoreCategory = {
  id: string;
  name: string;
  name_ar: string | null;
  slug: string;
  description: string | null;
  image_url: string | null;
  seo_title: string | null;
  seo_description: string | null;
};

async function fetchManagedCategory(slug: string): Promise<ManagedStoreCategory | null> {
  const { data, error } = await publicSupabase
    .from("store_categories")
    .select("id,name,name_ar,slug,description,image_url,seo_title,seo_description")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    console.warn("Loading optional storefront category metadata failed.", error);
    return null;
  }
  return (data as ManagedStoreCategory | null) ?? null;
}

const LEGACY_CATEGORY_REDIRECTS: Record<string, string> = {
  "mobile-phones": "smartphone",
  "foldable-smartphone": "smartphone",
  "smartphone-bundle": "smartphone",
  "gaming-tablet": "tablet",
  "wall-charger": "charger",
  "charging-cable": "cable",
  "هاتف-مستعمل": "used-phone",
};

export const Route = createFileRoute("/category/$slug")({
  validateSearch: parseProductSearch,
  beforeLoad: ({ params }) => {
    const canonicalSlug = LEGACY_CATEGORY_REDIRECTS[params.slug];
    if (canonicalSlug) {
      throw redirect({
        to: "/category/$slug",
        params: { slug: canonicalSlug },
        replace: true,
      });
    }
  },
  errorComponent: CatalogLoadError,
  pendingComponent: CatalogPending,
  pendingMs: 150,
  pendingMinMs: 0,
  loader: async ({ context, params }) => {
    void context.queryClient.prefetchQuery(collectionsQueryOptions());
    const [navigation, managedCategory] = await Promise.all([
      sectionNavigation(context.queryClient),
      context.queryClient.fetchQuery({
        queryKey: ["supabase", "category-metadata", params.slug],
        staleTime: 60_000,
        queryFn: () => fetchManagedCategory(params.slug),
      }),
    ]);
    const catalog = await sectionCatalog(context.queryClient, navigation, {
      kind: "category", slug: params.slug, managed: managedCategory,
    });

    if (managedCategory) {
      const products = productsInManagedCategory(catalog.products, managedCategory);

      return {
        label: managedCategory.name,
        labelAr: managedCategory.name_ar,
        managedCategoryId: managedCategory.id,
        managedCategoryName: managedCategory.name,
        description: managedCategory.description,
        imageUrl: managedCategory.image_url,
        seoTitle: managedCategory.seo_title,
        seoDescription: managedCategory.seo_description,
        products,
      };
    }

    const definition =
      catalog.categories.find((item) => item.slug === params.slug) ??
      categoryDefinition(params.slug);
    if (!definition) throw notFound();

    return {
      label: definition.label,
      labelAr: null,
      managedCategoryId: null,
      managedCategoryName: null,
      description: null,
      imageUrl: null,
      seoTitle: null,
      seoDescription: null,
      products: productsInCategory(catalog, params.slug),
    };
  },
  head: ({ params, loaderData }) => {
    if (!loaderData) {
      return {
        meta: [
          { title: `Category unavailable — ${STORE_NAME}` },
          { name: "robots", content: "noindex, follow" },
        ],
      };
    }
    const label = loaderData.label ?? categoryDefinition(params.slug)?.label ?? "Category";
    const title = loaderData.seoTitle?.trim() || `${label} in Lebanon | ${STORE_NAME}`;
    const description =
      loaderData.seoDescription?.trim() ||
      `Shop ${label.toLowerCase()} in Lebanon at ${STORE_NAME} with live stock, clear pricing and direct Space Call checkout.`;
    const path = `/category/${params.slug}`;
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
            { name: "Categories", path: "/categories" },
            { name: label, path },
          ]),
        ),
        jsonLd(itemListJsonLd(label, loaderData.products)),
      ],
    };
  },
  component: CategoryPage,
});

function CategoryPage() {
  const { t, language } = useLanguage();
  const { slug } = Route.useParams();
  const loaderData = Route.useLoaderData();
  const catalog = useMemo(() => buildCatalogIndex(loaderData.products), [loaderData.products]);
  const collections = useDisplayCollections();
  const { data: cms } = useQuery(cmsQueryOptions());
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });

  const definition =
    catalog.categories.find((item) => item.slug === slug) ?? categoryDefinition(slug);
  const label = loaderData.managedCategoryName
    ? language === "ar" && loaderData.labelAr?.trim()
      ? loaderData.labelAr.trim()
      : loaderData.label
    : definition
      ? categoryLabel(definition, language)
      : loaderData.label;
  const inCategory = loaderData.managedCategoryId
    ? productsInManagedCategory(catalog.products, {
        id: loaderData.managedCategoryId,
        name: loaderData.managedCategoryName ?? "",
      })
    : productsInCategory(catalog, slug);
  const products = applyFilters(inCategory, catalog, filters);

  const update = (patch: Partial<ProductFilters>) =>
    navigate({ search: (prev: ProductFilters) => ({ ...prev, ...patch }) });

  const brands = catalog.brands.filter((brand) =>
    inCategory.some((product) => catalog.brandOf.get(product.node.handle)?.slug === brand.slug),
  );

  return (
    <StoreLayout>
      <CatalogView
        title={label}
        description={loaderData.description?.trim() || undefined}
        products={products}
        total={inCategory.length}
        quickRow={{
          kind: "brand",
          options: quickBrandOptions(inCategory, catalog, cms?.brands ?? []),
        }}
        filters={filters}
        facets={{
          brands,
          collections,
        }}
        priceMin={catalog.priceMin}
        priceMax={catalog.priceMax}
        currency={catalog.currency}
        onChange={update}
        onReset={() => navigate({ search: {} })}
      />
    </StoreLayout>
  );
}
