import { useQuery } from "@tanstack/react-query";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { looseSupabase } from "@/integrations/supabase/looseClient";

/** Prefix shared with the thread's own invalidation, so reading a reply clears the dot. */
export const supportUnreadKey = (viewerId: string) =>
  ["support-unread", viewerId, "customer"] as const;

/**
 * Replies from the store team the signed-in customer has not seen yet.
 * One small read when a page opens, when the tab regains focus and every few minutes
 * while it is visible. Until the database function is deployed this quietly reports 0.
 */
export function useSupportUnread() {
  const { user } = useCustomerAuth();
  const viewerId = user && !user.is_anonymous ? user.id : "";
  const query = useQuery({
    queryKey: supportUnreadKey(viewerId),
    enabled: Boolean(viewerId),
    staleTime: 60_000,
    refetchInterval: 3 * 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    retry: false,
    queryFn: async ({ signal }) => {
      const { data, error } = await looseSupabase
        .rpc("support_customer_unread")
        .abortSignal(signal);
      if (error) {
        // PGRST202: the function is not deployed yet. Show nothing rather than an error.
        if (error.code === "PGRST202") return 0;
        throw new Error(error.message);
      }
      return typeof data === "number" && Number.isFinite(data) ? Math.max(0, data) : 0;
    },
  });
  return viewerId ? (query.data ?? 0) : 0;
}
