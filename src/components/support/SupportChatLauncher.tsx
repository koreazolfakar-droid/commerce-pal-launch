import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Headphones, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
const Thread = lazy(() => import("./SupportThread").then((module) => ({ default: module.SupportThread })));

export function SupportChatLauncher({ productPage }: { productPage: boolean }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { user, loading, openAuth } = useCustomerAuth();
  const [open, setOpen] = useState(false);
  const launcher = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) closeButton.current?.focus(); }, [open]);
  const close = () => { setOpen(false); launcher.current?.focus(); };
  return <>
    <button ref={launcher} type="button" disabled={loading} aria-busy={loading} onClick={() => setOpen(true)} aria-expanded={open} aria-controls="store-support-chat" aria-label={ar ? "محادثة دعم العملاء" : "Customer support chat"} data-testid="support-chat-launcher" className={"fixed end-3 z-40 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg focus-visible:ring-2 focus-visible:ring-ring sm:size-14 lg:bottom-6 lg:end-6 " + (productPage ? "bottom-[calc(9rem+env(safe-area-inset-bottom))]" : "bottom-[calc(5rem+env(safe-area-inset-bottom))]") + (open ? " invisible" : "")}><Headphones className="size-6" /></button>
    {open && <section id="store-support-chat" role="region" aria-label={ar ? "دعم Space Call" : "Space Call support"} onKeyDown={(e) => { if (e.key === "Escape") close(); }} className="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 flex h-[min(30rem,65dvh)] min-h-0 flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl sm:start-auto sm:end-4 sm:w-[380px] lg:bottom-6 lg:end-6">
      <header className="flex items-center gap-3 bg-primary px-4 py-3 text-primary-foreground"><Headphones className="size-5" /><div className="min-w-0 flex-1"><h2 className="font-semibold">{ar ? "دعم Space Call" : "Space Call Support"}</h2><p className="text-xs opacity-85">{ar ? "فريق خدمة العملاء" : "Customer care team"}</p></div><button ref={closeButton} type="button" aria-label={ar ? "إغلاق" : "Close"} onClick={close} className="grid size-10 place-items-center rounded-lg"><X className="size-5" /></button></header>
      {loading ? <p className="p-4 text-sm">{ar ? "جارٍ التحميل…" : "Loading…"}</p> : !user ? <div className="flex flex-1 flex-col items-center justify-center gap-4 p-5 text-center"><p className="text-sm text-muted-foreground">{ar ? "سجّل الدخول للتواصل مع فريقنا وحفظ محادثتك بشكل خاص." : "Sign in to contact our team and keep your conversation private."}</p><button type="button" onClick={() => { setOpen(false); openAuth(); }} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">{ar ? "تسجيل الدخول" : "Sign in"}</button></div> : <Suspense fallback={<p className="p-4 text-sm">{ar ? "جارٍ التحميل…" : "Loading…"}</p>}><Thread key={user.id} customerId={user.id} viewerId={user.id} sender="customer" ar={ar} /></Suspense>}
    </section>}
  </>;
}
