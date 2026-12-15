import { Check } from "lucide-react";

import { discountPercent, formatPrice } from "@/lib/productPricing";
import type { StorefrontServicePackageGroup } from "@/lib/servicePackages";
import { cn } from "@/lib/utils";

/**
 * Package cards for digital services (recharge cards, bundles, subscriptions).
 * Tabs group packages the way the dashboard named them; each card shows the
 * package image, its price and its line. Picking a card picks the variant,
 * so price, cart and checkout use the existing variant flow unchanged.
 */
export function ServicePackagePicker({
  groups,
  selectedId,
  fallbackImage,
  language,
  onSelect,
}: {
  groups: StorefrontServicePackageGroup[];
  selectedId?: string;
  fallbackImage?: string;
  language: "ar" | "en";
  onSelect: (variantId: string) => void;
}) {
  const ar = language === "ar";
  const activeGroup =
    groups.find((group) => group.packages.some((entry) => entry.variant.id === selectedId)) ?? groups[0];
  const showTabs = groups.length > 1;

  const selectGroup = (group: StorefrontServicePackageGroup) => {
    const first = group.packages.find((entry) => entry.variant.availableForSale) ?? group.packages[0];
    if (first) onSelect(first.variant.id);
  };

  return (
    <section
      data-testid="service-package-picker"
      aria-label={ar ? "اختار الباقة" : "Choose a package"}
      className="min-w-0 space-y-3"
    >
      <h2 className="text-sm font-semibold text-foreground">{ar ? "اختار الباقة" : "Choose a package"}</h2>
      {showTabs ? (
        <div
          role="group"
          aria-label={ar ? "فئات الباقات" : "Package types"}
          className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:none]"
        >
          {groups.map((group) => {
            const active = group === activeGroup;
            return (
              <button
                key={group.name || "default"}
                type="button"
                aria-pressed={active}
                data-testid="service-package-tab"
                onClick={() => selectGroup(group)}
                className={cn(
                  "h-10 shrink-0 snap-start rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-surface/50 text-foreground hover:border-primary/60",
                )}
              >
                {group.name || (ar ? "باقات أخرى" : "Other packages")}
              </button>
            );
          })}
        </div>
      ) : null}

      <div
        role="radiogroup"
        aria-label={activeGroup?.name || (ar ? "الباقات" : "Packages")}
        className="grid gap-2.5"
      >
        {activeGroup?.packages.map(({ variant, label }) => {
          const selected = variant.id === selectedId;
          const available = variant.availableForSale;
          const compareAt = variant.compareAtPrice?.amount;
          const discount = discountPercent(variant.price.amount, compareAt);
          const image = variant.image?.url || fallbackImage;
          return (
            <button
              key={variant.id}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={!available}
              data-testid="service-package-card"
              onClick={() => onSelect(variant.id)}
              className={cn(
                "relative flex min-h-[5.5rem] w-full items-center gap-3 rounded-2xl border bg-surface/40 p-2.5 text-start transition-[border-color,box-shadow] sm:gap-4 sm:p-3",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                selected
                  ? "border-primary shadow-[0_0_0_1px_hsl(var(--primary))]"
                  : "border-border/70 hover:border-primary/50",
                !available && "cursor-not-allowed opacity-55",
              )}
            >
              <span className="aspect-[16/10] w-28 shrink-0 overflow-hidden rounded-xl bg-muted sm:w-36">
                {image ? (
                  <img src={image} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                ) : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <bdi className="text-lg font-bold tabular-nums tracking-tight text-foreground sm:text-xl">
                    {formatPrice(variant.price.amount, variant.price.currencyCode)}
                  </bdi>
                  {discount !== null && compareAt ? (
                    <del className="text-xs text-muted-foreground">
                      <bdi>{formatPrice(compareAt, variant.price.currencyCode)}</bdi>
                    </del>
                  ) : null}
                </span>
                <span className="break-words text-sm leading-5 text-muted-foreground">{label}</span>
                {!available ? (
                  <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                    {ar ? "نفدت" : "Sold out"}
                  </span>
                ) : null}
              </span>
              {selected ? (
                <span className="absolute end-2.5 top-2.5 grid size-5 place-items-center rounded-full bg-primary text-primary-foreground">
                  <Check className="size-3.5" aria-hidden />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}
