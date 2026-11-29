import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowLeft, Headphones, MessageCircle, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { SUPPORT_PRODUCT_EVENT, type SupportProductContext } from "@/lib/supportChat";
const Thread = lazy(() => import("./SupportThread").then((module) => ({ default: module.SupportThread })));

export function SupportChatLauncher({ productPage }: { productPage: boolean }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { user, loading, openAuth } = useCustomerAuth();
  const [open, setOpen] = useState(false);
  const [product, setProduct] = useState<SupportProductContext | null>(null);
  const [resumeAfterAuth, setResumeAfterAuth] = useState(false);
  useEffect(() => {
    const onProduct = (event: Event) => {
      setProduct((event as CustomEvent<SupportProductContext>).detail);
      setOpen(true);
    };
    window.addEventListener(SUPPORT_PRODUCT_EVENT, onProduct);
    return () => window.removeEventListener(SUPPORT_PRODUCT_EVENT, onProduct);
  }, []);
  useEffect(() => {
    if (resumeAfterAuth && user) { setResumeAfterAuth(false); setOpen(true); }
  }, [resumeAfterAuth, user]);
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current;
    element.showModal();
    closeButton.current?.focus({ preventScroll: true });
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const viewport = window.visualViewport;
    const media = window.matchMedia("(max-width: 639px)");
    const resize = () => {
      if (media.matches && viewport) {
        element.style.height = viewport.height + "px";
        element.style.top = viewport.offsetTop + "px";
        element.style.bottom = "auto";
      } else {
        element.style.removeProperty("height");
        element.style.removeProperty("top");
        element.style.removeProperty("bottom");
      }
    };
    resize();
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", resize);
    media.addEventListener("change", resize);
    return () => {
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", resize);
      media.removeEventListener("change", resize);
      if (element.open) element.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);
  const close = () => {
    dialog.current?.close();
    setOpen(false);
    setProduct(null);
    setResumeAfterAuth(false);
    // The launcher is no longer hidden after React commits the close.
    requestAnimationFrame(() => launcher.current?.focus({ preventScroll: true }));
  };
  return <>
    <button ref={launcher} type="button" disabled={loading} aria-busy={loading} onClick={() => setOpen(true)} aria-expanded={open} aria-haspopup="dialog" aria-controls="store-support-chat" aria-label={ar ? "محادثة دعم العملاء" : "Customer support chat"} data-testid="support-chat-launcher" className={"fixed end-3 z-40 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg focus-visible:ring-2 focus-visible:ring-ring sm:size-14 lg:bottom-6 lg:end-6 " + (productPage ? "bottom-[calc(9rem+env(safe-area-inset-bottom))]" : "bottom-[calc(5rem+env(safe-area-inset-bottom))]") + (open ? " invisible" : "")}><MessageCircle className="size-6" /></button>
    {open && <dialog ref={dialog} id="store-support-chat" aria-label={ar ? "دعم Space Call" : "Space Call support"} onCancel={event => { event.preventDefault(); close(); }} className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 bg-card text-card-foreground shadow-2xl backdrop:bg-black/25 sm:inset-auto sm:bottom-6 sm:end-6 sm:h-[min(620px,85dvh)] sm:w-[420px] sm:rounded-3xl sm:border sm:border-border">
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center gap-3 border-b border-white/10 bg-primary px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] text-primary-foreground">
          <button ref={closeButton} type="button" aria-label={ar ? "إغلاق المحادثة" : "Close chat"} onClick={close} className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-white"><ArrowLeft className="size-5 rtl:rotate-180 sm:hidden"/><X className="hidden size-5 sm:block"/></button>
          <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-white/15"><Headphones className="size-5" aria-hidden="true"/></span>
          <div className="min-w-0 flex-1"><h2 className="truncate text-base font-semibold">{ar ? "دعم Space Call" : "Space Call Support"}</h2><p className="truncate text-xs opacity-85">{ar ? "فريق خدمة العملاء" : "Customer care team"}</p></div>
        </header>
        {loading ? <p className="p-4 text-sm">{ar ? "جارٍ التحميل…" : "Loading…"}</p> : !user ? <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"><span className="grid size-16 place-items-center rounded-3xl bg-primary/10 text-primary"><Headphones className="size-8"/></span><h3 className="text-lg font-semibold">{ar ? "كيف يمكننا مساعدتك؟" : "How can we help?"}</h3><p className="max-w-xs text-sm text-muted-foreground">{ar ? "سجّل الدخول للتواصل مع فريقنا وحفظ محادثتك بشكل خاص." : "Sign in to contact our team and keep your conversation private."}</p><button type="button" onClick={() => { dialog.current?.close(); setOpen(false); setResumeAfterAuth(true); openAuth(); }} className="min-h-11 rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">{ar ? "تسجيل الدخول" : "Sign in"}</button></div> : <Suspense fallback={<p className="p-4 text-sm">{ar ? "جارٍ التحميل…" : "Loading…"}</p>}><Thread key={user.id} customerId={user.id} viewerId={user.id} sender="customer" ar={ar} product={product} onClearProduct={() => setProduct(null)} onNavigate={close} /></Suspense>}
      </div>
    </dialog>}
  </>;
}
