import { SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CatalogQuickBar, quickBarActionClass } from "@/components/CatalogQuickBar";
import { ProductGrid, ProductGridSkeleton } from "@/components/ProductGrid";
import { ProductViewToggle } from "@/components/ProductViewToggle";
import { SingleProductCard } from "@/components/SingleProductCard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  activeFilterCount,
  parseProductSearch,
  SORT_LABEL_KEYS,
  SORT_OPTIONS,
  type ProductFilters,
} from "@/lib/filters";
import { brandCountLabel } from "@/lib/brandDirectory";
import { collectionTitle } from "@/lib/collectionText";
import { formatPrice } from "@/lib/productPricing";
import type { QuickRow } from "@/lib/quickChoices";
import type { StoreCollection, StoreProduct } from "@/lib/storeTypes";
import type { CatalogFacet } from "@/lib/taxonomy";
import { cn } from "@/lib/utils";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { useProductViewMode } from "@/hooks/useProductViewMode";

export interface FacetGroups {
  categories?: CatalogFacet[];
  brands?: CatalogFacet[];
  collections?: StoreCollection[];
}

type Patch = Partial<ProductFilters>;

function toggleValue(list: string[] | undefined, value: string) {
  const current = list ?? [];
  const next = current.includes(value)
    ? current.filter((item) => item !== value)
    : [...current, value];
  return next.length > 0 ? next : undefined;
}

function FacetList({
  title,
  items,
  selected,
  onToggle,
}: {
  title: string;
  items: Array<{ slug: string; label: string; count?: number }>;
  selected: string[] | undefined;
  onToggle: (slug: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="border-b pb-5 last:border-0">
      <h3 className="mb-3 text-[11px] font-semibold tracking-[0.02em] text-muted-foreground">
        {title}
      </h3>
      <ul className="space-y-2">
        {items.map((item) => {
          const checked = (selected ?? []).includes(item.slug);
          return (
            <li key={item.slug}>
              <label className="flex cursor-pointer items-center gap-2.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
                <Checkbox checked={checked} onCheckedChange={() => onToggle(item.slug)} />
                <span className={cn("flex-1 truncate", checked && "font-medium text-foreground")}>
                  {item.label}
                </span>
                {item.count !== undefined && (
                  <span className="text-xs tabular-nums text-muted-foreground/70">
                    {item.count}
                  </span>
                )}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function FilterControls({
  filters,
  facets,
  priceMin,
  priceMax,
  currency,
  onChange,
}: {
  filters: ProductFilters;
  facets: FacetGroups;
  priceMin: number;
  priceMax: number;
  currency: string;
  onChange: (patch: Patch) => void;
}) {
  const [min, setMin] = useState(filters.min?.toString() ?? "");
  const [max, setMax] = useState(filters.max?.toString() ?? "");
  const { t, language } = useLanguage();

  useEffect(() => {
    setMin(filters.min?.toString() ?? "");
    setMax(filters.max?.toString() ?? "");
  }, [filters.min, filters.max]);

  const applyPrice = () => {
    const parsed = parseProductSearch({ min, max });
    onChange({
      min: parsed.min,
      max: parsed.max,
    });
  };

  return (
    <div className="space-y-5">
      <FacetList
        title={t("allCategories")}
        items={(facets.categories ?? []).map((category) => ({
          ...category,
          label: categoryLabel(category, language),
        }))}
        selected={filters.category}
        onToggle={(slug) => onChange({ category: toggleValue(filters.category, slug) })}
      />
      <FacetList
        title={t("brands")}
        items={facets.brands ?? []}
        selected={filters.brand}
        onToggle={(slug) => onChange({ brand: toggleValue(filters.brand, slug) })}
      />
      <FacetList
        title={t("collections")}
        items={(facets.collections ?? []).map((collection) => ({
          slug: collection.handle,
          label: collectionTitle(collection, language),
        }))}
        selected={filters.collection}
        onToggle={(slug) => onChange({ collection: toggleValue(filters.collection, slug) })}
      />

      <div className="border-b pb-5">
        <h3 className="mb-3 text-[11px] font-semibold tracking-[0.02em] text-muted-foreground">
          {t("availability")}
        </h3>
        <div className="flex flex-wrap gap-2">
          {[
            { value: undefined, label: t("all") },
            { value: "in-stock" as const, label: t("inStock") },
            { value: "on-sale" as const, label: t("onSale") },
          ].map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => onChange({ availability: option.value })}
              className={cn(
                "press rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors",
                filters.availability === option.value
                  ? "bg-primary text-primary-foreground"
                  : "bg-surface text-muted-foreground hover:bg-accent hover:text-primary",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-1 text-[11px] font-semibold tracking-[0.02em] text-muted-foreground">
          {t("price")}
        </h3>
        <p className="mb-3 text-xs text-muted-foreground">
          {formatPrice(priceMin, currency)} – {formatPrice(priceMax, currency)}
        </p>
        <div className="flex items-center gap-2">
          <Input
            inputMode="decimal"
            value={min}
            onChange={(event) => setMin(event.target.value)}
            placeholder={String(priceMin)}
            aria-label={t("minimumPrice")}
            className="h-9"
          />
          <span className="text-muted-foreground">–</span>
          <Input
            inputMode="decimal"
            value={max}
            onChange={(event) => setMax(event.target.value)}
            placeholder={String(priceMax)}
            aria-label={t("maximumPrice")}
            className="h-9"
          />
          <Button type="button" size="sm" variant="secondary" onClick={applyPrice}>
            {t("go")}
          </Button>
        </div>
      </div>
    </div>
  );
}

const CATALOG_RENDER_PAGE_SIZE = 24;
/** Up to this many products fit on a screen or two: nothing to filter or sort. */
export const SMALL_CATALOG_SIZE = 4;

export function CatalogView({
  title,
  description,
  products,
  total,
  filters,
  facets,
  priceMin,
  priceMax,
  currency,
  onChange,
  onReset,
  header,
  topContent,
  loadingRest,
  hideHeading = false,
  titleLogo,
  quickRow,
}: {
  title: string;
  description?: string;
  products: StoreProduct[];
  total: number;
  filters: ProductFilters;
  facets: FacetGroups;
  priceMin: number;
  priceMax: number;
  currency: string;
  onChange: (patch: Patch) => void;
  onReset: () => void;
  header?: React.ReactNode;
  topContent?: React.ReactNode;
  /** Shown below the list while `products` is only the first part of it. */
  loadingRest?: React.ReactNode;
  hideHeading?: boolean;
  titleLogo?: React.ReactNode;
  /** The brands or categories to pick from in the one row of controls below `lg`. */
  quickRow: QuickRow;
}) {
  const { t, direction, language } = useLanguage();
  const activeCount = activeFilterCount(filters);
  const quickSelected = filters[quickRow.kind];
  // A choice made in the quick bar is already marked there, so phones do not repeat it below.
  const shownInQuickBar = (kind: QuickRow["kind"], slug: string) =>
    kind === quickRow.kind &&
    quickRow.options.length > 1 &&
    quickRow.options.some((option) => option.slug === slug);
  const activeBelowQuickBar =
    activeCount -
    (quickSelected ?? []).filter((slug) => shownInQuickBar(quickRow.kind, slug)).length;
  // Controls stay when a filter is on, so a shared link can always be cleared.
  const small = total <= SMALL_CATALOG_SIZE && activeCount === 0;
  const intro = description ?? (small && total > 0 ? brandCountLabel(total, language) : undefined);
  const [viewMode, setViewMode] = useProductViewMode("grid", "space-call-catalog-view-mode");
  const [visibleCount, setVisibleCount] = useState(CATALOG_RENDER_PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const filterSignature = JSON.stringify(filters);

  useEffect(() => {
    setVisibleCount(CATALOG_RENDER_PAGE_SIZE);
  }, [filterSignature]);

  const visibleProducts = products.slice(0, visibleCount);
  const hasMoreProducts = visibleProducts.length < products.length;

  useEffect(() => {
    const target = loadMoreRef.current;
    if (!hasMoreProducts || !target || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisibleCount((count) => Math.min(products.length, count + CATALOG_RENDER_PAGE_SIZE));
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMoreProducts, products.length]);

  const filterSheet = (trigger: React.ReactNode) => (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent
        side={direction === "rtl" ? "right" : "left"}
        dir={direction}
        className="w-[88vw] max-w-sm overflow-y-auto"
      >
        <SheetHeader>
          <SheetTitle>{t("filters")}</SheetTitle>
        </SheetHeader>
        <div className="mt-6 pb-10">
          <FilterControls
            filters={filters}
            facets={facets}
            priceMin={priceMin}
            priceMax={priceMax}
            currency={currency}
            onChange={onChange}
          />
          {activeCount > 0 && (
            <Button variant="ghost" className="mt-5 w-full" onClick={onReset}>
              {t("clearAll")}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );

  return (
    <div className="catalog-page mx-auto w-full max-w-[80rem] bg-white px-3 py-4 min-[390px]:px-4 sm:px-5 sm:py-6 lg:px-6 lg:py-8 xl:px-7 dark:bg-background">
      {topContent}
      {!hideHeading ? (
        <header className="mb-4 flex items-center gap-3 sm:mb-5 sm:gap-4">
          {titleLogo}
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-[-0.02em] lg:text-[2rem]">{title}</h1>
            {intro && (
              <p
                className={cn(
                  "max-w-2xl text-sm leading-relaxed text-muted-foreground",
                  titleLogo ? "mt-0.5" : "mt-1.5",
                )}
              >
                {intro}
              </p>
            )}
          </div>
        </header>
      ) : null}

      <div
        className={
          small
            ? undefined
            : "lg:grid lg:grid-cols-[224px_minmax(0,1fr)] lg:gap-7 xl:grid-cols-[240px_minmax(0,1fr)] xl:gap-9"
        }
      >
        {small ? null : (
          <aside className="hidden lg:block">
            <div className="sticky top-[5.75rem] space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">{t("filters")}</h2>
                {activeCount > 0 && (
                  <button
                    type="button"
                    onClick={onReset}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {t("clearAll")}
                  </button>
                )}
              </div>
              <FilterControls
                filters={filters}
                facets={facets}
                priceMin={priceMin}
                priceMax={priceMax}
                currency={currency}
                onChange={onChange}
              />
            </div>
          </aside>
        )}

        <div>
          {small ? null : (
            <CatalogQuickBar
              row={quickRow}
              total={total}
              selected={quickSelected}
              sort={filters.sort}
              viewMode={viewMode}
              filterTrigger={filterSheet(
                <button
                  type="button"
                  className={quickBarActionClass}
                  aria-label={activeCount > 0 ? `${t("filters")} (${activeCount})` : t("filters")}
                >
                  <SlidersHorizontal aria-hidden className="h-[18px] w-[18px]" />
                  {activeCount > 0 ? (
                    <span
                      aria-hidden
                      className="absolute -end-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[11px] font-semibold text-primary-foreground"
                    >
                      {activeCount}
                    </span>
                  ) : null}
                </button>,
              )}
              onChoiceChange={(choice) => onChange({ [quickRow.kind]: choice })}
              onSortChange={(sort) => onChange({ sort })}
              onViewModeChange={setViewMode}
            />
          )}

          {small ? null : (
            <div className="mb-4 hidden items-center justify-between gap-2 lg:flex">
              <p className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                <span className="font-medium text-foreground">{products.length}</span>{" "}
                {t("ofLabel")} {total} {products.length === 1 ? t("product") : t("products")}
              </p>

              <select
                value={filters.sort ?? "featured"}
                onChange={(event) =>
                  onChange({ sort: event.target.value as ProductFilters["sort"] })
                }
                className="h-9 rounded-md border bg-background px-3 text-[13px] font-medium outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20"
                aria-label={t("sort")}
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(SORT_LABEL_KEYS[option.value])}
                  </option>
                ))}
              </select>

              <ProductViewToggle mode={viewMode} onChange={setViewMode} />
            </div>
          )}

          {activeCount > 0 && (
            <div
              data-testid="active-filters"
              className={cn(
                "mb-3.5 flex-wrap items-center gap-1.5 sm:mb-4 sm:gap-2",
                activeBelowQuickBar > 0 ? "flex" : "hidden lg:flex",
              )}
            >
              <span className="me-1 text-xs text-muted-foreground lg:hidden">
                <span className="font-medium text-foreground">{products.length}</span>{" "}
                {t("ofLabel")} {total}
              </span>
              {[
                ...(filters.category ?? []).map((slug) => ({
                  key: `category-${slug}`,
                  label: categoryLabel(
                    facets.categories?.find((facet) => facet.slug === slug) ?? {
                      slug,
                      label: slug,
                    },
                    language,
                  ),
                  clear: () => onChange({ category: toggleValue(filters.category, slug) }),
                  desktopOnly: shownInQuickBar("category", slug),
                })),
                ...(filters.brand ?? []).map((slug) => ({
                  key: `brand-${slug}`,
                  label: facets.brands?.find((facet) => facet.slug === slug)?.label ?? slug,
                  clear: () => onChange({ brand: toggleValue(filters.brand, slug) }),
                  desktopOnly: shownInQuickBar("brand", slug),
                })),
                ...(filters.collection ?? []).map((handle) => {
                  const collection = facets.collections?.find((item) => item.handle === handle);
                  return {
                    key: `collection-${handle}`,
                    label: collection ? collectionTitle(collection, language) : handle,
                    clear: () => onChange({ collection: toggleValue(filters.collection, handle) }),
                  };
                }),
                ...(filters.availability
                  ? [
                      {
                        key: "availability",
                        label: filters.availability === "in-stock" ? t("inStock") : t("onSale"),
                        clear: () => onChange({ availability: undefined }),
                      },
                    ]
                  : []),
                ...(filters.min !== undefined || filters.max !== undefined
                  ? [
                      {
                        key: "price",
                        label: `${filters.min ?? priceMin} – ${filters.max ?? priceMax}`,
                        clear: () => onChange({ min: undefined, max: undefined }),
                      },
                    ]
                  : []),
              ].map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.clear}
                  className={cn(
                    "items-center gap-1.5 rounded-full border bg-surface px-3 py-1 text-xs font-medium hover:border-primary hover:text-primary",
                    "desktopOnly" in chip && chip.desktopOnly
                      ? "hidden lg:inline-flex"
                      : "inline-flex",
                  )}
                >
                  {chip.label}
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          )}

          {small && products.length === 1 ? (
            <SingleProductCard product={products[0]!} />
          ) : loadingRest && products.length === 0 ? (
            // The matches may still be on their way: too early to say there are none.
            <ProductGridSkeleton viewMode={viewMode} />
          ) : (
            <ProductGrid
              eagerCount={4}
              products={visibleProducts}
              showViewToggle={false}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              action={
                activeCount > 0 ? (
                  <Button variant="outline" onClick={onReset}>
                    {t("clearAll")}
                  </Button>
                ) : undefined
              }
            />
          )}

          {loadingRest}

          {hasMoreProducts ? (
            <div ref={loadMoreRef} className="mt-6 flex justify-center sm:mt-8">
              <Button
                type="button"
                variant="outline"
                className="min-h-11 min-w-44 rounded-md px-5"
                onClick={() =>
                  setVisibleCount((current) =>
                    Math.min(products.length, current + CATALOG_RENDER_PAGE_SIZE),
                  )
                }
              >
                {t("loadMoreProducts")}
              </Button>
            </div>
          ) : null}

          {header ? <div className="mt-8 border-t pt-6 sm:mt-10 sm:pt-7">{header}</div> : null}
        </div>
      </div>
    </div>
  );
}
