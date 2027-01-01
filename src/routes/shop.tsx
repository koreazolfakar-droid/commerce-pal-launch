import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { CatalogView } from "@/components/CatalogView";
import { ProductGridSkeleton } from "@/components/ProductGrid";
import { CatalogLoadError } from "@/components/CatalogLoadError";
import { StoreLayout } from "@/components/StoreLayout";
import {
  activeFilterCount,
  applyFilters,
  parseProductSearch,
  type ProductFilters,
} from "@/lib/filters";
import {
  catalogPreviewQueryOptions,
  catalogQueryOptions,
  collectionsQueryOptions,
} from "@/lib/queries";
import { useDisplayCollections } from "@/hooks/useDisplayCollections";
import { quickCategoryOptions } from "@/lib/quickChoices";
import { sectionNavigation } from "@/lib/sectionCatalog";
import { breadcrumbJsonLd, canonicalLink, itemListJsonLd, jsonLd, socialMeta } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";
import { buildCatalogIndex } from "@/lib/taxonomy";
import { useLanguage } from "@/lib/i18n";

export const Route = createFileRoute("/shop")({
  validateSearch: parseProductSearch,
  errorComponent: CatalogLoadError,
  loader: async ({ context }) => {
    void context.queryClient.prefetchQuery(collectionsQueryOptions());
    const [preview, navigation] = await Promise.all([
      context.queryClient.ensureQueryData(catalogPreviewQueryOptions()),
      sectionNavigation(context.queryClient),
    ]);
    return {
      products: preview.products,
      // The whole store, not only the first products. Icons are components and
      // cannot cross the loader boundary.
      storeTotal: navigation?.members?.length ?? null,
      storeCategories: navigation
        ? quickCategoryOptions(navigation).map(({ icon: _icon, ...category }) => category)
        : null,
    };
  },
  head: ({ loaderData }) => {
    const title = `Phones & Tech in Lebanon | ${STORE_NAME}`;
    const description = `Shop smartphones, tablets, laptops, audio, wearables, chargers and accessories in Lebanon at ${STORE_NAME} with live pricing and stock.`;

    return {
      meta: [
        { title },
        { name: "description", content: description },
        {
          name: "robots",
          content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
        },
        ...socialMeta({ title, description, path: "/shop" }),
      ],
      links: [canonicalLink("/shop")],
      scripts: [
        jsonLd(
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Shop", path: "/shop" },
          ]),
        ),
        ...(loaderData ? [jsonLd(itemListJsonLd("Shop all products", loaderData.products))] : []),
      ],
    };
  },
  component: ShopPage,
  pendingComponent: ShopPending,
  pendingMs: 200,
  pendingMinMs: 0,
});

function ShopPending() {
  const { language } = useLanguage();
  return (
    <StoreLayout>
      <div
        className="mx-auto w-full max-w-[80rem] px-3 py-4 sm:px-5 lg:px-6"
        role="status"
        aria-live="polite"
      >
        <span className="sr-only">
          {language === "ar" ? "جارٍ تحميل المنتجات" : "Loading products"}
        </span>
        <div className="mb-5 space-y-3" aria-hidden="true">
          <div className="shimmer h-6 w-44 rounded-md bg-surface" />
          <div className="shimmer h-4 w-2/3 max-w-sm rounded-md bg-surface" />
          <div className="shimmer h-10 w-full rounded-xl bg-surface" />
        </div>
        <ProductGridSkeleton />
      </div>
    </StoreLayout>
  );
}

function ShopPage() {
  const { language } = useLanguage();
  // The products the server sent. Reading the query instead would suspend: the
  // browser's cache starts empty, and the page would go blank until it refetched.
  const { products: firstProducts, storeTotal, storeCategories } = Route.useLoaderData();
  const previewCatalog = useMemo(() => buildCatalogIndex(firstProducts), [firstProducts]);
  const collections = useDisplayCollections();
  const filters = Route.useSearch();
  const navigate = useNavigate({ from: Route.fullPath });
  const [fullCatalogEnabled, setFullCatalogEnabled] = useState(false);
  const hasImmediateCatalogIntent =
    Boolean(filters.q || filters.sort) || activeFilterCount(filters) > 0;

  useEffect(() => {
    if (hasImmediateCatalogIntent) {
      setFullCatalogEnabled(true);
      return;
    }

    // Keep the first paint and first product images ahead of the full-catalog
    // hydration request. The complete catalogue still arrives automatically.
    const timer = window.setTimeout(() => setFullCatalogEnabled(true), 700);
    return () => window.clearTimeout(timer);
  }, [hasImmediateCatalogIntent]);

  const {
    data: fullCatalog,
    isError: fullCatalogError,
    isFetching: fullCatalogFetching,
    refetch: refetchFullCatalog,
  } = useQuery({
    ...catalogQueryOptions(),
    enabled: fullCatalogEnabled || hasImmediateCatalogIntent,
  });
  const catalog = fullCatalog ?? previewCatalog;
  const products = applyFilters(catalog.products, catalog, filters);

  const update = (patch: Partial<ProductFilters>) =>
    navigate({ search: (prev: ProductFilters) => ({ ...prev, ...patch }) });

  return (
    <StoreLayout>
      <CatalogView
        topContent={
          !fullCatalog && fullCatalogError ? (
            <div
              data-testid="shop-catalog-load-error"
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-3 text-sm text-foreground"
            >
              <span>
                {language === "ar"
                  ? "تعذّر تحميل بقية المنتجات. المعروض حاليًا جزء من الكتالوج فقط."
                  : "Could not load the full catalog. Only a portion of products is shown."}
              </span>
              <button
                type="button"
                onClick={() => void refetchFullCatalog()}
                disabled={fullCatalogFetching}
                className="rounded-md border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50"
              >
                {language === "ar" ? "إعادة المحاولة" : "Retry loading"}
              </button>
            </div>
          ) : undefined
        }
        loadingRest={
          !fullCatalog && !fullCatalogError ? (
            // Below the list, so nothing moves when the rest arrives.
            <p
              data-testid="shop-catalog-load-state"
              role="status"
              className="mt-6 text-center text-sm text-muted-foreground"
            >
              {language === "ar"
                ? "جارٍ تحميل بقية منتجات المتجر…"
                : "Loading the rest of the store catalog…"}
            </p>
          ) : undefined
        }
        title={language === "ar" ? "تصفّح كل المنتجات" : "Shop all products"}
        products={products}
        total={fullCatalog ? fullCatalog.products.length : (storeTotal ?? firstProducts.length)}
        quickRow={{ kind: "category", options: storeCategories ?? quickCategoryOptions(catalog) }}
        filters={filters}
        facets={{
          categories: catalog.categories,
          brands: catalog.brands,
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
