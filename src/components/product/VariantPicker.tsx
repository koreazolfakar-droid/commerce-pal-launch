import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import { productColorName, productSwatchColor as swatchColor } from "@/lib/productColorPalette";
import { useLanguage } from "@/lib/i18n";
import { productOptionLabel, productOptionValue } from "@/lib/productOptionDisplay";

export interface VariantLike {
  id: string;
  title: string;
  availableForSale: boolean;
  selectedOptions: Array<{ name: string; value: string }>;
}

function isColorOption(name: string) {
  return /colou?r|shade|finish|اللون|الألوان|لون/i.test(name);
}

/**
 * Option-level selectors built from real product options + variants.
 * A value is disabled when no available variant matches it alongside the rest
 * of the current selection.
 */
export function VariantPicker({
  options,
  variants,
  selected,
  onSelect,
  compactSingleValues = false,
  className,
}: {
  options: Array<{ name: string; values: string[] }>;
  variants: VariantLike[];
  selected: Record<string, string>;
  onSelect: (name: string, value: string) => void;
  compactSingleValues?: boolean;
  className?: string;
}) {
  const { language } = useLanguage();
  // Colours read in the shopper's language; the stored value still picks the variant.
  const shown = (name: string, value: string) =>
    isColorOption(name)
      ? productColorName(value, language === "ar" ? "ar" : "en")
      : productOptionValue(name, value, language);
  const real = options.filter(
    (option) =>
      option.values.length > 0 &&
      !(option.values.length <= 1 && /^title$/i.test(option.name)) &&
      option.values.some((value) => !/^default(\s+title)?$/i.test(value)),
  );
  if (real.length === 0) return null;

  // A change to one option can switch to another compatible in-stock variant.
  // Don't falsely disable an available color just because the current storage
  // size isn't sold in that color; ProductPage resolves the other options.
  const isAvailable = (name: string, value: string) =>
    variants.some(
      (variant) =>
        variant.availableForSale &&
        variant.selectedOptions.some((option) => option.name === name && option.value === value),
    );

  return (
    <div className={cn("grid gap-3 sm:gap-4", className)}>
      {real.map((option) => {
        const color = isColorOption(option.name);
        const label = productOptionLabel(option.name, language, option.values);
        const single = compactSingleValues && option.values.length === 1;
        if (single)
          return (
            <div
              key={option.name}
              data-testid="product-fixed-option"
              className="flex min-h-8 flex-wrap items-center gap-x-3 gap-y-1 text-sm"
            >
              <span className="text-muted-foreground">{label}</span>
              {color && swatchColor(option.values[0]) && (
                <span
                  aria-hidden
                  className="h-4 w-4 rounded-full border border-border"
                  style={{ backgroundColor: swatchColor(option.values[0])! }}
                />
              )}
              <span className="font-medium text-foreground">
                <bdi>{shown(option.name, option.values[0])}</bdi>
              </span>
            </div>
          );
        return (
          <div key={option.name}>
            <div className="mb-1.5 flex items-baseline gap-2 sm:mb-2">
              <h2 className="text-[11px] font-medium text-muted-foreground">{label}</h2>
              {selected[option.name] && (
                <span className="min-w-0 truncate text-xs font-semibold text-foreground">
                  <bdi>{shown(option.name, selected[option.name])}</bdi>
                </span>
              )}
            </div>
            <div className={cn("flex flex-wrap", color ? "gap-2" : "gap-2")}>
              {option.values.map((value) => {
                const active = selected[option.name] === value;
                const available = isAvailable(option.name, value);
                if (color) {
                  const hex = swatchColor(value);
                  return (
                    <button
                      key={value}
                      type="button"
                      title={shown(option.name, value)}
                      aria-label={`${label}: ${shown(option.name, value)}`}
                      aria-pressed={active}
                      disabled={!available}
                      onClick={() => onSelect(option.name, value)}
                      className={cn(
                        "press relative grid h-11 w-11 place-items-center rounded-full border-2 bg-card transition-colors",
                        active
                          ? "border-primary ring-2 ring-primary/15"
                          : "border-border hover:border-primary/50",
                        !available && "opacity-40",
                      )}
                    >
                      {hex ? (
                        <span
                          aria-hidden
                          className="h-5.5 w-5.5 rounded-full border border-border/60 sm:h-6 sm:w-6"
                          style={{ backgroundColor: hex }}
                        />
                      ) : (
                        <span
                          aria-hidden
                          className="h-5.5 w-5.5 rounded-full border border-dashed border-muted-foreground/50 bg-gradient-to-br from-surface to-background sm:h-6 sm:w-6"
                        />
                      )}
                      {active && (
                        <Check
                          aria-hidden
                          className="absolute h-3.5 w-3.5 text-primary-foreground mix-blend-difference"
                        />
                      )}
                    </button>
                  );
                }
                return (
                  <button
                    key={value}
                    type="button"
                    aria-label={`${label}: ${shown(option.name, value)}`}
                    aria-pressed={active}
                    disabled={!available}
                    onClick={() => onSelect(option.name, value)}
                    className={cn(
                      "press min-h-11 min-w-16 rounded-xl border px-3.5 py-2 text-[13px] font-semibold transition-colors",
                      active
                        ? "border-primary bg-accent text-primary"
                        : "border-border bg-card hover:border-primary/60",
                      !available && "opacity-40 line-through",
                    )}
                  >
                    <bdi>{shown(option.name, value)}</bdi>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
