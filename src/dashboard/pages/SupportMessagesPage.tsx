import { useState } from "react";
import { fetchProductByHandle } from "@/lib/storefrontData";
import { productPrimaryVariant } from "@/lib/productPricing";
import { supportProductPreview } from "@/lib/supportChat";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Headphones, MessageCircle, RefreshCw, Search } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { SupportProductCard } from "@/components/support/SupportProductCard";
import { supportProductPath, loadSupportMessages, SUPPORT_THREAD_REFRESH_MS } from "@/lib/supportChat";
import { SupportThread } from "@/components/support/SupportThread";
import { loadSupportInbox, loadSupportCustomerProfiles, SUPPORT_INBOX_REFRESH_MS, SUPPORT_ERROR_REFRESH_MS } from "@/lib/supportChat";

export default function SupportMessagesPage() {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const { user } = useCustomerAuth();
  const viewerId = user?.id ?? "";
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState("");
  const [search, setSearch] = useState("");
  const [needsReplyOnly, setNeedsReplyOnly] = useState(false);
  const { data, isPending, isError, fetchStatus, refetch } = useQuery({
    queryKey: ["support-inbox", viewerId, page], queryFn: () => loadSupportInbox(page),
    enabled: Boolean(viewerId),
    refetchInterval: (query) => query.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : SUPPORT_INBOX_REFRESH_MS,
    refetchIntervalInBackground: true, refetchOnWindowFocus: "always", refetchOnReconnect: "always", gcTime: 0, retry: false,
  });
  const ids = [...new Set([selected, ...(data?.conversations ?? []).map(row => row.customer_id)].filter(Boolean))].slice(0,50).sort();
  const { data: profiles = [], isError: profilesError } = useQuery({
    queryKey: ["support-customer-profiles", viewerId, ids], queryFn: () => loadSupportCustomerProfiles(ids),
    enabled: Boolean(viewerId && ids.length), staleTime: 30000, refetchInterval: 60000, gcTime: 0, retry: false,
  });
  const profileById = new Map(profiles.map(profile => [profile.customer_id, profile]));
  const selectedProfile = profileById.get(selected);
  // Same key as the latest thread: shared cache, no extra polling request.
  const { data: latestMessages = [] } = useQuery({
    queryKey: ["support-chat", viewerId, "support", selected, 0],
    queryFn: () => loadSupportMessages(selected, 0),
    enabled: Boolean(selected && viewerId), refetchInterval: (query) => query.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : SUPPORT_THREAD_REFRESH_MS, gcTime: 0, retry: false,
  });
  const productInterests = latestMessages.filter(m => m.sender === "customer" && m.product_context).reverse();
  const currentInterest = productInterests[0];
  const savedProduct = currentInterest?.product_context;
  const { data: currentCatalogProduct, isPending: currentCatalogPending, isError: currentCatalogError } = useQuery({
    queryKey: ["support-current-catalog", viewerId, savedProduct?.handle],
    queryFn: () => fetchProductByHandle(savedProduct!.handle),
    enabled: Boolean(savedProduct?.handle), staleTime: 15000, refetchInterval: 30000, gcTime: 0, retry: false,
  });
  const liveVariant = savedProduct?.variant_id ? currentCatalogProduct?.node.variants.edges.find(edge => edge.node.id === savedProduct.variant_id)?.node : currentCatalogProduct ? productPrimaryVariant(currentCatalogProduct) : undefined;
  const liveProduct = currentCatalogProduct && (!savedProduct?.variant_id || liveVariant) ? supportProductPreview(currentCatalogProduct, liveVariant) : null;
  const [copyState, setCopyState] = useState("");

  const needsReplyCount = (data?.conversations ?? []).filter(row => row.sender === "customer").length;
  const conversations = (data?.conversations ?? []).filter((row) => {
    const profile = profileById.get(row.customer_id);
    return (!needsReplyOnly || row.sender === "customer") && [row.body, row.customer_id, profile?.full_name, profile?.phone, profile?.email].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  });
  return <div className="min-w-0 space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="flex min-w-0 items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Headphones className="size-5" aria-hidden="true" /></span><div><h1 className="text-xl font-semibold sm:text-2xl">{ar ? "محادثات الدعم" : "Support inbox"}</h1><p className="text-sm text-muted-foreground">{ar ? "تابع طلبات الزبائن وردّ عليها من مكان واحد." : "Keep up with customer questions and replies."}</p></div></div>
      <div className="flex items-center gap-3"><span role="status" data-testid="support-inbox-sync" className="flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden="true" className={"size-2 rounded-full " + (isError || fetchStatus === "paused" ? "bg-amber-500" : "bg-emerald-500")} />{fetchStatus === "paused" ? (ar ? "غير متصل" : "Offline") : isError ? (ar ? "إعادة الاتصال…" : "Reconnecting…") : isPending ? (ar ? "جارٍ الاتصال…" : "Connecting…") : (ar ? "تحديث تلقائي" : "Auto refresh")}</span><button type="button" onClick={() => void refetch()} className="flex min-h-11 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><RefreshCw className="size-4" aria-hidden="true" />{ar ? "تحديث" : "Refresh"}</button></div>
    </header>
    <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)] xl:grid-cols-[minmax(260px,320px)_minmax(0,1fr)_minmax(220px,270px)]">
      <aside aria-label={ar ? "قائمة المحادثات" : "Conversation list"} className={"min-w-0 overflow-hidden rounded-2xl border border-border bg-card " + (selected ? "hidden lg:block" : "")}>
        <div className="space-y-3 border-b border-border p-3 sm:p-4"><div className="flex items-center justify-between gap-2"><h2 className="font-semibold">{ar ? "الرسائل" : "Messages"}</h2><span className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">{data?.conversations.length ?? 0}</span></div>
          <label className="relative block"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true"/><span className="sr-only">{ar ? "بحث في محادثات الصفحة الحالية" : "Search conversations on this page"}</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ar ? "ابحث بالاسم أو الرسالة…" : "Search name or message…"} className="min-h-11 w-full rounded-lg border border-input bg-background ps-10 pe-3 text-sm focus-visible:outline-2 focus-visible:outline-primary" /></label>
          <div className="flex gap-2" role="group" aria-label={ar ? "تصفية المحادثات" : "Filter conversations"}><button type="button" aria-pressed={!needsReplyOnly} onClick={() => setNeedsReplyOnly(false)} className={"min-h-10 flex-1 rounded-lg border px-2 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-ring " + (!needsReplyOnly ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted")}>{ar ? "الكل" : "All"}</button><button type="button" aria-pressed={needsReplyOnly} onClick={() => setNeedsReplyOnly(true)} className={"min-h-10 flex-1 rounded-lg border px-2 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-ring " + (needsReplyOnly ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted")}>{ar ? "بانتظار الرد" : "Needs reply"} · {needsReplyCount}</button></div>
        </div>
        {isPending && <p className="p-4 text-sm text-muted-foreground">{ar ? "جارٍ تحميل المحادثات…" : "Loading conversations…"}</p>}
        {isError && <div className="space-y-2 p-4"><p role="alert" className="text-sm text-destructive">{ar ? "تعذّر تحميل المحادثات." : "Could not load conversations."}</p><button type="button" onClick={() => void refetch()} className="min-h-10 text-sm font-medium text-primary underline">{ar ? "إعادة المحاولة" : "Try again"}</button></div>}
        {!isPending && !isError && !conversations.length && <div className="grid justify-items-center gap-2 px-4 py-10 text-center"><MessageCircle className="size-7 text-muted-foreground" aria-hidden="true"/><p className="text-sm font-medium">{search || needsReplyOnly ? (ar ? "لا توجد نتائج مطابقة" : "No matching conversations") : (ar ? "لا توجد محادثات بعد" : "No conversations yet")}</p><p className="text-xs text-muted-foreground">{search ? (ar ? "جرّب اسمًا أو كلمة مختلفة في هذه الصفحة." : "Try another name or word on this page.") : needsReplyOnly ? (ar ? "لا توجد رسائل بانتظار رد في هذه الصفحة." : "No replies needed on this page.") : (ar ? "ستظهر رسائل الزبائن هنا." : "Customer messages will appear here.")}</p></div>}
        <div className="max-h-[62dvh] divide-y divide-border overflow-y-auto lg:max-h-[min(72dvh,760px)]">{conversations.map((row) => { const profile = profileById.get(row.customer_id); return <button key={row.customer_id} type="button" aria-pressed={selected === row.customer_id} onClick={() => { setCopyState(""); setSelected(row.customer_id); }} className={"block min-h-20 w-full min-w-0 p-3 text-start transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary " + (selected === row.customer_id ? "bg-primary/10" : "hover:bg-muted/60")}><span className="flex min-w-0 items-start gap-3"><span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-xs font-bold text-primary">{profile?.avatar_url ? <img src={profile.avatar_url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : (profile?.full_name?.slice(0,2).toUpperCase() || "SC")}</span><span className="min-w-0 flex-1"><span className="flex min-w-0 items-start justify-between gap-2"><strong className="truncate text-sm">{profile?.full_name || (ar ? "زبون" : "Customer")}</strong><time dateTime={row.created_at} className="shrink-0 text-[11px] text-muted-foreground">{new Date(row.created_at).toLocaleDateString(ar ? "ar-LB" : "en-GB", { day: "numeric", month: "short" })}</time></span><span className="sr-only">{row.customer_id.slice(0, 8)}</span><span className="mt-1 block line-clamp-2 text-sm leading-5 text-muted-foreground" dir="auto">{row.body}</span><span className="mt-2 block text-xs font-medium text-primary">{row.sender === "customer" ? (ar ? "● بانتظار الرد" : "● Needs reply") : (ar ? "تم الرد" : "Replied")}</span></span></span></button>; })}</div>
        <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-1 text-xs"><button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0,p-1))} className="min-h-10 font-medium text-primary underline disabled:opacity-40">{ar ? "السابق" : "Previous"}</button><span className="text-muted-foreground">{ar ? "صفحة" : "Page"} {page+1}</span><button type="button" disabled={!data?.hasMore} onClick={() => setPage((p) => p+1)} className="min-h-10 font-medium text-primary underline disabled:opacity-40">{ar ? "التالي" : "Next"}</button></div>
      </aside>
      <section className={"min-h-0 min-w-0 overflow-hidden rounded-2xl border border-border bg-card " + (selected ? "flex h-[min(76dvh,800px)] min-h-[380px] flex-col" : "hidden lg:flex lg:min-h-[480px] lg:flex-col")}>
        {selected && viewerId ? <><header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-2.5 sm:px-4"><div className="flex min-w-0 items-center gap-2.5"><button type="button" onClick={() => setSelected("")} aria-label={ar ? "العودة لقائمة المحادثات" : "Back to conversations"} className="grid size-11 shrink-0 place-items-center rounded-lg hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring lg:hidden"><ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true" /></button><span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-xs font-bold text-primary">{selectedProfile?.avatar_url ? <img src={selectedProfile.avatar_url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : (selectedProfile?.full_name?.slice(0,2).toUpperCase() || "SC")}</span><div className="min-w-0"><h2 className="truncate text-sm font-semibold">{selectedProfile?.full_name || (ar ? "محادثة الزبون" : "Customer conversation")}</h2><p className="truncate text-xs text-muted-foreground">{currentInterest ? (ar ? "استفسار عن منتج" : "Product inquiry") : (ar ? "محادثة دعم خاصة" : "Private support conversation")}</p></div></div><span className="hidden shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary sm:inline-flex">{ar ? "الرد من الدعم" : "Support reply"}</span></header><SupportThread key={viewerId + selected} customerId={selected} viewerId={viewerId} sender="support" ar={ar} /></> : <div className="grid flex-1 place-content-center justify-items-center gap-3 p-6 text-center"><span className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary"><MessageCircle className="size-7" aria-hidden="true" /></span><h2 className="font-semibold">{ar ? "ابدأ من قائمة المحادثات" : "Choose a conversation"}</h2><p className="max-w-xs text-sm text-muted-foreground">{ar ? "اختر رسالة لعرض تفاصيلها والرد على الزبون." : "Select a message to see its details and reply to the customer."}</p></div>}
      </section>
      {selected && <aside data-testid="support-customer-profile" className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4 lg:col-span-2 xl:col-span-1 xl:max-h-[min(76dvh,800px)] xl:overflow-y-auto">
        <div className="border-b border-border pb-3"><h2 className="font-semibold">{ar ? "معلومات الزبون" : "Customer profile"}</h2><p className="mt-1 text-xs text-muted-foreground">{ar ? "بيانات الحساب والمنتجات المرتبطة بالمحادثة" : "Account details and products in this conversation"}</p></div>
        {currentInterest?.product_context && <section className="space-y-2 border-b border-border pb-3" data-testid="support-current-product"><h3 className="text-sm font-semibold">{ar ? "الاستفسار الحالي عن منتج" : "Current product inquiry"}</h3><SupportProductCard product={currentInterest.product_context} ar={ar}/><h3 className="text-xs font-semibold">{ar ? "بيانات الكتالوج الحالية" : "Current catalog details"}</h3>{liveProduct ? <SupportProductCard product={liveProduct} ar={ar} preview/> : <p className="text-xs text-muted-foreground">{currentCatalogPending ? (ar ? "جارٍ التحميل…" : "Loading…") : currentCatalogError ? (ar ? "تعذر التحديث" : "Could not refresh") : (ar ? "المنتج أو المتغير لم يعد متاحاً" : "Product or variant no longer listed")}</p>}<p className="text-xs text-muted-foreground">{new Date(currentInterest.created_at).toLocaleString(ar ? "ar-LB" : "en-GB")}</p><button type="button" onClick={() => { const context = currentInterest.product_context; if (context) void navigator.clipboard.writeText(window.location.origin + supportProductPath(context.handle)).then(() => setCopyState(ar ? "تم النسخ" : "Copied"), () => setCopyState(ar ? "تعذر النسخ" : "Copy failed")); }} className="min-h-9 rounded-lg border border-border px-3 text-xs">{ar ? "نسخ رابط المنتج" : "Copy product link"}</button><span role="status" className="ms-2 text-xs text-muted-foreground">{copyState}</span><h3 className="text-xs font-semibold">{ar ? "الاهتمام الأخير بالمنتجات (آخر 50 رسالة)" : "Recent product interest (last 50 messages)"}</h3>{productInterests.slice(1, 4).map(item => item.product_context && <div key={item.id}><SupportProductCard product={item.product_context} ar={ar}/><p className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString(ar ? "ar-LB" : "en-GB")}</p></div>)}</section>}
        {profilesError ? <p role="alert" className="text-xs text-destructive">{ar ? "تعذّر تحميل الملف الشخصي." : "Could not load customer profile."}</p> : selectedProfile ? <>
          <div className="flex items-center gap-3"><span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 font-semibold text-primary">{selectedProfile.avatar_url ? <img src={selectedProfile.avatar_url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : (selectedProfile.full_name.slice(0,2).toUpperCase() || "SC")}</span><div className="min-w-0"><p className="break-words font-semibold">{selectedProfile.full_name || (ar ? "زبون" : "Customer")}</p><p className="text-xs text-muted-foreground">{selectedProfile.google_account ? "Google" : (ar ? "حساب مسجّل" : "Registered account")}</p></div></div>
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">{ar ? "رقم الهاتف" : "Phone"}</dt><dd dir="ltr" className="break-all text-start">{selectedProfile.phone || "—"}</dd>{selectedProfile.phone && <p className="text-xs text-muted-foreground">{selectedProfile.phone_verified ? (ar ? "موثّق" : "Verified") : (ar ? "غير موثّق" : "Unverified")}</p>}</div>
            <div><dt className="text-xs text-muted-foreground">{ar ? "البريد الإلكتروني" : "Email"}</dt><dd className="break-all">{selectedProfile.email || "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{ar ? "الطلبات المرتبطة بالحساب" : "Account orders"}</dt><dd>{selectedProfile.order_count}</dd></div>
            <div><dt className="text-xs text-muted-foreground">{ar ? "تاريخ التسجيل" : "Joined"}</dt><dd>{new Date(selectedProfile.account_created_at).toLocaleDateString(ar ? "ar-LB" : "en-GB")}</dd></div>
          </dl>
        </> : <p className="text-sm text-muted-foreground">{ar ? "جارٍ تحميل الملف…" : "Loading profile…"}</p>}
      </aside>}
    </div>
  </div>;
}
