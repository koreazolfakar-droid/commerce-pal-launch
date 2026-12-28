import { productColorName, productSwatchColor } from "@/lib/productColorPalette";
import { productOptionKind, productOptionValue } from "@/lib/productOptionDisplay";
import type { StoreProductNode } from "@/lib/storeTypes";

type SelectedOption = { name: string; value: string };
type CardVariant = StoreProductNode["variants"]["edges"][number]["node"];

export type ProductCardOption = SelectedOption & {
  /** What the card prints: a localized colour name, or the value with its unit. */
  text: string;
  /** A CSS colour for a colour option we can draw, else null. */
  swatch: string | null;
};

/**
 * The options a product card names under the title. Presentation only: the
 * stored option names and values that pick a variant never change.
 */
export function productCardOptions(
  options: SelectedOption[] | undefined,
  language: "ar" | "en",
): ProductCardOption[] {
  return (options ?? [])
    .filter(({ value }) => value?.trim() && !/^default(?:\s+title)?$/i.test(value.trim()))
    .map((option) => {
      const color = productOptionKind(option.name) === "color";
      return {
        ...option,
        text: color
          ? productColorName(option.value, language)
          : productOptionValue(option.name, option.value, language),
        swatch: color ? productSwatchColor(option.value) : null,
      };
    });
}

export function productCardSummary(options: ProductCardOption[]) {
  return options.map((option) => option.text).join(" • ");
}

/** Same limit as the "Only 3 left" line of the product page. */
export const LOW_STOCK_LIMIT = 5;
/** A product counts as new for this many days after staff created it. */
export const NEW_PRODUCT_DAYS = 30;

/**
 * How many are left when stock is tracked, cannot be back-ordered and is
 * between 1 and LOW_STOCK_LIMIT; otherwise null. Mirrors the product page.
 */
export function productLowStockCount(variant: CardVariant | undefined): number | null {
  if (!variant?.availableForSale || !variant.trackInventory || variant.allowBackorder) return null;
  const left = Math.trunc(variant.stockQuantity ?? 0);
  return left > 0 && left <= LOW_STOCK_LIMIT ? left : null;
}

/** True only for a real creation date within the last NEW_PRODUCT_DAYS. */
export function isNewProduct(createdAt: string | undefined, now = Date.now()) {
  const created = createdAt ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(created) || created > now) return false;
  return now - created < NEW_PRODUCT_DAYS * 24 * 60 * 60 * 1000;
}
