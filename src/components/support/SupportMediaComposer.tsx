import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Mic, Paperclip, Square, X } from "lucide-react";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { SUPPORT_ATTACHMENT_ACCEPT, SUPPORT_VOICE_MAX_MS, supportAttachmentKind, supportVoiceMimeType, validateSupportAttachment } from "@/lib/supportAttachments";
import type { SupportMessage } from "@/lib/supportChat";

function toBase64(file: Blob): Promise<string> {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result.split(",")[1] ?? "") : reject(new Error("Invalid file"));
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}
export function SupportMediaComposer({customerId, viewerId, sender, ar, disabled}: {customerId:string; viewerId:string; sender:SupportMessage["sender"]; ar:boolean; disabled:boolean}) {
  const ready = useQuery({
    queryKey:["support-media-available",viewerId], gcTime:0, retry:false,
    queryFn:async () => { const {data,error} = await looseSupabase.rpc("support_media_available"); if(error) throw new Error(error.message); return data === true; },
  });
  const [file,setFile] = useState<File|null>(null);
  const [preview,setPreview] = useState("");
  const [recording,setRecording] = useState(false);
  const [working,setWorking] = useState(false);
  const [notice,setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder|null>(null);
  const stream = useRef<MediaStream|null>(null);
  const timer = useRef<number|undefined>(undefined);
  const alive = useRef(true);
  const busy = useRef(false);
  function stopRecording() {
    window.clearTimeout(timer.current);
    if(recorder.current?.state === "recording") recorder.current.stop();
    stream.current?.getTracks().forEach(track=>track.stop());
    stream.current = null;
    setRecording(false);
  }
  useEffect(() => {
    alive.current = true;
    return () => { alive.current=false; window.clearTimeout(timer.current); if(recorder.current?.state === "recording"){ recorder.current.onstop=null; recorder.current.stop(); } stream.current?.getTracks().forEach(track=>track.stop()); };
  },[]);
  useEffect(() => {
    if(!file){setPreview("");return;}
    const url=URL.createObjectURL(file);
    setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  function selectFile(value: File | null) {
    if(!value) return;
    const invalid=validateSupportAttachment(value);
    if(invalid){setNotice(ar?"ملف غير صالح أو أكبر من 5MB.":"Unsupported, empty or larger than 5MB.");return;}
    setFile(value);setNotice("");
  }
  async function startRecording() {
    const mime=supportVoiceMimeType();
    if(!mime || busy.current || recording || disabled || !ready.data) return;
    busy.current=true;setWorking(true);setNotice("");
    try {
      const media=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!alive.current){media.getTracks().forEach(track=>track.stop());return;}
      stream.current=media;
      const next=new MediaRecorder(media,{mimeType:mime});
      recorder.current=next;
      const parts:Blob[]=[];
      next.ondataavailable=event=>{if(event.data.size)parts.push(event.data);};
      next.onstop=()=>{if(alive.current){selectFile(new File(parts,"voice-note",{type:next.mimeType.split(";")[0]}));setRecording(false);}stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;};
      next.onerror=()=>{stopRecording();setNotice(ar?"تعذر تسجيل الصوت.":"Could not record audio.");};
      next.start();setRecording(true);
      timer.current=window.setTimeout(stopRecording,SUPPORT_VOICE_MAX_MS);
    }catch{stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;if(alive.current)setNotice(ar?"تعذر الوصول إلى الميكروفون.":"Microphone unavailable.");}
    finally{busy.current=false;if(alive.current)setWorking(false);}
  }
  async function upload() {
    if(!file || busy.current || recording || disabled || !ready.data || validateSupportAttachment(file))return;
    busy.current=true;setWorking(true);setNotice("");
    try{
      const {error}=await looseSupabase.rpc("queue_support_media",{p_customer_id:customerId,p_sender:sender,p_mime:file.type.split(";")[0].toLowerCase(),p_base64:await toBase64(file)});
      if(error)throw new Error(error.message);
      if(alive.current){setFile(null);setNotice(ar?"تم استلام المرفق للفحص الأمني. لم يُرسل بعد.":"Attachment received for security scanning. Not sent yet.");}
    }catch{if(alive.current)setNotice(ar?"تعذر رفع المرفق.":"Could not queue attachment.");}
    finally{busy.current=false;if(alive.current)setWorking(false);}
  }
  if(!ready.data)return null;
  const kind=file?supportAttachmentKind(file.type):null;
  return <div className="space-y-2">
    <div className="flex items-center gap-2">
      <input ref={input} type="file" hidden accept={SUPPORT_ATTACHMENT_ACCEPT} onChange={event=>{selectFile(event.target.files?.[0]??null);event.target.value="";}}/>
      <button type="button" disabled={disabled||working||recording} onClick={()=>input.current?.click()} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-2 text-xs"><Paperclip className="size-4"/>{ar?"مرفق":"Attachment"}</button>
      <button type="button" disabled={disabled||working} onClick={()=>recording?stopRecording():void startRecording()} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-2 text-xs">{recording?<Square className="size-4"/>:<Mic className="size-4"/>}{recording?(ar?"إيقاف":"Stop"):(ar?"تسجيل صوت":"Voice note")}</button>
    </div>
    {file&&<div className="space-y-2 rounded-xl border border-border p-2"><div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{(file.size/1024).toFixed(0)} KB · {file.type}</p><button type="button" disabled={working} aria-label={ar?"إزالة المرفق":"Remove attachment"} onClick={()=>setFile(null)} className="grid size-9 place-items-center rounded-lg"><X className="size-4"/></button></div>{preview&&kind==="image"&&<img src={preview} alt={ar?"معاينة المرفق":"Attachment preview"} className="max-h-28 rounded-lg object-contain"/>}{preview&&kind==="voice"&&<audio controls src={preview} className="max-w-full"/>}<button type="button" disabled={disabled||working||recording} onClick={()=>void upload()} className="min-h-10 rounded-lg bg-primary px-3 text-xs text-primary-foreground disabled:opacity-50">{ar?"رفع للفحص":"Upload for scanning"}</button></div>}
    {notice&&<p role="status" className="text-xs text-muted-foreground">{notice}</p>}
  </div>;
}
