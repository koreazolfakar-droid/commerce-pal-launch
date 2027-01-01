import { useEffect, useRef, useState } from "react";
import { getDashboardOrder, listSupportAccountOrders, loadSupportAccountSpend, loadSupportOrderPictures, nextOrderStatus, updateDashboardOrderStatus, type DashboardOrderStatus, type SupportAccountOrderFilter } from "@/dashboard/data/orders";
import { formatPrice } from "@/lib/productPricing";
import { fetchProductByHandle } from "@/lib/storefrontData";
import { productPrimaryVariant } from "@/lib/productPricing";
import { supportProductPreview } from "@/lib/supportChat";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as ChatMenu from "@radix-ui/react-dropdown-menu";
import { Archive, ArrowDownUp, ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Filter, Keyboard, MailOpen, MessageCircle, MoreVertical, Pin, RefreshCw, Search, ShoppingBag, X } from "lucide-react";
import { SUPPORT_PROFILE_DOCK_QUERY, readSupportInboxSort, sortSupportInbox, supportAwaitsReply, supportProfileDocked, supportWaitLabel, supportWaitTone, supportWaitingMinutes, writeSupportInboxSort, writeSupportProfileDocked, type SupportInboxSort } from "@/components/support/supportInboxPresentation";
import { useLanguage } from "@/dashboard/i18n";
import { useCustomerAuth } from "@/components/customer-auth/CustomerAuthProvider";
import { SupportProductCard } from "@/components/support/SupportProductCard";
import { supportProductPath, loadSupportThread, EMPTY_SUPPORT_MESSAGES } from "@/lib/supportChat";
import { useDashboardIdentity } from "@/dashboard/contexts/DashboardIdentityContext";
import { SupportThread } from "@/components/support/SupportThread";
import { SupportAccessLog, SupportChatSecurity } from "@/dashboard/components/support/SupportChatSecurity";
import { useSupportInboxSignals } from "@/components/support/useSupportInboxSignals";
import { useSupportAdditionsForOrders, type SupportOrderAddition } from "@/components/support/SupportOrderAddition";
import { loadSupportInbox, loadSupportCustomerProfiles, supportInboxAction, type SupportInboxFilter, type SupportInboxCategory, SUPPORT_INBOX_REFRESH_MS, SUPPORT_ERROR_REFRESH_MS } from "@/lib/supportChat";
import { dashboardLocale, formatDate, formatDayMonth, formatMoney } from "@/dashboard/lib/format";
import { productColorName } from "@/lib/productColorPalette";
import { phoneLabel } from "@/dashboard/lib/customerProfile";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import "@/dashboard/styles/messages-customer.css";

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
        queryClient.invalidateQueries({ queryKey: ["support-account-spend", viewerId, customerId] }),
      ]);
    },
  });
  const order = detail.data;
  if (detail.isPending) return <p role="status" className="scm-quiet">{ar ? "جارٍ تحميل المنتجات…" : "Loading ordered items…"}</p>;
  if (detail.isError || !order || order.id !== orderId) return <div className="scm-stack">
    <p role="alert" className="scm-error">{ar ? "تعذّر تحميل تفاصيل الطلب." : "Could not load order details."}</p>
    <button type="button" onClick={() => void detail.refetch()} className="sc-btn">{ar ? "إعادة المحاولة" : "Try again"}</button>
  </div>;
  const next = nextOrderStatus(order.status);
  const needsPayment = next === "done" && order.paymentStatus === "unpaid";
  const action = next && advanceLabels[next]?.[ar ? 1 : 0];
  const money = (value: number) => <bdi dir="ltr">{formatPrice(String(value), order.currency)}</bdi>;
  return <div data-testid="support-order-details" className="scm-stack">
    <div className="scm-line"><h4>{ar ? "المنتجات المطلوبة" : "Ordered items"}</h4><span className="scm-quiet">{order.items.reduce((sum, item) => sum + item.quantity, 0)}</span></div>
    {!order.items.length && <p className="scm-quiet">{ar ? "لا توجد منتجات." : "No items."}</p>}
    <ul className="scm-items">
      {order.items.map(item => {
        const added = item.variantId ? additions.filter(row => row.variant_id === item.variantId).reduce((sum,row) => sum + row.quantity,0) : 0;
        return <li key={item.id} data-testid="support-order-item">
          <Thumb src={item.imageUrl} size={36} />
          <div className="grow">
            <p dir="auto" className="scm-item-name">{item.title}</p>
            {item.variantTitle && <p className="scm-quiet" dir="auto">{item.variantTitle}</p>}
            <p className="scm-quiet"><bdi dir="ltr">{item.quantity} × {formatPrice(String(item.unitPrice), order.currency)}</bdi></p>
            {added > 0 && <span data-testid="support-order-item-added" className="scm-added">{ar ? "أضيف عبر المحادثة" : "Added via chat"} · +{added}</span>}
          </div>
          <b>{money(item.lineTotal)}</b>
        </li>; })}
    </ul>
    <dl className="scm-facts">
      <div><dt>{ar ? "المجموع الفرعي" : "Subtotal"}</dt><dd>{money(order.subtotal)}</dd></div>
      <div><dt>{ar ? "التوصيل" : "Delivery"}</dt><dd>{money(order.shippingTotal)}</dd></div>
      {order.discountTotal > 0 && <div><dt>{ar ? "الخصم" : "Discount"}</dt><dd><bdi dir="ltr">−{formatPrice(String(order.discountTotal), order.currency)}</bdi></dd></div>}
      <div className="is-total"><dt>{ar ? "الإجمالي" : "Total"}</dt><dd>{money(order.total)}</dd></div>
    </dl>
    {next && action && <>
      <button type="button" data-testid="support-order-advance" disabled={changeStatus.isPending || detail.isFetching || needsPayment} onClick={() => {
        if (next === "delivered" && !window.confirm(ar ? "تأكيد تسليم هذا الطلب؟" : "Confirm this order was delivered?")) return;
        changeStatus.mutate({ status: next, version: order.version });
      }} className="sc-btn is-primary is-tall">{changeStatus.isPending ? (ar ? "جارٍ الحفظ…" : "Saving…") : action}</button>
      {needsPayment && <p className="scm-quiet">{ar ? "يجب تسجيل الدفع قبل إكمال الطلب." : "Record payment before completing the order."}</p>}
    </>}
    {changeStatus.isError && <p role="alert" className="scm-error">{ar ? "تعذّر تأكيد تحديث الحالة. تحقّق من الحالة المحدّثة قبل إعادة المحاولة." : "Could not confirm the status update. Check the refreshed status before retrying."}</p>}
    {changeStatus.isSuccess && <p role="status" className="scm-saved">{ar ? "تم تحديث حالة الطلب." : "Order status updated."}</p>}
    {!next && <p className="scm-quiet">{ar ? "لا توجد إجراءات حالة إضافية." : "No further status actions."}</p>}
  </div>;
}

/** Brings an opened row menu into view once; the list may refresh behind it. */
const showRowMenu = (menu: HTMLElement | null) => menu?.scrollIntoView({ block: "nearest" });

export default function SupportMessagesPage() {
  const { user } = useCustomerAuth();
  const viewerId = user?.id ?? "";
  return <SupportInboxWorkspace key={viewerId} viewerId={viewerId} />;
}

/** Blocked with deletion: the inbox names the customer but has no message to show. */
const deletedChat = (row: { blocked?: boolean; body: string }) => Boolean(row.blocked && !row.body);

function SupportInboxWorkspace({ viewerId }: { viewerId: string }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const dateLocale = dashboardLocale(lang);
  const { role } = useDashboardIdentity();
  const [page, setPage] = useState(0);
  const openedConversation = useRef<HTMLButtonElement | null>(null);
  const [selected, setSelected] = useState(() => {
    const customer = new URLSearchParams(window.location.search).get("customer") ?? "";
    return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(customer) ? customer : "";
  });
  const [search, setSearch] = useState("");
  const [inboxFilter, setInboxFilter] = useState<SupportInboxFilter>("all");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [actionMenu, setActionMenu] = useState("");
  const [noteDraft, setNoteDraft] = useState<string | null>(null);
  const [inboxSort, setInboxSort] = useState<SupportInboxSort>(() => readSupportInboxSort());
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filtersHost, setFiltersHost] = useState<HTMLElement | null>(null);
  const filtersRoot = useRef<HTMLDivElement | null>(null);
  const filtersTrigger = useRef<HTMLButtonElement | null>(null);
  const [allOrders, setAllOrders] = useState(false);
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
  const [profileOpen, setProfileOpen] = useState(supportProfileDocked);
  // Below this width an open panel would cover the conversation, so it follows the screen size.
  const profileDocks = useMediaQuery(SUPPORT_PROFILE_DOCK_QUERY);
  useEffect(() => { setProfileOpen(supportProfileDocked()); }, [profileDocks]);
  const [threadTools, setThreadTools] = useState<HTMLElement | null>(null);
  const showProfile = (open: boolean) => { foldOrders(); setProfileOpen(open); writeSupportProfileDocked(open); };
  const [ordersPage, setOrdersPage] = useState(0);
  const [expandedOrderId, setExpandedOrderId] = useState("");
  const [ordersFilter, setOrdersFilter] = useState<SupportAccountOrderFilter>("all");
  /** Back to the newest order alone, as the panel starts. */
  const foldOrders = () => { setOrdersPage(0); setExpandedOrderId(""); setOrdersFilter("all"); setAllOrders(false); };
  const accountOrders = useQuery({
    queryKey: ["support-account-orders", viewerId, selected, ordersPage, ordersFilter],
    queryFn: () => listSupportAccountOrders(selected, ordersPage, ordersFilter),
    enabled: Boolean(viewerId && selected && profileOpen),
    staleTime: 10000, refetchInterval: 15000, refetchOnWindowFocus: true, gcTime: 0, retry: false,
  });
  const orderIds = (accountOrders.data?.orders ?? []).map(order => order.id);
  // Pictures and the spend are extras: without them the panel shows grey tiles and a dash.
  const orderPictures = useQuery({
    queryKey: ["support-order-pictures", viewerId, selected, orderIds],
    queryFn: () => loadSupportOrderPictures(orderIds),
    enabled: Boolean(viewerId && selected && profileOpen && orderIds.length),
    staleTime: 60000, gcTime: 0, retry: false,
  });
  const spend = useQuery({
    queryKey: ["support-account-spend", viewerId, selected],
    queryFn: () => loadSupportAccountSpend(selected),
    enabled: Boolean(viewerId && selected && profileOpen),
    staleTime: 30000, gcTime: 0, retry: false,
  });
  const additions = useSupportAdditionsForOrders(viewerId, selected, orderIds,profileOpen);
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
    enabled: Boolean(viewerId && selected && profileOpen && enhanced && !data?.conversations.some(row => row.customer_id === selected && deletedChat(row))),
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
    enabled: Boolean(savedProduct?.handle), staleTime: 15000, refetchInterval: profileOpen ? 30000 : false, gcTime: 0, retry: false,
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
  const plainInbox = inboxFilter === "all" && page === 0 && !submittedSearch && !search.trim();
  const showPageSummary = enhanced && inboxFilter === "all" && !submittedSearch && !searchPending && !isPending && !isError && Boolean(data);
  // The tabs count every chat, so another filter or a search keeps reading the whole list on the side.
  const wholeInbox = useQuery({
    queryKey: ["support-inbox", viewerId, "tab-counts"],
    queryFn: ({ signal }) => loadSupportInbox(0, "all", "", signal),
    enabled: Boolean(viewerId && enhanced && !plainInbox),
    refetchInterval: 15000, staleTime: 5000, gcTime: 0, retry: false,
  });
  const counted = plainInbox ? (isError ? undefined : data) : wholeInbox.data;
  // One page holds 50 chats: past that only "50+" is known to be true.
  const tabCounts: Partial<Record<SupportInboxFilter, string>> = !counted ? {} : counted.hasMore ? { all: counted.conversations.length + "+" } : {
    all: String(counted.conversations.length),
    needs_reply: String(counted.conversations.filter(supportAwaitsReply).length),
    ...(counted.enhanced ? { unread: String(counted.conversations.filter(row => (row.unread_count ?? 0) > 0).length) } : {}),
  };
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
      setCopyState(""); setProfileOpen(supportProfileDocked()); setOrdersPage(0); setExpandedOrderId(""); setOrdersFilter("all"); setAllOrders(false); setNoteDraft(null); setActionMenu("");
      setSelected(ids[next]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [conversationIds, selected]);
  useEffect(() => {
    if (!filtersOpen && !actionMenu) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!filtersRoot.current?.contains(target)) setFiltersOpen(false);
      if (!target.closest?.("[data-support-row-menu]")) setActionMenu("");
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [filtersOpen, actionMenu]);
  // A long press on a touch screen opens the row's menu, as in other chat apps.
  const press = useRef<{ timer: number; x: number; y: number; opened: boolean } | null>(null);
  const endPress = () => { if (press.current) window.clearTimeout(press.current.timer); };
  useEffect(() => endPress, []);
  const changeSort = () => {
    const next: SupportInboxSort = inboxSort === "waiting" ? "recent" : "waiting";
    setInboxSort(next);
    writeSupportInboxSort(next);
  };
  const personName = (profile?: { full_name?: string | null; email?: string | null } | null) => profile?.full_name || profile?.email || (ar ? "عميل" : "Customer");
  const avatar = (profile: { avatar_url?: string | null; full_name?: string | null; email?: string | null } | null | undefined, size: number) => <span aria-hidden="true" className="sc-avatar is-round scm-avatar" style={{ "--avatar": size + "px" } as React.CSSProperties}>{profile?.avatar_url ? <img src={profile.avatar_url} alt="" referrerPolicy="no-referrer" /> : personName(profile).trim().charAt(0).toUpperCase()}</span>;
  /** "2 د", "3 س", "أمس", then the date. */
  const shortTime = (value: string) => {
    const minutes = supportWaitingMinutes(value, now);
    if (minutes < 1) return ar ? "هلق" : "now";
    if (minutes < 60) return ar ? minutes + " د" : minutes + "m";
    if (minutes < 1440) return ar ? Math.floor(minutes / 60) + " س" : Math.floor(minutes / 60) + "h";
    if (minutes < 2880) return ar ? "أمس" : "Yesterday";
    return formatDayMonth(value, lang);
  };
  const waitState = (row: { sender: string; created_at: string; closed?: boolean; blocked?: boolean }) => {
    if (!supportAwaitsReply(row)) return null;
    const minutes = supportWaitingMinutes(row.created_at, now);
    return { tone: supportWaitTone(minutes), title: (ar ? "بانتظار الرد منذ " : "Waiting for a reply for ") + supportWaitLabel(minutes, ar) };
  };
  const selectedRow = data?.conversations.find(row => row.customer_id === selected);
  const openConversation = (id: string) => {
    setCopyState(""); setProfileOpen(supportProfileDocked()); setOrdersPage(0); setExpandedOrderId(""); setOrdersFilter("all"); setAllOrders(false); setNoteDraft(null); setActionMenu("");
    setSelected(id);
  };
  const inboxHealthy = !isError && fetchStatus !== "paused";
  const inboxStatus = fetchStatus === "paused" ? (ar ? "غير متصل" : "Offline") : isError ? (ar ? "إعادة الاتصال…" : "Reconnecting…") : isPending ? (ar ? "جارٍ الاتصال…" : "Connecting…") : inboxConnected ? (ar ? "مباشر" : "Live") : (ar ? "متزامن" : "Synced");
  const longestWaiting = selected ? undefined : sortSupportInbox(conversations.filter(supportAwaitsReply), "waiting")[0];
  const longestWaitingProfile = longestWaiting && profileById.get(longestWaiting.customer_id);
  // With the panel closed, the top of a chat says who it is with; the panel says it otherwise.
  const conversationStart = profileOpen ? null : <div data-testid="support-conversation-start" className="scm-start">
    <p className="scm-start-name" dir="auto">{personName(selectedProfile)}</p>
    {selectedProfile && <p className="scm-start-facts">
      <span>{ar ? "عميل منذ " : "Customer since "}{new Date(selectedProfile.account_created_at).toLocaleDateString(dateLocale, { month: "short", year: "numeric" })}</span>
      <span>{selectedProfile.order_count ? (ar ? "الطلبات: " : "Orders: ") + selectedProfile.order_count : (ar ? "لا طلبات بعد" : "No orders yet")}</span>
    </p>}
    <button type="button" onClick={() => showProfile(true)} className="sc-link">{ar ? "عرض الملف والطلبات" : "View profile and orders"}</button>
  </div>;
  // What the shop still has of the product the customer asks about.
  const productVariants = (currentCatalogProduct?.node.variants.edges ?? []).map(edge => edge.node);
  const counts = (variant: { trackInventory?: boolean; stockQuantity?: number }) => variant.trackInventory !== false && typeof variant.stockQuantity === "number";
  const pieces = productVariants.length && productVariants.every(counts) ? productVariants.reduce((sum, variant) => sum + Math.max(0, variant.stockQuantity ?? 0), 0) : null;
  const inStock = productVariants.some(variant => variant.availableForSale);
  const soldOut = productVariants.length > 1 && inStock ? productVariants.filter(variant => !variant.availableForSale).map(variant => variant.title.split(" / ").map(part => productColorName(part, ar ? "ar" : "en")).join(" / ")) : [];
  const stockLine = !currentCatalogProduct ? (currentCatalogPending ? (ar ? "جارٍ التحميل…" : "Loading…") : currentCatalogError ? (ar ? "تعذر التحديث" : "Could not refresh") : (ar ? "المنتج لم يعد معروضاً" : "No longer listed"))
    : [!inStock ? (ar ? "نفد من المخزون" : "Out of stock") : pieces !== null && pieces > 0 ? (ar ? pieces + " بالمخزون" : pieces + " in stock") : (ar ? "متوفر" : "Available"),
      soldOut.length ? soldOut.slice(0, 2).join(ar ? "، " : ", ") + (soldOut.length > 2 ? " +" + (soldOut.length - 2) : "") + (ar ? " نفد" : " sold out") : ""].filter(Boolean).join(" · ");
  const stockTone = !currentCatalogProduct ? undefined : !inStock ? "bad" : soldOut.length || (pieces !== null && pieces <= 5) ? "warn" : undefined;
  // Ready answers, as drawn. Each one only fills the reply box; staff read it and press Send.
  const suggestedReplies = [
    ...(savedProduct && currentCatalogProduct && inStock ? [{ label: ar ? "متوفر وبيوصل بكرا" : "In stock, arrives tomorrow", text: ar ? "متوفر وبيوصل بكرا" : "It's in stock and arrives tomorrow." }] : []),
    ...(savedProduct && currentCatalogProduct ? [{ label: ar ? "بعتلك رابط المنتج" : "Product link", text: (ar ? "بعتلك رابط المنتج: " : "Here is the product link: ") + window.location.origin + supportProductPath(savedProduct.handle) }] : []),
    { label: ar ? "شو العنوان؟" : "Delivery address?", text: ar ? "شو العنوان؟" : "What is the delivery address?" },
  ];
  const lastCustomerMessage = selectedRow?.sender === "customer" ? selectedRow.created_at : [...latestMessages].reverse().find(message => message.sender === "customer")?.created_at;
  const lastMessageLabel = lastCustomerMessage && (supportWaitingMinutes(lastCustomerMessage, now) < 1440 && supportWaitingMinutes(lastCustomerMessage, now) >= 1 ? (ar ? "آخر رسالة من " + shortTime(lastCustomerMessage) : "last message " + shortTime(lastCustomerMessage) + " ago") : (ar ? "آخر رسالة " : "last message ") + shortTime(lastCustomerMessage));
  const chatOptions = enhanced && selectedRow && !deletedChat(selectedRow) ? ([
    ["pin", String(!selectedRow.pinned), selectedRow.pinned ? (ar ? "إلغاء التثبيت" : "Unpin") : (ar ? "تثبيت" : "Pin"), Pin],
    ["archive", String(!selectedRow.archived), selectedRow.archived ? (ar ? "استعادة" : "Restore") : (ar ? "أرشفة" : "Archive"), Archive],
    ["mark_unread", undefined, ar ? "تحديد كغير مقروءة" : "Mark unread", MailOpen],
  ] as const).map(([action, value, text, Icon]) => <ChatMenu.Item key={action} disabled={organization.isPending} onSelect={() => organization.mutate({ id: selectedRow.customer_id, action, value })} className="sc-more-item outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted"><Icon aria-hidden="true"/>{text}</ChatMenu.Item>) : null;
  const orderStatuses: Record<string, [string, string]> = {new: ["New", "جديد"], confirmed: ["Confirmed", "مؤكد"], processing: ["Processing", "قيد التجهيز"], ready: ["Ready", "جاهز"], out_for_delivery: ["Out for delivery", "قيد التوصيل"], delivered: ["Delivered", "تم التوصيل"], done: ["Completed", "مكتمل"], cancelled: ["Cancelled", "ملغى"]};
  const paymentStatuses: Record<string, [string, string]> = {unpaid: ["Unpaid", "غير مدفوع"], paid: ["Paid", "مدفوع"], refunded: ["Refunded", "مسترد"], partially_refunded: ["Partially refunded", "مسترد جزئياً"]};
  const label = (labels: Record<string, [string, string]>, value: string) => labels[value]?.[ar ? 1 : 0] ?? (ar ? "غير معروف" : "Unknown");
  const orderTones: Record<string, PillTone> = { new: "info", confirmed: "neutral", processing: "warn", ready: "warn", out_for_delivery: "info", delivered: "good", done: "good", cancelled: "bad" };
  const progressStages = ["new", "confirmed", "processing", "ready", "out_for_delivery", "delivered"];
  const rowStatus = (row: { blocked?: boolean; archived?: boolean; closed?: boolean }) => row.blocked ? (ar ? "محظورة" : "Blocked") : row.archived ? (ar ? "مؤرشفة" : "Archived") : row.closed ? (ar ? "منتهية" : "Resolved") : "";
  const moreFilter = quickFilters.includes(inboxFilter) ? undefined : filters.find(([value]) => value === inboxFilter);
  const shownOrders = allOrders ? accountOrders.data?.orders : accountOrders.data?.orders.slice(0, 1);
  const refreshInbox = () => { void refetch(); if (!plainInbox) void wholeInbox.refetch(); };
  const saveLine = (error: string) => organization.isError ? <p role="alert" className="scm-error">{error}</p> : null;
  return <div data-support-chat-open={selected ? "true" : "false"} dir={ar ? "rtl" : "ltr"} className="scm-page">
    <div className="scm-shell grid" data-panel={selected && profileOpen ? "open" : undefined}>
      <aside aria-label={ar ? "قائمة المحادثات" : "Conversation list"} className={"scm-list " + (selected ? "hidden lg:flex" : "flex")}>
        <header className="scm-head">
          <h1 className="scm-title">{ar ? "الرسائل" : "Messages"}</h1>
          <span role="status" data-testid="support-inbox-sync" data-healthy={inboxHealthy ? "true" : undefined} title={inboxStatus} className="scm-sync"><span aria-hidden="true" className="scm-dot" /><span className="scm-sync-label">{inboxStatus}</span></span>
          <div ref={filtersRoot} className="scm-filters" onKeyDown={event => { if (event.key === "Escape" && filtersOpen) { event.stopPropagation(); setFiltersOpen(false); filtersTrigger.current?.focus(); } }}>
            <button ref={filtersTrigger} type="button" data-testid="support-filters-toggle" aria-expanded={filtersOpen} aria-controls="support-inbox-filters" aria-label={ar ? "الفلاتر والأدوات" : "Filters and tools"} title={ar ? "الفلاتر والأدوات" : "Filters and tools"} data-set={moreFilter || inboxSort === "waiting" ? "true" : undefined} onClick={() => setFiltersOpen(open => !open)} className="sc-btn is-icon"><Filter aria-hidden="true"/></button>
            {role === "admin" && viewerId && <SupportChatSecurity viewerId={viewerId} ar={ar} host={filtersHost} onOpen={() => setFiltersOpen(false)}/>}
            <div ref={setFiltersHost} id="support-inbox-filters" role="group" aria-label={ar ? "الفلاتر والأدوات" : "Filters and tools"} hidden={!filtersOpen} className="scm-filter-menu">
              {enhanced && <label className="sc-field-line">
                <span>{ar ? "فلاتر إضافية" : "More filters"}</span>
                <select data-testid="support-inbox-more-filters" value={moreFilter ? inboxFilter : ""} onChange={e => { changeFilter((e.target.value || "all") as SupportInboxFilter); setFiltersOpen(false); }}>
                  <option value="">{ar ? "بدون" : "None"}</option>
                  {filters.filter(([value]) => !quickFilters.includes(value)).map(([value,en,arabic]) => <option key={value} value={value}>{ar ? arabic : en}</option>)}
                </select>
              </label>}
              <button type="button" data-testid="support-inbox-sort" aria-pressed={inboxSort === "waiting"} onClick={changeSort} title={inboxSort === "waiting" ? (ar ? "الترتيب: الأطول انتظاراً أولاً" : "Sort: longest waiting first") : (ar ? "الترتيب: الأحدث أولاً" : "Sort: newest first")} className="sc-more-item"><ArrowDownUp aria-hidden="true"/><span className="grow">{ar ? "ترتيب حسب الأطول انتظاراً" : "Sort by longest waiting"}</span>{inboxSort === "waiting" && <Check aria-hidden="true"/>}</button>
              <button type="button" onClick={() => { refreshInbox(); setFiltersOpen(false); }} className="sc-more-item"><RefreshCw aria-hidden="true"/>{ar ? "تحديث" : "Refresh"}</button>
              <button type="button" data-testid="support-shortcuts-toggle" aria-expanded={shortcutsOpen} aria-controls="support-inbox-shortcuts" onClick={() => { setShortcutsOpen(open => !open); setFiltersOpen(false); }} className="sc-more-item scm-only-wide"><Keyboard aria-hidden="true"/><span className="grow">{ar ? "اختصارات لوحة المفاتيح" : "Keyboard shortcuts"}</span><kbd dir="ltr">?</kbd></button>
            </div>
          </div>
        </header>
        <div className="scm-list-tools">
          {shortcutsOpen && <div id="support-inbox-shortcuts" role="region" aria-label={ar ? "اختصارات لوحة المفاتيح" : "Keyboard shortcuts"} className="scm-shortcuts scm-only-wide"><dl>{([["/", ar ? "البحث في المحادثات" : "Search conversations"], ["Alt ↓", ar ? "المحادثة التالية" : "Next conversation"], ["Alt ↑", ar ? "المحادثة السابقة" : "Previous conversation"], ["?", ar ? "إظهار أو إخفاء الاختصارات" : "Show or hide shortcuts"]] as const).map(([keys, text]) => <div key={keys}><dt><kbd dir="ltr">{keys}</kbd></dt><dd>{text}</dd></div>)}</dl></div>}
          <label className="sc-search scm-search"><Search aria-hidden="true"/><span className="sr-only">{ar ? "بحث في المحادثات" : "Search conversations"}</span><input ref={searchInput} value={search} onChange={(e) => { setSearch(e.target.value); void queryClient.cancelQueries({queryKey:["support-inbox",viewerId]}); }} maxLength={100} placeholder={ar ? "ابحث بالاسم أو الرسالة" : "Search a name or message"} />{search && <button type="button" aria-label={ar ? "مسح البحث" : "Clear search"} onClick={() => { setSearch(""); searchInput.current?.focus(); }} className="scm-search-clear"><X aria-hidden="true"/></button>}</label>
          {showPageSummary && <p data-testid="support-inbox-page-summary" className="sr-only">{ar ? "المحادثات في هذه الصفحة" : "Conversations on this page"}: {data?.conversations.length ?? 0} · {ar ? "بانتظار الرد" : "Need a reply"}: {needsReplyCount} · {ar ? "غير مقروءة" : "Unread"}: {unreadChatCount}</p>}
          <div className="sc-tabs-row scm-tabs"><div className="sc-list-tabs" role="group" aria-label={ar ? "تصفية المحادثات" : "Filter conversations"}><div className="sc-list-tabs-track">
            {filters.filter(([value]) => quickFilters.includes(value)).map(([value,en,arabic]) => <button key={value} type="button" aria-pressed={inboxFilter === value} onClick={() => changeFilter(value)} className={"sc-list-tab" + (inboxFilter === value ? " is-active" : "")}><span>{ar ? arabic : en}</span>{tabCounts[value] !== undefined && <span aria-hidden="true" className="sc-list-tab-count">{tabCounts[value]}</span>}</button>)}
          </div></div></div>
          {moreFilter && <div className="scm-set"><span className="sc-chip"><span className="sc-chip-text">{ar ? moreFilter[2] : moreFilter[1]}</span><button type="button" aria-label={ar ? "شيل الفلتر" : "Clear this filter"} onClick={() => changeFilter("all")}><X aria-hidden="true"/></button></span></div>}
          {data && !enhanced && <p data-testid="support-inbox-limited" role="status" className="scm-note">{ar ? "وضع المحادثات الأساسي. أدوات التنظيم المتقدمة غير متاحة حالياً." : "Basic inbox mode. Advanced organization is currently unavailable."}</p>}
          {submittedSearch.length >= 2 && data?.enhanced && <p className="scm-note">{ar ? "بحث الحسابات والطلبات وآخر 1000 رسالة." : "Accounts, orders and latest 1,000 messages."}</p>}
          {saveLine(ar ? "تعذّر حفظ التغيير. حاول مجدداً." : "Could not save change. Try again.")}
        </div>
        {shortSearch ? <p className="scm-list-note">{ar ? "أدخل حرفين على الأقل للبحث." : "Enter at least two characters to search."}</p> : (isPending || searchPending) && <div role="status" aria-label={ar ? "جارٍ تحميل المحادثات" : "Loading conversations"} className="scm-skeleton">{Array.from({length:5},(_,i) => <div key={i} aria-hidden="true"><i/><span><b/><b/></span></div>)}</div>}
        {isError && <div className="scm-empty"><p role="alert" className="scm-error">{ar ? "تعذّر تحميل المحادثات." : "Could not load conversations."}</p><button type="button" onClick={() => void refetch()} className="sc-btn"><RefreshCw aria-hidden="true"/>{ar ? "إعادة المحاولة" : "Try again"}</button></div>}
        {!searchPending && !shortSearch && !isPending && !isError && !conversations.length && <div className="scm-empty"><MessageCircle aria-hidden="true"/><strong>{search || inboxFilter !== "all" ? (ar ? "لا توجد نتائج مطابقة" : "No matching conversations") : (ar ? "لا توجد محادثات بعد" : "No conversations yet")}</strong><p>{search ? (ar ? "جرّب اسمًا أو رقم طلب أو كلمة مختلفة." : "Try another name, order number or word.") : inboxFilter !== "all" ? (ar ? "لا توجد محادثات بهذا التصنيف." : "No conversations in this filter.") : (ar ? "ستظهر رسائل العملاء هنا." : "Customer messages will appear here.")}</p></div>}
        <div className="scm-rows">{conversations.map((row) => {
          const profile = profileById.get(row.customer_id);
          const wait = waitState(row);
          const status = rowStatus(row);
          const unread = Number(row.unread_count ?? 0);
          const hasMenu = Boolean(data?.enhanced && !deletedChat(row));
          return <div key={row.customer_id}
            onContextMenu={event => { if (hasMenu) { event.preventDefault(); setActionMenu(row.customer_id); } }}
            onKeyDown={event => { if (event.key === "Escape") setActionMenu(""); }}
            data-unread={unread > 0 ? "true" : undefined} data-selected={selected === row.customer_id ? "true" : undefined} className="scm-row">
            <button type="button" data-support-row={row.customer_id} aria-pressed={selected === row.customer_id}
              onTouchStart={event => {
                endPress();
                const touch = event.touches[0];
                if (!hasMenu || event.touches.length !== 1) { press.current = null; return; }
                const current = { x: touch.clientX, y: touch.clientY, opened: false, timer: window.setTimeout(() => { current.opened = true; setActionMenu(row.customer_id); }, 500) };
                press.current = current;
              }}
              onTouchMove={event => { const touch = event.touches[0]; if (press.current && Math.hypot(touch.clientX - press.current.x, touch.clientY - press.current.y) > 10) endPress(); }}
              onTouchEnd={event => { endPress(); /* the press opened the menu, so lifting the finger must not open the chat */ if (press.current?.opened) event.preventDefault(); press.current = null; }}
              onTouchCancel={endPress}
              onClick={event => { openedConversation.current = event.currentTarget; openConversation(row.customer_id); }} className="scm-row-btn">
              {avatar(profile, 36)}
              <span className="scm-row-main">
                <span className="scm-row-line"><strong className="scm-row-name" dir="auto">{personName(profile)}</strong>{row.pinned && <Pin className="scm-row-pin" aria-hidden="true"/>}<time dateTime={row.created_at} title={new Date(row.created_at).toLocaleString(dateLocale)} data-tone={wait?.tone} className="scm-row-time">{shortTime(row.created_at)}</time></span>
                <span className="sr-only">{row.customer_id.slice(0, 8)}</span>
                <span className="scm-row-line"><span className="scm-row-preview" dir="auto">{deletedChat(row) ? (ar ? "حُذفت المحادثة" : "Chat deleted") : <>{row.sender === "support" && <span>{ar ? "أنت: " : "You: "}</span>}{row.body}</>}</span>{unread > 0 && <span aria-label={(ar ? "غير مقروءة: " : "Unread: ") + unread} className="sc-count">{unread > 99 ? "99+" : unread}</span>}</span>
                {data?.enhanced && <span className="scm-row-meta">
                  {status && <span data-tone={row.blocked ? "late" : undefined}>{status}</span>}
                  {(row.category || row.product_inquiry) && <span className={row.category ? undefined : "is-common"}>{row.category ? categoryLabel(row.category) : (ar ? "استفسار عن منتج" : "Product inquiry")}</span>}
                  {!status && (wait ? <span data-testid="support-wait-time" data-tone={wait.tone} title={wait.title} className="is-common">{ar ? "بانتظار الرد" : "Needs reply"}</span> : <span className="is-common">{ar ? "تم الرد" : "Replied"}</span>)}
                  {Boolean(profile?.order_count) && <span className="is-common">{profile?.order_count} {profile?.order_count === 1 ? (ar ? "طلب" : "order") : (ar ? "طلبات" : "orders")}</span>}
                </span>}
              </span>
            </button>
            {hasMenu && <button type="button" data-support-row-menu aria-label={ar ? "خيارات المحادثة" : "Conversation options"} aria-expanded={actionMenu === row.customer_id} onClick={() => setActionMenu(value => value === row.customer_id ? "" : row.customer_id)} className="sc-btn is-icon scm-row-more"><MoreVertical aria-hidden="true"/></button>}
            {data?.enhanced && actionMenu === row.customer_id && !deletedChat(row) && <div data-support-row-menu ref={showRowMenu} role="group" aria-label={ar ? "خيارات المحادثة" : "Conversation options"} className="scm-row-menu">
              {([["pin",String(!row.pinned),row.pinned ? (ar ? "إلغاء التثبيت" : "Unpin") : (ar ? "تثبيت" : "Pin")],["archive",String(!row.archived),row.archived ? (ar ? "استعادة" : "Restore") : (ar ? "أرشفة" : "Archive")],["mark_all_read",undefined,ar ? "تحديد كمقروءة" : "Mark read"],["mark_unread",undefined,ar ? "تحديد كغير مقروءة" : "Mark unread"]] as const).map(([action,value,label]) => <button key={action} type="button" disabled={organization.isPending} onClick={() => organization.mutate({id: row.customer_id,action,value})} className="sc-more-item">{label}</button>)}
              <label className="sc-field-line"><span>{ar ? "التصنيف" : "Category"}</span><select aria-label={ar ? "تصنيف المحادثة" : "Conversation category"} value={row.category ?? ""} disabled={organization.isPending} onChange={e => organization.mutate({id:row.customer_id, action:"category", value:e.target.value})}>{categories.map(([value,en,arabic]) => <option key={value} value={value}>{ar ? arabic : en}</option>)}</select></label>
              <button type="button" className="sc-more-item" onClick={() => setActionMenu("")}>{ar ? "إغلاق" : "Close"}</button>
            </div>}
          </div>; })}</div>
        {(page > 0 || data?.hasMore) && <div className="scm-pager"><button type="button" disabled={page === 0} onClick={() => setPage((p) => Math.max(0,p-1))} className="sc-btn"><ChevronLeft className="rtl:rotate-180" aria-hidden="true"/>{ar ? "السابق" : "Previous"}</button><span>{ar ? "صفحة" : "Page"} {page+1}</span><button type="button" disabled={!data?.hasMore} onClick={() => setPage((p) => p+1)} className="sc-btn">{ar ? "التالي" : "Next"}<ChevronRight className="rtl:rotate-180" aria-hidden="true"/></button></div>}
      </aside>
      <section className={"scm-thread " + (selected ? (profileOpen ? "hidden xl:flex" : "flex") : "hidden lg:flex")}>
        {selected && viewerId ? <>
          <header data-testid="support-chat-header" className="support-pane-header scm-chat-head">
            <button type="button" data-testid="support-back-to-inbox" onClick={() => { setSelected(""); setProfileOpen(supportProfileDocked()); foldOrders(); requestAnimationFrame(() => openedConversation.current?.focus({ preventScroll: true })); }} aria-label={ar ? "العودة لقائمة المحادثات" : "Back to conversations"} className="sc-btn is-icon is-ghost scm-back"><ArrowLeft className="rtl:rotate-180" aria-hidden="true" /></button>
            <button type="button" data-testid="support-profile-toggle" aria-expanded={profileOpen} aria-controls="support-customer-profile" aria-label={ar ? "عرض ملف العميل" : "Open customer profile"} title={ar ? "عرض ملف العميل" : "Open customer profile"} onClick={() => showProfile(!profileOpen)} className="scm-who">
              {avatar(selectedProfile, 34)}
              <span className="grow"><span className="scm-who-name truncate" dir="auto">{selectedProfile?.full_name || selectedProfile?.email || (ar ? "محادثة العميل" : "Customer conversation")}</span><span className="scm-who-sub truncate"><span className="scm-only-wide-inline">{ar ? "من الموقع" : "From the site"}</span>{selectedRow && !selectedRow.blocked && <span className="scm-only-narrow-inline">{supportAwaitsReply(selectedRow) ? (ar ? "بانتظار الرد" : "Needs reply") : selectedRow.closed ? (ar ? "منتهية" : "Resolved") : (ar ? "تم الرد" : "Replied")}{lastCustomerMessage ? " · " + shortTime(lastCustomerMessage) : ""}</span>}{lastMessageLabel && <span className="scm-only-wide-inline"> · {lastMessageLabel}</span>}</span></span>
            </button>
            <div ref={setThreadTools} className="scm-chat-tools"/>
          </header>
          <SupportThread key={viewerId + selected} customerId={selected} viewerId={viewerId} sender="support" ar={ar} customerName={selectedProfile?.full_name} canDelete={role === "admin"} headerActionsHost={threadTools} intro={conversationStart} suggestedReplies={suggestedReplies} extraOptions={chatOptions} onUnblocked={() => { setSelected(""); setProfileOpen(supportProfileDocked()); }} />
        </> : <div className="scm-empty is-thread">
          <MessageCircle aria-hidden="true"/>
          <h2>{ar ? "ابدأ من قائمة المحادثات" : "Choose a conversation"}</h2>
          <p>{ar ? "اختر رسالة لعرض تفاصيلها والرد على العميل." : "Select a message to see its details and reply to the customer."}</p>
          {longestWaiting && <button type="button" data-testid="support-open-longest-waiting" onClick={() => { openedConversation.current = document.querySelector<HTMLButtonElement>('[data-support-row="' + longestWaiting.customer_id + '"]'); openConversation(longestWaiting.customer_id); }} className="scm-next">
            {avatar(longestWaitingProfile, 36)}
            <span className="grow"><span className="sc-muted">{ar ? "الأطول انتظاراً للرد" : "Waiting longest for a reply"}</span><strong className="truncate" dir="auto">{personName(longestWaitingProfile)}</strong></span>
            <span className="sc-muted">{supportWaitLabel(supportWaitingMinutes(longestWaiting.created_at, now), ar)}</span>
            <ChevronRight className="rtl:rotate-180" aria-hidden="true"/>
          </button>}
        </div>}
      </section>
      {selected && profileOpen && <aside id="support-customer-profile" data-testid="support-customer-profile" aria-label={ar ? "معلومات العميل" : "Customer profile"} className="scm-profile">
        <header className="scm-profile-head"><h2>{ar ? "عن العميل" : "About the customer"}</h2><button type="button" data-testid="support-profile-close" onClick={() => showProfile(false)} aria-label={ar ? "إغلاق ملف العميل" : "Close customer profile"} className="sc-btn is-icon is-ghost"><ArrowLeft className="rtl:rotate-180 xl:hidden" aria-hidden="true"/><X className="hidden xl:block" aria-hidden="true"/></button></header>
        {!selectedProfile && (profilesError || selectedProfileQuery.isError) ? <p role="alert" className="scm-error">{ar ? "تعذّر تحميل الملف الشخصي." : "Could not load customer profile."}</p> : selectedProfile ? <div className="scm-person">
          {avatar(selectedProfile, 40)}
          <div className="grow"><p className="scm-person-name" dir="auto">{selectedProfile.full_name || (ar ? "عميل" : "Customer")}</p>
            <p className="scm-quiet">{selectedProfile.phone ? <bdi dir="ltr">{phoneLabel(selectedProfile.phone)}</bdi> : (ar ? "بدون رقم" : "No phone")}{selectedProfile.phone && !selectedProfile.phone_verified && <> · <span className="scm-unverified">{ar ? "غير موثّق" : "Unverified"}</span></>}</p></div>
        </div> : <p role="status" className="scm-quiet">{ar ? "جارٍ تحميل الملف…" : "Loading profile…"}</p>}
        <dl className="scm-facts is-head">
          <div><dt>{ar ? "الإنفاق" : "Spent"}</dt><dd title={ar ? "مجموع الطلبات المكتملة على هالحساب" : "Completed orders on this account"}><bdi dir="ltr">{spend.data === undefined ? "—" : formatMoney(spend.data)}</bdi></dd></div>
          <div><dt>{ar ? "الطلبات" : "Orders"}</dt><dd>{selectedProfile?.order_count ?? "—"}</dd></div>
        </dl>
        <section data-testid="support-account-orders" className="scm-section">
          <div className="scm-line">
            <h3>{allOrders ? (ar ? "طلبات العميل" : "Customer orders") : (ar ? "آخر طلب" : "Latest order")}</h3>
            {allOrders && <button type="button" aria-label={ar ? "تحديث الطلبات" : "Refresh orders"} title={ar ? "تحديث الطلبات" : "Refresh orders"} onClick={() => { void accountOrders.refetch(); void spend.refetch(); }} className="sc-btn is-icon is-ghost scm-small"><RefreshCw className={accountOrders.isFetching ? "animate-spin" : ""} aria-hidden="true"/></button>}
            {Boolean(allOrders || accountOrders.data?.total) && <button type="button" data-testid="support-orders-all" aria-expanded={allOrders} onClick={() => { const open = !allOrders; foldOrders(); setAllOrders(open); }} className="sc-link">{allOrders ? (ar ? "آخر طلب بس" : "Latest only") : (ar ? "كل الطلبات" : "All orders")}</button>}
          </div>
          {allOrders && <div role="group" aria-label={ar ? "تصفية الطلبات" : "Filter orders"} className="scm-order-filters">{([["all", "All", "الكل"], ["active", "Active", "جارية"], ["delivered", "Delivered", "مسلّمة"], ["cancelled", "Cancelled", "ملغاة"]] as const).map(([filter, en, arabic]) => <button key={filter} type="button" aria-pressed={ordersFilter === filter} onClick={() => { setOrdersPage(0); setExpandedOrderId(""); setOrdersFilter(filter); }}>{ar ? arabic : en}</button>)}</div>}
          {accountOrders.isPending && <p role="status" className="scm-quiet">{ar ? "جارٍ تحميل الطلبات…" : "Loading orders…"}</p>}
          {accountOrders.isError && <div className="scm-stack"><p role="alert" className="scm-error">{ar ? "تعذّر تحميل الطلبات. حاول مجدداً." : "Could not load orders. Try again."}</p><button type="button" onClick={() => void accountOrders.refetch()} className="sc-btn">{ar ? "إعادة المحاولة" : "Try again"}</button></div>}
          {additions.isError && <button type="button" onClick={()=>void additions.refetch()} className="sc-link sc-bad">{ar?"تعذر تحميل سجل الإضافات. إعادة المحاولة":"Could not load addition history. Retry"}</button>}
          {accountOrders.data?.total === 0 && <p className="scm-quiet">{ordersFilter === "all" ? (ar ? "لا توجد طلبات مرتبطة بهذا الحساب." : "No orders linked to this account.") : (ar ? "لا توجد طلبات بهذه الحالة." : "No orders with this status.")}</p>}
          {shownOrders?.map(order => {
            const approvedAdditions = (additions.data ?? []).filter(row => row.order_id === order.id && row.status === "approved");
            const delivered = order.status === "delivered" || order.status === "done";
            const cancelled = order.status === "cancelled";
            const activeStage = delivered ? 5 : progressStages.indexOf(order.status);
            const expanded = expandedOrderId === order.id;
            const pictures = orderPictures.data?.[order.id] ?? [];
            return <article key={order.id} data-order-id={order.id} data-testid="support-account-order" className="sc-box scm-order">
              <button type="button" data-testid="support-order-toggle" aria-expanded={expanded} title={expanded ? (ar ? "إخفاء تفاصيل الطلب" : "Hide order details") : (ar ? "عرض وإدارة الطلب" : "View & manage order")} onClick={() => setExpandedOrderId(current => current === order.id ? "" : order.id)} className="scm-order-open">
                <span className="scm-line"><bdi dir="ltr" className="scm-order-number">#{order.public_order_number}</bdi><Pill tone={orderTones[order.status] ?? "neutral"}>{label(orderStatuses, order.status)}</Pill></span>
                <span className="scm-order-row">{pictures.slice(0, 3).map((src, index) => <Thumb key={index} src={src} size={32} />)}{pictures.length > 3 && <span className="scm-quiet">+{pictures.length - 3}</span>}<bdi dir="ltr" className="scm-order-total">{formatPrice(String(order.total), order.currency)}</bdi></span>
                <span className="sr-only">{expanded ? (ar ? "إخفاء تفاصيل الطلب" : "Hide order details") : (ar ? "عرض وإدارة الطلب" : "View & manage order")}</span>
              </button>
              {approvedAdditions.length > 0 && <div data-testid="support-order-added-history" className="scm-added-list"><p>{ar ? "منتجات أضيفت عبر المحادثة" : "Items added via chat"}</p>{approvedAdditions.map(row => <div key={row.id} className="scm-line"><span className="grow" dir="auto">{row.title}{row.variant_title && !/^default( title)?$/i.test(row.variant_title) ? ` · ${row.variant_title}` : ""}</span><bdi dir="ltr">+{row.quantity} · {formatPrice(String(row.quantity * row.unit_price), row.currency)}</bdi></div>)}</div>}
              {expanded && <div className="scm-order-more scm-stack">
                {!cancelled && activeStage >= 0 && <div className="scm-progress" role="img" aria-label={label(orderStatuses, order.status)}>{progressStages.map((stage, index) => <i key={stage} data-done={index <= activeStage ? "true" : undefined} />)}</div>}
                {delivered && <p className="scm-saved">{ar ? "تم تسليم الطلب بحسب حالة النظام" : "Delivery recorded in the system"}</p>}
                <dl className="scm-facts"><div><dt>{ar ? "الدفع" : "Payment"}</dt><dd>{label(paymentStatuses, order.payment_status)}</dd></div><div><dt>{ar ? "تاريخ الطلب" : "Ordered"}</dt><dd>{formatDate(order.created_at, lang)}</dd></div><div><dt>{ar ? "آخر تحديث" : "Updated"}</dt><dd>{formatDate(order.updated_at, lang)}</dd></div></dl>
                {viewerId && <SupportAccountOrderDetails key={viewerId + ":" + selected + ":" + order.id} orderId={order.id} viewerId={viewerId} customerId={selected} ar={ar} additions={approvedAdditions}/>}
              </div>}
            </article>;
          })}
          {allOrders && (ordersPage > 0 || accountOrders.data?.hasMore) && <div className="scm-pager is-plain"><button type="button" disabled={ordersPage === 0} onClick={() => { setExpandedOrderId(""); setOrdersPage(p => Math.max(0, p - 1)); }} className="sc-btn">{ar ? "السابق" : "Previous"}</button><span>{ordersPage + 1}</span><button type="button" disabled={!accountOrders.data?.hasMore || accountOrders.isFetching} onClick={() => { setExpandedOrderId(""); setOrdersPage(p => p + 1); }} className="sc-btn">{ar ? "التالي" : "Next"}</button></div>}
        </section>
        {currentInterest?.product_context && <section className="scm-section" data-testid="support-current-product">
          <h3>{ar ? "المنتج اللي عم يسأل عنه" : "Product they ask about"}</h3>
          <div className="scm-product"><Thumb src={currentInterest.product_context.image} size={40} /><div className="grow"><p className="scm-item-name truncate" dir="auto">{(ar && currentInterest.product_context.title_ar) || currentInterest.product_context.title}</p><p className="scm-stock" data-tone={stockTone}>{stockLine}</p></div></div>
          <details className="scm-fold">
            <summary>{ar ? "السعر والتفاصيل" : "Price and details"}<ChevronDown aria-hidden="true"/></summary>
            <div className="scm-stack">
              <SupportProductCard product={currentInterest.product_context} ar={ar}/>
              <h4>{ar ? "السعر والتوفر الحالي" : "Current price & availability"}</h4>
              {liveProduct ? <SupportProductCard product={liveProduct} ar={ar} preview/> : <p className="scm-quiet">{currentCatalogPending ? (ar ? "جارٍ التحميل…" : "Loading…") : currentCatalogError ? (ar ? "تعذر التحديث" : "Could not refresh") : (ar ? "المنتج أو المتغير لم يعد متاحاً" : "Product or variant no longer listed")}</p>}
              <div className="scm-line"><span className="scm-quiet">{new Date(currentInterest.created_at).toLocaleString(dateLocale)}</span></div>
              <button type="button" onClick={() => { const context = currentInterest.product_context; if (context) void navigator.clipboard.writeText(window.location.origin + supportProductPath(context.handle)).then(() => setCopyState(ar ? "تم النسخ" : "Copied"), () => setCopyState(ar ? "تعذر النسخ" : "Copy failed")); }} className="sc-btn"><Copy aria-hidden="true"/>{ar ? "نسخ رابط المنتج" : "Copy product link"}</button><span role="status" className="scm-quiet">{copyState}</span>
              {productInterests.length > 1 && <h4>{ar ? "منتجات أخرى (آخر 50 رسالة)" : "Other products (last 50 messages)"}</h4>}{productInterests.slice(1, 4).map(item => item.product_context && <div key={item.id}><SupportProductCard product={item.product_context} ar={ar}/><p className="scm-quiet">{new Date(item.created_at).toLocaleString(dateLocale)}</p></div>)}
            </div>
          </details>
        </section>}
        <div className="scm-folds">
          {prefs.data && <details key={"note" + selected} open={Boolean(prefs.data.note) || undefined} data-testid="support-organization" className="scm-fold"><summary>{ar ? "التصنيف والملاحظة" : "Category and note"}<ChevronDown aria-hidden="true"/></summary><div className="scm-stack">
            <label className="sc-field-line"><span>{ar ? "التصنيف" : "Category"}</span><select value={prefs.data.category} disabled={organization.isPending} onChange={e => organization.mutate({id:selected,action:"category",value:e.target.value})}>{categories.map(([value,en,arabic]) => <option key={value} value={value}>{ar ? arabic : en}</option>)}</select></label>
            <label className="sc-field-line"><span>{ar ? "ملاحظة داخلية (للإدارة فقط)" : "Internal note (staff only)"}</span><textarea rows={3} maxLength={1000} value={noteDraft ?? prefs.data.note} onChange={e => setNoteDraft(e.target.value)}/></label>
            <button type="button" disabled={noteDraft === null || organization.isPending} onClick={() => organization.mutate({id:selected,action:"note",value:noteDraft ?? ""})} className="sc-btn">{ar ? "حفظ الملاحظة" : "Save note"}</button>
            {saveLine(ar ? "تعذّر الحفظ." : "Could not save.")}{organization.isSuccess && <p role="status" className="scm-quiet">{ar ? "تم الحفظ" : "Saved"}</p>}
          </div></details>}
          {prefs.isError && <div className="scm-stack"><p role="alert" className="scm-error">{ar ? "تعذّر تحميل الملاحظة." : "Could not load the note."}</p><button type="button" onClick={() => void prefs.refetch()} className="sc-btn">{ar ? "إعادة المحاولة" : "Try again"}</button></div>}
          {selectedProfile && <details key={"account" + selected} data-testid="support-account-facts" className="scm-fold"><summary>{ar ? "معلومات الحساب" : "Account details"}<ChevronDown aria-hidden="true"/></summary><dl className="scm-facts">
            <div><dt>{ar ? "رقم الهاتف" : "Phone"}</dt><dd>{selectedProfile.phone ? (selectedProfile.phone_verified ? (ar ? "موثّق" : "Verified") : (ar ? "ما توثّق بعد" : "Not verified yet")) : "—"}</dd></div>
            <div><dt>{ar ? "البريد الإلكتروني" : "Email"}</dt><dd><bdi dir="ltr">{selectedProfile.email || "—"}</bdi></dd></div>
            <div><dt>{ar ? "تاريخ التسجيل" : "Joined"}</dt><dd>{formatDate(selectedProfile.account_created_at, lang)}</dd></div>
            <div><dt>{ar ? "نوع الحساب" : "Account type"}</dt><dd>{selectedProfile.google_account ? "Google" : (ar ? "حساب مسجّل" : "Registered account")}</dd></div>
          </dl></details>}
          {role === "admin" && enhanced && <SupportAccessLog key={selected} customerId={selected} viewerId={viewerId} ar={ar}/>}
        </div>
      </aside>}
    </div>
  </div>;
}
