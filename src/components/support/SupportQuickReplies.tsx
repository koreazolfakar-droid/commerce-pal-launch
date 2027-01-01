import { useState } from "react";
import { useMutation,useQuery,useQueryClient } from "@tanstack/react-query";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { Pencil,Trash2,Plus } from "lucide-react";
type Reply={id:string;body:string};
export function SupportQuickReplies({viewerId,ar,defaults,disabled,onPick}:{viewerId:string;ar:boolean;defaults:string[];disabled:boolean;onPick:(text:string)=>void}) {
 const locale=ar?"ar":"en",key=["support-quick-replies",viewerId,locale];
 const client=useQueryClient();
 const [editing,setEditing]=useState<string|null>(null),[body,setBody]=useState("");
 const list=useQuery<{available:boolean;rows:Reply[]}>({queryKey:key,enabled:Boolean(viewerId),gcTime:0,retry:false,queryFn:async()=>{
   const {data,error}=await looseSupabase.rpc("support_quick_replies",{p_action:"list",p_locale:locale});
   if(error?.code==="PGRST202")return {available:false,rows:[]};
   if(error)throw new Error("Quick replies unavailable");
   return {available:true,rows:(data??[]) as Reply[]};
 }});
 const mutation=useMutation({mutationFn:async (args:{action:"save"|"delete";id:string|null;body?:string})=>{
   const {error}=await looseSupabase.rpc("support_quick_replies",{p_action:args.action,p_id:args.id||null,p_locale:locale,p_body:args.body??null});
   if(error)throw new Error("Could not update quick reply");
 },onSuccess:()=>{setEditing(null);setBody("");void client.invalidateQueries({queryKey:key});}});
 return <div className="grid max-h-52 gap-1 overflow-y-auto rounded-xl border border-border bg-background p-2">
   {defaults.map(reply=><button key={reply} type="button" disabled={disabled} onClick={()=>onPick(reply)} className="min-h-9 rounded-lg px-2 py-2 text-start text-xs hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">{reply}</button>)}
   {list.data?.rows.map(reply=><div key={reply.id} className="flex items-center gap-1"><button type="button" disabled={disabled} onClick={()=>onPick(reply.body)} className="min-h-9 min-w-0 flex-1 break-words rounded-lg px-2 py-2 text-start text-xs hover:bg-muted">{reply.body}</button><button type="button" disabled={mutation.isPending} aria-label={ar?"تعديل الرد":"Edit reply"} onClick={()=>{mutation.reset();setEditing(reply.id);setBody(reply.body);}} className="grid size-9 place-items-center rounded-lg hover:bg-muted"><Pencil className="size-3.5"/></button><button type="button" disabled={mutation.isPending} aria-label={ar?"حذف الرد":"Delete reply"} onClick={()=>{if(window.confirm(ar?"حذف هذا الرد الجاهز؟":"Delete this saved reply?"))mutation.mutate({action:"delete",id:reply.id});}} className="grid size-9 place-items-center rounded-lg text-destructive hover:bg-muted"><Trash2 className="size-3.5"/></button></div>)}
   {list.isError && <button type="button" onClick={()=>void list.refetch()} className="min-h-9 text-xs text-destructive underline">{ar?"تعذر تحميل الردود المحفوظة. إعادة المحاولة":"Could not load saved replies. Retry"}</button>}
   {list.data?.available && editing===null && <button type="button" onClick={()=>{mutation.reset();setEditing("");setBody("");}} className="flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary"><Plus className="size-4"/>{ar?"رد جاهز جديد":"New saved reply"}</button>}
   {editing!==null && <div className="space-y-1 border-t border-border p-1"><textarea autoFocus value={body} maxLength={300} onChange={event=>setBody(event.target.value)} aria-label={ar?"نص الرد الجاهز":"Saved reply text"} className="min-h-16 w-full resize-none rounded-lg border border-input bg-card p-2 text-sm"/><p className="text-xs text-muted-foreground">{ar?"استخدم نصاً عاماً دون بيانات زبائن.":"Use generic text without customer details."}</p><div className="flex gap-2"><button type="button" disabled={!body.trim()||mutation.isPending} onClick={()=>mutation.mutate({action:"save",id:editing,body:body.trim()})} className="min-h-9 rounded-lg bg-primary px-3 text-xs text-primary-foreground">{ar?"حفظ الرد":"Save reply"}</button><button type="button" disabled={mutation.isPending} onClick={()=>{setEditing(null);setBody("");mutation.reset();}} className="min-h-9 text-xs underline">{ar?"إلغاء":"Cancel"}</button></div></div>}
   {mutation.isError && <p role="alert" className="text-xs text-destructive">{ar?"تعذر حفظ التعديل. تحقق من الصلاحيات أو حد الردود (20).":"Could not update reply. Check access or the 20-reply limit."}</p>}
 </div>;
}
