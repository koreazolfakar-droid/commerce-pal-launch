export const PRODUCT_CONDITIONS = ["brand_new", "open_box", "refurbished", "used"] as const;
export type ProductCondition = (typeof PRODUCT_CONDITIONS)[number];

export const CONDITION_LABELS: Record<ProductCondition, [string, string]> = {
  brand_new: ["Brand New", "جديد"],
  open_box: ["Open Box", "علبة مفتوحة"],
  refurbished: ["Refurbished", "مجدّد"],
  used: ["Used", "مستعمل"],
};

export const WARRANTY_TYPES = ["none", "store", "local", "international"] as const;
export const WARRANTY_UNITS = ["days", "months", "years"] as const;
export const WARRANTY_STARTS = ["sale", "activation"] as const;

export type WarrantyPolicy = {
  type: (typeof WARRANTY_TYPES)[number];
  duration: number | null;
  unit: (typeof WARRANTY_UNITS)[number];
  start: (typeof WARRANTY_STARTS)[number];
  provider: string;
  terms: string;
};

export type CatalogDetails = {
  condition: ProductCondition | "";
  grade: "" | "A+" | "A" | "B" | "C";
  batteryHealth: number | null;
  batteryCycles: number | null;
  defects: string;
  repairs: string;
  accessories: string;
  originalBox: boolean | null;
  modelNumber: string;
  noindex: boolean;
  canonicalPath: string;
  customSpecs: Array<{ name: string; value: string }>;
  warranty: WarrantyPolicy;
};

export const EMPTY_WARRANTY: WarrantyPolicy = {
  type: "none",
  duration: null,
  unit: "months",
  start: "sale",
  provider: "",
  terms: "",
};

export const EMPTY_CATALOG_DETAILS: CatalogDetails = {
  condition: "",
  grade: "",
  batteryHealth: null,
  batteryCycles: null,
  defects: "",
  repairs: "",
  accessories: "",
  originalBox: null,
  modelNumber: "",
  noindex: false,
  canonicalPath: "",
  customSpecs: [],
  warranty: EMPTY_WARRANTY,
};

export function productCondition(value: unknown): ProductCondition | undefined {
  return PRODUCT_CONDITIONS.find((condition) => condition === value);
}

export function isPreowned(condition: unknown) {
  return condition === "used" || condition === "refurbished" || condition === "open_box";
}

export function readCatalogDetails(value: unknown): CatalogDetails {
  if (!value || typeof value !== "object" || Array.isArray(value)) return EMPTY_CATALOG_DETAILS;
  const details = value as Partial<CatalogDetails>;
  return {
    ...EMPTY_CATALOG_DETAILS,
    ...details,
    condition: productCondition(details.condition) ?? "",
    warranty: { ...EMPTY_WARRANTY, ...details.warranty },
    customSpecs: Array.isArray(details.customSpecs) ? details.customSpecs : [],
  };
}

/**
 * Rows ready to save: trimmed, without half-filled rows, one per name. The
 * database refuses a blank name or value and a repeated name, so a row the
 * merchant left empty must not stop the whole product from saving.
 */
export function customSpecificationsForSave(rows: readonly { name: string; value: string }[]) {
  const seen = new Set<string>();
  const result: CatalogDetails["customSpecs"] = [];
  for (const row of rows) {
    const name = row.name.normalize("NFKC").trim().slice(0, 100);
    const value = row.value.normalize("NFKC").trim().slice(0, 500);
    const identity = name.toLocaleLowerCase();
    if (!name || !value || seen.has(identity)) continue;
    seen.add(identity);
    result.push({ name, value });
    if (result.length >= 24) break;
  }
  return result;
}

export function optionalNumber(value: string) {
  return value.trim() === "" ? null : Number(value);
}

export function priceMetrics(price: number | null, compareAt: number | null, cost: number | null) {
  const profit = price != null && cost != null ? price - cost : null;
  return {
    discount:
      price != null && compareAt != null && compareAt > price
        ? ((compareAt - price) / compareAt) * 100
        : null,
    profit,
    margin: profit != null && price != null && price > 0 ? (profit / price) * 100 : null,
    markup: profit != null && cost != null && cost > 0 ? (profit / cost) * 100 : null,
  };
}

export function generateVariantOptions(text: string): Array<Record<string, string>> {
  const dimensions = new Map<string, string[]>();
  for (const line of text.split(/\r?\n/).filter((row) => row.trim())) {
    const separator = line.indexOf(":");
    const name = line.slice(0, separator).trim();
    const values = [
      ...new Set(
        line
          .slice(separator + 1)
          .split(/[,،]/)
          .map((value) => value.trim())
          .filter(Boolean),
      ),
    ];
    if (
      separator < 1 ||
      !name ||
      name.length > 64 ||
      values.length === 0 ||
      values.some((value) => value.length > 160) ||
      dimensions.has(name.toLowerCase())
    ) {
      throw new Error("Use a different option name on each line and provide at least one value.");
    }
    dimensions.set(name.toLowerCase(), values);
  }
  if (!dimensions.size) return [];
  const count = [...dimensions.values()].reduce((total, options) => total * options.length, 1);
  if (count > 100) throw new Error("Generate up to 100 variant combinations at a time.");
  let combinations: Array<Record<string, string>> = [{}];
  for (const [name, values] of dimensions) {
    combinations = combinations.flatMap((combination) =>
      values.map((value) => ({ ...combination, [name]: value })),
    );
  }
  return combinations;
}

export function canonicalProductPath(value: string, site: string): string | null {
  if (!value.trim()) return "";
  try {
    const host = new URL(site);
    const url = new URL(value.trim(), host);
    return url.origin === host.origin &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      /^\/product\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(url.pathname) &&
      url.pathname.length <= 189
      ? url.pathname
      : null;
  } catch {
    return null;
  }
}
