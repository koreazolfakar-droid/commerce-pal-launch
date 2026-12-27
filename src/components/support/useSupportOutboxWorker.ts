import { useEffect } from "react";
import { onlineManager,useQueryClient } from "@tanstack/react-query";
import { supportOutbox,supportRetryDelay } from "@/lib/supportOutbox";
import { sendSupportThreadMessage,SupportOutboxError } from "@/lib/supportChat";

/** One account-scoped worker at the app root. Authorization, closure and
 * idempotency are still enforced by the existing server writer and trigger. */
export function useSupportOutboxWorker(viewerId:string|null) {
  const queryClient=useQueryClient();
  useEffect(()=>{
    if(!viewerId)return;
    let disposed=false,active=false,timer:number|undefined;
    const cleanupTimers=new Set<number>();
    const schedule=()=>{
      window.clearTimeout(timer);
      if(disposed||active||!onlineManager.isOnline())return;
      const next=supportOutbox.work(viewerId).sort((a,b)=>a.entry.retryAt-b.entry.retryAt||a.entry.createdAt.localeCompare(b.entry.createdAt))[0];
      if(!next)return;
      timer=window.setTimeout(()=>{
        if(disposed||active||!onlineManager.isOnline())return;
        const split=next.key.indexOf(":");
        const sender=next.key.slice(0,split),customerId=next.key.slice(split+1);
        if((sender!=="customer"&&sender!=="support")||!customerId)return;
        const request={...next.entry,status:"sending" as const,attempts:next.entry.attempts+1};
        active=true;
        if(!supportOutbox.update(viewerId,next.key,request.requestId,current=>current===next.entry?request:current)){
          active=false;schedule();return;
        }
        void sendSupportThreadMessage(customerId,sender,viewerId,request).then(ack=>{
          supportOutbox.update(viewerId,next.key,request.requestId,current=>({...current,serverId:ack.id,createdAt:ack.created_at,status:"sent"}));
          if(disposed)return;
          void queryClient.invalidateQueries({queryKey:["support-chat",viewerId,sender,customerId]});
          if(sender==="support")void queryClient.invalidateQueries({queryKey:["support-inbox",viewerId]});
          const cleanup=window.setTimeout(()=>{
            cleanupTimers.delete(cleanup);
            supportOutbox.update(viewerId,next.key,request.requestId,current=>current.status==="sent"?null:current);
          },60_000);
          cleanupTimers.add(cleanup);
        },(error:unknown)=>{
          const delay=error instanceof SupportOutboxError&&error.retryable?supportRetryDelay(request.attempts,error.retryAfter):null;
          supportOutbox.update(viewerId,next.key,request.requestId,current=>delay===null?{...current,status:"failed"}:{...current,status:"queued",retryAt:Date.now()+delay});
        }).finally(()=>{active=false;schedule();});
      },Math.max(0,next.entry.retryAt-Date.now()));
    };
    const unsubscribe=supportOutbox.subscribe(schedule);
    const unsubscribeOnline=onlineManager.subscribe(schedule);
    schedule();
    return ()=>{disposed=true;window.clearTimeout(timer);cleanupTimers.forEach(id=>window.clearTimeout(id));unsubscribe();unsubscribeOnline();};
  },[viewerId,queryClient]);
}
