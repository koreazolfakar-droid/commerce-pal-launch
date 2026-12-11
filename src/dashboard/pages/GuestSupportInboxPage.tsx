import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type GuestCase = { id: string; support_id: string; status: string; contact: { name: string; phone: string; email: string }; created_at: string; approved_at: string | null };
type GuestMessage = { id: string; sender: "guest" | "support"; body: string; created_at: string };
type RpcClient = { rpc: (name: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
const db = supabase as unknown as RpcClient;

export default function GuestSupportInboxPage() {
  const [cases, setCases] = useState<GuestCase[]>([]);
  const [selected, setSelected] = useState("");
  const [messages, setMessages] = useState<GuestMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadCases = useCallback(async () => {
    const { data, error: rpcError } = await db.rpc("list_guest_support_cases", { p_limit: 50 });
    if (rpcError) throw rpcError;
    setCases(Array.isArray(data) ? data as GuestCase[] : []);
  }, []);

  const loadMessages = useCallback(async (caseId: string) => {
    if (!caseId) { setMessages([]); return; }
    const { data, error: rpcError } = await db.rpc("get_guest_support_case_messages", { p_case_id: caseId, p_limit: 100 });
    if (rpcError) throw rpcError;
    setMessages(Array.isArray(data) ? data as GuestMessage[] : []);
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try { await loadCases(); if (active) setError(""); }
      catch { if (active) setError("تعذّر تحميل صندوق دعم الضيوف. تأكد من صلاحية الموظف والتحقق متعدد العوامل."); }
    };
    void run();
    const timer = window.setInterval(() => void run(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [loadCases]);

  useEffect(() => {
    let active = true;
    if (!selected) { setMessages([]); return; }
    const run = async () => {
      try { await loadMessages(selected); if (active) setError(""); }
      catch { if (active) setError("تعذّر تحميل المحادثة أو لا توجد موافقة بعد."); }
    };
    void run();
    const timer = window.setInterval(() => void run(), 8000);
    return () => { active = false; window.clearInterval(timer); };
  }, [selected, loadMessages]);

  const moderate = async (action: "approve" | "reject" | "block") => {
    if (!selected) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: rpcError } = await db.rpc("moderate_guest_support_case", { p_case_id: selected, p_action: action });
      if (rpcError) throw rpcError;
      await loadCases();
      if (action !== "approve") setMessages([]);
      setNotice(action === "approve" ? "تمت الموافقة؛ أصبحت المحادثة متاحة." : action === "reject" ? "تم رفض الطلب." : "تم حظر الطلب.");
    } catch { setError("تعذّر تنفيذ الإجراء. قد تحتاج إلى جلسة موظف مع MFA/step-up سارية."); }
    finally { setBusy(false); }
  };

  const sendReply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !draft.trim()) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const { error: rpcError } = await db.rpc("reply_guest_support_case", { p_case_id: selected, p_body: draft.trim() });
      if (rpcError) throw rpcError;
      setDraft("");
      await loadMessages(selected);
      setNotice("تم إرسال الرد.");
    } catch { setError("تعذّر إرسال الرد. تحقق من صلاحية الموظف وحالة الطلب."); }
    finally { setBusy(false); }
  };

  const current = cases.find(item => item.id === selected);
  return <main className="space-y-5 p-4 md:p-6" dir="rtl">
    <header><p className="text-xs font-semibold text-primary">SPACE CALL · CUSTOMER CARE</p><h1 className="mt-1 text-2xl font-bold">طلبات دعم الضيوف</h1><p className="mt-1 text-sm text-muted-foreground">صندوق منفصل عن محادثات العملاء المسجلين. كل إجراء محمي بصلاحيات الموظفين وMFA/step-up من الخادم.</p></header>
    {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-primary/10 p-3 text-sm">{notice}</p>}
    <div className="grid gap-4 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.5fr)]">
      <section className="space-y-2 rounded-xl border p-3">
        <div className="flex items-center justify-between"><h2 className="font-semibold">كل الطلبات</h2><button type="button" onClick={() => void loadCases()} className="text-xs text-primary">تحديث</button></div>
        {cases.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">لا توجد طلبات أو لا تملك صلاحية الوصول.</p>}
        {cases.map(item => <button key={item.id} type="button" onClick={() => setSelected(item.id)} aria-pressed={selected === item.id} className={"w-full rounded-lg border p-3 text-start " + (selected === item.id ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50")}>
          <span className="flex items-center justify-between gap-2"><strong className="font-mono text-xs" dir="ltr">{item.support_id}</strong><span className="text-[11px] text-muted-foreground">{item.status}</span></span>
          <span className="mt-1 block text-sm font-medium">{item.contact?.name ?? "Guest"}</span>
          <span className="mt-1 block text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString("ar-LB")}</span>
        </button>)}
      </section>
      <section className="min-w-0 space-y-4 rounded-xl border p-3 md:p-4">
        {!current ? <p className="py-12 text-center text-sm text-muted-foreground">اختر طلباً لعرض تفاصيله وإدارته.</p> : <>
          <div><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">{current.contact.name}</h2><span className="rounded-full bg-muted px-3 py-1 text-xs">{current.status}</span></div>
            <dl className="mt-3 grid gap-2 rounded-lg bg-muted/40 p-3 text-sm sm:grid-cols-2"><div><dt className="text-xs text-muted-foreground">الهاتف</dt><dd dir="ltr" className="text-start">{current.contact.phone}</dd></div><div><dt className="text-xs text-muted-foreground">البريد</dt><dd dir="ltr" className="break-all text-start">{current.contact.email}</dd></div><div><dt className="text-xs text-muted-foreground">Support ID</dt><dd dir="ltr" className="font-mono">{current.support_id}</dd></div><div><dt className="text-xs text-muted-foreground">تاريخ الطلب</dt><dd>{new Date(current.created_at).toLocaleString("ar-LB")}</dd></div></dl>
          </div>
          <div className="flex flex-wrap gap-2">
            <button disabled={busy || current.status !== "pending"} onClick={() => void moderate("approve")} className="min-h-10 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground disabled:opacity-40">موافقة وفتح المحادثة</button>
            <button disabled={busy || !["pending","approved"].includes(current.status)} onClick={() => void moderate("reject")} className="min-h-10 rounded-lg border px-3 text-sm disabled:opacity-40">رفض</button>
            <button disabled={busy || !["pending","approved"].includes(current.status)} onClick={() => void moderate("block")} className="min-h-10 rounded-lg border border-destructive/40 px-3 text-sm text-destructive disabled:opacity-40">حظر</button>
          </div>
          {current.status === "approved" ? <>
            <div className="max-h-[50vh] space-y-2 overflow-y-auto rounded-lg bg-muted/30 p-3" aria-live="polite">
              {messages.length === 0 && <p className="text-center text-sm text-muted-foreground">لا توجد رسائل بعد.</p>}
              {messages.map(message => <article key={message.id} className={"max-w-[90%] rounded-xl p-3 text-sm " + (message.sender === "support" ? "me-auto bg-primary text-primary-foreground" : "ms-auto bg-background border")}><p className="whitespace-pre-wrap break-words">{message.body}</p><time className="mt-1 block text-[10px] opacity-70">{new Date(message.created_at).toLocaleString("ar-LB")}</time></article>)}
            </div>
            <form onSubmit={sendReply} className="flex gap-2"><textarea required maxLength={2000} value={draft} onChange={event => setDraft(event.target.value)} rows={2} placeholder="اكتب رد فريق الدعم…" className="min-w-0 flex-1 rounded-lg border bg-background p-3 text-sm"/><button disabled={busy || !draft.trim()} className="min-h-12 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-40">إرسال</button></form>
          </> : <p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">المحادثة غير متاحة قبل الموافقة. لا يتم عرض محتوى الرسائل للحالات الأخرى.</p>}
        </>}
      </section>
    </div>
  </main>;
}
