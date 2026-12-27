import type { CatalogDetails } from "@/lib/advancedProduct";
import type { ProductSpecificationValues } from "@/lib/productSpecifications";

/**
 * Dimensions and weight have no column of their own. They are specifications:
 * the category's field when its template has one, otherwise a custom row. Both
 * already save with the product and show in the store.
 */
export type MeasurementKey = "dimensions" | "weight";

type CustomSpecs = CatalogDetails["customSpecs"];

const CUSTOM_NAMES: Record<MeasurementKey, readonly string[]> = {
  dimensions: ["Dimensions", "الأبعاد"],
  weight: ["Weight", "الوزن"],
};
/** The database keeps at most this many custom rows. */
export const MAX_CUSTOM_SPECS = 24;

const sameName = (name: string, key: MeasurementKey) =>
  CUSTOM_NAMES[key].some((known) => known.toLocaleLowerCase() === name.trim().toLocaleLowerCase());

export type Measurement = {
  value: string;
  /** Position of the custom row the value comes from; -1 when it is a category field. */
  customIndex: number;
  /** No room for a new custom row, so typing here could not be saved. */
  full: boolean;
};

export function readMeasurement(
  key: MeasurementKey,
  templateKeys: ReadonlySet<string>,
  specifications: ProductSpecificationValues,
  customSpecs: CustomSpecs,
): Measurement {
  const customIndex = customSpecs.findIndex((row) => sameName(row.name, key));
  const templateValue = templateKeys.has(key) ? (specifications[key] ?? "") : "";
  if (templateValue || customIndex < 0) {
    return {
      value: templateValue,
      customIndex: -1,
      full: !templateKeys.has(key) && customSpecs.length >= MAX_CUSTOM_SPECS,
    };
  }
  return { value: customSpecs[customIndex].value, customIndex, full: false };
}

/** The custom rows after typing `value`; an emptied measurement removes its row. */
export function writeCustomMeasurement(key: MeasurementKey, value: string, customSpecs: CustomSpecs): CustomSpecs {
  const index = customSpecs.findIndex((row) => sameName(row.name, key));
  if (index >= 0) {
    return value
      ? customSpecs.map((row, position) => (position === index ? { ...row, value } : row))
      : customSpecs.filter((_, position) => position !== index);
  }
  if (!value || customSpecs.length >= MAX_CUSTOM_SPECS) return customSpecs;
  return [...customSpecs, { name: CUSTOM_NAMES[key][0], value }];
}
