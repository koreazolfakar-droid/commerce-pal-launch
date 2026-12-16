import type { CatalogDetails } from "@/lib/advancedProduct";
import type { ProductFormSection } from "@/dashboard/lib/productTypes";

/** The catalog details each hideable section edits. */
export const SECTION_CATALOG_KEYS: Readonly<
  Partial<Record<ProductFormSection, readonly (keyof CatalogDetails)[]>>
> = {
  condition: [
    "condition",
    "grade",
    "batteryHealth",
    "batteryCycles",
    "defects",
    "repairs",
    "accessories",
    "originalBox",
    "modelNumber",
  ],
  warranty: ["warranty"],
  specifications: ["customSpecs"],
};

/**
 * What the save sends for sections the product type hides: the values the
 * product already had (or the empty defaults for a new product), never what
 * was typed before the type changed. So a hidden section is neither required
 * nor changed by the save.
 */
export type HideableProductValues = {
  brandId: string | null;
  specifications: Record<string, string>;
  details: CatalogDetails;
};

export function valuesForHiddenSections(
  draft: HideableProductValues,
  saved: HideableProductValues,
  visible: (section: ProductFormSection) => boolean,
): HideableProductValues {
  const details = { ...draft.details };
  for (const [section, keys] of Object.entries(SECTION_CATALOG_KEYS) as [
    ProductFormSection,
    readonly (keyof CatalogDetails)[],
  ][]) {
    if (visible(section)) continue;
    for (const key of keys) (details as Record<string, unknown>)[key] = saved.details[key];
  }
  return {
    ...draft,
    brandId: visible("brand") ? draft.brandId : saved.brandId,
    specifications: visible("specifications") ? draft.specifications : saved.specifications,
    details,
  };
}
