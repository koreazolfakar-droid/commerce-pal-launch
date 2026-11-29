import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { SupportThread } from "@/components/support/SupportThread";
import { loadSupportInbox, SUPPORT_INBOX_REFRESH_MS, SUPPORT_ERROR_REFRESH_MS } from "@/lib/supportChat";

export default function SupportMessagesPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const { user } = useCustomerAuth();
  const viewerId = user?.id ?? "";
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const { data, isPending, isError, fetchStatus, refetch } = useQuery({
    queryKey: ["support-inbox", viewerId, page], queryFn: () => loadSupportInbox(page),
    enabled: Boolean(viewerId),
    refetchInterval: (query) => query.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : SUPPORT_INBOX_REFRESH_MS,
    refetchIntervalInBackground: true, refetchOnWindowFocus: "always", refetchOnReconnect: "always", gcTime: 0, retry: false,
  });
  const conversations = (data?.conversations ?? []).filter((row) => (row.body + " " + row.customer_id).toLowerCase().includes(search.trim().toLowerCase()));
  return <div className="min-w-0 space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">{ar ? "محادثات الدعم" : "Support inbox"}</h1><p className="text-sm text-muted-foreground">{ar ? "استقبل رسائل الزبائن وردّ عليها من هنا." : "Read customer messages and reply here."}</p></div><div className="flex flex-wrap items-center gap-3"><span role="status" data-testid="support-inbox-sync" className="flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden="true" className={"size-2 rounded-full " + (isError || fetchStatus === "paused" ? "bg-amber-500" : "bg-emerald-500")} />{fetchStatus === "paused" ? (ar ? "غير متصل" : "Offline") : isError ? (ar ? "إعادة الاتصال…" : "Reconnecting…") : isPending ? (ar ? "جارٍ الاتصال…" : "Connecting…") : (ar ? "تحديث تلقائي" : "Auto refresh")}</span><button type="button" onClick={() => void refetch()} className="min-h-11 rounded-lg border border-border px-4 text-sm">{ar ? "تحديث" : "Refresh"}</button></div></header>
    <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(250px,320px)_minmax(0,1fr)]">
      <aside className={"min-w-0 rounded-xl border border-border bg-card p-3 " + (selected ? "hidden lg:block" : "")}>
        <input aria-label={ar ? "بحث في الصفحة" : "Search this page"} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ar ? "بحث في الرسائل…" : "Search messages on this page…"} className="mb-3 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm" />
        {isPending && <p className="p-3 text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>}
        {isError && <p role="alert" className="p-3 text-sm text-destructive">{ar ? "تعذّر تحميل المحادثات." : "Could not load conversations."}</p>}
        {!isPending && !isError && !conversations.length && <p className="p-3 text-sm text-muted-foreground">{ar ? "لا توجد محادثات." : "No conversations yet."}</p>}
        <div className="max-h-[55dvh] divide-y divide-border overflow-y-auto">{conversations.map((row) => <button key={row.customer_id} type="button" aria-pressed={selected === row.customer_id} onClick={() => setSelected(row.customer_id)} className={"block w-full min-w-0 rounded-lg p-3 text-start " + (selected === row.customer_id ? "bg-muted" : "hover:bg-muted/50")}><div className="flex items-center justify-between gap-2"><strong className="text-sm">{ar ? "زبون" : "Customer"} · {row.customer_id.slice(0, 8)}</strong>{row.sender === "customer" && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">{ar ? "بانتظار الرد" : "Needs reply"}</span>}</div><p className="mt-1 truncate text-sm text-muted-foreground">{row.body}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(row.created_at).toLocaleString(ar ? "ar-LB" : "en-GB")}</p></button>)}</div>
        <div className="mt-3 flex items-center justify-between gap-2 text-xs"><button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0,p-1))} className="min-h-10 underline disabled:opacity-40">{ar ? "السابق" : "Previous"}</button><span>{page+1}</span><button type="button" disabled={!data?.hasMore} onClick={() => setPage((p) => p+1)} className="min-h-10 underline disabled:opacity-40">{ar ? "التالي" : "Next"}</button></div>
      </aside>
      <section className={"min-h-0 min-w-0 flex-col rounded-xl border border-border bg-card " + (selected ? "flex h-[min(65dvh,640px)] min-h-[300px]" : "hidden lg:flex lg:min-h-[400px]")}>
        {selected && viewerId ? <><header className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3"><strong className="text-sm">{ar ? "محادثة الزبون" : "Customer conversation"} · {selected.slice(0,8)}</strong><button type="button" onClick={() => setSelected("")} className="min-h-10 rounded-lg border border-border px-3 text-sm">{ar ? "العودة للقائمة" : "Back to inbox"}</button></header><SupportThread key={viewerId + selected} customerId={selected} viewerId={viewerId} sender="support" ar={ar} /></> : <div className="grid flex-1 place-content-center gap-3 p-6 text-center text-muted-foreground"><MessageCircle className="mx-auto size-8" /><p>{ar ? "اختر محادثة." : "Select a conversation."}</p></div>}
      </section>
    </div>
  </div>;
}
