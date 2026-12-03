import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchCatalogProducts } from "@/lib/storefrontData";
import { subscribeStorefrontRefresh } from "@/lib/nativeStore";

export function useSmartBundleCatalog() {
  const query = useQuery({
    queryKey: ["supabase", "smart-bundle-catalog"],
    queryFn: () => fetchCatalogProducts(Number.MAX_SAFE_INTEGER),
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
  const refetch = query.refetch;
  useEffect(() => subscribeStorefrontRefresh(() => { void refetch(); }), [refetch]);
  return query;
}
