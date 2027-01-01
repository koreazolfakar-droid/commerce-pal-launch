import { applyCmsBrands, buildStoreBrands, type StoreBrand } from "@/lib/brandDirectory";
import type { CmsBrand } from "@/lib/cms";
import type { CatalogFacet } from "@/lib/taxonomy";

/** One product of the navigation index: what it is, not what it costs. */
interface Member {
  node: { id: string };
  brandSlug?: string | undefined;
  categorySlugs: string[];
}

const inCategory = (members: Member[] | null, categorySlug: string | undefined) =>
  (members ?? []).filter(
    (member) => categorySlug !== undefined && member.categorySlugs.includes(categorySlug),
  );

/** Products of the same category that other brands make, in dashboard order. */
export function relatedProductIds(
  members: Member[] | null,
  brandSlug: string,
  categorySlug: string,
): string[] {
  return inCategory(members, categorySlug)
    .filter((member) => member.brandSlug !== brandSlug)
    .map(({ node }) => node.id);
}

/** Brands to visit next: those that sell the same category first, then the best stocked. */
export function otherBrands(
  navigation: { brands: CatalogFacet[]; members: Member[] | null },
  cmsBrands: CmsBrand[],
  brandSlug: string,
  categorySlug: string | undefined,
): StoreBrand[] {
  const sameCategory = new Set(
    inCategory(navigation.members, categorySlug).map((member) => member.brandSlug),
  );
  const rank = (brand: StoreBrand) => (sameCategory.has(brand.slug) ? 0 : 1);

  return applyCmsBrands(buildStoreBrands(navigation.brands, undefined), cmsBrands)
    .filter((brand) => brand.count > 0 && brand.slug !== brandSlug)
    .sort((a, b) => rank(a) - rank(b) || b.count - a.count || a.slug.localeCompare(b.slug));
}
