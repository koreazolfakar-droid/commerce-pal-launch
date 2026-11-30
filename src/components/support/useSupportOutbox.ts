import { useEffect, useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";
import type { SupportMessage } from "@/lib/supportChat";
import { supportOutbox, SUPPORT_OUTBOX_LIMIT, type SupportOutboxEntry } from "@/lib/supportOutbox";

const subscribeOnline = (listener: () => void) => onlineManager.subscribe(listener);
const getOnline = () => onlineManager.isOnline();
const EMPTY_QUEUE: readonly SupportOutboxEntry[] = [];

export function useSupportOutbox({
  viewerId, customerId, sender, enabled, messages,
}: {
  viewerId: string;
  customerId: string;
  sender: SupportMessage["sender"];
  enabled: boolean;
  messages: SupportMessage[];
}) {
  const key = sender + ":" + customerId;
  const queue = useSyncExternalStore(supportOutbox.subscribe, () => supportOutbox.readAll(viewerId, key), () => EMPTY_QUEUE);
  const online = useSyncExternalStore(subscribeOnline, getOnline, () => true);
  const isConfirmed = (entry:SupportOutboxEntry) => messages.some(message=>
    message.client_request_id===entry.requestId || message.id===entry.serverId);
  useEffect(() => {
    for(const entry of queue) if(messages.some(message=>message.client_request_id===entry.requestId || message.id===entry.serverId))
      supportOutbox.update(viewerId,key,entry.requestId,()=>null);
  }, [queue,messages,viewerId,key]);


  return {
    online,
    entries: queue.filter(entry=>!isConfirmed(entry)),
    full: queue.length>=SUPPORT_OUTBOX_LIMIT,
    enqueue(entry: Pick<SupportOutboxEntry, "body" | "replyId" | "productId" | "variantId" | "allowTextFallback">) {
      if(!enabled)return false;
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
