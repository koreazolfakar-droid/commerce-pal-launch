import { categoryLabel, useLanguage } from "@/lib/i18n";
import {
  collectionQueryOptions,
  homeVendorProductsQueryOptions,
  showcaseCollectionsQueryOptions,
} from "@/lib/queries";
import type { ShowcaseCollection } from "@/lib/merchandising";
import { ProductRail } from "@/components/ProductRail";
import { ProductRailSkeleton } from "@/components/LoadingSkeletons";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { StoreBrand } from "@/lib/brandDirectory";
import { findFacetMerchandising } from "@/lib/homeMerchandising";
import { productsInCategory, productsOfBrand } from "@/lib/taxonomy";

import { fetchCollectionByHandle } from "@/lib/storefrontData";
import type { StoreCollection, StoreProduct } from "@/lib/storeTypes";
import type { CatalogIndex } from "@/lib/taxonomy";

const HOME_BRAND_PRODUCT_TARGET = 6;

function mergeUniqueProducts(...groups: StoreProduct[][]) {
  const seen = new Set<string>();
  const merged: StoreProduct[] = [];
  for (const product of groups.flat()) {
    if (seen.has(product.node.id)) continue;
    seen.add(product.node.id);
    merged.push(product);
  }
  return merged;
}

function withoutExcludedProducts(
  products: StoreProduct[],
  excludedProductIds: ReadonlySet<string>,
) {
  if (excludedProductIds.size === 0) return products;
  return products.filter((product) => !excludedProductIds.has(product.node.id));
}

function useNearViewport(enabled: boolean) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [nearby, setNearby] = useState(!enabled);

  useEffect(() => {
    if (!enabled || nearby) return;
    const node = ref.current;
    if (!node) return;

    if (!("IntersectionObserver" in window)) {
      setNearby(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setNearby(true);
        observer.disconnect();
      },
      {
        rootMargin: "1000px 0px",
        threshold: 0.01,
      },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, nearby]);

  return { ref, nearby };
}

function Header({
  id,
  title,
  subtitle,
  href = "/shop",
  linkLabel,
  actions,
  compact = false,
}: {
  id?: string;
  title: string;
  subtitle?: string | undefined;
  href?: string;
  linkLabel?: string;
  actions?: ReactNode;
  compact?: boolean;
}) {
  const { language } = useLanguage();

  const titleRow = (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
      <h2 id={id} className="break-words text-xl font-black tracking-tight">
        {title}
      </h2>
      <Link
        to={href as "/shop"}
        className="inline-flex shrink-0 items-center gap-1 rounded-full px-1 py-1 text-xs font-bold text-primary transition-colors hover:text-primary/80 hover:underline"
      >
        {linkLabel ?? (language === "ar" ? `تسوّق ${title}` : `Shop ${title}`)} <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
      </Link>
    </div>
  );

  if (compact) {
    return (
      <div className="home-section-header !mb-0 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
        <div className="min-w-0">{titleRow}</div>
        {actions && <div className="shrink-0">{actions}</div>}
        {subtitle && (
          <p className="col-span-2 line-clamp-2 text-sm leading-5 text-muted-foreground">
            {subtitle}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="home-section-header">
      <div className="min-w-0 flex-1">
        {titleRow}
        {subtitle && (
          <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {actions && <div className="shrink-0 pt-0.5">{actions}</div>}
    </div>
  );
}

export function BundleSection({ collections }: { collections: StoreCollection[] }) {
  const { t, language } = useLanguage();
  const candidates = collections
    .filter((c) =>
      /(?:^|[\s-])(bundle|pack|kit|combo|set)s?(?:$|[\s-])/i.test(`${c.handle} ${c.title}`),
    )
    .slice(0, 4);
  const results = useQueries({
    queries: candidates.map((c) => ({
      queryKey: ["home-bundle", c.handle],
      queryFn: () => fetchCollectionByHandle(c.handle, 8),
      staleTime: 5 * 60 * 1000,
    })),
  });
  const sections = candidates
    .map((c, i) => ({ collection: c, products: results[i]?.data?.products ?? [] }))
    .filter((x) => x.products.length);
  if (!sections.length) return null;
  return (
    <section aria-labelledby="home-bundles">
      <Header
        id="home-bundles"
        title={t("bundlesTitle")}
        href="/collections"
        linkLabel={language === "ar" ? "كل المجموعات" : "All collections"}
      />
      <div className="grid gap-3 md:grid-cols-2">
        {sections.map(({ collection, products }) => (
          <div
            key={collection.id}
            className="overflow-hidden rounded-2xl border bg-card shadow-card"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 bg-surface px-4 py-3">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-extrabold">{collection.title}</h3>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {collection.description || `${products.length} ${t("products")}`}
                </p>
              </div>
              <Link
                to="/collections/$handle"
                params={{ handle: collection.handle }}
                className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-[10px] font-bold text-primary-foreground"
              >
                {t("shopBundle")}
              </Link>
            </div>
            <div className="p-4">
              <ProductRail
                products={products.slice(0, 5)}
                storageKey={`space-cell-bundle-${collection.handle}-view`}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function BrandShowcase({
  catalog,
  collections,
  brands,
  excludedProductIds,
}: {
  catalog: CatalogIndex;
  collections: StoreCollection[];
  brands: StoreBrand[];
  excludedProductIds: ReadonlySet<string>;
}) {
  const { t, language } = useLanguage();
  const { data: showcases = [] } = useQuery(showcaseCollectionsQueryOptions());
  const usedShowcases = new Set(brands.map((brand) => `showcase-${brand.slug}`));
  const categoryFeatures = catalog.categories.flatMap((category) => {
    const merchandising = findFacetMerchandising(collections, "category", category.slug);
    if (!merchandising) return [];
    const products = withoutExcludedProducts(
      productsInCategory(catalog, category.slug),
      excludedProductIds,
    );
    return products.length ? [{ category, merchandising, products }] : [];
  });
  return (
    <div className="space-y-5 sm:space-y-6" data-testid="brand-showcases">
      {brands.map((brand) => {
        const products = withoutExcludedProducts(
          productsOfBrand(catalog, brand.slug),
          excludedProductIds,
        );
        const merchandising = findFacetMerchandising(collections, "brand", brand.slug);
        return (
          <BrandFacetSection
            key={brand.slug}
            id={`brand-${brand.slug}`}
            slug={brand.slug}
            vendorLabel={brand.label}
            title={merchandising?.title || brand.label}
            description={merchandising?.description || t("brandSelection")}
            href={`/brand/${brand.slug}`}
            products={products}
            excludedProductIds={excludedProductIds}
          />
        );
      })}
      {categoryFeatures.map(({ category, merchandising, products }) => (
        <FacetSection
          key={category.slug}
          id={`category-${category.slug}`}
          kind="category"
          slug={category.slug}
          title={merchandising.title || categoryLabel(category, language)}
          description={merchandising.description}
          href={`/category/${category.slug}`}
          products={products}
        />
      ))}
      {showcases
        .filter((collection) => !usedShowcases.has(collection.handle))
        .map((collection) => (
          <StoreShowcase key={collection.handle} collection={collection} />
        ))}
    </div>
  );
}

function BrandFacetSection({
  id,
  slug,
  vendorLabel,
  title,
  description,
  href,
  products: indexedProducts,
  excludedProductIds,
}: {
  id: string;
  slug: string;
  vendorLabel: string;
  title: string;
  description?: string | null;
  href: string;
  products: StoreProduct[];
  excludedProductIds: ReadonlySet<string>;
}) {
  const eligibleIndexedProducts = withoutExcludedProducts(indexedProducts, excludedProductIds);
  const needsBackfill = eligibleIndexedProducts.length < HOME_BRAND_PRODUCT_TARGET;
  const { ref, nearby } = useNearViewport(needsBackfill);
  const exactVendor =
    eligibleIndexedProducts.find((product) => product.node.vendor?.trim())?.node.vendor?.trim() ||
    indexedProducts.find((product) => product.node.vendor?.trim())?.node.vendor?.trim() ||
    vendorLabel;
  const vendorQuery = homeVendorProductsQueryOptions(exactVendor);
  const {
    data: vendorProducts = [],
    isPending,
    isError,
  } = useQuery({
    ...vendorQuery,
    enabled: Boolean(exactVendor) && needsBackfill && nearby,
  });
  const eligibleVendorProducts = withoutExcludedProducts(vendorProducts, excludedProductIds);
  const products = needsBackfill
    ? mergeUniqueProducts(eligibleIndexedProducts, eligibleVendorProducts).slice(
        0,
        HOME_BRAND_PRODUCT_TARGET,
      )
    : eligibleIndexedProducts;
  const loading = needsBackfill && products.length === 0 && (!nearby || isPending);
  const resolvedEmpty =
    needsBackfill &&
    nearby &&
    products.length === 0 &&
    !isPending &&
    (eligibleVendorProducts.length === 0 || isError);

  if (resolvedEmpty) return null;

  // Keep an observer target for lazy backfill, without displaying a heading
  // and a large empty shelf before there are actual products to show.
  if (loading) {
    return (
      <div ref={ref} data-home-brand-shell={slug} aria-busy="true">
        <ProductRailSkeleton />
      </div>
    );
  }

  return (
    <div ref={ref} data-home-brand-shell={slug}>
      <FacetSection
        id={id}
        kind="brand"
        slug={slug}
        title={title}
        description={description}
        href={href}
        products={products}
        loading={loading}
      />
    </div>
  );
}

function FacetSection({
  id,
  title,
  description,
  href,
  products,
  kind,
  slug,
  loading = false,
}: {
  id: string;
  title: string;
  description?: string | null | undefined;
  href: string;
  products: StoreProduct[];
  kind: "brand" | "category";
  slug: string;
  loading?: boolean;
}) {
  const storageKey = `space-cell-${kind}-${slug}-view`;

  return (
    <section
      aria-labelledby={id}
      data-facet-kind={kind}
      data-facet-slug={slug}
      className="overflow-hidden rounded-[1.35rem] border border-border/75 bg-card shadow-card max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none"
    >
      <div className="px-1 pt-2 sm:px-5 sm:pt-5">
        <Header id={id} title={title} subtitle={description || undefined} href={href} compact />
      </div>
      <div className="px-1 pb-2 pt-3 sm:px-5 sm:pb-5 sm:pt-4">
        {loading && products.length === 0 ? (
          <ProductRailSkeleton />
        ) : (
          <ProductRail products={products.slice(0, 6)} storageKey={storageKey} compactGrid />
        )}
      </div>
    </section>
  );
}

function StoreShowcase({ collection }: { collection: ShowcaseCollection }) {
  const { t } = useLanguage();
  const storageKey = `showcase-${collection.handle}-view`;
  const { data, isPending } = useQuery(collectionQueryOptions(collection.handle, 12));
  const productLabel = `${collection.productCount} ${t(collection.productCount === 1 ? "product" : "products")}`;

  return (
    <section
      className="overflow-hidden rounded-[1.35rem] border border-border/75 bg-card shadow-card"
      aria-labelledby={`showcase-${collection.handle}`}
    >
      <div className="px-1 pt-2 sm:px-5 sm:pt-5">
        <Header
          id={`showcase-${collection.handle}`}
          title={collection.title}
          subtitle={collection.description || productLabel}
          href={`/collections/${collection.handle}`}
          compact
        />
      </div>
      <div className="px-1 pb-2 pt-3 sm:px-5 sm:pb-5 sm:pt-4">
        {data?.products.length ? (
          <ProductRail products={data.products} storageKey={storageKey} compactGrid />
        ) : isPending ? (
          <ProductRailSkeleton />
        ) : (
          <p className="text-sm text-muted-foreground">{t("noProducts")}</p>
        )}
      </div>
    </section>
  );
}
