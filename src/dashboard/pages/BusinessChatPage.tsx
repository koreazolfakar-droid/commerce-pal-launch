import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Search, RefreshCw, Moon, Sun, LogOut, Info, MessageCircle, ShieldCheck } from "lucide-react";
import { useLocation } from "wouter";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { SupportThread } from "@/components/support/SupportThread";
import { useLanguage } from "@/dashboard/i18n";
import { useTheme } from "@/dashboard/contexts/ThemeContext";
import { useDashboardAuth0 } from "@/dashboard/security/Auth0DashboardSecurity";
import { signOutDashboard } from "@/dashboard/data/catalog";
import { loadSupportInbox, loadSupportCustomerProfiles, SUPPORT_INBOX_REFRESH_MS, SUPPORT_ERROR_REFRESH_MS } from "@/lib/supportChat";

export default function BusinessChatPage() {
  const { user } = useCustomerAuth();
  const viewerId = user?.id ?? "";
  const { lang, setLang } = useLanguage();
  const ar = lang === "ar";
  const tr = (en: string, arabic: string) => ar ? arabic : en;
  const { theme, toggleTheme } = useTheme();
  const { enabled: auth0Enabled, logoutAuth0 } = useDashboardAuth0();
  const [, navigate] = useLocation();
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [needsReply, setNeedsReply] = useState(false);
  const [page, setPage] = useState(0);
  const [showProfile, setShowProfile] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const inbox = useQuery({
    queryKey: ["business-inbox", viewerId, page],
    queryFn: () => loadSupportInbox(page),
    enabled: Boolean(viewerId) && !loggingOut,
    refetchInterval: q => q.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : SUPPORT_INBOX_REFRESH_MS,
    refetchIntervalInBackground: false, refetchOnWindowFocus: "always", refetchOnReconnect: "always", gcTime: 0, retry: false,
  });
  const conversations = inbox.data?.conversations ?? [];
  const ids = [...new Set([selected, ...conversations.map(c => c.customer_id)].filter(Boolean))].slice(0, 50).sort();
  const profiles = useQuery({
    queryKey: ["business-profiles", viewerId, ids],
    queryFn: () => loadSupportCustomerProfiles(ids),
    enabled: Boolean(viewerId && ids.length) && !loggingOut,
    staleTime: 30000, refetchInterval: 60000, refetchIntervalInBackground: false, gcTime: 0, retry: false,
  });
  const byId = new Map((profiles.data ?? []).map(p => [p.customer_id, p]));
  const profile = byId.get(selected);
  const filter = search.trim().toLowerCase();
  const visible = conversations.filter(c => {
    const p = byId.get(c.customer_id);
    return (!needsReply || c.sender === "customer") && [c.body, p?.full_name, p?.email, p?.phone].join(" ").toLowerCase().includes(filter);
  });
  async function logout() {
    setLoggingOut(true);
    setSelected("");
    setLogoutError(false);
    try {
      await signOutDashboard();
      if (auth0Enabled) await logoutAuth0();
      else navigate("/dashboard/login");
    } catch {
      setLogoutError(true);
      setLoggingOut(false);
    }
  }
  if (loggingOut || !viewerId) return <div className="grid min-h-dvh place-items-center bg-background" role="status">{tr("Checking secure session…", "جارٍ التحقق من الجلسة…")}</div>;
  return <div className="mx-auto flex h-dvh min-h-0 max-w-[960px] flex-col overflow-hidden bg-background text-foreground">
    <header className="flex shrink-0 items-center gap-2 border-b border-border bg-card px-3 pb-3 pt-[max(12px,env(safe-area-inset-top))]">
      {selected && <button type="button" className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-muted" aria-label={tr("Back to chats", "العودة للمحادثات")} onClick={() => { setSelected(""); setShowProfile(false); }}><ArrowLeft className="size-5 rtl:rotate-180" /></button>}
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-lg font-semibold">{selected ? profile?.full_name || tr("Customer", "زبون") : "Space Call Business"}</h1>
        <p className="flex items-center gap-1 truncate text-xs text-muted-foreground"><ShieldCheck className="size-3.5" />{selected ? tr("Customer support", "خدمة الزبائن") : tr("Chats", "المحادثات")}</p>
      </div>
      {selected ? <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-muted" aria-label={tr("Customer details", "معلومات الزبون")} aria-expanded={showProfile} onClick={() => setShowProfile(v => !v)}><Info className="size-5"/></button> : <>
        <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-muted" aria-label={tr("Refresh", "تحديث")} onClick={() => void inbox.refetch()}><RefreshCw className={"size-4 " + (inbox.isFetching ? "animate-spin" : "")}/></button>
        <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-muted" aria-label={tr("Toggle theme", "تبديل المظهر")} onClick={toggleTheme}>{theme === "dark" ? <Sun className="size-5"/> : <Moon className="size-5"/>}</button>
        <button type="button" className="min-h-11 px-2 text-sm" onClick={() => setLang(ar ? "en" : "ar")}>{ar ? "EN" : "ع"}</button>
        <button type="button" className="grid size-11 place-items-center rounded-full hover:bg-muted" aria-label={tr("Sign out", "تسجيل الخروج")} onClick={() => void logout()}><LogOut className="size-5"/></button>
      </>}
    </header>
    {logoutError && <p role="alert" className="bg-destructive/10 p-3 text-sm text-destructive">{tr("Could not sign out. Try again.", "تعذّر تسجيل الخروج. حاول مجدداً.")}</p>}
    {selected ? <>
      {showProfile && <section className="shrink-0 space-y-2 border-b border-border bg-card p-4 text-sm">
        {profiles.isError ? <p role="alert">{tr("Unable to load customer details.", "تعذّر تحميل معلومات الزبون.")}</p> : profile ? <>
          <p className="break-all">{tr("Phone", "الهاتف")}: {profile.phone || "—"} {profile.phone && !profile.phone_verified ? tr("(unverified)", "(غير موثّق)") : ""}</p>
          <p className="break-all">{tr("Email", "البريد")}: {profile.email || "—"}</p>
          <p>{tr("Orders", "الطلبات")}: {profile.order_count}</p>
        </> : <p>{tr("Loading…", "جارٍ التحميل…")}</p>}
      </section>}
      <main className="flex min-h-0 flex-1 flex-col pb-[env(safe-area-inset-bottom)]"><SupportThread key={viewerId + selected} customerId={selected} viewerId={viewerId} sender="support" ar={ar}/></main>
    </> : <>
      <div className="shrink-0 space-y-3 px-4 py-3">
        <label className="flex min-h-12 items-center gap-2 rounded-full bg-muted px-4 text-muted-foreground"><Search className="size-4 shrink-0"/><input value={search} onChange={e => setSearch(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none" placeholder={tr("Search this page", "بحث في هذه الصفحة")} aria-label={tr("Search conversations", "البحث في المحادثات")}/></label>
        <div className="flex flex-wrap items-center gap-2">
          {[false, true].map(value => <button key={String(value)} type="button" aria-pressed={needsReply === value} className={"min-h-10 rounded-full border px-4 text-sm " + (needsReply === value ? "border-primary/30 bg-primary/10 text-primary" : "border-border")} onClick={() => setNeedsReply(value)}>{value ? tr("Needs reply", "بانتظار الرد") + " · " + conversations.filter(c => c.sender === "customer").length : tr("All", "الكل")}</button>)}
          <span role="status" className="ms-auto text-xs text-muted-foreground">{inbox.isError ? tr("Reconnecting…", "إعادة الاتصال…") : inbox.isPending ? tr("Connecting…", "جارٍ الاتصال…") : tr("Auto refresh", "تحديث تلقائي")}</span>
        </div>
      </div>
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2" aria-label={tr("Conversations", "المحادثات")}>
        {inbox.isError && <p role="alert" className="m-2 rounded-xl bg-destructive/10 p-4 text-sm text-destructive">{tr("Unable to load conversations. Retrying automatically.", "تعذّر تحميل المحادثات. ستتم إعادة المحاولة تلقائياً.")}</p>}
        {profiles.isError && <p role="alert" className="p-3 text-xs text-muted-foreground">{tr("Customer profiles unavailable.", "معلومات الزبائن غير متاحة.")}</p>}
        {!inbox.isPending && !inbox.isError && !visible.length && <div className="grid place-items-center gap-2 p-12 text-sm text-muted-foreground"><MessageCircle className="size-9"/>{tr("No matching chats", "لا توجد محادثات مطابقة")}</div>}
        {visible.map(c => { const p = byId.get(c.customer_id); return <button key={c.customer_id} type="button" className="flex min-h-[82px] w-full items-center gap-3 rounded-2xl px-3 py-3 text-start hover:bg-muted/70" onClick={() => { setSelected(c.customer_id); setShowProfile(false); }}>
          <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary/10 font-semibold text-primary">{p?.full_name?.slice(0,2).toUpperCase() || "SC"}</span>
          <span className="min-w-0 flex-1 border-b border-border/60 pb-3">
            <span className="flex items-center justify-between gap-2"><strong className="truncate text-sm">{p?.full_name || tr("Customer", "زبون")}</strong><time dateTime={c.created_at} className="shrink-0 text-[11px] text-muted-foreground">{new Date(c.created_at).toLocaleString(ar ? "ar-LB" : "en-GB", { month:"short", day:"numeric", hour:"2-digit", minute:"2-digit" })}</time></span>
            <span className="mt-1 flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">{c.sender === "support" ? tr("You: ", "أنت: ") : ""}{c.body}</span>{c.sender === "customer" && <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[10px] font-medium text-primary">{tr("Reply", "رد")}</span>}</span>
          </span>
        </button>; })}
      </main>
      <footer className="flex shrink-0 items-center justify-between border-t border-border px-4 pb-[max(8px,env(safe-area-inset-bottom))] pt-2 text-xs">
        <button type="button" disabled={page === 0} onClick={() => setPage(p => Math.max(0,p-1))} className="min-h-10 disabled:opacity-40">{tr("Previous", "السابق")}</button>
        <span>{page+1}</span>
        <button type="button" disabled={!inbox.data?.hasMore} onClick={() => setPage(p => p+1)} className="min-h-10 disabled:opacity-40">{tr("Next", "التالي")}</button>
      </footer>
    </>}
  </div>;
}
