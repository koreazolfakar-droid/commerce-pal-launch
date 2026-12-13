import "./support-conversation.css";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supportUnreadKey } from "./useSupportUnread";
import { cmsLocalizedSetting } from "@/lib/cms";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { ArrowLeft, Headphones, LockKeyhole, MessageCircle, Package, ShoppingBag, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { useSupportChat } from "./SupportChatContext";
const loadThread = () => import("./SupportThread");
const Thread = lazy(() => loadThread().then((module) => ({ default: module.SupportThread })));
// Warm the code only on authenticated user intent, not on every storefront visit.
function warmThread() { void loadThread().catch(() => { /* lazy import handles its own error on open */ }); }

export function SupportChatLauncher({ floating = true }: { floating?: boolean }) {
  const { language } = useLanguage();
  const ar = language === "ar";
  const { user, loading, openAuth } = useCustomerAuth();
  const chat = useSupportChat();
  if (!chat) throw new Error("SupportChatLauncher requires SupportChatProvider");
  const { ready, open, setOpen, product, setProduct, order, setOrder } = chat;
  const [headerActions, setHeaderActions] = useState<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();
  // Hours come from the store's own settings; without them the header makes no promise.
  const { data: cms } = useQuery({ ...cmsQueryOptions(), enabled: open });
  const supportHours = cms ? cmsLocalizedSetting(cms, "support_hours", language) : undefined;
  const [resumeAfterAuth, setResumeAfterAuth] = useState(false);
  useEffect(() => {
    if (resumeAfterAuth && user) { setResumeAfterAuth(false); setOpen(true); }
  }, [resumeAfterAuth, user, setOpen]);
  const launcher = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current;
    if (!element.open) element.showModal();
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
    setOrder(null);
    // The thread moved the read cursor while it was open; refresh every unread dot.
    if (user) void queryClient.invalidateQueries({ queryKey: supportUnreadKey(user.id) });
    setResumeAfterAuth(false);
    // Return focus to whichever entry point is visible: the floating launcher
    // on desktop, or the Account tab (where chat lives on mobile) in the bottom navigation.
    requestAnimationFrame(() => {
      const target = launcher.current?.offsetParent
        ? launcher.current
        : document.querySelector<HTMLElement>('[data-testid="bottom-nav"] [data-nav-id="account"]');
      target?.focus({ preventScroll: true });
    });
  };
  return <>
    <button ref={launcher} type="button" disabled={!ready || loading} aria-busy={!ready || loading} onPointerEnter={() => { if (user) warmThread(); }} onFocus={() => { if (user) warmThread(); }} onPointerDown={() => { if (user) warmThread(); }} onClick={() => setOpen(true)} aria-expanded={open} aria-haspopup="dialog" aria-controls="store-support-chat" aria-label={ar ? "محادثة دعم العملاء" : "Customer support chat"} data-testid="support-chat-launcher" className={"support-launcher fixed bottom-6 end-6 z-40 hidden h-14 items-center justify-center gap-2 rounded-full bg-primary px-5 text-primary-foreground shadow-lg focus-visible:ring-2 focus-visible:ring-ring" + (floating ? " lg:flex" : "") + (open ? " invisible" : "")}><MessageCircle className="size-6 shrink-0" aria-hidden="true" /><span className="hidden text-sm font-semibold lg:inline">{ar ? "تحدث معنا" : "Chat with us"}</span></button>
    {open && <dialog ref={dialog} id="store-support-chat" dir={ar ? "rtl" : "ltr"} aria-label={ar ? "دعم Space Call" : "Space Call support"} onCancel={event => { event.preventDefault(); close(); }} className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 bg-card text-card-foreground shadow-2xl backdrop:bg-black/25 sm:inset-auto sm:bottom-6 sm:end-6 sm:h-[min(700px,88dvh)] sm:w-[440px] sm:rounded-2xl sm:border sm:border-border">
      <div className="flex h-full min-h-0 flex-col">
        <header className="support-pane-header support-launch-header flex min-h-14 shrink-0 items-center gap-2 border-b px-3 pb-1 pt-[max(0.25rem,env(safe-area-inset-top))] text-card-foreground">
          <button ref={closeButton} type="button" aria-label={ar ? "إغلاق المحادثة" : "Close chat"} onClick={close} className="grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="size-5 rtl:rotate-180 sm:hidden"/><X className="hidden size-5 sm:block"/></button>
          <span className="support-launch-mark relative grid size-10 shrink-0 place-items-center rounded-2xl text-primary-foreground"><Headphones className="size-5" aria-hidden="true"/></span>
          <div className="min-w-0 flex-1"><h2 className="truncate text-[15px] font-semibold tracking-tight">{ar ? "دعم Space Call" : "Space Call Support"}</h2><p data-testid="support-header-subtitle" className="truncate text-[11px] text-muted-foreground">{supportHours || (ar ? "فريق خدمة العملاء" : "Customer care team")}</p></div>
          <div ref={setHeaderActions} className="contents" />
        </header>
        {loading ? <p className="p-4 text-sm">{ar ? "جارٍ التحميل…" : "Loading…"}</p> : !user ? <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center"><span className="support-welcome-mark grid size-16 place-items-center rounded-3xl text-primary"><Headphones className="size-8" aria-hidden="true"/></span><h3 className="text-lg font-semibold">{ar ? "كيف يمكننا مساعدتك؟" : "How can we help?"}</h3><p className="max-w-xs text-sm text-muted-foreground">{ar ? "سجّل الدخول للتواصل مع فريقنا وحفظ محادثتك بشكل خاص." : "Sign in to contact our team and keep your conversation private."}</p><ul data-testid="support-signin-benefits" className="grid w-full max-w-xs gap-2 text-start text-sm">{([[ShoppingBag, ar ? "اسأل عن المنتجات وتوفرها" : "Ask about products and availability"], [Package, ar ? "تابع طلباتك مع فريقنا" : "Follow up on your orders with our team"], [LockKeyhole, ar ? "محادثتك خاصة ومحفوظة بحسابك" : "Your conversation stays private to your account"]] as const).map(([Icon, text]) => <li key={text} className="flex items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5"><span className="support-topic-icon grid size-8 shrink-0 place-items-center rounded-lg text-primary"><Icon className="size-4" aria-hidden="true"/></span><span>{text}</span></li>)}</ul><button type="button" onClick={() => { dialog.current?.close(); setOpen(false); setResumeAfterAuth(true); openAuth(); }} className="min-h-11 w-full max-w-xs rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground">{ar ? "تسجيل الدخول" : "Sign in"}</button></div> : <Suspense fallback={<div role="status" aria-label={ar ? "جارٍ تحميل المحادثة" : "Loading conversation"} className="flex flex-1 flex-col justify-end gap-3 p-4"><div aria-hidden="true" className="h-12 w-3/5 rounded-2xl bg-muted motion-safe:animate-pulse"/><div aria-hidden="true" className="ms-auto h-10 w-2/5 rounded-2xl bg-primary/10 motion-safe:animate-pulse"/><div aria-hidden="true" className="h-12 w-full rounded-full border border-border bg-muted/40 motion-safe:animate-pulse"/><p className="text-center text-xs text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p></div>}><Thread key={user.id} customerId={user.id} viewerId={user.id} sender="customer" ar={ar} product={product} order={order} onClearProduct={() => setProduct(null)} onClearOrder={() => setOrder(null)} onNavigate={close} headerActionsHost={headerActions} /></Suspense>}
      </div>
    </dialog>}
  </>;
}
