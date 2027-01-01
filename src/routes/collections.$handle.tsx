import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";

import { CatalogView } from "@/components/CatalogView";
import { StoreLayout } from "@/components/StoreLayout";
import { applyFilters, parseProductSearch, type ProductFilters } from "@/lib/filters";
import { buildCatalogIndex } from "@/lib/taxonomy";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { quickBrandOptions } from "@/lib/quickChoices";
import { SiteHeader } from "@/components/SiteHeader";
import { collectionSeo, collectionTitle } from "@/lib/collectionText";
import { useLanguage } from "@/lib/i18n";
import { fetchCollectionByHandle } from "@/lib/storefrontData";
import { breadcrumbJsonLd, canonicalLink, itemListJsonLd, jsonLd, socialMeta } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";

// The page shows its products step by step, but it has to know all of them:
// with the default of 48, the later products of a large collection were never shown.
const COLLECTION_PAGE_PRODUCTS = 1000;

export const Route = createFileRoute("/collections/$handle")({
  validateSearch: parseProductSearch,
  loader: async ({ params }) => {
    const result = await fetchCollectionByHandle(params.handle, COLLECTION_PAGE_PRODUCTS);
    if (!result) throw notFound();
    return result;
  },
  head: ({ params, loaderData }) => {
    if (!loaderData) {
      return {
        meta: [
          { title: `Collection unavailable — ${STORE_NAME}` },
          { name: "robots", content: "noindex" },
        ],
      };
    }
    const collectionName = loaderData.collection.title;
    const { title, description } = collectionSeo(loaderData.collection);
    const image = loaderData.collection.image?.url;
    const path = `/collections/${params.handle}`;
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "robots", content: "index, follow, max-image-preview:large" },
        ...socialMeta({ title, description, path, ...(image ? { image } : {}) }),
      ],
      links: [canonicalLink(path)],
      scripts: [
        jsonLd(
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Collections", path: "/collections" },
            { name: collectionName, path },
          ]),
        ),
        jsonLd(itemListJsonLd(collectionName, loaderData.products)),
      ],
    };
  },
  component: CollectionPage,
  errorComponent: CollectionError,
  notFoundComponent: CollectionNotFound,
});

function CollectionPage() {
  const { collection, products: allProducts } = Route.useLoaderData();
  const catalog = useMemo(() => buildCatalogIndex(allProducts), [allProducts]);
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const { language } = useLanguage();
  const { data: cms } = useQuery(cmsQueryOptions());
  const products = applyFilters(allProducts, catalog, filters);
  return (
    <StoreLayout>
      <CatalogView
        title={collectionTitle(collection, language)}
        description={collection.description}
        products={products}
        total={allProducts.length}
        quickRow={{
          kind: "brand",
          options: quickBrandOptions(allProducts, catalog, cms?.brands ?? []),
        }}
        filters={filters}
        facets={{ categories: catalog.categories, brands: catalog.brands }}
        priceMin={catalog.priceMin}
        priceMax={catalog.priceMax}
        currency={catalog.currency}
        onChange={(patch: Partial<ProductFilters>) =>
          navigate({ search: (prev: ProductFilters) => ({ ...prev, ...patch }) })
        }
        onReset={() => navigate({ search: {} })}
      />
    </StoreLayout>
  );
}

function CollectionMessage({ title, detail }: { title: string; detail: string }) {
  const { t } = useLanguage();
  return (
    <div className="min-h-screen bg-background pb-20 lg:pb-0">
      <SiteHeader />
      <div className="mx-auto max-w-3xl px-4 py-24 text-center">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="mt-3 text-muted-foreground">{detail}</p>
        <Link to="/collections" className="mt-6 inline-block font-medium text-primary">
          {t("browseCollections")}
        </Link>
      </div>
    </div>
  );
}

function CollectionNotFound() {
  const { t } = useLanguage();
  return (
    <CollectionMessage title={t("collectionNotFound")} detail={t("collectionNotFoundDetail")} />
  );
}

function CollectionError() {
  const { t } = useLanguage();
  return <CollectionMessage title={t("collectionLoadError")} detail={t("catalogLoadErrorDetail")} />;
}
