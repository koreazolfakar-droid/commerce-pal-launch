import { ArrowDownUp } from "lucide-react";
import type { ReactNode } from "react";

import { BrandLogo } from "@/components/BrandLogo";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ProductViewMode } from "@/hooks/useProductViewMode";
import { brandCountLabel, type StoreBrand } from "@/lib/brandDirectory";
import { SORT_LABEL_KEYS, SORT_OPTIONS, type SortValue } from "@/lib/filters";
import { useLanguage } from "@/lib/i18n";
import { nextQuickBrand } from "@/lib/quickBrands";
import { cn } from "@/lib/utils";

/** Round 44px button shared by the filter and sort actions of the bar. */
export const quickBarActionClass =
  "press relative grid h-11 w-11 shrink-0 place-items-center rounded-full border bg-card text-foreground transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const pillClass =
  "press inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border bg-card text-[13px] font-semibold text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground";

/**
 * Phone and tablet controls of a section page in one row: filters, order, and
 * the brands of the section. From `lg` the sidebar and toolbar take over.
 */
export function CatalogQuickBar({
  brands,
  total,
  selected,
  sort = "featured",
  viewMode,
  filterTrigger,
  onBrandChange,
  onSortChange,
  onViewModeChange,
}: {
  brands: StoreBrand[];
  total: number;
  selected: string[] | undefined;
  sort?: SortValue | undefined;
  viewMode: ProductViewMode;
  filterTrigger: ReactNode;
  onBrandChange: (brand: string[] | undefined) => void;
  onSortChange: (sort: SortValue) => void;
  onViewModeChange: (mode: ProductViewMode) => void;
}) {
  const { t, language, direction } = useLanguage();
  const totalLabel = brandCountLabel(total, language);

  return (
    <div data-testid="catalog-quick-bar" className="mb-4 flex items-center gap-2 lg:hidden">
      {filterTrigger}

      <DropdownMenu dir={direction}>
        <DropdownMenuTrigger
          className={quickBarActionClass}
          aria-label={`${t("sort")}: ${t(SORT_LABEL_KEYS[sort])}`}
        >
          <ArrowDownUp aria-hidden className="h-[18px] w-[18px]" />
          {sort !== "featured" ? (
            <span
              aria-hidden
              className="absolute end-0.5 top-0.5 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary"
            />
          ) : null}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-56">
          <DropdownMenuLabel>{t("sort")}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={sort}
            onValueChange={(value) => onSortChange(value as SortValue)}
          >
            {SORT_OPTIONS.map((option) => (
              <DropdownMenuRadioItem key={option.value} value={option.value} className="min-h-11">
                {t(SORT_LABEL_KEYS[option.value])}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup
            value={viewMode}
            onValueChange={(value) => onViewModeChange(value as ProductViewMode)}
          >
            <DropdownMenuRadioItem value="grid" className="min-h-11">
              {t("viewTwoColumns")}
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dense" className="min-h-11">
              {t("viewThreeColumns")}
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <span aria-hidden className="h-6 w-px shrink-0 bg-border" />

      {brands.length > 1 ? (
        <div
          role="group"
          aria-label={t("brands")}
          className="scroll-rail -me-3 flex flex-1 items-center gap-2 pe-3 min-[390px]:-me-4 min-[390px]:pe-4 sm:me-0 sm:pe-0"
        >
          <button
            type="button"
            onClick={() => onBrandChange(undefined)}
            aria-pressed={!selected?.length}
            aria-label={`${t("all")}, ${totalLabel}`}
            className={cn(pillClass, "px-4")}
          >
            {t("all")}
            <span className="font-medium tabular-nums opacity-70">{total}</span>
          </button>
          {brands.map((brand) => (
            <button
              key={brand.slug}
              type="button"
              onClick={() => onBrandChange(nextQuickBrand(selected, brand.slug))}
              aria-pressed={selected?.includes(brand.slug) ?? false}
              aria-label={`${brand.label}, ${brandCountLabel(brand.count, language)}`}
              className={cn(pillClass, "ps-1.5 pe-3.5")}
            >
              {/* Logos are drawn for white, so their plate stays white on a dark or chosen pill. */}
              <span className="grid h-8 place-items-center overflow-hidden rounded-full bg-white px-2.5">
                <BrandLogo
                  slug={brand.slug}
                  label={brand.label}
                  size={22}
                  wordmark
                  logoScale={brand.logoScale}
                  logoOffsetX={brand.logoOffsetX}
                  logoOffsetY={brand.logoOffsetY}
                  className="!rounded-none [&>span]:!text-[11px]"
                  {...(brand.image ? { imageUrl: brand.image } : {})}
                />
              </span>
              <span className="font-medium tabular-nums opacity-70">{brand.count}</span>
            </button>
          ))}
        </div>
      ) : (
        // A single choice is no choice: say how many products there are instead.
        <p className="min-w-0 truncate text-[13px] text-muted-foreground">{totalLabel}</p>
      )}
    </div>
  );
}
