import { applyCmsBrands, buildStoreBrands, type StoreBrand } from "@/lib/brandDirectory";
import type { CmsBrand } from "@/lib/cms";
import type { StoreProduct } from "@/lib/storeTypes";
import type { CatalogFacet, CatalogIndex } from "@/lib/taxonomy";

/** What the one-row picker of a product list offers: brands, or categories. */
export type QuickRow =
  { kind: "brand"; options: StoreBrand[] } | { kind: "category"; options: CatalogFacet[] };

/**
 * Brands a shopper can pick inside one section, best stocked first. Counts come
 * from the section's own products, names and logos from the dashboard.
 */
export function quickBrandOptions(
  products: StoreProduct[],
  index: CatalogIndex,
  cmsBrands: CmsBrand[],
): StoreBrand[] {
  const counts = new Map<string, number>();
  for (const product of products) {
    const slug = index.brandOf.get(product.node.handle)?.slug;
    if (slug) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  const present = index.brands
    .filter((brand) => counts.has(brand.slug))
    .map((brand) => ({ ...brand, count: counts.get(brand.slug)! }));

  // The slug settles ties, so the row keeps its order when the dashboard data
  // arrives after the first paint.
  return applyCmsBrands(buildStoreBrands(present, undefined), cmsBrands)
    .filter((brand) => brand.count > 0)
    .sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));
}

/** Categories of a brand or of the whole store that have products, most products first. */
export function quickCategoryOptions(index: Pick<CatalogIndex, "categories">): CatalogFacet[] {
  return index.categories
    .filter((category) => category.count > 0)
    .sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));
}

/** One tap shows one choice; tapping a chosen one lets go of it. */
export function nextQuickChoice(
  selected: string[] | undefined,
  slug: string,
): string[] | undefined {
  if (!selected?.includes(slug)) return [slug];
  const rest = selected.filter((item) => item !== slug);
  return rest.length ? rest : undefined;
}
