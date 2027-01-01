import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, X } from "lucide-react";
import { useLocation } from "wouter";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { useSupportInboxSignals } from "@/components/support/useSupportInboxSignals";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { useLanguage } from "@/dashboard/i18n";
import { loadSupportInbox, SUPPORT_ERROR_REFRESH_MS } from "@/lib/supportChat";

const Thread = lazy(async () => {
  const [module] = await Promise.all([import("@/components/support/SupportThread"), import("@/dashboard/styles/messages-customer.css")]);
  return { default: module.SupportThread };
});

export default function DashboardChatAlerts() {
  const { user } = useCustomerAuth();
  return user ? <ChatAlerts key={user.id} viewerId={user.id} /> : null;
}

function ChatAlerts({ viewerId }: { viewerId: string }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const { role } = useDashboardIdentity();
  const [, navigate] = useLocation();
  const [selected, setSelected] = useState("");
  const [dismissed, setDismissed] = useState<Record<string, string>>({});
  const connected = useSupportInboxSignals(viewerId);
  const inbox = useQuery({
    queryKey: ["support-inbox", viewerId, 0, "unread", ""],
    queryFn: ({ signal }) => loadSupportInbox(0, "unread", "", signal),
    refetchInterval: query => query.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : connected ? 15000 : 5000,
    refetchOnReconnect: "always", refetchOnWindowFocus: "always", gcTime: 0, retry: false,
  });
  const incoming = !inbox.isError && inbox.data?.conversations
    .filter(row => row.sender === "customer" && !row.blocked && !row.archived && !row.closed &&
      (inbox.data?.enhanced ? (row.unread_count ?? 0) > 0 : row.read_at === null) &&
      dismissed[row.customer_id] !== row.created_at)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  if (!selected && !incoming) return null;
  const closeLabel = ar ? "إغلاق" : "Close";
  const position = "fixed z-[45] end-2 w-[min(24rem,calc(100%-1rem))] rounded-xl border border-border bg-card text-card-foreground shadow-[0_16px_40px_-20px_rgb(18_20_24/0.4)] md:end-5";
  if (selected) return (
    <section role="dialog" aria-label={ar ? "رد سريع" : "Quick reply"} className={position + " bottom-[calc(5rem+env(safe-area-inset-bottom))] md:bottom-5 flex h-[min(32rem,calc(100dvh-6rem))] flex-col overflow-hidden"}>
      <header className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1">
        <strong className="text-sm font-semibold">{ar ? "رد سريع" : "Quick reply"}</strong>
        <button className="sc-link min-h-11 px-2" onClick={() => navigate("/dashboard/messages?customer=" + encodeURIComponent(selected))}>{ar ? "فتح المحادثة" : "Open full chat"}</button>
        <button className="sc-btn is-icon is-ghost" aria-label={closeLabel} onClick={() => setSelected("")}><X aria-hidden="true" /></button>
      </header>
      <Suspense fallback={<p role="status" className="p-3">{ar ? "جارٍ التحميل…" : "Loading…"}</p>}>
        <Thread key={selected} viewerId={viewerId} customerId={selected} sender="support" ar={ar} canDelete={role === "admin"} onUnblocked={() => setSelected("")} />
      </Suspense>
    </section>
  );
  if (!incoming) return null;
  const dismiss = () => setDismissed(previous => ({ ...previous, [incoming.customer_id]: incoming.created_at }));
  return (
    <aside className={position + " dashboard-chat-alert flex items-center gap-2 px-3 py-1"}>
      <MessageCircle className="size-5 shrink-0 text-primary" />
      <p role="status" className="flex-1 text-[13.5px] font-medium">{ar ? "رسالة جديدة من زبون" : "New customer message"}</p>
      <button className="sc-link min-h-11 px-2" onClick={() => { dismiss(); setSelected(incoming.customer_id); }}>{ar ? "ردّ" : "Reply"}</button>
      <button className="sc-btn is-icon is-ghost" aria-label={closeLabel} onClick={dismiss}><X aria-hidden="true" /></button>
    </aside>
  );
}
