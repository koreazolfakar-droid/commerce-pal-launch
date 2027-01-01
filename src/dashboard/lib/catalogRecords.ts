import type { DashboardProduct } from "@/dashboard/data/catalog";
import type { CatalogCategory } from "@/dashboard/data/categories";

/** The filters and orders that Categories and Brands share. */
export const CATALOG_STATUSES = ["all", "active", "hidden"] as const;
export const CATALOG_HOMEPAGE = ["all", "featured", "not-featured"] as const;
export const CATALOG_SORTS = ["order", "name", "products", "updated"] as const;
export type CatalogStatus = (typeof CATALOG_STATUSES)[number];
export type CatalogHomepage = (typeof CATALOG_HOMEPAGE)[number];
export type CatalogSort = (typeof CATALOG_SORTS)[number];
export type CatalogView = "list" | "grid";

/** A category's name in the language on screen. */
export function categoryLabel(category: CatalogCategory, ar: boolean) {
  return ar && category.nameAr ? category.nameAr : category.name;
}

/** The name of a product's category in the language on screen. */
export function productCategoryName(product: DashboardProduct, ar: boolean) {
  return ar && product.categoryAr ? product.categoryAr : product.category;
}

/** "3 products", counted the way each language counts. */
export function productCountText(count: number, ar: boolean) {
  if (!ar) return `${count} ${count === 1 ? "product" : "products"}`;
  if (count === 0) return "بلا منتجات";
  if (count === 1) return "منتج واحد";
  if (count === 2) return "منتجين";
  return `${count} ${count <= 10 ? "منتجات" : "منتج"}`;
}

/**
 * A slug or a key as it is typed: a dash (or a space) at the end is kept, so
 * "smart-phones" can be written; saving cleans whatever is left.
 */
export function typedSlug(value: string, normalize: (value: string) => string, dash = "-") {
  const clean = normalize(value);
  return clean && /[\s_-]$/.test(value) ? `${clean}${dash}` : clean;
}
