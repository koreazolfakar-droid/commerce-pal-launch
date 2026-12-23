import { useEffect, useRef, useState } from "react";
import { getDashboardOrder, listSupportAccountOrders, nextOrderStatus, updateDashboardOrderStatus, type DashboardOrderStatus, type SupportAccountOrderFilter } from "@/dashboard/data/orders";
import { formatPrice } from "@/lib/productPricing";
import { fetchProductByHandle } from "@/lib/storefrontData";
import { productPrimaryVariant } from "@/lib/productPricing";
import { supportProductPreview } from "@/lib/supportChat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MessageCircle, RefreshCw, Search, ChevronDown, ChevronLeft, ChevronRight, Phone, Mail, ShoppingBag, CalendarDays, Copy, Pin, X, MoreVertical, ArrowDownUp, Clock3, Keyboard } from "lucide-react";
import { readSupportInboxSort, sortSupportInbox, supportAvatarHue, supportAwaitsReply, supportInitials, supportWaitLabel, supportWaitTone, supportWaitingMinutes, writeSupportInboxSort, type SupportInboxSort } from "@/components/support/supportInboxPresentation";
import { useLanguage } from "@/dashboard/i18n";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { SupportProductCard } from "@/components/support/SupportProductCard";
import { supportProductPath, loadSupportThread, EMPTY_SUPPORT_MESSAGES } from "@/lib/supportChat";
import { SupportThread } from "@/components/support/SupportThread";
import { useSupportInboxSignals } from "@/components/support/useSupportInboxSignals";
import { useSupportAdditionsForOrders, type SupportOrderAddition } from "@/components/support/SupportOrderAddition";
import { loadSupportInbox, loadSupportCustomerProfiles, supportInboxAction, type SupportInboxFilter, type SupportInboxCategory, SUPPORT_INBOX_REFRESH_MS, SUPPORT_ERROR_REFRESH_MS } from "@/lib/supportChat";

const advanceLabels: Partial<Record<DashboardOrderStatus, [string, string]>> = {
  confirmed: ["Confirm order", "تأكيد الطلب"],
  processing: ["Start processing", "بدء التحضير"],
  ready: ["Mark ready", "الطلب جاهز"],
  out_for_delivery: ["Out for delivery", "إرسال للتوصيل"],
  delivered: ["Mark delivered", "تم التسليم"],
  done: ["Mark DONE", "إكمال الطلب"],
};

function SupportAccountOrderDetails({ orderId, viewerId, customerId, ar, additions }: { orderId: string; viewerId: string; customerId: string; ar: boolean; additions: SupportOrderAddition[] }) {
  const queryClient = useQueryClient();
  const detailKey = ["support-account-order-detail", viewerId, customerId, orderId];
  const detail = useQuery({
    queryKey: detailKey,
    queryFn: () => getDashboardOrder(orderId),
    staleTime: 0, gcTime: 0, retry: false,
    refetchOnWindowFocus: true, refetchInterval: 15000,
  });
  const changeStatus = useMutation({
    mutationFn: ({ status, version }: { status: DashboardOrderStatus; version: number }) =>
      updateDashboardOrderStatus(orderId, status, version),
    onMutate: () => queryClient.cancelQueries({ queryKey: detailKey, exact: true }),
    onSuccess: (saved) => {
      queryClient.setQueryData(detailKey, saved);
    },
    onSettled: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: detailKey, exact: true }),
        queryClient.invalidateQueries({ queryKey: ["support-account-orders", viewerId, customerId] }),
      ]);
    },
  });
  const order = detail.data;
  if (detail.isPending) return <p role="status" className="text-xs text-muted-foreground">{ar ? "جارٍ تحميل المنتجات…" : "Loading ordered items…"}</p>;
  if (detail.isError || !order || order.id !== orderId) return <div className="space-y-2"><p role="alert" className="text-xs text-destructive">{ar ? "تعذّر تحميل تفاصيل الطلب." : "Could not load order details."}</p><button type="button" onClick={() => void detail.refetch()} className="min-h-10 text-xs font-medium text-primary">{ar ? "إعادة المحاولة" : "Try again"}</button></div>;
  const next = nextOrderStatus(order.status);
  const needsPayment = next === "done" && order.paymentStatus === "unpaid";
  const action = next && advanceLabels[next]?.[ar ? 1 : 0];
  return <div data-testid="support-order-details" className="space-y-3 border-t border-border/60 pt-3">
    <div className="flex items-center justify-between gap-2"><h4 className="text-xs font-semibold">{ar ? "المنتجات المطلوبة" : "Ordered items"}</h4><span className="text-xs text-muted-foreground">{order.items.reduce((sum, item) => sum + item.quantity, 0)}</span></div>
    {!order.items.length && <p className="text-xs text-muted-foreground">{ar ? "لا توجد منتجات." : "No items."}</p>}
    <ul className="divide-y divide-border/60">
      {order.items.map(item => {
        const added = item.variantId ? additions.filter(row => row.variant_id === item.variantId).reduce((sum,row) => sum + row.quantity,0) : 0;
        return <li key={item.id} data-testid="support-order-item" className="flex min-w-0 items-start gap-2 py-2">
        <div className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted/50">{item.imageUrl ? <img src={item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-contain" /> : <ShoppingBag className="size-4 text-muted-foreground" aria-hidden="true"/>}</div>
        <div className="min-w-0 flex-1"><p className="break-words text-xs font-medium">{item.title}</p>{added > 0 && <span data-testid="support-order-item-added" className="mt-1 inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">{ar ? "أضيف عبر المحادثة" : "Added via chat"} · +{added}</span>}{item.variantTitle && <p className="break-words text-[11px] text-muted-foreground">{item.variantTitle}</p>}<p className="mt-1 text-[11px] text-muted-foreground"><bdi>{item.quantity} × {formatPrice(String(item.unitPrice), order.currency)}</bdi></p><p className="text-xs font-semibold"><bdi>{formatPrice(String(item.lineTotal), order.currency)}</bdi></p></div>
      </li>; })}
    </ul>
    <dl className="space-y-1 rounded-lg bg-muted/40 p-2 text-xs">
      <div className="flex justify-between gap-2"><dt>{ar ? "المجموع الفرعي" : "Subtotal"}</dt><dd><bdi>{formatPrice(String(order.subtotal), order.currency)}</bdi></dd></div>
      <div className="flex justify-between gap-2"><dt>{ar ? "التوصيل" : "Delivery"}</dt><dd><bdi>{formatPrice(String(order.shippingTotal), order.currency)}</bdi></dd></div>
      {order.discountTotal > 0 && <div className="flex justify-between gap-2"><dt>{ar ? "الخصم" : "Discount"}</dt><dd><bdi>−{formatPrice(String(order.discountTotal), order.currency)}</bdi></dd></div>}
      <div className="flex justify-between gap-2 border-t border-border pt-1 font-semibold"><dt>{ar ? "الإجمالي" : "Total"}</dt><dd><bdi>{formatPrice(String(order.total), order.currency)}</bdi></dd></div>
    </dl>
    {next && action && <div className="space-y-2">
      <button type="button" data-testid="support-order-advance" disabled={changeStatus.isPending || detail.isFetching || needsPayment} onClick={() => {
        if (next === "delivered" && !window.confirm(ar ? "تأكيد تسليم هذا الطلب؟" : "Confirm this order was delivered?")) return;
        changeStatus.mutate({ status: next, version: order.version });
      }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-ring">{changeStatus.isPending ? (ar ? "جارٍ الحفظ…" : "Saving…") : action}</button>
      {needsPayment && <p className="text-xs text-muted-foreground">{ar ? "يجب تسجيل الدفع قبل إكمال الطلب." : "Record payment before completing the order."}</p>}
    </div>}
    {changeStatus.isError && <p role="alert" className="text-xs text-destructive">{ar ? "تعذّر تأكيد تحديث الحالة. تحقّق من الحالة المحدّثة قبل إعادة المحاولة." : "Could not confirm the status update. Check the refreshed status before retrying."}</p>}
    {changeStatus.isSuccess && <p role="status" className="text-xs font-medium text-primary">{ar ? "تم تحديث حالة الطلب." : "Order status updated."}</p>}
    {!next && <p className="text-xs text-muted-foreground">{ar ? "لا توجد إجراءات حالة إضافية." : "No further status actions."}</p>}
  </div>;
}

export default function SupportMessagesPage() {
  const { user } = useCustomerAuth();
  const viewerId = user?.id ?? "";
  return <SupportInboxWorkspace key={viewerId} viewerId={viewerId} />;
}

function SupportInboxWorkspace({ viewerId }: { viewerId: string }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [page, setPage] = useState(0);
  const openedConversation = useRef<HTMLButtonElement | null>(null);
  const [selected, setSelected] = useState(() => {
    const customer = new URLSearchParams(window.location.search).get("customer") ?? "";
    return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(customer) ? customer : "";
  });
  const selectedConversationRef = useRef(selected);
  useEffect(() => { selectedConversationRef.current = selected; }, [selected]);

  const [search, setSearch] = useState("");
  const [inboxFilter, setInboxFilter] = useState<SupportInboxFilter>("all");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [actionMenu, setActionMenu] = useState("");
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [inboxSort, setInboxSort] = useState<SupportInboxSort>(() => readSupportInboxSort());
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement | null>(null);
  // Waiting times are derived from the latest message time and refreshed locally.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const queryClient = useQueryClient();
  const inboxConnected=useSupportInboxSignals(viewerId);
  const searchPending = search.trim() !== submittedSearch;
  const shortSearch = search.trim().length === 1;
  useEffect(() => {
    const timer = window.setTimeout(() => { setSubmittedSearch(search.trim()); setPage(0); }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);
  const organization = useMutation({
    mutationFn: async (args: {id: string; action: "pin" | "archive" | "category" | "note" | "mark_all_read" | "mark_unread"; value?: string}) => {
      const result = await supportInboxAction(args.id, args.action, args.value);
      if (!result) throw new Error("Inbox upgrade unavailable");
      return result;
    },
    onSuccess: (result, args) => {
      if (args.action === "note") { queryClient.setQueryData(["support-inbox-preferences", viewerId, args.id], result); if (args.id === selected) setNoteDraft(null); }
      setActionMenu("");
      void queryClient.invalidateQueries({queryKey: ["support-inbox", viewerId]});
      void queryClient.invalidateQueries({queryKey: ["support-unread", viewerId]});
      void queryClient.invalidateQueries({queryKey: ["support-inbox-preferences", viewerId, args.id]});
    },
  });
  const [profileOpen, setProfileOpen] = useState(false);
  const selectConversation = (customerId: string) => {
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(customerId)) return;
    if (selectedConversationRef.current === customerId) return;
    const url = new URL(window.location.href);
    url.searchParams.set("customer", customerId);
    window.history.pushState({ ...(window.history.state ?? {}), supportConversation: customerId }, "", url);
    selectedConversationRef.current = customerId;
    setSelected(customerId);
  };
  const returnToInbox = () => {
    if (window.history.state?.supportConversation) {
      window.history.back();
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("customer");
    window.history.replaceState(window.history.state, "", url);
    selectedConversationRef.current = "";
    setSelected("");
    setExpandedOrderId("");
    setProfileOpen(false);
    setOrdersPage(0);
    requestAnimationFrame(() => openedConversation.current?.focus({ preventScroll: true }));
  };
  useEffect(() => {
    const onPopState = () => {
      const customer = new URLSearchParams(window.location.search).get("customer") ?? "";
      const next = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(customer) ? customer : "";
      selectedConversationRef.current = next;
      setSelected(next);
      setExpandedOrderId("");
      setProfileOpen(false);
      setOrdersPage(0);
      setOrdersFilter("all");
      setNoteDraft(null);
      setActionMenu("");
      requestAnimationFrame(() => {
        if (!next) openedConversation.current?.focus({ preventScroll: true });
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);
  const [ordersPage, setOrdersPage] = useState(0);
  const [expandedOrderId, setExpandedOrderId] = useState("");
  const [ordersFilter, setOrdersFilter] = useState<SupportAccountOrderFilter>("all");
  const accountOrders = useQuery({
    queryKey: ["support-account-orders", viewerId, selected, ordersPage, ordersFilter],
    queryFn: () => listSupportAccountOrders(selected, ordersPage, ordersFilter),
    enabled: Boolean(viewerId && selected && profileOpen),
    staleTime: 10000, refetchInterval: 15000, refetchOnWindowFocus: true, gcTime: 0, retry: false,
  });
  const additions = useSupportAdditionsForOrders(viewerId, selected, (accountOrders.data?.orders??[]).map(order=>order.id),profileOpen);
  const { data, isPending, isError, fetchStatus, refetch } = useQuery({
    queryKey: ["support-inbox", viewerId, page, inboxFilter, submittedSearch], queryFn: ({ signal }) => loadSupportInbox(page, inboxFilter, submittedSearch, signal),
    enabled: Boolean(viewerId) && !searchPending && !shortSearch,
    refetchInterval: (query) => query.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : inboxConnected || submittedSearch.length >= 2 || (typeof document !== "undefined" && document.hidden) ? 15000 : SUPPORT_INBOX_REFRESH_MS,
    refetchIntervalInBackground: true, refetchOnWindowFocus: "always", refetchOnReconnect: "always", gcTime: 0, retry: false,
  });
  const [enhancedAvailable, setEnhancedAvailable] = useState(false);
  useEffect(() => {
    if (!data) return;
    setEnhancedAvailable(data.enhanced);
    if (!data.enhanced && inboxFilter !== "all" && inboxFilter !== "needs_reply") {
      setInboxFilter("all"); setPage(0); setActionMenu("");
    }
  }, [data, inboxFilter]);
  const enhanced = data?.enhanced ?? enhancedAvailable;
  const prefs = useQuery({
    queryKey: ["support-inbox-preferences", viewerId, selected],
    queryFn: () => supportInboxAction(selected, "read"),
    enabled: Boolean(viewerId && selected && profileOpen && enhanced),
    staleTime: 10000, gcTime: 0, retry: false,
  });
  const ids = [...new Set((data?.conversations ?? []).map(row => row.customer_id))].slice(0,50).sort();
  const { data: profiles = [], isError: profilesError } = useQuery({
    queryKey: ["support-customer-profiles", viewerId, ids], queryFn: () => loadSupportCustomerProfiles(ids),
    enabled: Boolean(viewerId && ids.length), staleTime: 30000, refetchInterval: 60000, gcTime: 0, retry: false,
  });
  const profileById = new Map(profiles.map(profile => [profile.customer_id, profile]));
  const listedProfile = profileById.get(selected);
  // The selected account must remain stable when polling changes the inbox page.
  const selectedProfileQuery = useQuery({
    queryKey: ["support-selected-profile", viewerId, selected],
    queryFn: async () => (await loadSupportCustomerProfiles([selected])).find(profile => profile.customer_id === selected) ?? null,
    enabled: Boolean(viewerId && selected),
    initialData: listedProfile,
    staleTime: 30000, refetchInterval: 60000, gcTime: 0, retry: false,
  });
  const selectedProfile = selectedProfileQuery.data ?? listedProfile;
  // Same key as the latest thread: shared cache, no extra polling request.
  const { data: latestThread } = useQuery({
    queryKey: ["support-chat", viewerId, "support", selected, 0],
    queryFn: ({ signal }) => loadSupportThread(selected, 0, null, signal),
    enabled: Boolean(selected && viewerId), staleTime: 2000, gcTime: 0, retry: false,
  });
  const latestMessages = latestThread?.messages ?? EMPTY_SUPPORT_MESSAGES;
  const productInterests = latestMessages.filter(m => m.sender === "customer" && m.product_context).reverse();
  const currentInterest = productInterests[0];
  const savedProduct = currentInterest?.product_context;
  const { data: currentCatalogProduct, isPending: currentCatalogPending, isError: currentCatalogError } = useQuery({
    queryKey: ["support-current-catalog", viewerId, savedProduct?.handle],
    queryFn: () => fetchProductByHandle(savedProduct!.handle),
    enabled: Boolean(profileOpen && savedProduct?.handle), staleTime: 15000, refetchInterval: 30000, gcTime: 0, retry: false,
  });
  const liveVariant = savedProduct?.variant_id ? currentCatalogProduct?.node.variants.edges.find(edge => edge.node.id === savedProduct.variant_id)?.node : currentCatalogProduct ? productPrimaryVariant(currentCatalogProduct) : undefined;
  const liveProduct = currentCatalogProduct && (!savedProduct?.variant_id || liveVariant) ? supportProductPreview(currentCatalogProduct, liveVariant) : null;
  const [copyState, setCopyState] = useState("");

  const needsReplyOnly = inboxFilter === "needs_reply";
  const needsReplyCount = (data?.conversations ?? []).filter(row => row.sender === "customer" && !row.closed && !row.blocked).length;
  const filters: [SupportInboxFilter,string,string][] = [["all","All","الكل"],["needs_reply","Needs reply","بانتظار الرد"],["unread","Unread","غير مقروءة"],["open","Open","مفتوحة"],["closed","Closed","منتهية"],["pinned","Pinned","مثبتة"],["archived","Archived","الأرشيف"],["blocked","Blocked","محظورة"],["vip","VIP","VIP"]];
  const categories: [SupportInboxCategory,string,string][] = [["","No label","دون تصنيف"],["product","Product inquiry","استفسار عن منتج"],["order","Order","طلبية"],["delivery","Delivery","توصيل"],["complaint","Complaint","شكوى"],["warranty","Warranty","كفالة"],["vip","VIP","VIP"]];
  const categoryLabel = (category: SupportInboxCategory) => categories.find(item => item[0] === category)?.[ar ? 2 : 1];
  const quickFilters: SupportInboxFilter[] = enhanced ? ["all", "needs_reply", "unread"] : ["all", "needs_reply"];
  const changeFilter = (value: SupportInboxFilter) => {
    setInboxFilter(value); setPage(0); setActionMenu("");
  };
  const unreadChatCount = (data?.conversations ?? []).filter(row => (row.unread_count ?? 0) > 0).length;
  const showPageSummary = enhanced && inboxFilter === "all" && !submittedSearch && !searchPending && !isPending && !isError && Boolean(data);
  const conversations = sortSupportInbox((searchPending || shortSearch ? [] : data?.conversations ?? []).filter((row) => {
    const profile = profileById.get(row.customer_id);
    if (data?.enhanced) return true;
    return (!needsReplyOnly || row.sender === "customer") && [row.body, row.customer_id, profile?.full_name, profile?.phone, profile?.email].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  }), inboxSort);
  const conversationIds = conversations.map(row => row.customer_id).join(",");
  // Keyboard workflow: "/" search, Alt+↑/↓ previous/next conversation, "?" shortcut list.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      const typing = Boolean(target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)));
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        searchInput.current?.focus();
        return;
      }
      if (event.key === "?" && !typing) { event.preventDefault(); setShortcutsOpen(open => !open); return; }
      if (event.key === "Escape" && !typing) setShortcutsOpen(false);
      if (!event.altKey || event.ctrlKey || event.metaKey || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return;
      const ids = conversationIds ? conversationIds.split(",") : [];
      if (!ids.length) return;
      event.preventDefault();
      const index = ids.indexOf(selected);
      const next = index < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)));
      if (ids[next] === selected) return;
      const row = document.querySelector<HTMLButtonElement>('[data-support-row="' + ids[next] + '"]');
      if (row) { openedConversation.current = row; row.scrollIntoView({ block: "nearest" }); }
      setCopyState(""); setProfileOpen(false); setOrdersPage(0); setExpandedOrderId(""); setOrdersFilter("all"); setNoteDraft(null); setActionMenu("");
      selectConversation(ids[next]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [conversationIds, selected]);
  const changeSort = () => {
    const next: SupportInboxSort = inboxSort === "waiting" ? "recent" : "waiting";
    setInboxSort(next);
    writeSupportInboxSort(next);
  };
  const avatar = (id: string, profile: { avatar_url?: string | null; full_name?: string | null; email?: string | null } | null | undefined, size: string) => <span className={"support-avatar grid shrink-0 place-items-center overflow-hidden rounded-full text-xs font-bold " + size} style={{ "--support-avatar-hue": supportAvatarHue(id) } as React.CSSProperties}>{profile?.avatar_url ? <img src={profile.avatar_url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : supportInitials(profile?.full_name, profile?.email)}</span>;
  const waitChip = (row: { sender: string; created_at: string; closed?: boolean; blocked?: boolean }) => {
    if (!supportAwaitsReply(row)) return null;
    const minutes = supportWaitingMinutes(row.created_at, now);
    return <span data-testid="support-wait-time" data-tone={supportWaitTone(minutes)} title={(ar ? "بانتظار الرد منذ " : "Waiting for a reply for ") + supportWaitLabel(minutes, ar)} className="support-wait inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums"><Clock3 className="size-3" aria-hidden="true"/><span className="sr-only">{ar ? "بانتظار الرد" : "Needs reply"} · </span>{supportWaitLabel(minutes, ar)}</span>;
  };
  const selectedRow = data?.conversations.find(row => row.customer_id === selected);
  const orderStatuses: Record<string, [string, string]> = {new: ["New", "جديد"], confirmed: ["Confirmed", "مؤكد"], processing: ["Processing", "قيد التجهيز"], ready: ["Ready", "جاهز"], out_for_delivery: ["Out for delivery", "قيد التوصيل"], delivered: ["Delivered", "تم التوصيل"], done: ["Completed", "مكتمل"], cancelled: ["Cancelled", "ملغى"]};
  const paymentStatuses: Record<string, [string, string]> = {unpaid: ["Unpaid", "غير مدفوع"], paid: ["Paid", "مدفوع"], refunded: ["Refunded", "مسترد"], partially_refunded: ["Partially refunded", "مسترد جزئياً"]};
  const label = (labels: Record<string, [string, string]>, value: string) => labels[value]?.[ar ? 1 : 0] ?? (ar ? "غير معروف" : "Unknown");
  const progressStages = ["new", "confirmed", "processing", "ready", "out_for_delivery", "delivered"];
  return <div data-support-chat-open={selected ? "true" : "false"} dir={ar ? "rtl" : "ltr"} className="flex h-full min-h-0 min-w-0 flex-col bg-card lg:block lg:h-auto lg:space-y-3 lg:bg-transparent">
    <header className={"shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2 lg:border-0 lg:px-1 " + (selected ? "hidden lg:flex" : "flex")}>
      <h1 className="text-xl font-bold tracking-tight">{ar ? "المحادثات" : "Chats"}</h1>
      <div className="flex items-center gap-1.5"><span role="status" data-testid="support-inbox-sync" className="flex items-center gap-2 text-xs text-muted-foreground"><span aria-hidden="true" className={"size-2 rounded-full " + (isError || fetchStatus === "paused" ? "bg-amber-500" : "bg-emerald-500")} />{fetchStatus === "paused" ? (ar ? "غير متصل" : "Offline") : isError ? (ar ? "إعادة الاتصال…" : "Reconnecting…") : isPending ? (ar ? "جارٍ الاتصال…" : "Connecting…") : inboxConnected ? (ar ? "مباشر" : "Live") : (ar ? "متزامن" : "Synced")}</span><button type="button" onClick={() => void refetch()} aria-label={ar ? "تحديث" : "Refresh"} className="grid size-10 place-items-center rounded-lg hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><RefreshCw className="size-4" aria-hidden="true" /></button></div>
    </header>
    <div className={"grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)] overflow-hidden bg-card lg:rounded-2xl lg:border lg:border-border lg:shadow-sm lg:h-[clamp(420px,calc(100dvh-13rem),900px)] lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)] " + (selected && profileOpen ? "xl:grid-cols-[minmax(260px,320px)_minmax(0,1fr)_minmax(250px,290px)]" : "")}>
      <aside aria-label={ar ? "قائمة المحادثات" : "Conversation list"} className={"min-h-0 min-w-0 flex-col overflow-hidden bg-card lg:border-e lg:border-border " + (selected ? "hidden lg:flex" : "flex")}>
        <div className="shrink-0 space-y-2 border-b border-border px-3 py-2 lg:p-4"><div className="hidden items-center justify-between gap-2 lg:flex"><h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">{ar ? "الرسائل" : "Messages"}<span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">{data?.conversations.length ?? 0}</span></h2><button type="button" data-testid="support-shortcuts-toggle" aria-expanded={shortcutsOpen} aria-controls="support-inbox-shortcuts" onClick={() => setShortcutsOpen(open => !open)} title={ar ? "اختصارات لوحة المفاتيح (?)" : "Keyboard shortcuts (?)"} className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><Keyboard className="size-4" aria-hidden="true"/><span className="sr-only">{ar ? "اختصارات لوحة المفاتيح" : "Keyboard shortcuts"}</span></button></div>
          {shortcutsOpen && <div id="support-inbox-shortcuts" role="region" aria-label={ar ? "اختصارات لوحة المفاتيح" : "Keyboard shortcuts"} className="support-shortcuts hidden rounded-xl border border-border bg-muted/30 p-2 text-xs lg:block"><dl className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1.5">{([["/", ar ? "البحث في المحادثات" : "Search conversations"], ["Alt ↓", ar ? "المحادثة التالية" : "Next conversation"], ["Alt ↑", ar ? "المحادثة السابقة" : "Previous conversation"], ["?", ar ? "إظهار أو إخفاء الاختصارات" : "Show or hide shortcuts"]] as const).map(([keys, text]) => <div key={keys} className="contents"><dt><kbd dir="ltr">{keys}</kbd></dt><dd className="text-muted-foreground">{text}</dd></div>)}</dl></div>}
          <label className="relative block"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true"/><span className="sr-only">{ar ? "بحث في المحادثات" : "Search conversations"}</span><input ref={searchInput} value={search} onChange={(e) => { setSearch(e.target.value); void queryClient.cancelQueries({queryKey:["support-inbox",viewerId]}); }} maxLength={100} placeholder={ar ? "اسم، طلبية أو رسالة…" : "Name, order or message…"} className="min-h-10 w-full rounded-full border border-transparent bg-muted/60 ps-10 pe-10 text-base lg:text-sm placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-primary" />{search && <button type="button" aria-label={ar ? "مسح البحث" : "Clear search"} onClick={() => setSearch("")} className="absolute end-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-muted"><X className="size-4"/></button>}</label>
          {showPageSummary && <div data-testid="support-inbox-page-summary" className="rounded-lg border border-border/60 bg-muted/25 px-2 py-1.5">
            <p className="mb-1 text-[10px] font-medium text-muted-foreground">{ar ? "المحادثات في هذه الصفحة" : "Conversations on this page"}</p>
            <div className="grid grid-cols-3 divide-x divide-border/60 text-center rtl:divide-x-reverse">
              <div><p className="text-sm font-semibold tabular-nums">{data?.conversations.length ?? 0}</p><p className="text-[10px] text-muted-foreground">{ar ? "المحادثات" : "Chats"}</p></div>
              <div><p className="text-sm font-semibold tabular-nums">{needsReplyCount}</p><p className="text-[10px] text-muted-foreground">{ar ? "بانتظار الرد" : "Needs reply"}</p></div>
              <div><p className="text-sm font-semibold tabular-nums text-primary">{unreadChatCount}</p><p className="text-[10px] text-muted-foreground">{ar ? "غير مقروءة" : "Unread chats"}</p></div>
            </div>
          </div>}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={ar ? "تصفية المحادثات" : "Filter conversations"}>
            {filters.filter(([value]) => quickFilters.includes(value)).map(([value,en,arabic]) => <button key={value} type="button" aria-pressed={inboxFilter === value} onClick={() => changeFilter(value)} className={"min-h-10 shrink-0 rounded-full px-3 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-ring " + (inboxFilter === value ? "bg-primary text-primary-foreground" : "bg-muted/60 text-muted-foreground hover:bg-muted")}>{ar ? arabic : en}</button>)}
            {enhanced && <label className="relative min-w-[72px] flex-1">
              <span className="sr-only">{ar ? "فلاتر إضافية" : "More filters"}</span>
              <select data-testid="support-inbox-more-filters" value={quickFilters.includes(inboxFilter) ? "" : inboxFilter} onChange={e => { if (e.target.value) changeFilter(e.target.value as SupportInboxFilter); }} className={"min-h-10 w-full appearance-none truncate rounded-full border border-border bg-card ps-3 pe-7 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-ring " + (!quickFilters.includes(inboxFilter) ? "text-primary" : "text-muted-foreground")}>
                <option value="" disabled>{ar ? "المزيد" : "More"}</option>
                {filters.filter(([value]) => !quickFilters.includes(value)).map(([value,en,arabic]) => <option key={value} value={value}>{ar ? arabic : en}</option>)}
              </select><ChevronDown className="pointer-events-none absolute end-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true"/>
            </label>}
            <button type="button" data-testid="support-inbox-sort" aria-pressed={inboxSort === "waiting"} onClick={changeSort} title={inboxSort === "waiting" ? (ar ? "الترتيب: الأطول انتظاراً أولاً" : "Sort: longest waiting first") : (ar ? "الترتيب: الأحدث أولاً" : "Sort: newest first")} aria-label={ar ? "ترتيب حسب الأطول انتظاراً" : "Sort by longest waiting"} className={"grid size-10 shrink-0 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-ring " + (inboxSort === "waiting" ? "bg-primary text-primary-foreground" : "bg-muted/60 text-muted-foreground hover:bg-muted")}><ArrowDownUp className="size-4" aria-hidden="true"/></button>
          </div>
          {data && !enhanced && <p data-testid="support-inbox-limited" role="status" className="rounded-lg bg-muted/50 px-2 py-1.5 text-[11px] text-muted-foreground">{ar ? "وضع المحادثات الأساسي. أدوات التنظيم المتقدمة غير متاحة حالياً." : "Basic inbox mode. Advanced organization is currently unavailable."}</p>}
          {submittedSearch.length >= 2 && data?.enhanced && <p className="text-[10px] text-muted-foreground">{ar ? "بحث الحسابات والطلبات وآخر 1000 رسالة." : "Accounts, orders and latest 1,000 messages."}</p>}
          {organization.isError && <p role="alert" className="text-xs text-destructive">{ar ? "تعذّر حفظ التغيير. حاول مجدداً." : "Could not save change. Try again."}</p>}
        </div>
        {shortSearch ? <p className="p-4 text-sm text-muted-foreground">{ar ? "أدخل حرفين على الأقل للبحث." : "Enter at least two characters to search."}</p> : (isPending || searchPending) && <div role="status" aria-label={ar ? "جارٍ تحميل المحادثات" : "Loading conversations"} className="space-y-3 p-3">{Array.from({length:5},(_,i) => <div key={i} aria-hidden="true" className="flex items-center gap-3 motion-safe:animate-pulse"><span className="size-11 shrink-0 rounded-full bg-muted"/><span className="flex-1 space-y-2"><span className="block h-3 w-2/5 rounded bg-muted"/><span className="block h-3 w-3/4 rounded bg-muted"/></span></div>)}</div>}
        {isError && <div className="space-y-2 p-4"><p role="alert" className="text-sm text-destructive">{ar ? "تعذّر تحميل المحادثات." : "Could not load conversations."}</p><button type="button" onClick={() => void refetch()} className="min-h-10 text-sm font-medium text-primary underline">{ar ? "إعادة المحاولة" : "Try again"}</button></div>}
        {!searchPending && !shortSearch && !isPending && !isError && !conversations.length && <div className="grid justify-items-center gap-2 px-4 py-10 text-center"><MessageCircle className="size-7 text-muted-foreground" aria-hidden="true"/><p className="text-sm font-medium">{search || inboxFilter !== "all" ? (ar ? "لا توجد نتائج مطابقة" : "No matching conversations") : (ar ? "لا توجد محادثات بعد" : "No conversations yet")}</p><p className="text-xs text-muted-foreground">{search ? (ar ? "جرّب اسمًا أو رقم طلب أو كلمة مختلفة." : "Try another name, order number or word.") : inboxFilter !== "all" ? (ar ? "لا توجد محادثات بهذا التصنيف." : "No conversations in this filter.") : (ar ? "ستظهر رسائل الزبائن هنا." : "Customer messages will appear here.")}</p></div>}
        <div className="min-h-0 flex-1 divide-y divide-border/60 overflow-y-auto overscroll-contain lg:space-y-1 lg:divide-y-0 lg:p-2">{conversations.map((row) => { const profile = profileById.get(row.customer_id); return <div key={row.customer_id} onContextMenu={event => { if (data?.enhanced) { event.preventDefault(); setActionMenu(row.customer_id); } }} onKeyDown={event => { if (event.key === "Escape") setActionMenu(""); }} className="relative flex flex-wrap items-center gap-0"><button type="button" data-support-row={row.customer_id} aria-pressed={selected === row.customer_id} onClick={event => { openedConversation.current = event.currentTarget; setCopyState(""); setProfileOpen(false); setOrdersPage(0); setExpandedOrderId(""); setOrdersFilter("all"); setNoteDraft(null); setActionMenu(""); selectConversation(row.customer_id); }} className={"support-inbox-row block min-h-[68px] flex-1 min-w-0 border border-transparent px-3 py-2 text-start lg:rounded-xl transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary " + (selected === row.customer_id ? "border-primary/25 bg-primary/10" : "border-transparent hover:bg-muted/60")}><span className="flex min-w-0 items-center gap-3">{avatar(row.customer_id, profile, "size-11")}<span className="min-w-0 flex-1"><span className="flex min-w-0 items-start justify-between gap-2"><strong className={"truncate text-[15px] " + ((row.unread_count ?? 0) > 0 ? "font-bold" : "font-semibold")}>{profile?.full_name || profile?.email || (ar ? "زبون" : "Customer")}</strong>{row.pinned && <Pin className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>}<time dateTime={row.created_at} className="shrink-0 text-[11px] text-muted-foreground">{new Date(row.created_at).toDateString() === new Date().toDateString() ? new Date(row.created_at).toLocaleTimeString(ar ? "ar-LB" : "en-GB", { hour: "2-digit", minute: "2-digit" }) : new Date(row.created_at).toLocaleDateString(ar ? "ar-LB" : "en-GB", { day: "numeric", month: "short" })}</time></span><span className="sr-only">{row.customer_id.slice(0, 8)}</span><span className="mt-1 flex min-w-0 items-center gap-2"><span className="min-w-0 flex-1 truncate text-sm leading-5 text-muted-foreground" dir="auto">{row.sender === "support" && <span className="font-medium">{ar ? "أنت: " : "You: "}</span>}{row.body}</span>{waitChip(row)}{(row.unread_count ?? 0) > 0 && <span aria-label={(ar ? "غير مقروءة: " : "Unread: ") + row.unread_count} className="grid min-w-5 h-5 shrink-0 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">{Number(row.unread_count) > 99 ? "99+" : row.unread_count}</span>}</span>{data?.enhanced && <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
          <span className={"rounded-md px-1.5 py-0.5 font-medium " + (row.blocked ? "bg-destructive/10 text-destructive" : row.closed || row.archived ? "bg-muted" : row.sender === "customer" ? "bg-amber-500/10 text-foreground" : "bg-muted")}>{row.blocked ? (ar ? "محظورة" : "Blocked") : row.archived ? (ar ? "مؤرشفة" : "Archived") : row.closed ? (ar ? "منتهية" : "Resolved") : row.sender === "customer" ? (ar ? "بانتظار الرد" : "Needs reply") : (ar ? "تم الرد" : "Replied")}</span>
          {(row.category || row.product_inquiry) && <span className="rounded-md bg-primary/10 px-1.5 py-0.5 text-primary">{row.category ? categoryLabel(row.category) : (ar ? "استفسار عن منتج" : "Product inquiry")}</span>}
          {Boolean(profile?.order_count) && <span className="inline-flex items-center gap-1"><ShoppingBag className="size-3" aria-hidden="true"/>{profile?.order_count} {ar ? "طلبات" : "orders"}</span>}
        </span>}</span></span></button>{data?.enhanced && <div className="shrink-0 pe-1"><button type="button" aria-label={ar ? "خيارات المحادثة" : "Conversation options"} aria-expanded={actionMenu === row.customer_id} onClick={() => setActionMenu(value => value === row.customer_id ? "" : row.customer_id)} className="grid size-10 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><MoreVertical className="size-4"/></button></div>}{data?.enhanced && actionMenu === row.customer_id && <div className="mx-2 mb-2 w-full rounded-xl border border-border bg-card p-1 shadow-sm">{([["pin",String(!row.pinned),row.pinned ? (ar ? "إلغاء التثبيت" : "Unpin") : (ar ? "تثبيت" : "Pin")],["archive",String(!row.archived),row.archived ? (ar ? "استعادة" : "Restore") : (ar ? "أرشفة" : "Archive")],["mark_all_read",undefined,ar ? "تحديد كمقروءة" : "Mark read"],["mark_unread",undefined,ar ? "تحديد كغير مقروءة" : "Mark unread"]] as const).map(([action,value,label]) => <button key={action} type="button" disabled={organization.isPending} onClick={() => organization.mutate({id: row.customer_id,action,value})} className="block min-h-10 w-full rounded-lg px-3 text-start text-sm hover:bg-muted">{label}</button>)}<label className="block px-3 py-2 text-xs font-medium text-muted-foreground">{ar ? "التصنيف" : "Category"}<select aria-label={ar ? "تصنيف المحادثة" : "Conversation category"} value={row.category ?? ""} disabled={organization.isPending} onChange={e => organization.mutate({id:row.customer_id, action:"category", value:e.target.value})} className="mt-1 block min-h-10 w-full rounded-lg border border-border bg-background px-2 text-sm text-foreground">{categories.map(([value,en,arabic]) => <option key={value} value={value}>{ar ? arabic : en}</option>)}</select></label><button type="button" className="block min-h-10 w-full px-3 text-start text-xs text-muted-foreground" onClick={() => setActionMenu("")}>{ar ? "إغلاق" : "Close"}</button></div>}</div>; })}</div>
        <div className={(page > 0 || data?.hasMore ? "flex" : "hidden") + " shrink-0 items-center justify-between gap-2 border-t border-border px-3 py-1 text-xs"}><button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0,p-1))} className="flex min-h-9 items-center gap-1 rounded-lg px-2 font-medium text-muted-foreground hover:bg-muted disabled:opacity-40"><ChevronLeft className="size-4 rtl:rotate-180" aria-hidden="true"/>{ar ? "السابق" : "Previous"}</button><span className="text-muted-foreground">{ar ? "صفحة" : "Page"} {page+1}</span><button type="button" disabled={!data?.hasMore} onClick={() => setPage((p) => p+1)} className="flex min-h-9 items-center gap-1 rounded-lg px-2 font-medium text-muted-foreground hover:bg-muted disabled:opacity-40">{ar ? "التالي" : "Next"}<ChevronRight className="size-4 rtl:rotate-180" aria-hidden="true"/></button></div>
      </aside>
      <section className={"min-h-0 min-w-0 overflow-hidden bg-card " + (selected ? (profileOpen ? "hidden xl:flex" : "flex") + " h-full max-h-full flex-col" : "hidden lg:flex lg:flex-col")}>
        {selected && viewerId ? <><header data-testid="support-chat-header" className="support-pane-header flex min-h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-2 py-1 sm:px-4"><div className="flex min-w-0 flex-1 items-center gap-2"><button type="button" data-testid="support-back-to-inbox" onClick={returnToInbox} aria-label={ar ? "العودة لقائمة المحادثات" : "Back to conversations"} className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring lg:hidden"><ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true" /></button><button type="button" data-testid="support-profile-toggle" aria-expanded={profileOpen} aria-controls="support-customer-profile" aria-label={ar ? "عرض ملف الزبون" : "Open customer profile"} onClick={() => { setOrdersPage(0); setExpandedOrderId(""); setProfileOpen(value => !value); }} className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg text-start hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring">{avatar(selected, selectedProfile, "size-10")}<span className="min-w-0"><span className="block truncate text-sm font-semibold">{selectedProfile?.full_name || selectedProfile?.email || (ar ? "محادثة الزبون" : "Customer conversation")}</span><span className="block truncate text-xs text-muted-foreground">{currentInterest ? (ar ? "استفسار عن منتج" : "Product inquiry") : (ar ? "دعم" : "Support")}</span></span><ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden="true"/></button></div><div className="flex shrink-0 items-center gap-2">{selectedRow && <span data-tone={supportAwaitsReply(selectedRow) ? supportWaitTone(supportWaitingMinutes(selectedRow.created_at, now)) : undefined} className={"support-header-status hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium sm:inline-flex " + (selectedRow.sender === "customer" ? "bg-amber-500/10 text-foreground" : "bg-muted text-muted-foreground")}>{selectedRow.sender === "customer" ? (ar ? "بانتظار الرد" : "Needs reply") : (ar ? "تم الرد" : "Replied")}{supportAwaitsReply(selectedRow) && <span className="tabular-nums opacity-80">· {supportWaitLabel(supportWaitingMinutes(selectedRow.created_at, now), ar)}</span>}</span>}</div></header><SupportThread key={viewerId + selected} customerId={selected} viewerId={viewerId} sender="support" ar={ar} customerName={selectedProfile?.full_name} /></> : <div className="grid flex-1 place-content-center justify-items-center gap-3 bg-muted/20 p-6 text-center"><span className="grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary"><MessageCircle className="size-7" aria-hidden="true" /></span><h2 className="font-semibold">{ar ? "ابدأ من قائمة المحادثات" : "Choose a conversation"}</h2><p className="max-w-xs text-sm text-muted-foreground">{ar ? "اختر رسالة لعرض تفاصيلها والرد على الزبون." : "Select a message to see its details and reply to the customer."}</p></div>}
      </section>
      {selected && profileOpen && <aside id="support-customer-profile" data-testid="support-customer-profile" className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-card lg:border-s lg:border-border">
        <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-2 py-1"><button type="button" data-testid="support-profile-close" onClick={() => { setExpandedOrderId(""); setProfileOpen(false); }} aria-label={ar ? "العودة للمحادثة" : "Back to conversation"} className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><ArrowLeft className="size-5 rtl:rotate-180" aria-hidden="true"/></button><h2 className="text-base font-semibold">{ar ? "معلومات الزبون" : "Customer profile"}</h2></header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-muted/20 p-3 sm:p-4">
        {!selectedProfile && (profilesError || selectedProfileQuery.isError) ? <p role="alert" className="text-xs text-destructive">{ar ? "تعذّر تحميل الملف الشخصي." : "Could not load customer profile."}</p> : selectedProfile ? <>
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-border/60 bg-card px-3 py-5 text-center"><span className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/10 font-semibold text-primary">{selectedProfile.avatar_url ? <img src={selectedProfile.avatar_url} alt="" referrerPolicy="no-referrer" className="size-full object-cover" /> : (selectedProfile.full_name.slice(0,2).toUpperCase() || "SC")}</span><div className="min-w-0"><p className="break-words text-lg font-semibold tracking-tight">{selectedProfile.full_name || (ar ? "زبون" : "Customer")}</p><p className="text-xs text-muted-foreground">{selectedProfile.google_account ? "Google" : (ar ? "حساب مسجّل" : "Registered account")}</p></div></div>
          <dl className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-card px-3 text-sm">
            <div className="py-3"><dt className="flex items-center gap-2 text-xs text-muted-foreground"><Phone className="size-4" aria-hidden="true"/>{ar ? "رقم الهاتف" : "Phone"}</dt><dd dir="ltr" className="break-all text-start">{selectedProfile.phone || "—"}</dd>{selectedProfile.phone && <p className="text-xs text-muted-foreground">{selectedProfile.phone_verified ? (ar ? "موثّق" : "Verified") : (ar ? "غير موثّق" : "Unverified")}</p>}</div>
            <div className="py-3"><dt className="flex items-center gap-2 text-xs text-muted-foreground"><Mail className="size-4" aria-hidden="true"/>{ar ? "البريد الإلكتروني" : "Email"}</dt><dd className="break-all">{selectedProfile.email || "—"}</dd></div>
            
            <div className="py-3"><dt className="flex items-center gap-2 text-xs text-muted-foreground"><CalendarDays className="size-4" aria-hidden="true"/>{ar ? "تاريخ التسجيل" : "Joined"}</dt><dd>{new Date(selectedProfile.account_created_at).toLocaleDateString(ar ? "ar-LB" : "en-GB")}</dd></div>
          </dl>
        </> : <p className="text-sm text-muted-foreground">{ar ? "جارٍ تحميل الملف…" : "Loading profile…"}</p>}
      {prefs.data && <section className="space-y-3 rounded-2xl border border-border/60 bg-card p-3"><h3 className="text-sm font-semibold">{ar ? "تنظيم المحادثة" : "Conversation organization"}</h3>
        <label className="block space-y-1 text-xs font-medium">{ar ? "التصنيف" : "Category"}<select value={prefs.data.category} disabled={organization.isPending} onChange={e => organization.mutate({id:selected,action:"category",value:e.target.value})} className="block min-h-11 w-full rounded-lg border border-border bg-background px-2 text-sm">{categories.map(([value,en,arabic]) => <option key={value} value={value}>{ar ? arabic : en}</option>)}</select></label>
        <label className="block space-y-1 text-xs font-medium">{ar ? "ملاحظة داخلية (للإدارة فقط)" : "Internal note (staff only)"}<textarea rows={3} maxLength={1000} value={noteDraft ?? prefs.data.note} onChange={e => setNoteDraft(e.target.value)} className="block w-full rounded-lg border border-border bg-background p-2 text-sm"/></label><button type="button" disabled={noteDraft === null || organization.isPending} onClick={() => organization.mutate({id:selected,action:"note",value:noteDraft ?? ""})} className="min-h-10 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">{ar ? "حفظ الملاحظة" : "Save note"}</button>{organization.isError && <p role="alert" className="text-xs text-destructive">{ar ? "تعذّر الحفظ." : "Could not save."}</p>}{organization.isSuccess && <p role="status" className="text-xs text-muted-foreground">{ar ? "تم الحفظ" : "Saved"}</p>}</section>}
      <section data-testid="support-account-orders" className="space-y-3 rounded-2xl border border-border/60 bg-card p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold"><ShoppingBag className="size-4 shrink-0" aria-hidden="true"/>{ar ? "طلبات الزبون" : "Customer orders"}{accountOrders.data && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{accountOrders.data.total}</span>}</h3>
          <button type="button" aria-label={ar ? "تحديث الطلبات" : "Refresh orders"} onClick={() => void accountOrders.refetch()} className="grid size-9 shrink-0 place-items-center rounded-lg hover:bg-muted"><RefreshCw className={"size-4 " + (accountOrders.isFetching ? "animate-spin" : "")} aria-hidden="true"/></button>
        </div>
        <div role="group" aria-label={ar ? "تصفية الطلبات" : "Filter orders"} className="flex flex-wrap gap-1.5">{([["all", "All", "الكل"], ["active", "Active", "جارية"], ["delivered", "Delivered", "مسلّمة"], ["cancelled", "Cancelled", "ملغاة"]] as const).map(([filter, en, arabic]) => <button key={filter} type="button" aria-pressed={ordersFilter === filter} onClick={() => { setOrdersPage(0); setExpandedOrderId(""); setOrdersFilter(filter); }} className={"min-h-9 rounded-full px-3 text-xs font-medium " + (ordersFilter === filter ? "bg-primary/10 text-primary" : "bg-muted/60 text-muted-foreground hover:bg-muted")}>{ar ? arabic : en}</button>)}</div>
        {accountOrders.isPending && <p role="status" className="text-xs text-muted-foreground">{ar ? "جارٍ تحميل الطلبات…" : "Loading orders…"}</p>}
        {accountOrders.isError && <p role="alert" className="text-xs text-destructive">{ar ? "تعذّر تحميل الطلبات. حاول مجدداً." : "Could not load orders. Try again."}</p>}
        {additions.isError && <button type="button" onClick={()=>void additions.refetch()} className="min-h-9 text-xs text-destructive underline">{ar?"تعذر تحميل سجل الإضافات. إعادة المحاولة":"Could not load addition history. Retry"}</button>}
        {accountOrders.data?.total === 0 && <p className="py-3 text-center text-sm text-muted-foreground">{ordersFilter === "all" ? (ar ? "لا توجد طلبات مرتبطة بهذا الحساب." : "No orders linked to this account.") : (ar ? "لا توجد طلبات بهذه الحالة." : "No orders with this status.")}</p>}
        {accountOrders.data?.orders.map(order => {
          const approvedAdditions = (additions.data ?? []).filter(row => row.order_id === order.id && row.status === "approved");
          const delivered = order.status === "delivered" || order.status === "done";
          const cancelled = order.status === "cancelled";
          const activeStage = delivered ? 5 : progressStages.indexOf(order.status);
          return <article key={order.id} data-order-id={order.id} data-testid="support-account-order" className="space-y-2 rounded-xl border border-border/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><span dir="ltr" className="font-semibold text-sm">#{order.public_order_number}</span><span className={"rounded-full px-2 py-1 text-[11px] font-medium " + (delivered ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : cancelled ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary")}>{label(orderStatuses, order.status)}</span></div>
            {delivered && <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">{ar ? "تم تسليم الطلب بحسب حالة النظام" : "Delivery recorded in the system"}</p>}
            {!cancelled && activeStage >= 0 && <div className="flex gap-1" aria-label={label(orderStatuses, order.status)}>{progressStages.map((stage, index) => <span key={stage} className={"h-1 flex-1 rounded-full " + (index <= activeStage ? "bg-primary" : "bg-muted")} />)}</div>}
            <dl className="space-y-1 text-xs"><div className="flex justify-between gap-2"><dt className="text-muted-foreground">{ar ? "المجموع" : "Total"}</dt><dd className="font-semibold"><bdi>{formatPrice(String(order.total), order.currency)}</bdi></dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">{ar ? "الدفع" : "Payment"}</dt><dd>{label(paymentStatuses, order.payment_status)}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">{ar ? "تاريخ الطلب" : "Ordered"}</dt><dd>{new Date(order.created_at).toLocaleDateString(ar ? "ar-LB" : "en-GB")}</dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">{ar ? "آخر تحديث" : "Updated"}</dt><dd>{new Date(order.updated_at).toLocaleDateString(ar ? "ar-LB" : "en-GB")}</dd></div></dl>
            <button type="button" data-testid="support-order-toggle" aria-expanded={expandedOrderId === order.id} onClick={() => setExpandedOrderId(current => current === order.id ? "" : order.id)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg bg-muted/60 px-3 text-start text-xs font-semibold text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">{expandedOrderId === order.id ? (ar ? "إخفاء تفاصيل الطلب" : "Hide order details") : (ar ? "عرض وإدارة الطلب" : "View & manage order")}<ChevronDown className={"size-4 shrink-0 transition-transform " + (expandedOrderId === order.id ? "rotate-180" : "")} aria-hidden="true"/></button>
            {approvedAdditions.length > 0 && <div data-testid="support-order-added-history" className="space-y-1 rounded-lg border border-primary/20 bg-primary/5 p-2 text-xs"><p className="font-semibold text-primary">{ar ? "منتجات أضيفت عبر المحادثة" : "Items added via chat"}</p>{approvedAdditions.map(row => <div key={row.id} className="flex items-start justify-between gap-2"><span className="min-w-0 break-words">{row.title}{row.variant_title && !/^default( title)?$/i.test(row.variant_title) ? ` · ${row.variant_title}` : ""}</span><bdi className="shrink-0 font-medium">+{row.quantity} · {formatPrice(String(row.quantity * row.unit_price), row.currency)}</bdi></div>)}</div>}
            {expandedOrderId === order.id && viewerId && <SupportAccountOrderDetails key={viewerId + ":" + selected + ":" + order.id} orderId={order.id} viewerId={viewerId} customerId={selected} ar={ar} additions={approvedAdditions}/>}
          </article>;
        })}
        {(ordersPage > 0 || accountOrders.data?.hasMore) && <div className="flex items-center justify-between gap-2 text-xs"><button type="button" disabled={ordersPage === 0} onClick={() => { setExpandedOrderId(""); setOrdersPage(p => Math.max(0, p - 1)); }} className="min-h-10 rounded-lg px-2 text-primary disabled:opacity-40">{ar ? "السابق" : "Previous"}</button><span>{ordersPage + 1}</span><button type="button" disabled={!accountOrders.data?.hasMore || accountOrders.isFetching} onClick={() => { setExpandedOrderId(""); setOrdersPage(p => p + 1); }} className="min-h-10 rounded-lg px-2 text-primary disabled:opacity-40">{ar ? "التالي" : "Next"}</button></div>}
      </section>
      {currentInterest?.product_context && <section className="space-y-3 rounded-2xl border border-border/60 bg-card p-3" data-testid="support-current-product"><h3 className="text-sm font-semibold">{ar ? "الاستفسار الحالي عن منتج" : "Current product inquiry"}</h3><SupportProductCard product={currentInterest.product_context} ar={ar}/><details className="rounded-xl border border-border/60 p-2"><summary className="cursor-pointer text-xs font-semibold">{ar ? "السعر والتوفر الحالي" : "Current price & availability"}</summary><div className="pt-2">{liveProduct ? <SupportProductCard product={liveProduct} ar={ar} preview/> : <p className="text-xs text-muted-foreground">{currentCatalogPending ? (ar ? "جارٍ التحميل…" : "Loading…") : currentCatalogError ? (ar ? "تعذر التحديث" : "Could not refresh") : (ar ? "المنتج أو المتغير لم يعد متاحاً" : "Product or variant no longer listed")}</p>}</div></details><p className="text-xs text-muted-foreground">{new Date(currentInterest.created_at).toLocaleString(ar ? "ar-LB" : "en-GB")}</p><button type="button" onClick={() => { const context = currentInterest.product_context; if (context) void navigator.clipboard.writeText(window.location.origin + supportProductPath(context.handle)).then(() => setCopyState(ar ? "تم النسخ" : "Copied"), () => setCopyState(ar ? "تعذر النسخ" : "Copy failed")); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-xs font-medium"><Copy className="size-4" aria-hidden="true"/>{ar ? "نسخ رابط المنتج" : "Copy product link"}</button><span role="status" className="ms-2 text-xs text-muted-foreground">{copyState}</span>{productInterests.length > 1 && <h3 className="text-xs font-semibold">{ar ? "منتجات أخرى (آخر 50 رسالة)" : "Other products (last 50 messages)"}</h3>}{productInterests.slice(1, 4).map(item => item.product_context && <div key={item.id}><SupportProductCard product={item.product_context} ar={ar}/><p className="text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString(ar ? "ar-LB" : "en-GB")}</p></div>)}</section>}
        </div>
      </aside>}
    </div>
  </div>;
}
