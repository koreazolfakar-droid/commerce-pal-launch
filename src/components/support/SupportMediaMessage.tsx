import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { SupportVoicePlayer } from "./SupportVoicePlayer";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { supportAttachmentKind } from "@/lib/supportAttachments";
import type { SupportMessage } from "@/lib/supportChat";
export type SupportMediaMeta={message_id:string;mime:string;size_bytes:number};
export function SupportMediaMessage({meta,customerId,sender,ar}:{meta:SupportMediaMeta;customerId:string;sender:SupportMessage["sender"];ar:boolean}){
  const [url,setUrl]=useState("");
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState(false);
  useEffect(()=>()=>{if(url)URL.revokeObjectURL(url);},[url]);
  const kind=supportAttachmentKind(meta.mime);
  async function load(){
    if(loading||!kind)return;
    setLoading(true);setError(false);
    try{
      const {data,error:failure}=await looseSupabase.rpc("read_support_media",{p_customer_id:customerId,p_sender:sender,p_message_id:meta.message_id});
      if(failure||!data||data.mime!==meta.mime||typeof data.base64!=="string"||data.base64.length>7100000)throw new Error("Attachment unavailable");
      const encoded=data.base64.replace(/\s/g,"");
      if(encoded.length>6990508)throw new Error("Attachment too large");
      const binary=atob(encoded);
      if(binary.length!==meta.size_bytes)throw new Error("Attachment size mismatch");
      const bytes=Uint8Array.from(binary,value=>value.charCodeAt(0));
      if(alive.current)setUrl(URL.createObjectURL(new Blob([bytes],{type:meta.mime})));
    }catch{if(alive.current)setError(true);}finally{if(alive.current)setLoading(false);}
  }
  const ext=({"image/jpeg":"jpg","image/png":"png","image/webp":"webp","application/pdf":"pdf","audio/webm":"webm","audio/ogg":"ogg","audio/mp4":"m4a"} as Record<string,string>)[meta.mime]||"bin";
  if(!kind)return null;
  return <div className="my-2 space-y-2 rounded-xl border border-border bg-card p-2 text-card-foreground">
    <p className="text-xs font-medium">{ar?"مرفق تم فحصه":"Scanned attachment"} · {Math.ceil(meta.size_bytes/1024)} KB</p>
    {!url?<button type="button" disabled={loading} onClick={()=>void load()} className="flex min-h-10 items-center gap-2 text-xs font-medium text-primary"><Download className="size-4"/>{loading?(ar?"جارٍ التحميل…":"Loading…"):(ar?"فتح المرفق":"Open attachment")}</button>:<>
      {kind==="image"&&<img src={url} alt={ar?"صورة مرفقة":"Attached image"} className="max-h-48 w-full rounded-lg object-contain"/>}
      {kind==="voice"&&<SupportVoicePlayer url={url} ar={ar}/>}
      <a href={url} download={"space-call-attachment."+ext} className="inline-flex min-h-10 items-center gap-2 text-xs font-medium text-primary"><Download className="size-4"/>{ar?"تنزيل الملف":"Download file"}</a>
    </>}
    {error&&<p role="alert" className="text-xs text-destructive">{ar?"تعذر تحميل المرفق.":"Could not load attachment."}</p>}
  </div>;
}
