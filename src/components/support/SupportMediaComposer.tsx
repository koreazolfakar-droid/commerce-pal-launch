import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, ImagePlus, Mic, Paperclip, Pause, Play, Square, X } from "lucide-react";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { SUPPORT_ATTACHMENT_ACCEPT, SUPPORT_VOICE_MAX_MS, supportAttachmentKind, supportVoiceMimeType, validateSupportAttachment } from "@/lib/supportAttachments";
import type { SupportMessage } from "@/lib/supportChat";
import { SupportVoicePlayer } from "./SupportVoicePlayer";

// Bandwidth optimization only; the server must still validate and scan the upload.
async function optimizePhoto(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 12 * 1024 * 1024 || typeof createImageBitmap !== "function") return file;
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 24_000_000) throw new Error("Image dimensions too large");
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size <= 768 * 1024) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.84));
    return blob && blob.type === "image/jpeg" && blob.size > 0 && blob.size < file.size ? new File([blob], "support-photo.jpg", { type: "image/jpeg" }) : file;
  } finally { bitmap.close(); }
}
function toBase64(file: Blob): Promise<string> {
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result.split(",")[1] ?? "") : reject(new Error("Invalid file"));
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}
export function SupportMediaComposer({customerId, viewerId, sender, ar, disabled, actionsOpen = true}: {customerId:string; viewerId:string; sender:SupportMessage["sender"]; ar:boolean; disabled:boolean; actionsOpen?:boolean}) {
  const queryClient = useQueryClient();
  const [queuedId,setQueuedId] = useState("");
  const resumeKey=["support-media-resume",viewerId,customerId,sender] as const;
  const ready = useQuery({
    queryKey:["support-media-available",viewerId], gcTime:0, retry:false,
    queryFn:async () => { const {data,error} = await looseSupabase.rpc("support_media_available"); if(error) throw new Error(error.message); return data === true; },
  });
  // Only look for a resumable upload once media is confirmed available; while it is
  // disabled there is nothing to resume, so skip one RPC per thread open.
  const resume=useQuery<string|null>({queryKey:resumeKey,enabled:Boolean(viewerId&&customerId)&&ready.data===true,gcTime:0,retry:false,queryFn:async({signal})=>{
    const {data,error}=await looseSupabase.rpc("resume_support_media",{p_customer_id:customerId,p_sender:sender}).abortSignal(signal);
    if(error?.code==="PGRST202")return null;
    if(error)throw new Error(error.message);
    return typeof data==="string"?data:null;
  }});
  const queued = useQuery({
    queryKey:["support-media-queue",viewerId,customerId,sender,queuedId],enabled:Boolean(queuedId),gcTime:0,retry:false,
    queryFn:async()=>{const {data,error}=await looseSupabase.rpc("support_media_queue_status",{p_customer_id:customerId,p_sender:sender,p_id:queuedId});if(error)throw new Error(error.message);return data as string|null;},
    refetchInterval:q=>q.state.data==="pending"||q.state.data===undefined?3000:false,
  });
  const [file,setFile] = useState<File|null>(null);
  const [preview,setPreview] = useState("");
  const [recording,setRecording] = useState(false);
  const [paused,setPaused] = useState(false);
  const [elapsed,setElapsed] = useState(0);
  const recordedMs = useRef(0);
  const resumedAt = useRef<number | null>(null);
  const [working,setWorking] = useState(false);
  const [notice,setNotice] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [preparing,setPreparing] = useState(false);
  const [unavailableOpen,setUnavailableOpen] = useState(false);
  const recorder = useRef<MediaRecorder|null>(null);
  const stream = useRef<MediaStream|null>(null);
  const timer = useRef<number|undefined>(undefined);
  const alive = useRef(true);
  const busy = useRef(false);
  useEffect(()=>{if(!queuedId && !file && !recording && !working && !preparing && resume.data) setQueuedId(resume.data);},[resume.data,queuedId,file,recording,working,preparing]);
  function clearQueued(){
    queryClient.setQueryData(resumeKey,null);setQueuedId("");
    void queryClient.invalidateQueries({queryKey:resumeKey,exact:true});
  }
  function stopRecording(cancel = false) {
    window.clearTimeout(timer.current);
    const current = recorder.current;
    if (current && current.state !== "inactive") {
      busy.current = true;
      setWorking(true);
      if (cancel) current.onstop = () => {
        if (alive.current) { setWorking(false); setRecording(false); setPaused(false); }
        busy.current = false;
        recorder.current = null;
      };
      current.stop();
    }
    stream.current?.getTracks().forEach(track=>track.stop());
    stream.current = null;
    resumedAt.current = null;
    setRecording(false);
    setPaused(false);
  }
  function togglePause() {
    const current = recorder.current;
    if (!current || busy.current || disabled) return;
    try {
      if (current.state === "recording") {
        current.pause();
        recordedMs.current += performance.now() - (resumedAt.current ?? performance.now());
        resumedAt.current = null;
        setPaused(true);
      } else if (current.state === "paused") {
        current.resume();
        resumedAt.current = performance.now();
        setPaused(false);
      }
    } catch { stopRecording(true); setNotice(ar ? "تعذر استكمال التسجيل." : "Could not resume recording."); }
  }
  useEffect(() => {
    if (!recording) return;
    const tick = () => setElapsed(Math.floor((recordedMs.current + (resumedAt.current === null ? 0 : performance.now() - resumedAt.current)) / 1000));
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [recording]);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current=false; window.clearTimeout(timer.current); if(recorder.current && recorder.current.state !== "inactive"){ recorder.current.onstop=null; recorder.current.stop(); } stream.current?.getTracks().forEach(track=>track.stop()); };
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
  async function selectPhoto(value: File | null) {
    if (!value || busy.current || disabled || !ready.data || queuedId) return;
    if (!/^image\/(jpeg|png|webp)$/.test(value.type) || value.size <= 0 || value.size > 12 * 1024 * 1024) {
      setNotice(ar ? "اختر صورة JPG أو PNG أو WebP حتى 12MB." : "Choose a JPG, PNG or WebP image up to 12MB."); return;
    }
    busy.current=true;setPreparing(true);setNotice("");
    try { const photo = await optimizePhoto(value); if(alive.current) selectFile(photo); }
    catch { if(alive.current) setNotice(ar ? "تعذرت معالجة الصورة. اختر صورة أخرى." : "Could not prepare the image. Choose another photo."); }
    finally { busy.current=false; if(alive.current)setPreparing(false); }
  }
  async function startRecording() {
    const mime=supportVoiceMimeType();
    if(busy.current || recording || disabled || !ready.data) return;
    if(!mime){setNotice(ar?"التسجيل الصوتي غير مدعوم في هذا المتصفح.":"Voice recording is not supported in this browser.");return;}
    busy.current=true;setWorking(true);setNotice("");
    try {
      const media=await navigator.mediaDevices.getUserMedia({audio:true});
      if(!alive.current){media.getTracks().forEach(track=>track.stop());return;}
      stream.current=media;
      const next=new MediaRecorder(media,{mimeType:mime});
      recorder.current=next;
      const parts:Blob[]=[];
      next.ondataavailable=event=>{if(event.data.size)parts.push(event.data);};
      next.onstop=()=>{window.clearTimeout(timer.current);resumedAt.current=null;if(alive.current){selectFile(new File(parts,"voice-note",{type:next.mimeType.split(";")[0]}));setRecording(false);setPaused(false);setWorking(false);}busy.current=false;recorder.current=null;stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;};
      next.onerror=()=>{stopRecording(true);setNotice(ar?"تعذر تسجيل الصوت.":"Could not record audio.");};
      recordedMs.current=0;resumedAt.current=performance.now();setElapsed(0);setPaused(false);
      next.start();setRecording(true);
      timer.current=window.setTimeout(()=>stopRecording(),SUPPORT_VOICE_MAX_MS);
    }catch(error){stream.current?.getTracks().forEach(track=>track.stop());stream.current=null;recorder.current=null;resumedAt.current=null;
      if(alive.current){
        const denied = error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError");
        setNotice(denied ? (ar?"إذن الميكروفون مرفوض. تحقق من إعدادات المتصفح.":"Microphone permission denied. Check your browser settings.") : (ar?"تعذر الوصول إلى الميكروفون.":"Microphone unavailable."));
      }
    }
    finally{busy.current=false;if(alive.current)setWorking(false);}
  }
  async function upload() {
    if(!file || busy.current || recording || disabled || !ready.data || validateSupportAttachment(file))return;
    busy.current=true;setWorking(true);setNotice("");
    try{
      const {data,error}=await looseSupabase.rpc("queue_support_media",{p_customer_id:customerId,p_sender:sender,p_mime:file.type.split(";")[0].toLowerCase(),p_base64:await toBase64(file)});
      if(error)throw new Error(error.message);
      queryClient.setQueryData(resumeKey,String(data));
      if(alive.current){setFile(null);setQueuedId(String(data));setNotice(ar?"تم استلام المرفق للفحص الأمني. لم يُرسل بعد.":"Attachment received for security scanning. Not sent yet.");}
    }catch{if(alive.current)setNotice(ar?"تعذر رفع المرفق.":"Could not queue attachment.");}
    finally{busy.current=false;if(alive.current)setWorking(false);}
  }
  async function publish(){
    if(!queuedId || queued.data!=="approved" || busy.current || disabled || !ready.data)return;
    busy.current=true;setWorking(true);
    try{
      const {error}=await looseSupabase.rpc("publish_support_media",{p_customer_id:customerId,p_sender:sender,p_id:queuedId});
      if(error)throw new Error(error.message);
      if(alive.current){clearQueued();setNotice(ar?"تم إرسال المرفق.":"Attachment sent.");void queryClient.invalidateQueries({queryKey:["support-chat",viewerId,sender,customerId,0]});}
    }catch{if(alive.current)setNotice(ar?"تعذر إرسال المرفق.":"Could not send attachment.");}
    finally{busy.current=false;if(alive.current)setWorking(false);}
  }
  if(!ready.data && !queuedId)return actionsOpen ? <div className="flex items-center gap-2">
    <button type="button" aria-expanded={unavailableOpen} onClick={()=>setUnavailableOpen(value=>!value)} className="flex min-h-9 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs text-muted-foreground"><ImagePlus className="size-4" aria-hidden="true"/>{ar?"إرسال صورة":"Send photo"}</button>
    {sender==="customer" && <button type="button" data-testid="support-camera-unavailable" disabled={disabled} onClick={()=>setUnavailableOpen(true)} className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs text-muted-foreground"><Camera className="size-4" aria-hidden="true"/>{ar?"الكاميرا":"Camera"}</button>}
    {unavailableOpen&&<p role="status" className="text-xs text-muted-foreground">{ready.isPending?(ar?"جارٍ التحقق من توفر المرفقات…":"Checking attachment availability…"):(ar?"إرسال الصور غير متاح حالياً.":"Photo sharing is currently unavailable.")}</p>}
  </div> : null;
  const kind=file?supportAttachmentKind(file.type):null;
  if (!actionsOpen && !file && !queuedId && !notice && !recording && !working && !preparing) return null;
  return <div className="space-y-2">
    <div className={(actionsOpen || recording || working || preparing) ? "flex flex-wrap items-center gap-1.5" : "hidden"}>
      {sender==="customer" && <>
        <input ref={cameraInput} data-testid="support-camera-input" type="file" hidden accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event=>{void selectPhoto(event.target.files?.[0]??null);event.target.value="";}}/>
        <button type="button" data-testid="support-camera-capture" disabled={disabled||!ready.data||resume.isPending||working||preparing||recording||Boolean(queuedId)} onClick={()=>cameraInput.current?.click()} className="flex min-h-11 items-center gap-1.5 rounded-full bg-primary/10 px-3 text-xs font-semibold text-primary disabled:opacity-50"><Camera className="size-4" aria-hidden="true"/>{ar?"الكاميرا":"Camera"}</button>
      </>}
      <input ref={photoInput} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={event=>{void selectPhoto(event.target.files?.[0]??null);event.target.value="";}}/>
      <button type="button" data-testid="support-photo-picker" disabled={disabled||!ready.data||resume.isPending||working||preparing||recording||Boolean(queuedId)} onClick={()=>photoInput.current?.click()} className="flex min-h-10 items-center gap-1.5 rounded-full bg-primary/10 px-3 text-xs font-semibold text-primary disabled:opacity-50"><ImagePlus className="size-4" aria-hidden="true"/>{preparing?(ar?"تحضير الصورة…":"Preparing…"):(ar?"صورة":"Photo")}</button>
      <input ref={input} type="file" hidden accept={SUPPORT_ATTACHMENT_ACCEPT} onChange={event=>{selectFile(event.target.files?.[0]??null);event.target.value="";}}/>
      <button type="button" disabled={disabled||!ready.data||resume.isPending||working||preparing||recording||Boolean(queuedId)} onClick={()=>input.current?.click()} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-2 text-xs"><Paperclip className="size-4"/>{ar?"مرفق":"Attachment"}</button>
      <button type="button" disabled={disabled||!ready.data||resume.isPending||working||preparing||Boolean(queuedId)} onClick={()=>recording?stopRecording():void startRecording()} className="flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-2 text-xs">{recording?<Square className="size-4"/>:<Mic className="size-4"/>}{recording?(ar?"إيقاف":"Stop"):(ar?"تسجيل صوت":"Voice note")}</button>
    </div>
    {recording && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-2" data-testid="support-voice-recording"><span role="status" className="min-w-12 text-sm font-semibold tabular-nums">{Math.floor(elapsed/60)}:{String(elapsed%60).padStart(2,"0")}</span><button type="button" disabled={disabled||working} onClick={togglePause} className="flex min-h-10 items-center gap-1 rounded-lg border border-border px-2 text-xs">{paused?<Play className="size-4"/>:<Pause className="size-4"/>}{paused?(ar?"استكمال":"Resume"):(ar?"إيقاف مؤقت":"Pause")}</button><button type="button" onClick={()=>stopRecording(true)} className="min-h-10 px-2 text-xs text-destructive">{ar?"إلغاء التسجيل":"Cancel recording"}</button></div>}
    {file&&<div className="space-y-2 rounded-xl border border-border p-2"><div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{(file.size/1024).toFixed(0)} KB · {file.type}</p><button type="button" disabled={working} aria-label={ar?"إزالة المرفق":"Remove attachment"} onClick={()=>setFile(null)} className="grid size-9 place-items-center rounded-lg"><X className="size-4"/></button></div>{preview&&kind==="image"&&<img data-testid="support-photo-preview" src={preview} alt={ar?"معاينة المرفق":"Attachment preview"} className="max-h-44 w-full rounded-lg object-contain"/>}{preview&&kind==="voice"&&<SupportVoicePlayer url={preview} ar={ar}/>}<button type="button" disabled={disabled||working||preparing||recording} onClick={()=>void upload()} className="min-h-10 rounded-lg bg-primary px-3 text-xs text-primary-foreground disabled:opacity-50">{ar?"رفع للفحص":"Upload for scanning"}</button></div>}
    {queuedId&&<div className="space-y-1 rounded-lg border border-border p-2 text-xs">{queued.isError?(ar?"تعذر معرفة حالة الفحص.":"Could not check scan status."):queued.data==="approved"?(ar?"اكتمل الفحص، يمكنك الإرسال.":"Scan complete. Ready to send."):queued.data==="rejected"?(ar?"تم رفض الملف أثناء الفحص.":"File rejected by scanning."):queued.data==="sent"?(ar?"تم الإرسال.":"Sent."):queued.data===null?(ar?"المرفق غير متاح.":"Attachment unavailable."):(ar?"بانتظار الفحص الأمني…":"Waiting for security scan…")}{queued.data==="approved"&&<button type="button" disabled={working||disabled||!ready.data} onClick={()=>void publish()} className="block min-h-10 rounded-lg bg-primary px-3 text-primary-foreground">{ar?"إرسال المرفق":"Send attachment"}</button>}{queued.isError&&<button type="button" onClick={()=>void queued.refetch()} className="block min-h-9 underline">{ar?"إعادة التحقق":"Retry"}</button>}{(queued.data==="rejected"||queued.data==="sent"||queued.data===null)&&<button type="button" onClick={()=>{clearQueued();setNotice("");}} className="block min-h-9 underline">{ar?"إغلاق":"Dismiss"}</button>}</div>}
    {queuedId && !ready.data && <p role="status" className="text-xs text-muted-foreground">{ar?"خدمة الفحص غير جاهزة حالياً. سيبقى المرفق معلّقاً.":"Scanning service unavailable. Your attachment remains queued."}</p>}
    {resume.isError && actionsOpen && <button type="button" onClick={()=>void resume.refetch()} className="min-h-9 text-xs text-destructive underline">{ar?"تعذر استعادة المرفقات المعلّقة. إعادة المحاولة":"Could not restore queued attachments. Retry"}</button>}
    {notice&&<p role="status" className="text-xs text-muted-foreground">{notice}</p>}
  </div>;
}
