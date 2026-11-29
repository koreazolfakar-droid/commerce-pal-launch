import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import type { SupportMessage } from "@/lib/supportChat";
type Signals = {
  revision: number;
  customer_typing_until: string | null; support_typing_until: string | null;
  customer_read_at: string | null; customer_read_id: string | null;
  support_read_at: string | null; support_read_id: string | null;
};
export function useSupportSignals(customerId: string, viewerId: string, sender: SupportMessage["sender"], onRevision: () => void) {
  const queryClient = useQueryClient();
  const key = ["support-signals", viewerId, sender, customerId] as const;
  const [connected, setConnected] = useState(false);
  const [now, setNow] = useState(0);
  const callback = useRef(onRevision);
  useEffect(() => { callback.current = onRevision; }, [onRevision]);
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error } = await looseSupabase.from("store_support_signals").select("revision,customer_typing_until,support_typing_until,customer_read_at,customer_read_id,support_read_at,support_read_id").eq("customer_id", customerId).maybeSingle();
      if (error) throw new Error(error.message);
      return data as Signals | null;
    },
    enabled: Boolean(customerId && viewerId), retry: false, gcTime: 0, refetchInterval: q => q.state.status === "error" ? false : 3000,
  });
  const available = query.isSuccess;
  const revision = query.data?.revision;
  const lastRevision = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (revision !== undefined && lastRevision.current !== undefined && revision !== lastRevision.current) callback.current();
    if (revision !== undefined) lastRevision.current = revision;
  }, [revision]);
  useEffect(() => {
    if (!available || !customerId || !viewerId) return;
    let alive = true;
    const filter = { schema: "public", table: "store_support_signals", filter: "customer_id=eq." + customerId };
    const refresh = () => { if (alive) void queryClient.invalidateQueries({ queryKey: ["support-signals", viewerId, sender, customerId] }); };
    const channel = supabase.channel("support-signals:" + sender + ":" + customerId)
      .on("postgres_changes", { ...filter, event: "INSERT" }, refresh)
      .on("postgres_changes", { ...filter, event: "UPDATE" }, refresh)
      .subscribe(status => { if (alive) { setConnected(status === "SUBSCRIBED"); if (status === "SUBSCRIBED") refresh(); } });
    return () => { alive = false; void supabase.removeChannel(channel); setConnected(false); };
  }, [available, customerId, viewerId, sender, queryClient]);
  useEffect(() => {
    if (!available) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [available]);
  async function update(readId: string | null, typing: boolean | null) {
    if (!available) return false;
    const { error } = await looseSupabase.rpc("update_support_signal", { p_customer_id: customerId, p_sender: sender, p_read_id: readId, p_typing: typing });
    return !error;
  }
  const typingUntil = sender === "customer" ? query.data?.support_typing_until : query.data?.customer_typing_until;
  const readAt = sender === "customer" ? query.data?.support_read_at : query.data?.customer_read_at;
  const readId = sender === "customer" ? query.data?.support_read_id : query.data?.customer_read_id;
  return { available, connected, typing: Boolean(now && typingUntil && Date.parse(typingUntil) > now), readAt, readId, update };
}
