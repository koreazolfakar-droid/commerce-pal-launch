import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchFreshSmartBundleCatalog, subscribeStorefrontRefresh } from "@/lib/nativeStore";

export function useSmartBundleCatalog() {
  const query = useQuery({
    queryKey: ["supabase", "smart-bundle-catalog"],
    queryFn: fetchFreshSmartBundleCatalog,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1,
  });
  const refetch = query.refetch;
  useEffect(() => {
    const unsubscribe = subscribeStorefrontRefresh(() => {
      void refetch();
    });
    return () => {
      unsubscribe();
    };
  }, [refetch]);
  return query;
}
