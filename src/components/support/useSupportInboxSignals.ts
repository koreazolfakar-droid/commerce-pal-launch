import { useEffect,useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Only metadata signals are subscribed to; RLS gates access to staff. */
export function useSupportInboxSignals(viewerId:string) {
 const queryClient=useQueryClient();
 const [connected,setConnected]=useState(false);
 useEffect(()=>{
   if(!viewerId)return;
   let active=true,timer:number|undefined;
   const refresh=()=>{
     if(!active||timer!==undefined)return;
     timer=window.setTimeout(()=>{
       timer=undefined;
       if(!active)return;
       void queryClient.invalidateQueries({queryKey:["support-inbox",viewerId]});
       void queryClient.invalidateQueries({queryKey:["support-unread",viewerId]});
     },250);
   };
   const filter={schema:"public",table:"store_support_signals"};
   const channel=supabase.channel("support-inbox-signals:"+viewerId)
     .on("postgres_changes",{...filter,event:"INSERT"},refresh)
     .on("postgres_changes",{...filter,event:"UPDATE"},refresh)
     .subscribe(status=>{
       if(!active)return;
       setConnected(status==="SUBSCRIBED");
       if(status==="SUBSCRIBED")refresh();
     });
   return ()=>{active=false;window.clearTimeout(timer);void supabase.removeChannel(channel);};
 },[viewerId,queryClient]);
 return connected;
}
