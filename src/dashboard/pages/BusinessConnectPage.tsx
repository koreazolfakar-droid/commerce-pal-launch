import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { getDashboardMfaStatus } from "@/dashboard/data/catalog";
import { clearBusinessConnect, getBusinessConnect } from "@/dashboard/lib/businessNavigation";

function bytes(value: string) {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "="));
  return Uint8Array.from(raw, x => x.charCodeAt(0));
}
function encoded(value: ArrayBuffer | Uint8Array) {
  return btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Release gate: a public capability file is not an authorization boundary.
// Keep the experimental bearer-token handoff unreachable in production.
const BUSINESS_PAIRING_ENABLED: boolean = false;

export default function BusinessConnectPage() {
  if (!BUSINESS_PAIRING_ENABLED) return <main className="grid min-h-dvh place-items-center p-5">
    <section className="w-full max-w-sm space-y-4 rounded-3xl border border-border bg-card p-6 text-center">
      <ShieldCheck className="mx-auto size-10 text-primary"/>
      <h1 className="text-xl font-semibold">Space Call Business</h1>
      <p role="status">Mobile sign-in is not enabled yet. Return to the app. / تسجيل دخول التطبيق غير مفعّل بعد. ارجع إلى التطبيق.</p>
    </section>
  </main>;
  return <ExperimentalBusinessConnectPage />;
}

function ExperimentalBusinessConnectPage() {
  const [request] = useState(() => getBusinessConnect());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  async function approve() {
    if (!BUSINESS_PAIRING_ENABLED || !request || busy || link || Date.now() - request.created > 300000) return;
    setBusy(true); setError("");
    try {
      const status = await getDashboardMfaStatus();
      // Require AAL2 in addition to the existing Auth0 and DashboardGate.
      if (!status?.ready || status.currentLevel !== "aal2") throw Error("aal2");
      const { data, error: sessionError } = await supabase.auth.getSession();
      const session = data.session;
      if (sessionError || !session?.access_token || !session.expires_at || session.expires_at * 1000 < Date.now() + 30000) throw Error("session");
      const verified = await supabase.auth.getUser(session.access_token);
      if (verified.error || verified.data.user?.id !== session.user.id) throw Error("session");
      const key = await crypto.subtle.importKey("spki", bytes(request.publicKey), {name:"RSA-OAEP", hash:"SHA-256"}, false, ["encrypt"]);
      if ((key.algorithm as RsaHashedKeyAlgorithm).modulusLength !== 2048) throw Error("key");
      const aes = await crypto.subtle.generateKey({name:"AES-GCM", length:256}, true, ["encrypt"]);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const payload = new TextEncoder().encode(JSON.stringify({access_token: session.access_token, expires_at: session.expires_at, state: request.state}));
      const cipher = await crypto.subtle.encrypt({name:"AES-GCM", iv, additionalData: new TextEncoder().encode(request.state)}, aes, payload);
      const wrapped = await crypto.subtle.encrypt({name:"RSA-OAEP"}, key, await crypto.subtle.exportKey("raw", aes));
      const params = new URLSearchParams({state:request.state, key:encoded(wrapped), iv:encoded(iv), data:encoded(cipher)});
      clearBusinessConnect();
      // Only encrypted access-token ciphertext travels in the callback; no refresh token.
      // A native callback is bound to the one-time in-memory keypair and state.
      setLink("intent://auth?" + params.toString() + "#Intent;scheme=spacecallbusiness;package=store.spacecallapp.business;end");
    } catch {
      setError("Unable to approve. Use the authenticator (AAL2) and restart from the app. / تعذّر الربط. تحقق عبر تطبيق المصادقة ثم أعد المحاولة.");
    } finally { setBusy(false); }
  }
  return <main className="grid min-h-dvh place-items-center p-5">
    <section className="w-full max-w-sm space-y-4 rounded-3xl border border-border bg-card p-6 text-center">
      <ShieldCheck className="mx-auto size-10 text-primary"/>
      <h1 className="text-xl font-semibold">Space Call Business</h1>
      <p className="text-sm text-muted-foreground">Approve the Android app only if you initiated this request and the code matches. / وافق فقط إذا بدأت الطلب بنفسك وكان الرمز مطابقاً.</p>
      {request && <p className="text-2xl font-mono font-semibold tracking-widest">{request.state.slice(0,8)}</p>}
      {!request && <p role="alert">Request expired. Return to the app. / انتهى الطلب، ارجع إلى التطبيق.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {request && !link && <button type="button" disabled={busy} onClick={() => void approve()} className="min-h-12 w-full rounded-xl bg-primary px-4 font-medium text-primary-foreground disabled:opacity-50">{busy ? "Verifying…" : "Approve connection · موافقة"}</button>}
      {link && <a href={link} className="block rounded-xl bg-primary p-3 font-medium text-primary-foreground">Return to app · العودة للتطبيق</a>}
      <p className="text-xs text-muted-foreground">Never approve a code received from someone else.</p>
    </section>
  </main>;
}
