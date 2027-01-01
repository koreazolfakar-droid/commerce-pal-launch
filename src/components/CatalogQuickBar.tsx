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
import { useScrollStrip } from "@/hooks/useScrollStrip";
import { brandCountLabel } from "@/lib/brandDirectory";
import { SORT_LABEL_KEYS, SORT_OPTIONS, type SortValue } from "@/lib/filters";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { nextQuickChoice, type QuickRow } from "@/lib/quickChoices";
import { cn } from "@/lib/utils";

/** Round 44px button shared by the filter and sort actions of the bar. */
export const quickBarActionClass =
  "press relative grid h-11 w-11 shrink-0 place-items-center rounded-full border bg-card text-foreground transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const pillClass =
  "press inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border bg-card text-[13px] font-semibold text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground";

/**
 * Phone and tablet controls of a product list in one row: filters, order, and
 * its brands or categories. From `lg` the sidebar and toolbar take over.
 */
export function CatalogQuickBar({
  row,
  total,
  selected,
  sort = "featured",
  viewMode,
  filterTrigger,
  onChoiceChange,
  onSortChange,
  onViewModeChange,
}: {
  row: QuickRow;
  total: number;
  selected: string[] | undefined;
  sort?: SortValue | undefined;
  viewMode: ProductViewMode;
  filterTrigger: ReactNode;
  onChoiceChange: (choice: string[] | undefined) => void;
  onSortChange: (sort: SortValue) => void;
  onViewModeChange: (mode: ProductViewMode) => void;
}) {
  const { t, language, direction } = useLanguage();
  const strip = useScrollStrip<HTMLDivElement>(selected?.join() ?? "", row.options.length);
  const totalLabel = brandCountLabel(total, language);
  const choiceProps = ({ slug, count }: { slug: string; count: number }, label: string) => ({
    type: "button" as const,
    onClick: () => onChoiceChange(nextQuickChoice(selected, slug)),
    "aria-pressed": selected?.includes(slug) ?? false,
    "aria-label": `${label}, ${brandCountLabel(count, language)}`,
  });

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

      {row.options.length > 1 ? (
        <div
          ref={strip}
          role="group"
          aria-label={t(row.kind === "brand" ? "brands" : "allCategories")}
          className="scroll-rail scroll-strip -me-3 flex flex-1 items-center gap-2 pe-3 min-[390px]:-me-4 min-[390px]:pe-4 sm:me-0 sm:pe-0"
        >
          <button
            type="button"
            onClick={() => onChoiceChange(undefined)}
            aria-pressed={!selected?.length}
            aria-label={`${t("all")}, ${totalLabel}`}
            className={cn(pillClass, "px-4")}
          >
            {t("all")}
            <span className="font-medium tabular-nums opacity-70">{total}</span>
          </button>
          {row.kind === "brand"
            ? row.options.map((brand) => (
                <button
                  key={brand.slug}
                  {...choiceProps(brand, brand.label)}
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
              ))
            : row.options.map((category) => {
                const label = categoryLabel(category, language);
                return (
                  <button
                    key={category.slug}
                    {...choiceProps(category, label)}
                    className={cn(pillClass, "px-4")}
                  >
                    {label}
                    <span className="font-medium tabular-nums opacity-70">{category.count}</span>
                  </button>
                );
              })}
        </div>
      ) : (
        // A single choice is no choice: say how many products there are instead.
        <p className="min-w-0 truncate text-[13px] text-muted-foreground">{totalLabel}</p>
      )}
    </div>
  );
}
