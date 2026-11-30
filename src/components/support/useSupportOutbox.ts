import { useEffect, useRef, useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";
import { sendSupportThreadMessage, SupportOutboxError, type SupportMessage } from "@/lib/supportChat";
import { supportOutbox, supportRetryDelay, type SupportOutboxEntry } from "@/lib/supportOutbox";

const subscribeOnline = (listener: () => void) => onlineManager.subscribe(listener);
const getOnline = () => onlineManager.isOnline();

export function useSupportOutbox({
  viewerId, customerId, sender, enabled, messages, onSent,
}: {
  viewerId: string;
  customerId: string;
  sender: SupportMessage["sender"];
  enabled: boolean;
  messages: SupportMessage[];
  onSent: () => void;
}) {
  const key = sender + ":" + customerId;
  const pending = useSyncExternalStore(supportOutbox.subscribe, () => supportOutbox.read(viewerId, key), () => null);
  const online = useSyncExternalStore(subscribeOnline, getOnline, () => true);
  const sentCallback = useRef(onSent);
  useEffect(() => { sentCallback.current = onSent; }, [onSent]);
  const confirmed = pending != null && messages.some(message =>
    message.client_request_id === pending.requestId || message.id === pending.serverId
  );

  useEffect(() => {
    if (confirmed && pending) supportOutbox.update(viewerId, key, pending.requestId, () => null);
  }, [confirmed, pending, viewerId, key]);

  useEffect(() => {
    if (!enabled || !online || pending?.status !== "queued" || confirmed) return;
    const timer = window.setTimeout(() => {
      const request = { ...pending, status: "sending" as const, attempts: pending.attempts + 1 };
      const started = supportOutbox.update(viewerId, key, request.requestId, current =>
        current === pending ? request : current
      );
      if (!started) return;
      void sendSupportThreadMessage(customerId, sender, viewerId, request).then(ack => {
        supportOutbox.update(viewerId, key, request.requestId, current => ({
          ...current, serverId: ack.id, createdAt: ack.created_at, status: "sent",
        }));
        sentCallback.current();
      }, (error: unknown) => {
        const delay = error instanceof SupportOutboxError && error.retryable ? supportRetryDelay(request.attempts) : null;
        supportOutbox.update(viewerId, key, request.requestId, current => delay === null
          ? { ...current, status: "failed" }
          : { ...current, status: "queued", retryAt: Date.now() + delay });
      });
    }, Math.max(0, pending.retryAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [enabled, online, pending, confirmed, viewerId, key, customerId, sender]);

  return {
    online,
    pending: confirmed ? null : pending,
    enqueue(entry: Pick<SupportOutboxEntry, "body" | "replyId" | "productId" | "variantId" | "allowTextFallback">) {
      return supportOutbox.enqueue(viewerId, key, {
        ...entry, requestId: crypto.randomUUID(), createdAt: new Date().toISOString(),
        status: "queued", attempts: 0, retryAt: 0,
      });
    },
    retry() {
      if (pending) supportOutbox.update(viewerId, key, pending.requestId, current => current.status === "failed"
        ? { ...current, status: "queued", attempts: 0, retryAt: 0 } : current);
    },
    discard() {
      if (!pending || pending.status === "sending" || pending.status === "sent") return null;
      const removed = supportOutbox.update(viewerId, key, pending.requestId, current =>
        current === pending ? null : current
      );
      return removed ? pending : null;
    },
  };
}
