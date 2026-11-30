import { useEffect, useRef, useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";
import { sendSupportThreadMessage, SupportOutboxError, type SupportMessage } from "@/lib/supportChat";
import { supportOutbox, supportRetryDelay, SUPPORT_OUTBOX_LIMIT, type SupportOutboxEntry } from "@/lib/supportOutbox";

const subscribeOnline = (listener: () => void) => onlineManager.subscribe(listener);
const getOnline = () => onlineManager.isOnline();
const EMPTY_QUEUE: readonly SupportOutboxEntry[] = [];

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
  const queue = useSyncExternalStore(supportOutbox.subscribe, () => supportOutbox.readAll(viewerId, key), () => EMPTY_QUEUE);
  const online = useSyncExternalStore(subscribeOnline, getOnline, () => true);
  const sentCallback = useRef(onSent);
  useEffect(() => { sentCallback.current = onSent; }, [onSent]);
  const isConfirmed = (entry:SupportOutboxEntry) => messages.some(message=>
    message.client_request_id===entry.requestId || message.id===entry.serverId);
  const pending = queue.find(entry=>entry.status!=="sent" && !isConfirmed(entry));
  useEffect(() => {
    for(const entry of queue) if(messages.some(message=>message.client_request_id===entry.requestId || message.id===entry.serverId))
      supportOutbox.update(viewerId,key,entry.requestId,()=>null);
  }, [queue,messages,viewerId,key]);

  useEffect(() => {
    if (!enabled || !online || pending?.status !== "queued") return;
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
  }, [enabled, online, pending, viewerId, key, customerId, sender]);

  return {
    online,
    entries: queue.filter(entry=>!isConfirmed(entry)),
    full: queue.length>=SUPPORT_OUTBOX_LIMIT,
    enqueue(entry: Pick<SupportOutboxEntry, "body" | "replyId" | "productId" | "variantId" | "allowTextFallback">) {
      return supportOutbox.enqueue(viewerId, key, {
        ...entry, requestId: crypto.randomUUID(), createdAt: new Date().toISOString(),
        status: "queued", attempts: 0, retryAt: 0,
      });
    },
    retry(requestId:string) {
      supportOutbox.update(viewerId,key,requestId,current=>current.status==="failed"
        ? {...current,status:"queued",attempts:0,retryAt:0}:current);
    },
    discard(requestId:string) {
      supportOutbox.update(viewerId,key,requestId,current=>
        current.status==="queued"||current.status==="failed"?null:current);
    },
  };
}
