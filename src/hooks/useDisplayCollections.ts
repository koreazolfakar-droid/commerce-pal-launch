import { useQuery } from "@tanstack/react-query";

import { useHydrated } from "@/hooks/useHydrated";
import { collectionsQueryOptions } from "@/lib/queries";
import { displayCollections } from "@/lib/taxonomy";

/**
 * Collections offered as a filter. The server may already hold them while the
 * browser has yet to ask, so they join after hydration: both first paints match.
 */
export function useDisplayCollections() {
  const hydrated = useHydrated();
  const { data } = useQuery(collectionsQueryOptions());
  return hydrated ? displayCollections(data ?? []) : [];
}
