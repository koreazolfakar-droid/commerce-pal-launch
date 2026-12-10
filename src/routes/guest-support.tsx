import { useCallback, useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { createEphemeralPasskeyClient, supabase } from "@/integrations/supabase/client";
import { StoreLayout } from "@/components/StoreLayout";

export const Route = createFileRoute("/guest-support")({ component: GuestSupportPage });

type GuestMessage = { id: string; sender: "guest" | "support"; body: string; created_at: string };
type GuestSession = { supportId: string; sessionToken?: string; expiresAt: string; claimed?: boolean };

type GuestTurnstileApi = {
  render: (container: HTMLElement, options: { sitekey: string; callback: (token: string) => void; "expired-callback"?: () => void; "error-callback"?: () => void }) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
};
const getGuestTurnstile = () => (window as unknown as { turnstile?: GuestTurnstileApi }).turnstile;

type GuestRpcResult = { data: unknown; error: { message: string } | null };
type GuestRpcClient = { rpc: (name: string, args: Record<string, unknown>) => PromiseLike<GuestRpcResult> };
const accountRpc = supabase as unknown as GuestRpcClient;
const guestRpc = (client: ReturnType<typeof createEphemeralPasskeyClient> | null): GuestRpcClient => {
  if (!client) throw new Error("Guest support client is not initialized.");
  return client as unknown as GuestRpcClient;
};

const STORAGE_KEY = "space-call-guest-support-session-v1";
const SITE_KEY = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? "";

function readSavedSession(): GuestSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as GuestSession;
    return typeof value.supportId === "string" && (value.claimed === true || value.supportId.length >= 8) ? value : null;
  } catch { return null; }
}

function GuestSupportPage() {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [supportId, setSupportId] = useState("");
  const [sessionToken, setSessionToken] = useState("");
  const [showSessionSecret, setShowSessionSecret] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [status, setStatus] = useState("");
  const [verifiedAccountEmail, setVerifiedAccountEmail] = useState("");
  const [claimed, setClaimed] = useState(false);
  const [messages, setMessages] = useState<GuestMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const captchaHost = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const client = useRef<ReturnType<typeof createEphemeralPasskeyClient> | null>(null);

  if (!client.current && typeof window !== "undefined") client.current = createEphemeralPasskeyClient();

  useEffect(() => {
    const saved = readSavedSession();
    if (saved) {
      setSupportId(saved.supportId);
      // Never restore a bearer credential from browser storage. Guests must re-enter\n      // the secret manually after a reload; the raw token remains memory-only.\n      setSessionToken("");
      setClaimed(saved.claimed === true);
    }
  }, []);

  // Reflect only the authenticated Supabase user's server-returned verified email.
  // This does not change the Google OAuth flow; it only enables the claim UI after
  // an existing sign-in session is restored or changes.
  useEffect(() => {
    let active = true;
    const syncVerifiedEmail = async () => {
      const { data, error } = await supabase.auth.getUser();
      if (!active) return;
      setVerifiedAccountEmail(!error && data.user?.email_confirmed_at ? (data.user.email ?? "").toLowerCase() : "");
    };
    void syncVerifiedEmail();
    // Supabase holds its auth lock while invoking onAuthStateChange callbacks.
    // Defer getUser() to a macrotask so it cannot re-enter the locked auth client.
    let authSyncTimer: number | undefined;
    const { data: listener } = supabase.auth.onAuthStateChange(() => {
      if (authSyncTimer !== undefined) window.clearTimeout(authSyncTimer);
      authSyncTimer = window.setTimeout(() => {
        authSyncTimer = undefined;
        void syncVerifiedEmail();
      }, 0);
    });
    return () => {
      active = false;
      if (authSyncTimer !== undefined) window.clearTimeout(authSyncTimer);
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!SITE_KEY || !captchaHost.current) return;
    let cancelled = false;
    const render = () => {
      const api = getGuestTurnstile();
      if (cancelled || !captchaHost.current || !api || widgetId.current) return;
      widgetId.current = api.render(captchaHost.current, {
        sitekey: SITE_KEY,
        callback: setCaptchaToken,
        "expired-callback": () => setCaptchaToken(""),
        "error-callback": () => setCaptchaToken(""),
      });
    };
    if (getGuestTurnstile()) render();
    else {
      const existing = document.querySelector<HTMLScriptElement>('script[data-guest-turnstile="true"]');
      if (existing) existing.addEventListener("load", render, { once: true });
      else {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.dataset.guestTurnstile = "true";
        script.addEventListener("load", render, { once: true });
        document.head.appendChild(script);
      }
    }
    return () => { cancelled = true; if (widgetId.current) getGuestTurnstile()?.remove(widgetId.current); widgetId.current = null; };
  }, []);

  const saveSession = (value: GuestSession) => {
    // Persist only the public case identifier and non-secret UI state.\n    // The 256-bit bearer token must never be written to Web Storage.\n    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ supportId: value.supportId, expiresAt: value.expiresAt, claimed: value.claimed === true }));
    setSupportId(value.supportId);
    setSessionToken(value.sessionToken ?? "");
    setClaimed(value.claimed === true);
  };

  const refresh = useCallback(async (id = supportId, token = sessionToken) => {
    if (!id) return;
    let data: unknown;
    if (claimed) {
      const { data: ownerData, error: ownerError } = await accountRpc.rpc("get_my_claimed_guest_support_case", { p_support_id: id.trim().toUpperCase() });
      if (ownerError) throw ownerError;
      data = ownerData;
    } else {
      if (!token || !client.current) return;
      const { data: guestData, error: guestError } = await guestRpc(client.current).rpc("get_guest_support_session", { p_support_id: id.trim().toUpperCase(), p_session_token: token });
      if (guestError) throw guestError;
      data = guestData;
    }
    const result = data as { support_id: string; status: string; expires_at?: string; messages: GuestMessage[] };
    setStatus(result.status);
    setMessages(Array.isArray(result.messages) ? result.messages : []);
  }, [supportId, sessionToken, claimed]);

  useEffect(() => {
    if (!supportId || (!sessionToken && !claimed)) return;
    let active = true;
    const tick = async () => { try { await refresh(); if (!active) return; setError(""); } catch { if (active) setError("تعذّر التحقق من الجلسة. أدخل Support ID ومفتاح الجلسة الصحيحين."); } };
    void tick();
    const timer = window.setInterval(() => void tick(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [supportId, sessionToken, claimed, refresh]);

  const createRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (!captchaToken) throw new Error("أكمل اختبار التحقق أولاً.");
      const { data, error: invokeError } = await client.current!.functions.invoke("guest-support-intake", { body: { name, phone, email, captchaToken } });
      if (invokeError) throw invokeError;
      if (!data?.supportId || !data?.sessionToken) throw new Error("تعذّر إنشاء جلسة الدعم.");
      saveSession({ supportId: data.supportId, sessionToken: data.sessionToken, expiresAt: data.expiresAt });
      setStatus(data.status); setMessages([]);
      setName(""); setPhone(""); setEmail("");
      setCaptchaToken("");
      if (widgetId.current) getGuestTurnstile()?.reset(widgetId.current);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذّر إرسال الطلب."); }
    finally { setBusy(false); }
  };

  const restore = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const id = supportId.trim().toUpperCase();
      await refresh(id, sessionToken);
      saveSession({ supportId: id, sessionToken, expiresAt: "" });
    } catch (e) { setError(e instanceof Error ? e.message : "بيانات الاستعادة غير صحيحة."); }
    finally { setBusy(false); }
  };

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const { error: rpcError } = claimed
        ? await accountRpc.rpc("send_my_claimed_guest_support_message", { p_support_id: supportId, p_body: draft })
        : await guestRpc(client.current).rpc("send_guest_support_message", { p_support_id: supportId, p_session_token: sessionToken, p_body: draft });
      if (rpcError) throw rpcError;
      setDraft("");
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "تعذّر إرسال الرسالة."); }
    finally { setBusy(false); }
  };

  const claimApprovedCase = async () => {
    if (!supportId || !sessionToken || !verifiedAccountEmail || status !== "approved") return;
    setBusy(true); setError("");
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user?.email_confirmed_at) throw new Error("سجّل الدخول بحساب Google موثّق أولاً.");
      const { error: claimError } = await accountRpc.rpc("claim_guest_support_case", {
        p_support_id: supportId,
        p_session_token: sessionToken,
      });
      if (claimError) throw claimError;
      const { data: ownerData, error: ownerReadError } = await accountRpc.rpc("get_my_claimed_guest_support_case", { p_support_id: supportId });
      if (ownerReadError) throw ownerReadError;
      const ownerCase = ownerData as { messages?: GuestMessage[] };
      setMessages(Array.isArray(ownerCase?.messages) ? ownerCase.messages : []);
      setClaimed(true);
      saveSession({ supportId, sessionToken: "", expiresAt: "", claimed: true });
      setSessionToken("");
    } catch {
      setError("تعذّر ربط المحادثة. تأكد من تسجيل الدخول ببريد موثّق مطابق لطلب الدعم ومن امتلاك مفتاح الجلسة.");
    } finally { setBusy(false); }
  };

  const disconnect = () => {
    sessionStorage.removeItem(STORAGE_KEY); setSupportId(""); setSessionToken(""); setClaimed(false); setStatus(""); setMessages([]); setError("");
  };

  return <StoreLayout>
    <main dir="rtl" className="mx-auto w-full max-w-2xl space-y-5 px-4 py-8">
      <header className="space-y-2"><p className="text-xs font-semibold text-primary">SPACE CALL · SUPPORT</p><h1 className="text-2xl font-bold tracking-tight">الدعم بدون تسجيل دخول</h1><p className="text-sm leading-6 text-muted-foreground">أرسل طلبك كضيف. لن تبدأ المحادثة قبل موافقة فريق الدعم. احتفظ بمفتاح الجلسة السري؛ Support ID وحده لا يمنح الوصول.</p></header>
      {!supportId || (!sessionToken && !claimed) ? <div className="grid gap-5 rounded-2xl border bg-card p-4 sm:p-6">
        <form onSubmit={createRequest} className="space-y-3">
          <h2 className="font-semibold">طلب دعم جديد</h2>
          <label className="block space-y-1 text-sm">الاسم<input required minLength={2} maxLength={100} value={name} onChange={e=>setName(e.target.value)} autoComplete="name" className="min-h-11 w-full rounded-lg border bg-background px-3"/></label>
          <label className="block space-y-1 text-sm">رقم الهاتف<input required maxLength={24} value={phone} onChange={e=>setPhone(e.target.value)} autoComplete="tel" className="min-h-11 w-full rounded-lg border bg-background px-3" dir="ltr"/></label>
          <label className="block space-y-1 text-sm">البريد الإلكتروني<input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)} autoComplete="email" className="min-h-11 w-full rounded-lg border bg-background px-3" dir="ltr"/></label>
          <div ref={captchaHost} className="min-h-[65px]"/>
          {!SITE_KEY && <p role="alert" className="text-xs text-destructive">التحقق غير مهيأ في هذه البيئة؛ لا يمكن إرسال طلب ضيف حالياً.</p>}
          <button disabled={busy || !captchaToken || !SITE_KEY} className="min-h-11 w-full rounded-lg bg-primary px-4 font-semibold text-primary-foreground disabled:opacity-50">{busy ? "جارٍ الإرسال…" : "إرسال طلب الدعم"}</button>
        </form>
        <div className="border-t pt-4">
          <h2 className="mb-2 font-semibold">استعادة طلب سابق</h2>
          <form onSubmit={restore} className="space-y-2">
            <input required value={supportId} onChange={e=>setSupportId(e.target.value)} placeholder="Support ID — SC-XXXXXXXXXX" className="min-h-11 w-full rounded-lg border bg-background px-3" dir="ltr"/>
            <input required minLength={40} value={sessionToken} onChange={e=>setSessionToken(e.target.value)} placeholder="مفتاح الجلسة السري" className="min-h-11 w-full rounded-lg border bg-background px-3" dir="ltr" autoComplete="off"/>
            <button disabled={busy} className="min-h-11 rounded-lg border px-4 font-semibold disabled:opacity-50">استعادة الجلسة</button>
          </form>
        </div>
      </div> : <section className="space-y-4 rounded-2xl border bg-card p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs text-muted-foreground">Support ID</p><p className="font-mono font-bold" dir="ltr">{supportId}</p></div><button type="button" onClick={disconnect} className="min-h-10 rounded-lg border px-3 text-xs">إنهاء الجلسة على هذا الجهاز</button></div>
        <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3"><p className="text-xs font-semibold">مفتاح الجلسة السري — لا تشاركه مع أحد</p>{showSessionSecret ? <code className="block break-all text-xs" dir="ltr">{sessionToken}</code> : <p className="font-mono text-xs" dir="ltr">••••••••••••••••••••••••••••••••••••••••</p>}<div className="flex flex-wrap gap-2"><button type="button" onClick={() => setShowSessionSecret(value => !value)} className="min-h-10 rounded-lg border px-3 text-xs font-semibold">{showSessionSecret ? "إخفاء المفتاح" : "إظهار المفتاح"}</button>{showSessionSecret && <button type="button" onClick={() => void navigator.clipboard.writeText(sessionToken).then(() => setError("تم نسخ مفتاح الجلسة. احتفظ به في مكان آمن."), () => setError("تعذّر النسخ؛ احتفظ بالجلسة مفتوحة على هذا الجهاز."))} className="min-h-10 rounded-lg border px-3 text-xs font-semibold">نسخ مفتاح الجلسة</button>}</div></div>
        {status === "approved" && verifiedAccountEmail && <div className="rounded-xl border p-3 text-sm">
          <p className="font-semibold">ربط محادثة الدعم بحسابك</p>
          <p className="mt-1 text-xs text-muted-foreground" dir="ltr">{verifiedAccountEmail}</p>
          <button type="button" disabled={busy || claimed} onClick={() => void claimApprovedCase()} className="mt-3 min-h-10 rounded-lg border px-3 text-xs font-semibold disabled:opacity-50">{claimed ? "تم ربط المحادثة بالحساب" : "ربط المحادثة بحساب Google"}</button>
          <p className="mt-2 text-[11px] text-muted-foreground">يتطلب مفتاح الجلسة السري وبريداً موثّقاً مطابقاً. لا تُنقل الطلبيات أو عناوين التوصيل بهذه العملية.</p>
        </div>}
        <div className="rounded-xl bg-muted/50 p-3 text-sm"><strong>حالة الطلب: </strong>{status === "pending" ? "بانتظار موافقة فريق الدعم" : status === "approved" ? "تمت الموافقة — يمكنك المحادثة" : status === "rejected" ? "تم رفض الطلب" : status === "blocked" ? "تم حظر الطلب" : status || "جارٍ التحقق"}</div>
        {status === "approved" ? <><div className="max-h-[50vh] space-y-3 overflow-y-auto" aria-live="polite">{messages.map(message=><article key={message.id} className={"max-w-[88%] rounded-xl p-3 text-sm " + (message.sender === "guest" ? "ms-auto bg-primary text-primary-foreground" : "me-auto bg-muted")}><p className="whitespace-pre-wrap break-words">{message.body}</p><time className="mt-1 block text-[10px] opacity-70">{new Date(message.created_at).toLocaleString("ar-LB")}</time></article>)}</div><form onSubmit={send} className="flex gap-2"><textarea required maxLength={2000} value={draft} onChange={e=>setDraft(e.target.value)} rows={2} placeholder="اكتب رسالتك…" className="min-h-12 min-w-0 flex-1 resize-y rounded-lg border bg-background p-3"/><button disabled={busy || !draft.trim()} className="min-h-12 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">إرسال</button></form></> : status === "pending" ? <p className="text-sm text-muted-foreground">ستظهر المحادثة هنا بعد الموافقة. لا يمكن إرسال رسائل قبل ذلك.</p> : null}
      </section>}
      {error && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <p className="text-xs leading-5 text-muted-foreground">مفتاح الجلسة يبقى في ذاكرة الصفحة فقط ولا يُحفظ في تخزين المتصفح. بعد إعادة تحميل الصفحة، أدخل المفتاح يدوياً لاستعادة الطلب. لا تشاركه مع أي شخص.</p>
    </main>
  </StoreLayout>;
}
