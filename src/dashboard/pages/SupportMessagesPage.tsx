import { useState } from "react";
import { fetchProductByHandle } from "@/lib/storefrontData";
import { productPrimaryVariant } from "@/lib/productPricing";
import { supportProductPreview } from "@/lib/supportChat";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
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

  const conversations = (data?.conversations ?? []).filter((row) => {
    const profile = profileById.get(row.customer_id);
    return (!needsReplyOnly || row.sender === "customer") && [row.body, row.customer_id, profile?.full_name, profile?.phone, profile?.email].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  });
  return <div className="min-w-0 space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-semibold">{ar ? "محادثات الدعم" : "Support inbox"}</h1><p className="text-sm text-muted-foreground">{ar ? "استقبل رسائل الزبائن وردّ عليها من هنا." : "Read customer messages and reply here."}</p></div><div className="flex flex-wrap items-center gap-3"><span role="status" data-testid="support-inbox-sync" className="flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden="true" className={"size-2 rounded-full " + (isError || fetchStatus === "paused" ? "bg-amber-500" : "bg-emerald-500")} />{fetchStatus === "paused" ? (ar ? "غير متصل" : "Offline") : isError ? (ar ? "إعادة الاتصال…" : "Reconnecting…") : isPending ? (ar ? "جارٍ الاتصال…" : "Connecting…") : (ar ? "تحديث تلقائي" : "Auto refresh")}</span><button type="button" onClick={() => void refetch()} className="min-h-11 rounded-lg border border-border px-4 text-sm">{ar ? "تحديث" : "Refresh"}</button></div></header>
    <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(240px,300px)_minmax(0,1fr)] xl:grid-cols-[minmax(240px,300px)_minmax(0,1fr)_minmax(200px,260px)]">
      <aside className={"min-w-0 rounded-xl border border-border bg-card p-3 " + (selected ? "hidden lg:block" : "")}>
        <input aria-label={ar ? "بحث في الصفحة" : "Search this page"} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ar ? "الاسم، الهاتف، البريد…" : "Name, phone, email…"} className="mb-3 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm" />
        <div className="mb-2 flex gap-2">
          <button type="button" aria-pressed={!needsReplyOnly} onClick={() => setNeedsReplyOnly(false)} className={"min-h-10 flex-1 rounded-lg border px-2 text-xs font-medium " + (!needsReplyOnly ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-muted-foreground")}>{ar ? "الكل" : "All"}</button>
          <button type="button" aria-pressed={needsReplyOnly} onClick={() => setNeedsReplyOnly(true)} className={"min-h-10 flex-1 rounded-lg border px-2 text-xs font-medium " + (needsReplyOnly ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-muted-foreground")}>{ar ? "بانتظار الرد" : "Needs reply"} · {(data?.conversations ?? []).filter(row => row.sender === "customer").length}</button>
        </div>
        {isPending && <p className="p-3 text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>}
        {isError && <p role="alert" className="p-3 text-sm text-destructive">{ar ? "تعذّر تحميل المحادثات." : "Could not load conversations."}</p>}
        {!isPending && !isError && !conversations.length && <p className="p-3 text-sm text-muted-foreground">{ar ? "لا توجد محادثات مطابقة." : "No matching conversations."}</p>}
        <div className="max-h-[55dvh] divide-y divide-border overflow-y-auto">{conversations.map((row) => { const profile = profileById.get(row.customer_id); return <button key={row.customer_id} type="button" aria-pressed={selected === row.customer_id} onClick={() => { setCopyState(""); setSelected(row.customer_id); }} className={"block w-full min-w-0 rounded-lg p-3 text-start " + (selected === row.customer_id ? "bg-muted" : "hover:bg-muted/50")}><div className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2"><span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 text-xs font-bold text-primary">{profile?.avatar_url ? <img src={profile.avatar_url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : (profile?.full_name?.slice(0,2).toUpperCase() || "SC")}</span><span className="min-w-0"><strong className="block truncate text-sm">{profile?.full_name || (ar ? "زبون" : "Customer")}</strong><span className="block text-xs text-muted-foreground">{row.customer_id.slice(0, 8)}</span></span></span>{row.sender === "customer" && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">{ar ? "بانتظار الرد" : "Needs reply"}</span>}</div><p className="mt-1 truncate text-sm text-muted-foreground">{row.body}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(row.created_at).toLocaleString(ar ? "ar-LB" : "en-GB")}</p></button>; })}</div>
        <div className="mt-3 flex items-center justify-between gap-2 text-xs"><button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0,p-1))} className="min-h-10 underline disabled:opacity-40">{ar ? "السابق" : "Previous"}</button><span>{page+1}</span><button type="button" disabled={!data?.hasMore} onClick={() => setPage((p) => p+1)} className="min-h-10 underline disabled:opacity-40">{ar ? "التالي" : "Next"}</button></div>
      </aside>
      <section className={"min-h-0 min-w-0 flex-col rounded-xl border border-border bg-card " + (selected ? "flex h-[min(72dvh,760px)] min-h-[340px]" : "hidden lg:flex lg:min-h-[400px]")}>
        {selected && viewerId ? <><header className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3"><strong className="text-sm">{selectedProfile?.full_name || (ar ? "محادثة الزبون" : "Customer conversation")} · {selected.slice(0,8)}</strong>{currentInterest && <span className="rounded-full bg-primary/10 px-2 py-1 text-xs font-medium text-primary">{ar ? "استفسار عن منتج" : "Product inquiry"}</span>}<button type="button" onClick={() => setSelected("")} className="min-h-10 rounded-lg border border-border px-3 text-sm">{ar ? "العودة للقائمة" : "Back to inbox"}</button></header><SupportThread key={viewerId + selected} customerId={selected} viewerId={viewerId} sender="support" ar={ar} /></> : <div className="grid flex-1 place-content-center gap-3 p-6 text-center text-muted-foreground"><MessageCircle className="mx-auto size-8" /><p>{ar ? "اختر محادثة." : "Select a conversation."}</p></div>}
      </section>
      {selected && <aside data-testid="support-customer-profile" className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 lg:col-span-2 xl:col-span-1">
        <h2 className="font-semibold">{ar ? "معلومات الزبون" : "Customer profile"}</h2>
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
