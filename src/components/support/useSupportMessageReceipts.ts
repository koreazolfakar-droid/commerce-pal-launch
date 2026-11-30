import { useEffect, useRef, type RefObject } from "react";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import type { SupportMessage } from "@/lib/supportChat";

export function useSupportMessageReceipts({
  customerId, sender, messages, scroller, enabled, historySearchOpen,
}: {
  customerId: string;
  sender: SupportMessage["sender"];
  messages: SupportMessage[];
  scroller: RefObject<HTMLDivElement | null>;
  enabled: boolean;
  historySearchOpen: boolean;
}) {
  const delivered = useRef(new Set<string>());
  const read = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled || !messages.length) return;
    const acknowledge = (ids: string[], readReceipt: boolean) => {
      const sent = readReceipt ? read.current : delivered.current;
      const batch = ids.filter(id => !sent.has(id)).slice(0, 50);
      if (!batch.length) return;
      batch.forEach(id => sent.add(id));
      while (sent.size > 500) {
        const oldest = sent.values().next().value;
        if (oldest) sent.delete(oldest);
      }
      void (async () => {
        try {
          const { error } = await looseSupabase.rpc("ack_support_messages", {
            p_customer_id: customerId, p_sender: sender, p_message_ids: batch, p_read: readReceipt,
          });
          if (!error) return;
        } catch { /* Retry after a successful fetch, focus or scroll. */ }
        batch.forEach(id => sent.delete(id));
      })();
    };
    const deliveryIds = messages.filter(message => message.sender !== sender && !message.delivered_at).map(message => message.id);
    acknowledge(deliveryIds, false);

    const root = scroller.current;
    if (historySearchOpen || !root) return;
    const unread = new Set(messages.filter(message => message.sender !== sender && !message.read_at).map(message => message.id));
    if (!unread.size) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (document.hidden || !document.hasFocus()) return;
      const bounds = root.getBoundingClientRect();
      const top = Math.max(bounds.top, 0);
      const bottom = Math.min(bounds.bottom, window.innerHeight);
      const visible = Array.from(root.querySelectorAll<HTMLElement>("[data-support-message-id]")).flatMap(node => {
        const id = node.dataset.supportMessageId;
        if (!id || !unread.has(id) || read.current.has(id)) return [];
        const rect = node.getBoundingClientRect();
        const available = Math.min(rect.height, bottom - top);
        const overlap = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
        return available > 0 && overlap >= available - 1 ? [id] : [];
      });
      acknowledge(visible, true);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const focus = () => { acknowledge(deliveryIds, false); schedule(); };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(root);
    schedule();
    root.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      root.removeEventListener("scroll", schedule);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [messages, sender, customerId, enabled, historySearchOpen, scroller]);
}
