import type { QueryClient } from "@tanstack/react-query";
import { productsInManagedCategory, type ManagedCategoryIdentity } from "@/lib/categoryAssignments";
import { catalogQueryOptions, navigationCatalogQueryOptions } from "@/lib/queries";
import { fetchSectionProducts } from "@/lib/storefrontData";
import { buildCatalogIndex } from "@/lib/taxonomy";

// The header can tolerate older counts. Membership for product lists uses
// the shorter catalogue TTL, and fetchQuery respects explicit invalidation.
const freshness = 60_000;

export function sectionNavigation(client: QueryClient) {
  return client.fetchQuery({
    ...navigationCatalogQueryOptions(),
    staleTime: freshness,
    retry: false,
  }).catch((error) => {
    console.warn("Section index unavailable, using the catalogue.", error);
    return null;
  });
}

type Section =
  | { kind: "brand"; slug: string }
  | { kind: "category"; slug: string; managed: ManagedCategoryIdentity | null };

export async function sectionCatalog(
  client: QueryClient,
  navigation: Awaited<ReturnType<typeof sectionNavigation>>,
  section: Section,
) {
  const members = navigation?.members;
  if (!members) return client.fetchQuery(catalogQueryOptions());

  const selected = section.kind === "brand"
    ? members.filter((item) => item.brandSlug === section.slug)
    : section.managed
      ? productsInManagedCategory(members, section.managed)
      : members.filter((item) => item.categorySlugs.includes(section.slug));
  const ids = selected.map(({ node }) => node.id);
  if (!ids.length) return buildCatalogIndex([]);

  try {
    const products = await client.fetchQuery({
      queryKey: ["supabase", "section-products", ids],
      queryFn: () => fetchSectionProducts(ids),
      staleTime: freshness,
      retry: false,
    });
    return buildCatalogIndex(products);
  } catch (error) {
    // Keep the old paginated reader and its tab fallback for upstream failures.
    // Callers always re-check membership against the actual product data.
    console.warn("Section read failed, using the catalogue.", error);
    return client.fetchQuery(catalogQueryOptions());
  }
}
