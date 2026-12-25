import { categoryLabel, useLanguage } from "@/lib/i18n";
import {
  collectionQueryOptions,
  homepageConfiguredProductsQueryOptions,
  homeVendorProductsQueryOptions,
  showcaseCollectionsQueryOptions,
} from "@/lib/queries";
import type { ShowcaseCollection } from "@/lib/merchandising";
import { orderHomeSections, sectionBannerView, type SectionBannerType } from "@/lib/sectionBanners";
import type { HomeSectionBanner } from "@/lib/sectionBannersQuery";
import { ProductRail } from "@/components/ProductRail";
import { ProductRailSkeleton } from "@/components/LoadingSkeletons";
import { SectionBanner } from "@/components/SectionBanner";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { StoreBrand } from "@/lib/brandDirectory";
import { findFacetMerchandising, isHomepageMerchandise } from "@/lib/homeMerchandising";
import { productsInCategory, productsOfBrand } from "@/lib/taxonomy";

import { fetchCollectionByHandle } from "@/lib/storefrontData";
import type { StoreCollection, StoreProduct } from "@/lib/storeTypes";
import type { CatalogIndex } from "@/lib/taxonomy";

const HOME_BRAND_PRODUCT_TARGET = 6;
/** More than a shelf holds, because the first ones often stand higher on the page already. */
const BANNER_SECTION_PRODUCTS = 10;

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
  const ref = useRef<HTMLElement | null>(null);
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
  href,
  linkLabel,
  brand,
}: {
  id: string;
  title: string;
  subtitle?: string | undefined;
  href: string;
  linkLabel?: string;
  brand?: Pick<StoreBrand, "image" | "label"> | undefined;
}) {
  const { language } = useLanguage();

  const [failedLogo, setFailedLogo] = useState<string>();
  const logo = brand?.image;
  const showLogo = logo && logo !== failedLogo;
  const viewAll = language === "ar" ? "عرض الكل" : "View all";

  return (
    <div className="home-shelf-header flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h2 id={id} className="break-words">
          {showLogo && (
            <img
              src={logo}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setFailedLogo(logo)}
              className="inline-block h-7 max-w-24 object-contain object-start align-middle sm:h-8 sm:max-w-28 dark:rounded dark:bg-white dark:p-1"
            />
          )}
          {showLogo ? (
            <span className={title === brand?.label ? "sr-only" : "ms-2"}>{title}</span>
          ) : (
            title
          )}
        </h2>
        {subtitle && (
          <p className="mt-0.5 line-clamp-2 text-sm leading-5 text-muted-foreground">{subtitle}</p>
        )}
      </div>
      {brand ? (
        <Link
          to={href as "/shop"}
          className="-my-1.5 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring"
        >
          {viewAll}
          <span className="sr-only"> {title}</span>
          <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
        </Link>
      ) : (
        <Link
          to={href as "/shop"}
          aria-label={linkLabel ?? (language === "ar" ? `تسوّق ${title}` : `Shop ${title}`)}
          className="group -my-1.5 -me-1.5 grid size-11 shrink-0 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {/* 32px to look at, 44px to tap. */}
          <span className="grid size-7 place-items-center rounded-full bg-secondary text-foreground transition-colors group-hover:bg-accent">
            <ArrowRight aria-hidden className="size-(--sc-icon-size-sm) rtl:rotate-180" />
          </span>
        </Link>
      )}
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
    <section aria-labelledby="home-bundles" className="grid gap-3">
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

type HomeFacet = {
  brand?: StoreBrand;
  kind: Exclude<SectionBannerType, "deals">;
  slug: string;
  label: string;
  title: string;
  description: string | null | undefined;
  /** The products of this section in the bounded home catalogue. */
  products: StoreProduct[];
  /** Set when staff turned a banner on, even while its image is hidden. */
  banner: HomeSectionBanner | undefined;
};

export function BrandShowcase({
  catalog,
  collections,
  brands,
  banners,
  excludedProductIds,
}: {
  catalog: CatalogIndex;
  collections: StoreCollection[];
  brands: StoreBrand[];
  banners: HomeSectionBanner[];
  excludedProductIds: ReadonlySet<string>;
}) {
  const { language } = useLanguage();
  const { data: showcases = [] } = useQuery(showcaseCollectionsQueryOptions());
  const usedShowcases = new Set(brands.map((brand) => `showcase-${brand.slug}`));
  const bannerOf = (kind: SectionBannerType, slug: string) =>
    banners.find((banner) => banner.sectionType === kind && banner.sectionSlug === slug);

  const facets: HomeFacet[] = [
    ...brands.map((brand) => {
      const merchandising = findFacetMerchandising(collections, "brand", brand.slug);
      return {
        kind: "brand" as const,
        brand,
        slug: brand.slug,
        label: brand.label,
        title: merchandising?.title || brand.label,
        description: merchandising?.description,
        products: productsOfBrand(catalog, brand.slug),
        banner: bannerOf("brand", brand.slug),
      };
    }),
    ...catalog.categories.flatMap((category) => {
      const merchandising = findFacetMerchandising(collections, "category", category.slug);
      const banner = bannerOf("category", category.slug);
      const products = productsInCategory(catalog, category.slug);
      const merchandised =
        merchandising && withoutExcludedProducts(products, excludedProductIds).length > 0;
      if (!banner && !merchandised) return [];
      return [
        {
          kind: "category" as const,
          slug: category.slug,
          label: category.label,
          title:
            merchandising?.title ||
            (language === "ar" && category.labelAr?.trim()) ||
            categoryLabel(category, language),
          description: merchandising?.description,
          products,
          banner,
        },
      ];
    }),
  ];
  const orderedFacets = orderHomeSections(facets, ({ banner }) =>
    banner && sectionBannerView(banner, banner.productState).visible ? banner.sortOrder : null,
  );

  return (
    <div className="home-shelves" data-testid="brand-showcases">
      {orderedFacets.map((facet) => (
        <FacetSection
          key={`${facet.kind}-${facet.slug}`}
          facet={facet}
          excludedProductIds={excludedProductIds}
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

function FacetSection({
  facet,
  excludedProductIds,
}: {
  facet: HomeFacet;
  excludedProductIds: ReadonlySet<string>;
}) {
  const { language } = useLanguage();
  const { kind, slug, title, banner } = facet;
  const indexedProducts = withoutExcludedProducts(facet.products, excludedProductIds);
  // A merchandised category shows what the home catalogue holds, as it always did.
  const needsBackfill =
    (kind === "brand" || Boolean(banner)) && indexedProducts.length < HOME_BRAND_PRODUCT_TARGET;
  const { ref, nearby } = useNearViewport(needsBackfill);
  const exactVendor =
    facet.products.find((product) => product.node.vendor?.trim())?.node.vendor?.trim() ||
    facet.label;
  const vendorQuery = useQuery({
    ...homeVendorProductsQueryOptions(exactVendor),
    enabled: !banner && needsBackfill && nearby,
  });
  const bannerQuery = useQuery({
    ...homepageConfiguredProductsQueryOptions({
      source: kind,
      sourceValue: slug,
      count: BANNER_SECTION_PRODUCTS,
    }),
    enabled: Boolean(banner) && needsBackfill && nearby,
  });
  const { data = [], isPending } = banner ? bannerQuery : vendorQuery;
  const extraProducts = data.filter(isHomepageMerchandise);
  const settled = !needsBackfill || (nearby && !isPending);

  const freshProducts = mergeUniqueProducts(
    indexedProducts,
    withoutExcludedProducts(extraProducts, excludedProductIds),
  );
  // Products already shown higher on the page return only to keep a banner section from vanishing.
  const products =
    freshProducts.length || !banner || !settled
      ? freshProducts
      : mergeUniqueProducts(facet.products, extraProducts);

  if (settled && products.length === 0) return null;

  const bannerView = banner && sectionBannerView(banner, banner.productState);
  const showsBanner = Boolean(bannerView?.visible);
  // Keep an observer target for lazy backfill, without displaying a heading
  // and a large empty shelf before there are actual products to show.
  if (products.length === 0) {
    return (
      <section ref={ref} aria-busy="true" className="home-shelf">
        <div className="h-11" />
        {showsBanner && <div className="h-[96px] rounded-[12px] bg-muted md:h-[160px]" />}
        <ProductRailSkeleton />
      </section>
    );
  }

  const linkedProduct = bannerView?.opensProduct ? banner?.product : null;
  const headingId = `${kind}-${slug}`;
  return (
    <section
      ref={ref}
      aria-labelledby={headingId}
      data-facet-kind={kind}
      data-facet-slug={slug}
      className="home-shelf"
    >
      <Header
        id={headingId}
        brand={facet.brand}
        title={title}
        subtitle={facet.description || undefined}
        href={`/${kind}/${slug}`}
      />
      {banner && showsBanner && (
        <SectionBanner
          images={banner}
          alt={
            linkedProduct
              ? (language === "ar" && linkedProduct.titleAr?.trim()) || linkedProduct.title
              : title
          }
          sectionType={kind}
          sectionSlug={slug}
          productHandle={linkedProduct?.handle ?? null}
        />
      )}
      <ProductRail products={products} storageKey={`space-cell-${kind}-${slug}-view`} compactGrid />
    </section>
  );
}

function StoreShowcase({ collection }: { collection: ShowcaseCollection }) {
  const { t } = useLanguage();
  const storageKey = `showcase-${collection.handle}-view`;
  const { data, isPending } = useQuery(collectionQueryOptions(collection.handle, 12));
  const productLabel = `${collection.productCount} ${t(collection.productCount === 1 ? "product" : "products")}`;

  return (
    <section className="home-shelf" aria-labelledby={`showcase-${collection.handle}`}>
      <Header
        id={`showcase-${collection.handle}`}
        title={collection.title}
        subtitle={collection.description || productLabel}
        href={`/collections/${collection.handle}`}
      />
      {data?.products.length ? (
        <ProductRail products={data.products} storageKey={storageKey} compactGrid />
      ) : isPending ? (
        <ProductRailSkeleton />
      ) : (
        <p className="text-sm text-muted-foreground">{t("noProducts")}</p>
      )}
    </section>
  );
}
