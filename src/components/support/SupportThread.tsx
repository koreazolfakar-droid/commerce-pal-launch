import * as ThreadMenu from "@radix-ui/react-dropdown-menu";
import "./support-conversation.css";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { readSupportDraft, writeSupportDraft } from "@/lib/supportDrafts";
import { supportOutbox } from "@/lib/supportOutbox";
import { useSupportSignals } from "./useSupportSignals";
import { useSupportOutbox } from "./useSupportOutbox";
import { useSupportMessageReceipts } from "./useSupportMessageReceipts";
import { SupportMediaComposer } from "./SupportMediaComposer";
import { SupportQuickReplies } from "./SupportQuickReplies";
import { SupportMediaMessage, type SupportMediaMeta } from "./SupportMediaMessage";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { SupportAddItemComposer, SupportMessageAddition, SupportOrderAdditionCards, useSupportOrderAdditions, useSupportAdditionsForMessages, type SupportOrderAddition } from "./SupportOrderAddition";
import { SupportProductCard, SupportSearchResult } from "./SupportProductCard";
import { PurchasedItemPreview, SupportPurchasedPicker, type PurchasedSelection } from "./SupportPurchasedPicker";
import { SupportOrderChooser, useLatestActiveSupportOrder } from "./SupportOrderChooser";
import type { SupportOrderContext } from "./SupportChatContext";
import { customerStatusLabel } from "@/lib/customerOrderStatus";
import { fetchProductRecommendations, searchStorefront } from "@/lib/storefrontData";
import { productPrimaryVariant } from "@/lib/productPricing";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, Ban, Bell, Check, CheckCheck, ChevronRight, ChevronUp, Copy, Info, LogOut, Headphones, Loader2, LockKeyhole, MessageSquareText, MoreHorizontal, Plus, Reply, Search, Send, ShoppingBag, Star, Trash2, X, Package, ShieldCheck, Truck } from "lucide-react";
import { supportInboxAction, loadSupportThread, supportLifecycle, type SupportLifecycleAction, sendSupportMessage, SUPPORT_MAX_LENGTH, SUPPORT_THREAD_REFRESH_MS, SUPPORT_ERROR_REFRESH_MS, supportProductPreview, purchasedInquiryPrefix, orderInquiryPrefix, sendSupportPurchasedInquiry, sendSupportOrderStatus, EMPTY_SUPPORT_MESSAGES, type SupportHistoryCursor, type SupportProductContext, type SupportMessage } from "@/lib/supportChat";

import { dayKey, dayLabel, displayMessage } from "./supportThreadPresentation";
import { copyVisibleSupportMessageText } from "./supportMessageActions.js";
import { firstArchiveStart, searchSupportArchive, type ArchiveStart, type ArchiveResult } from "./supportArchiveSearch";
import { SupportOutboxMessages } from "./SupportOutboxMessages";

export function SupportThread({ customerId, viewerId, sender, ar, product, order, customerName, onClearProduct, onClearOrder, onNavigate, headerActionsHost, intro, suggestedReplies, extraOptions, canDelete = false, onUnblocked }: { customerId: string; viewerId: string; sender: SupportMessage["sender"]; ar: boolean; product?: SupportProductContext | null; order?: SupportOrderContext | null; customerName?: string; onClearProduct?: () => void; onClearOrder?: () => void; onNavigate?: () => void; headerActionsHost?: HTMLElement | null; intro?: ReactNode; /** Ready answers under the customer's last message; a press writes one into the reply box. */ suggestedReplies?: { label: string; text: string }[]; /** More entries for the staff menu. */ extraOptions?: ReactNode; canDelete?: boolean; onUnblocked?: () => void }) {
  const [draft, setDraft] = useState(() => readSupportDraft(viewerId, customerId));
  useEffect(() => {
    writeSupportDraft(viewerId, customerId, draft);
  }, [sender, viewerId, customerId, draft]);
  const [replyTo, setReplyTo] = useState<{ id: string; sender: SupportMessage["sender"]; excerpt: string; truncated: boolean } | null>(null);
  const [contextMenuMessageId, setContextMenuMessageId] = useState<string | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const infoTriggerRef = useRef<HTMLButtonElement | null>(null);
  const closeMessageInfo = useCallback(() => {
    const trigger = infoTriggerRef.current;
    setInfoMessageId(null);
    if (trigger?.isConnected) trigger.focus();
  }, []);
  useEffect(() => {
    if (!infoMessageId) return;
    const dismissOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMessageInfo();
    };
    document.addEventListener("keydown", dismissOnEscape);
    return () => document.removeEventListener("keydown", dismissOnEscape);
  }, [infoMessageId, closeMessageInfo]);
  const [copyMessageStatus, setCopyMessageStatus] = useState("");
  const replyGesture = useRef<{ id: string; x: number; y: number; active: boolean } | null>(null);
  useEffect(() => { setReplyTo(null); setContextMenuMessageId(null); setInfoMessageId(null); infoTriggerRef.current = null; replyGesture.current = null; setCopyMessageStatus(""); }, [customerId, viewerId, sender]);
  const [expandedMessages, setExpandedMessages] = useState<Set<string>>(() => new Set());
  const [pickedProduct, setPickedProduct] = useState<SupportProductContext | null>(null);
  const [picker, setPicker] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [purchasedOpen, setPurchasedOpen] = useState(false);
  const [purchased, setPurchased] = useState<PurchasedSelection | null>(null);
  const [pickedOrder, setPickedOrder] = useState<SupportOrderContext | null>(null);
  const [orderChooserOpen, setOrderChooserOpen] = useState(false);
  const [relatedOpen, setRelatedOpen] = useState(false);
  const [orderOpen, setOrderOpen] = useState(false);
  const [orderNumber, setOrderNumber] = useState("");
  const [term, setTerm] = useState("");
  const [submittedTerm, setSubmittedTerm] = useState("");
  // Debounce typing, but retain an explicit search action for keyboard and touch.
  useEffect(() => {
    if (!picker) return;
    const next = term.trim();
    if (next.length < 2) { setSubmittedTerm(""); return; }
    const timeout = window.setTimeout(() => setSubmittedTerm(next), 300);
    return () => window.clearTimeout(timeout);
  }, [picker, term]);
  const selectedProduct = pickedProduct ?? (sender === "customer" ? product : null);
  const purchasePrefix = purchased ? purchasedInquiryPrefix(purchased.item.title, purchased.item.variantTitle, purchased.orderNumber, ar) : "";
  // A purchased item already carries its order reference, so it wins over a plain order.
  const selectedOrder = sender === "customer" && !purchased ? pickedOrder ?? order ?? null : null;
  const orderPrefix = selectedOrder ? orderInquiryPrefix(selectedOrder.number, ar) : "";
  const suggestedOrder = useLatestActiveSupportOrder(sender === "customer" ? viewerId : "");
  const { data: catalog, isLoading: catalogLoading, isError: catalogError } = useQuery({
    queryKey: ["support-product-picker", viewerId, submittedTerm],
    queryFn: () => searchStorefront(submittedTerm),
    enabled: picker && submittedTerm.length >= 2 && submittedTerm === term.trim(),
    staleTime: 45_000, gcTime: 120_000, retry: false,
  });
  function clearProduct() { setPickedProduct(null); setPurchased(null); onClearProduct?.(); }
  function clearOrder() { setPickedOrder(null); setOrderChooserOpen(false); onClearOrder?.(); }
  function chooseOrder(value: SupportOrderContext) { setPurchased(null); setPickedOrder(value); setOrderChooserOpen(false); composer.current?.focus(); }
  const [page, setPage] = useState(0);
  const [cursor, setCursor] = useState<SupportHistoryCursor | null>(null);
  const [jumpTarget, setJumpTarget] = useState<string | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [nearBottom, setNearBottom] = useState(true);
  const [quickRepliesOpen, setQuickRepliesOpen] = useState(false);
  const [historySearchOpen, setHistorySearchOpen] = useState(false);
  const [additionDrawerOpen,setAdditionDrawerOpen]=useState(false);
  const [additionMessageId,setAdditionMessageId]=useState<string|null>(null);
  const [historyTerm, setHistoryTerm] = useState("");
  const [archiveSearchTerm, setArchiveSearchTerm] = useState("");
  const [archiveStarts,setArchiveStarts]=useState<ArchiveStart[]>([firstArchiveStart]);
  const archiveStart=archiveStarts[archiveStarts.length-1];
  const [newIncoming, setNewIncoming] = useState(0);
  const [unreadDivider, setUnreadDivider] = useState<string | null>(null);
  const [notifications, setNotifications] = useState(false);
  const notificationWorker=useRef<ServiceWorkerRegistration|null>(null);
  const [notificationStatus, setNotificationStatus] = useState("");
  const [rating, setRating] = useState(0);
  const [lifecycleBusy, setLifecycleBusy] = useState(false);
  const [lifecycleError, setLifecycleError] = useState("");
  const [confirmAction, setConfirmAction] = useState<"close" | "block" | "block_delete" | "unblock" | null>(null);
  const latestObserved = useRef<string | null>(null);
  const lock = useRef(false);
  const stickToEnd = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const keepMenuFocus = useRef(false);
  const queryClient = useQueryClient();
  const lifecycleKey = ["support-lifecycle", viewerId, sender, customerId] as const;
  const { data: lifecycle, isError: lifecycleFailed, refetch: refreshLifecycle } = useQuery({queryKey: lifecycleKey, queryFn: () => supportLifecycle(customerId), refetchInterval: 3000, refetchOnWindowFocus: "always", gcTime: 0, retry: false});
  const blocked = lifecycle?.blocked === true;
  const closed = Boolean(lifecycle?.closure_id);
  const canSend = Boolean(lifecycle && !blocked && !closed && !lifecycleFailed && !lifecycleBusy);
  async function changeLifecycle(action: SupportLifecycleAction, value: number | null = null) {
    if (lifecycleBusy || sending || !lifecycle || lifecycleFailed) return;
    setLifecycleBusy(true); setLifecycleError(""); setConfirmAction(null);
    try {
      const updated = await supportLifecycle(customerId, action, lifecycle.closure_id, value);
      queryClient.setQueryData(lifecycleKey, updated);
      setToolsOpen(false); setPicker(false); setPurchasedOpen(false); setRating(0);
      if (action === "block_delete") { setPage(0); setCursor(null); setJumpTarget(null); void queryClient.invalidateQueries({queryKey: threadKey}); }
      if (action === "block" || action === "block_delete" || action === "unblock") {
        // The inbox, its unread counts and the profile all change with the conversation.
        for (const name of ["support-inbox", "support-unread", "support-inbox-preferences", "support-selected-profile"])
          void queryClient.invalidateQueries({queryKey: [name, viewerId]});
      }
      if (action === "unblock") { onUnblocked?.(); return; }
      if (action === "close") { setDraft(""); setReplyTo(null); clearProduct(); clearOrder(); notifyTyping(""); }
      await queryClient.invalidateQueries({queryKey: lifecycleKey});
    } catch { setLifecycleError(ar ? "تعذر تحديث المحادثة. حاول مجدداً." : "Could not update conversation. Try again."); void refreshLifecycle(); }
    finally { setLifecycleBusy(false); }
  }
  const threadKey = ["support-chat", viewerId, sender, customerId] as const;
  // Blocking hides or deletes the conversation, so nothing of it may linger in an open
  // tab: no draft, no unsent message that would go out after unblocking, and no history
  // position pointing at a message that is gone.
  useEffect(() => {
    if (!blocked) return;
    supportOutbox.clear(viewerId, sender + ":" + customerId);
    setDraft(""); setReplyTo(null); setPage(0); setCursor(null); setJumpTarget(null);
    setHistorySearchOpen(false); setAdditionDrawerOpen(false);
    void queryClient.invalidateQueries({queryKey: ["support-chat", viewerId, sender, customerId]});
  }, [blocked, viewerId, customerId, sender, queryClient]);
  const signals = useSupportSignals(customerId, viewerId, sender, () => { void queryClient.invalidateQueries({ queryKey: threadKey }); void queryClient.invalidateQueries({queryKey:["support-additions-by-message",viewerId,customerId]}); void queryClient.invalidateQueries({queryKey:["support-order-additions",viewerId,customerId]}); });
  const queryKey = cursor ? [...threadKey, page, cursor] : [...threadKey, page];
  const { data: thread, isPending, isError, fetchStatus, refetch } = useQuery({
    queryKey, queryFn: ({ signal }) => loadSupportThread(customerId, page, cursor, signal),
    refetchInterval: (query) => page === 0 ? (query.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : query.state.data?.structured && signals.connected ? 15_000 : SUPPORT_THREAD_REFRESH_MS) : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: "always", refetchOnReconnect: "always", gcTime: 0, retry: false,
  });
  const messages = thread?.messages ?? EMPTY_SUPPORT_MESSAGES;
  const hasCustomerMessage = messages.some(message => message.sender === "customer");
  const chatDeleted = blocked && !isPending && !isError && page === 0 && !messages.length;
  const structured = thread?.structured === true;
  // Unmigrated installations still use the encrypted legacy quote format.
  const replyPrefix = replyTo && !structured ? (ar ? "رداً على: " : "In reply to: ") + replyTo.excerpt + (replyTo.truncated ? "…" : "") + "\n\n" : "";
  const messageLimit = Math.max(0, SUPPORT_MAX_LENGTH - purchasePrefix.length - orderPrefix.length - replyPrefix.length);
  const outbox = useSupportOutbox({viewerId,customerId,sender,enabled:structured&&canSend,messages});
  const pending = outbox.entries.at(-1);
  const lastMessage = messages.at(-1)?.id;
  const mediaMessageIds = messages.map(message=>message.id);
  const { data: mediaMetadata = [] } = useQuery({
    queryKey:["support-media-metadata",viewerId,sender,customerId,mediaMessageIds],
    enabled:(structured ? thread?.media_available === true : signals.available) && mediaMessageIds.length>0,
    queryFn:async()=>{const {data,error}=await looseSupabase.rpc("list_support_media_metadata",{p_customer_id:customerId,p_sender:sender,p_message_ids:mediaMessageIds});if(error)throw new Error(error.message);return (data??[]) as SupportMediaMeta[];},
    gcTime:0,retry:false,
  });
  const lastIncoming = [...messages].reverse().find(message => message.sender !== sender)?.id;
  useSupportMessageReceipts({ customerId, sender, messages, scroller, enabled: structured && !isError && outbox.online, historySearchOpen });
  const markedRead = useRef<string | null>(null);
  const inboxRead = useRef<string | null>(null);
  useEffect(() => {
    if (sender !== "support" || !lastIncoming || page !== 0 || historySearchOpen) return;
    const mark = () => {
      if (document.hidden || !document.hasFocus() || inboxRead.current === lastIncoming) return;
      const root = scroller.current;
      const node = root?.querySelector('[data-support-message-id="' + lastIncoming + '"]');
      if (!root || !node) return;
      const a = root.getBoundingClientRect(), b = node.getBoundingClientRect();
      if (b.height <= 0 || b.top >= a.bottom || b.bottom <= a.top || b.top >= window.innerHeight || b.bottom <= 0) return;
      inboxRead.current = lastIncoming;
      void supportInboxAction(customerId,"mark_read",lastIncoming).then(result => {
        if (!result) return;
        void queryClient.invalidateQueries({queryKey:["support-inbox",viewerId]});
        void queryClient.invalidateQueries({queryKey:["support-unread",viewerId]});
      }).catch(() => { if (inboxRead.current === lastIncoming) inboxRead.current = null; });
    };
    const root = scroller.current;
    const timer = window.setTimeout(mark,150);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(mark);
    if (root) observer?.observe(root);
    root?.addEventListener("scroll",mark,{passive:true});
    window.addEventListener("focus",mark);
    document.addEventListener("visibilitychange",mark);
    return () => {window.clearTimeout(timer);observer?.disconnect();root?.removeEventListener("scroll",mark);window.removeEventListener("focus",mark);document.removeEventListener("visibilitychange",mark);};
  }, [sender,lastIncoming,page,historySearchOpen,customerId,viewerId,queryClient]);
  const signalUpdate = useRef(signals.update);
  useEffect(() => { signalUpdate.current = signals.update; }, [signals.update]);
  // Mark only visible opposite-party messages in a focused, unfiltered latest page.
  useEffect(() => {
    if (structured || !signals.available || !lastIncoming || page !== 0 || historySearchOpen) return;
    const mark = () => {
      if (document.hidden || !document.hasFocus() || markedRead.current === lastIncoming) return;
      const root = scroller.current;
      const node = root?.querySelector('[data-support-message-id="' + lastIncoming + '"]');
      if (!root || !node) return;
      const a = root.getBoundingClientRect(), b = node.getBoundingClientRect();
      if (b.top < a.top || b.bottom > a.bottom || b.height <= 0 || b.top < 0 || b.bottom > window.innerHeight) return;
      markedRead.current = lastIncoming;
      void signalUpdate.current(lastIncoming, null).then(ok => { if (!ok && markedRead.current === lastIncoming) markedRead.current = null; }, () => { if (markedRead.current === lastIncoming) markedRead.current = null; });
    };
    const root = scroller.current;
    const timer = window.setTimeout(mark, 150);
    root?.addEventListener("scroll", mark, { passive: true });
    window.addEventListener("focus", mark);
    document.addEventListener("visibilitychange", mark);
    return () => { window.clearTimeout(timer); root?.removeEventListener("scroll", mark); window.removeEventListener("focus", mark); document.removeEventListener("visibilitychange", mark); };
  }, [structured, signals.available, lastIncoming, page, historySearchOpen]);
  const typingSentAt = useRef(0);
  const typingTimer = useRef<number | undefined>(undefined);
  function notifyTyping(value: string) {
    if (!signals.available) return;
    window.clearTimeout(typingTimer.current);
    if (value.trim() && Date.now() - typingSentAt.current >= 3000) {
      typingSentAt.current = Date.now();
      void signalUpdate.current(null, true).catch(() => {});
    }
    typingTimer.current = window.setTimeout(() => { typingSentAt.current = 0; void signalUpdate.current(null, false).catch(() => {}); }, value.trim() ? 4000 : 0);
  }
  useEffect(() => () => { window.clearTimeout(typingTimer.current); }, []);
  function wasRead(message: SupportMessage) {
    if (structured) return Boolean(message.read_at);
    if (!signals.readAt || !signals.readId) return false;
    const readAt = Date.parse(signals.readAt), messageAt = Date.parse(message.created_at);
    return messageAt < readAt || (messageAt === readAt && message.id === signals.readId);
  }
  const {data: archiveResults, isFetching: archiveLoading, isError: archiveError} = useQuery<ArchiveResult>({
    queryKey: ["support-archive-search", viewerId, sender, customerId, archiveSearchTerm, archiveStart.offset,archiveStart.cursor],
    enabled: historySearchOpen && archiveSearchTerm.length >= 2 && archiveSearchTerm === historyTerm.trim(),
    gcTime: 0, retry: false,
    queryFn: ({signal}) => searchSupportArchive(customerId, archiveStart, archiveSearchTerm, signal, loadSupportThread),
  });
  const archiveActive = historySearchOpen && archiveSearchTerm.length >= 2 && archiveSearchTerm === historyTerm.trim();
  const visibleMessages = archiveActive && archiveResults ? archiveResults.messages : historySearchOpen && historyTerm.trim()
    ? messages.filter(message => [message.body, message.product_context?.title, message.product_context?.title_ar].join(" ").toLocaleLowerCase().includes(historyTerm.trim().toLocaleLowerCase()))
    : messages;
  const additions=useSupportOrderAdditions(viewerId,customerId);
  const byMessage=useSupportAdditionsForMessages(viewerId,customerId,visibleMessages.map(message=>message.id),signals.connected);
  const pendingAdditions=(additions.data??[]).filter(row=>row.status==="pending");
  const linkedAdditions=new Map<string,SupportOrderAddition>();
  for(const row of [...(additions.data??[]),...(byMessage.data??[])]) if(row.request_message_id) linkedAdditions.set(row.request_message_id,row);
  const linkedDecisions=new Map<string,SupportOrderAddition>();
  for(const row of byMessage.data??[]) if(row.decision_message_id) linkedDecisions.set(row.decision_message_id,row);
  // Only notify for new incoming messages, never initial history or our own sends.
  useEffect(() => {
    if (page !== 0 || isPending || isError) return;
    if (!lastMessage) { latestObserved.current = "empty"; return; }
    const previous = latestObserved.current;
    latestObserved.current = lastMessage;
    if (!previous || previous === lastMessage) return;
    const index = messages.findIndex(message => message.id === previous);
    const incoming = (index >= 0 ? messages.slice(index + 1) : previous === "empty" ? messages : messages.slice(-1)).filter(message => message.sender !== sender);
    if (!incoming.length) return;
    if (!stickToEnd.current || document.hidden) {
      setNewIncoming(count => count + incoming.length);
      setUnreadDivider(current => current ?? incoming[0].id);
    }
    if (notifications && document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") {
      const worker=notificationWorker.current;
      const path=sender==="support"?"/dashboard/messages":"/";
      if(worker?.active) void worker.showNotification("Space Call",{body:ar?"وصلت رسالة جديدة في محادثة الدعم.":"You have a new support message.",tag:"space-call-support",data:{path}}).catch(()=>{});
      else { try { new Notification("Space Call", { body: ar ? "وصلت رسالة جديدة في محادثة الدعم." : "You have a new support message.", tag: "space-call-support" }); } catch { /* The in-app indicator remains available on unsupported platforms. */ } }
    }
  }, [page, isPending, isError, lastMessage, messages, sender, notifications, ar]);
  async function enableNotifications() {
    if (typeof Notification === "undefined") { setNotificationStatus(ar ? "الإشعارات غير مدعومة على هذا الجهاز." : "Notifications are not supported on this device."); return; }
    try {
      const permission = await Notification.requestPermission();
      if(permission==="granted" && "serviceWorker" in navigator) {
        try { notificationWorker.current=await navigator.serviceWorker.register("/support-notifications/sw.js",{scope:"/support-notifications/"}); } catch { /* Retain the foreground notification fallback. */ }
      }
      setNotifications(permission === "granted");
      setNotificationStatus(permission === "granted" ? (ar ? "الإشعارات مفعّلة أثناء فتح المحادثة." : "Notifications enabled while the conversation is open.") : (ar ? "لم يتم منح إذن الإشعارات." : "Notification permission was not granted."));
    } catch { setNotificationStatus(ar ? "تعذر تفعيل الإشعارات." : "Could not enable notifications."); }
  }
  const inquiryProduct = [...messages].reverse().find(m => m.sender === "customer" && m.product_context)?.product_context;
  const { data: related = [], isFetching: relatedLoading, isError: relatedError } = useQuery({
    queryKey: ["support-related-products", viewerId, inquiryProduct?.handle],
    queryFn: () => fetchProductRecommendations(inquiryProduct!.handle, 8),
    enabled: sender === "support" && relatedOpen && Boolean(inquiryProduct?.handle),
    gcTime: 0, retry: false,
  });
  const locale = ar ? (sender === "support" ? "ar-LB-u-nu-latn" : "ar-LB") : "en-GB";
  useEffect(() => {
    if (page === 0 && stickToEnd.current && scroller.current && scroller.current.clientHeight > 0) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [lastMessage, page, toolsOpen, pending?.requestId, byMessage.data]);
  // Keep the latest message anchored when the mobile keyboard resizes the log.
  // When reading older messages, preserve the user's scroll position instead.
  useEffect(() => {
    const log = scroller.current;
    if (page !== 0 || !log || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stickToEnd.current && log.clientHeight > 0) {
        log.scrollTop = log.scrollHeight;
        setNearBottom(true);
      }
    });
    observer.observe(log);
    return () => observer.disconnect();
  }, [sender, page]);
  useEffect(() => {
    const input = composer.current;
    if (!input) return;
    input.style.height = "0px";
    // The staff field's smallest height comes from the dashboard's own sizes (36px, 44px on phones).
    input.style.height = (sender === "support" ? Math.min(input.scrollHeight + input.offsetHeight - input.clientHeight, 104) : Math.max(44, Math.min(input.scrollHeight, 120))) + "px";
  }, [draft, sender]);
  function closeHistorySearch() {
    setHistorySearchOpen(false);
    setHistoryTerm("");
    setArchiveSearchTerm("");
    searchTrigger.current?.focus({ preventScroll: true });
  }

  function latest() {
    setNewIncoming(0);
    setUnreadDivider(null);
    setHistorySearchOpen(false); setHistoryTerm(""); setArchiveSearchTerm("");
    stickToEnd.current = true;
    setNearBottom(true);
    setJumpTarget(null);
    setCursor(null);
    if (page !== 0) setPage(0);
    else if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }
  async function send() {
    if (!thread || !canSend || !draft.trim() || draft.length > messageLimit || lock.current || outbox.full) return;
    if (structured) {
      const item = sender === "customer" ? purchased?.item : undefined;
      if (!outbox.enqueue({
        body: purchasePrefix + orderPrefix + draft, replyId: replyTo?.id ?? null,
        productId: (item ? item.productId : selectedProduct?.product_id) || null,
        variantId: (item ? item.variantId : selectedProduct?.variant_id) || null,
        allowTextFallback: Boolean(item),
      })) {
        setSendError(ar ? "لم تُضف الرسالة إلى قائمة الإرسال. حاول مجدداً." : "Could not queue your message. Try again.");
        return;
      }
      setSendError(""); setDraft(""); setReplyTo(null); notifyTyping(""); clearProduct(); clearOrder(); setToolsOpen(false); latest();
      return;
    }
    lock.current = true;
    setSending(true); setSendError("");
    try {
      if (purchased && sender === "customer") {
        await sendSupportPurchasedInquiry(customerId, purchasePrefix + replyPrefix + draft, purchased.item.productId, purchased.item.variantId);
      } else {
        await sendSupportMessage(customerId, sender, orderPrefix + replyPrefix + draft, selectedProduct);
      }
      setDraft(""); setReplyTo(null); notifyTyping(""); clearProduct(); clearOrder(); setToolsOpen(false); latest();
      await queryClient.invalidateQueries({ queryKey: ["support-chat", viewerId, sender, customerId] });
      if (sender === "support") await queryClient.invalidateQueries({ queryKey: ["support-inbox", viewerId] });
    } catch {
      setSendError(ar ? "تعذّر إرسال الرسالة. تحقق من الاتصال أو حاول بعد دقيقة." : "Message could not be sent. Check your connection or try again in a minute.");
    } finally { lock.current = false; setSending(false); }
  }
  function navigateHistory(direction: "older" | "newer") {
    setJumpTarget(null);
    stickToEnd.current = direction === "newer";
    if (structured) {
      const anchor = direction === "older" ? messages[0] : messages.at(-1);
      if (!anchor) { latest(); return; }
      setCursor({ direction, id: anchor.id });
      setPage(1);
    } else {
      setCursor(null);
      setPage(current => direction === "older" ? current + 1 : Math.max(0, current - 1));
    }
  }
  async function shareOrder() {
    if (!canSend || lock.current || !/^\d{5}-\d{5}$/.test(orderNumber.trim())) return;
    lock.current = true; setSending(true); setSendError("");
    try {
      await sendSupportOrderStatus(customerId, orderNumber, ar);
      setOrderNumber(""); setOrderOpen(false); latest();
      await queryClient.invalidateQueries({ queryKey: ["support-chat", viewerId, sender, customerId] });
      await queryClient.invalidateQueries({ queryKey: ["support-inbox", viewerId] });
    } catch { setSendError(ar ? "تعذر إرسال حالة الطلب. تحقق من الرقم وأن الطلب مرتبط بالزبون." : "Could not send status. Verify the order number and customer account."); }
    finally { lock.current = false; setSending(false); }
  }
  const replies = ar
    ? ["مرحباً بك في Space Call! كيف يمكننا مساعدتك؟", "سأتحقق من توفر المنتج وأعود إليك.", "هل يمكنك إرسال رقم الطلب؟", "شكراً لتواصلك معنا."]
    : ["Welcome to Space Call! How can we help?", "I'll check product availability for you.", "Could you share your order number?", "Thank you for contacting us."];
  const purchasedQuestions = ar ? ["هل الكفالة ما زالت سارية؟", "أحتاج مساعدة في استخدام المنتج", "لدي مشكلة في المنتج", "أريد الاستفسار عن الاستبدال"] : ["Is it still under warranty?", "I need help using this product", "I have a problem with this product", "Can I request a replacement?"];
  const productQuestions = ar ? ["هل المنتج متوفر؟", "ما الألوان المتوفرة؟", "هل يوجد خصم؟", "كم مدة التوصيل؟", "هل يوجد كفالة؟"] : ["Is it available?", "What colors are available?", "Is there a discount?", "How long is delivery?", "Is there a warranty?"];
  const orderQuestions = ar ? ["أين وصل طلبي؟", "أريد تعديل عنوان التوصيل", "أريد إلغاء الطلب", "لدي مشكلة في الطلب"] : ["Where is my order?", "Change the delivery address", "Cancel this order", "There's a problem with my order"];
  const suggestions = ar ? ["أريد الاستفسار عن منتج", "أحتاج مساعدة بطلبي", "استفسار عن التوصيل", "استفسار عن الكفالة"] : ["Product inquiry", "Help with my order", "Delivery inquiry", "Warranty question"];
  const suggestionIcons = [ShoppingBag, Package, Truck, ShieldCheck];
  function insertText(value: string) {
    setDraft(current => (current.trim() ? current + "\n" + value : value).slice(0, messageLimit));
    setQuickRepliesOpen(false);
    composer.current?.focus();
  }
  function prepareAdditionInvitation(message:SupportMessage) {
    if(sender!=="support"||!canSend||sending||outbox.full||!message.product_context?.variant_id)return;
    const prompt=ar?"إذا رغبت بإضافة هذا المنتج، اضغط على «إضافة إلى طلبية» في بطاقة المنتج واختر طلبيتك والكمية. سأراجع طلبك وأوافق عليه.":"To add this product, tap Add item to order on the product card, choose your order and quantity, then submit for my approval.";
    if(draft.trim()||selectedProduct||replyTo) {
      setSendError(ar?"أرسل مسودتك الحالية أو امسحها أولاً قبل تجهيز طلب الإضافة.":"Send or clear your current draft before preparing an addition request.");
      composer.current?.focus();return;
    }
    setPickedProduct(message.product_context);setPurchased(null);setPicker(false);setToolsOpen(false);
    setDraft(prompt);quoteMessage(message);latest();
  }
  function quoteMessage(message: SupportMessage) {
    if (!canSend || sending || outbox.full) return;
    const display = displayMessage(message);
    const productName = structured && message.product_context
      ? (ar && message.product_context.title_ar) || message.product_context.title
      : "";
    const normalized = [productName,display.body].filter(Boolean).join(" · ").replace(/\s+/g, " ").trim();
    const excerpt = normalized.slice(0, 160);
    setReplyTo({ id: message.id, sender: message.sender, excerpt, truncated: normalized.length > 160 });
    setSendError("");
    composer.current?.focus();
  }
  async function copyMessageText(value: string) {
    try {
      const copied = await copyVisibleSupportMessageText(value);
      if (!copied) throw new Error("Clipboard unavailable");
      setCopyMessageStatus(ar ? "تم نسخ نص الرسالة الظاهر." : "Visible message text copied.");
    } catch {
      setCopyMessageStatus(ar ? "تعذر نسخ الرسالة من هذا المتصفح." : "This browser could not copy the message.");
    }
  }
  function replyAuthor(value: SupportMessage["sender"]) {
    if (value === sender) return ar ? "أنت" : "You";
    return value === "customer" ? customerName || (ar ? "الزبون" : "Customer") : (ar ? "دعم Space Call" : "Space Call Support");
  }
  function jumpToMessage(id: string) {
    stickToEnd.current = false;
    setJumpTarget(id);
    if (Array.from(scroller.current?.querySelectorAll<HTMLElement>("[data-support-message-id]") ?? []).some(node => node.dataset.supportMessageId === id)) return;
    setHistorySearchOpen(false); setHistoryTerm(""); setArchiveSearchTerm("");
    setCursor({ direction: "around", id });
    setPage(1);
  }
  useEffect(() => {
    if (!jumpTarget) return;
    const target = Array.from(scroller.current?.querySelectorAll<HTMLElement>("[data-support-message-id]") ?? [])
      .find(node => node.dataset.supportMessageId === jumpTarget);
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      target.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
      target.focus({ preventScroll: true });
      setHighlighted(jumpTarget);
      setJumpTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [jumpTarget, visibleMessages]);
  useEffect(() => {
    if (!highlighted) return;
    const timer = window.setTimeout(() => setHighlighted(null), 2000);
    return () => window.clearTimeout(timer);
  }, [highlighted]);
  const offline = fetchStatus === "paused" || !outbox.online;
  const status = offline ? (ar ? "غير متصل" : "Offline") : isError ? (ar ? "إعادة الاتصال…" : "Reconnecting…") : isPending ? (ar ? "جارٍ الاتصال…" : "Connecting…") : page === 0 ? (signals.connected ? (ar ? "مباشر" : "Live") : (ar ? "متزامن" : "Synced")) : (ar ? "الأرشيف" : "History");
  // The first load already shows its own spinner, so only offline and failures interrupt the customer.
  const healthy = !(isError || offline);
  const syncState = offline ? "offline" : isError ? "error" : isPending ? "connecting" : signals.connected ? "live" : "synced";
  const threadActions = <>
      {pendingAdditions.length > 0 && <button type="button" data-testid="support-additions-toggle" aria-expanded={additionDrawerOpen} title={ar ? "طلبات الإضافة المعلقة" : "Pending additions"} aria-label={ar ? "طلبات الإضافة المعلقة" : "Pending additions"} onClick={() => setAdditionDrawerOpen(value => !value)} className="support-thread-action relative focus-visible:ring-2 focus-visible:ring-ring">
        <ShoppingBag className="size-4" aria-hidden="true"/>
        <span className="absolute end-0 top-0 grid min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] tabular-nums text-primary-foreground">{pendingAdditions.length}</span>
      </button>}
      <button ref={searchTrigger} type="button" aria-expanded={historySearchOpen} aria-label={ar ? "البحث في الرسائل" : "Search messages"} onClick={() => { setHistorySearchOpen(value => !value); setHistoryTerm(""); setArchiveSearchTerm(""); stickToEnd.current = false; }} className="support-thread-action focus-visible:ring-2 focus-visible:ring-ring"><Search className="size-4" aria-hidden="true"/></button>
      <ThreadMenu.Root dir={ar ? "rtl" : "ltr"} modal={false}>
        <ThreadMenu.Trigger data-testid="support-conversation-options" className="support-thread-action focus-visible:ring-2 focus-visible:ring-ring" aria-label={ar ? "خيارات المحادثة" : "Conversation options"}>
          <MoreHorizontal className="size-5" aria-hidden="true"/>
        </ThreadMenu.Trigger>
        <ThreadMenu.Content align="end" sideOffset={5} collisionPadding={8} className="z-50 min-w-48 rounded-xl border border-border bg-popover p-1 text-sm text-popover-foreground shadow-md">
          <ThreadMenu.CheckboxItem checked={notifications} aria-label={ar ? "إشعارات المحادثة" : "Conversation notifications"} onCheckedChange={() => { if (notifications) { setNotifications(false); setNotificationStatus(ar ? "الإشعارات متوقفة." : "Notifications off."); } else void enableNotifications(); }} className="flex min-h-11 items-center gap-2 rounded-lg px-3 outline-none data-[highlighted]:bg-muted">
            <Bell className="size-4" aria-hidden="true"/><span className="flex-1">{ar ? "الإشعارات" : "Notifications"}</span><ThreadMenu.ItemIndicator><Check className="size-4 text-primary" aria-hidden="true"/></ThreadMenu.ItemIndicator>
          </ThreadMenu.CheckboxItem>
          {lifecycle && !lifecycleFailed && !closed && !blocked && hasCustomerMessage && <ThreadMenu.Item data-testid="support-end-chat" disabled={sending || lifecycleBusy} onSelect={() => setConfirmAction("close")} className="flex min-h-11 items-center gap-2 rounded-lg px-3 outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted"><LogOut className="size-4" aria-hidden="true"/>{ar ? "إنهاء المحادثة" : "End conversation"}</ThreadMenu.Item>}
        </ThreadMenu.Content>
      </ThreadMenu.Root>
  </>;
  const menuItem = "sc-more-item outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted";
  const toggleSearch = () => { setHistorySearchOpen(value => !value); setHistoryTerm(""); setArchiveSearchTerm(""); stickToEnd.current = false; };
  const canEnd = Boolean(lifecycle && !lifecycleFailed && !closed && !blocked && hasCustomerMessage);
  // Staff: one state dot, what waits for them, the end of the conversation, and a menu for the rest.
  const staffToolbar = <>
      <span data-testid="support-thread-sync" data-state={syncState} role="status" title={status} className="support-sync-pill">
        <span aria-hidden="true" className="support-sync-dot" /><span>{status}</span>
      </span>
      {isError && <button type="button" onClick={() => void refetch()} className="sc-link">{ar ? "إعادة المحاولة" : "Retry"}</button>}
      {(pendingAdditions.length > 0 || additionDrawerOpen) && <button type="button" data-testid="support-additions-toggle" aria-expanded={additionDrawerOpen} title={ar ? "طلبات الإضافة المعلقة" : "Pending additions"} aria-label={ar ? "طلبات الإضافة المعلقة" : "Pending additions"} onClick={() => setAdditionDrawerOpen(value => !value)} className="sc-btn is-icon support-additions-btn">
        <ShoppingBag aria-hidden="true"/>
        {pendingAdditions.length > 0 && <span className="sc-count">{pendingAdditions.length}</span>}
      </button>}
      {canEnd && <button type="button" data-testid="support-end-chat" disabled={sending || lifecycleBusy} onClick={() => setConfirmAction("close")} className="sc-btn support-end-btn"><Check className="support-end-icon" aria-hidden="true"/><span>{ar ? "علّم كمحلول" : "Mark as solved"}</span></button>}
      <ThreadMenu.Root dir={ar ? "rtl" : "ltr"} modal={false}>
        <ThreadMenu.Trigger ref={searchTrigger} data-testid="support-conversation-options" className="sc-btn is-icon" aria-label={ar ? "خيارات المحادثة" : "Conversation options"}>
          <MoreHorizontal aria-hidden="true"/>
        </ThreadMenu.Trigger>
        <ThreadMenu.Content align="end" sideOffset={5} collisionPadding={8} className="support-staff-menu" onCloseAutoFocus={event => { if (keepMenuFocus.current) { event.preventDefault(); keepMenuFocus.current = false; } }}>
          <ThreadMenu.Item data-testid="support-search-messages" onSelect={() => { keepMenuFocus.current = !historySearchOpen; toggleSearch(); }} className={menuItem}><Search aria-hidden="true"/>{ar ? "البحث في الرسائل" : "Search messages"}</ThreadMenu.Item>
          {pendingAdditions.length === 0 && !additionDrawerOpen && <ThreadMenu.Item data-testid="support-additions-toggle" onSelect={() => setAdditionDrawerOpen(true)} className={menuItem}><ShoppingBag aria-hidden="true"/>{ar ? "طلبات الإضافة المعلقة" : "Pending additions"}</ThreadMenu.Item>}
          <ThreadMenu.CheckboxItem checked={notifications} aria-label={ar ? "إشعارات المحادثة" : "Conversation notifications"} onCheckedChange={() => { if (notifications) { setNotifications(false); setNotificationStatus(ar ? "الإشعارات متوقفة." : "Notifications off."); } else void enableNotifications(); }} className={menuItem}>
            <Bell aria-hidden="true"/><span className="flex-1">{ar ? "الإشعارات" : "Notifications"}</span><ThreadMenu.ItemIndicator><Check aria-hidden="true"/></ThreadMenu.ItemIndicator>
          </ThreadMenu.CheckboxItem>
          {extraOptions}
          {canEnd && <ThreadMenu.Separator className="support-menu-line"/>}
          {sender === "support" && lifecycle && !lifecycleFailed && (blocked || hasCustomerMessage) && <ThreadMenu.Item data-testid="support-block-toggle" disabled={sending || lifecycleBusy} onSelect={() => setConfirmAction(blocked ? "unblock" : "block")} className={menuItem + (blocked ? "" : " is-danger")}><Ban aria-hidden="true"/>{blocked ? (ar ? "إلغاء حظر الدردشة" : "Unblock chat") : (ar ? "حظر بدون مسح المحادثة" : "Block, keep chat")}</ThreadMenu.Item>}
          {sender === "support" && canDelete && lifecycle && !lifecycleFailed && hasCustomerMessage && <ThreadMenu.Item data-testid="support-block-delete" disabled={sending || lifecycleBusy} onSelect={() => setConfirmAction("block_delete")} className={menuItem + " is-danger"}><Trash2 aria-hidden="true"/>{blocked ? (ar ? "مسح المحادثة نهائياً" : "Delete chat permanently") : (ar ? "حظر مع مسح المحادثة" : "Block and delete chat")}</ThreadMenu.Item>}
          <ThreadMenu.Label className="support-menu-note"><LockKeyhole aria-hidden="true"/>{ar ? "تشفير عند التخزين" : "Encrypted at rest"}</ThreadMenu.Label>
        </ThreadMenu.Content>
      </ThreadMenu.Root>
  </>;
  if (sender === "customer" && blocked) return <div data-testid="support-blocked-page" dir={ar ? "rtl" : "ltr"} className="grid min-h-0 flex-1 place-content-center justify-items-center gap-3 bg-card p-6 text-center">
    <Ban className="size-8 text-muted-foreground" aria-hidden="true"/>
    <p role="status" className="text-base font-semibold">{ar ? "تم حظرك من محادثة الدعم" : "You have been blocked from support chat"}</p>
  </div>;
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background" dir={ar ? "rtl" : "ltr"} data-support-staff-thread={sender === "support" ? "true" : undefined}>
    {sender === "customer" && headerActionsHost ? <>
      {createPortal(<div className="support-header-actions flex shrink-0 items-center">{threadActions}</div>, headerActionsHost)}
      {/* Customers only hear about the connection when something is wrong; staff keep the full status. */}
      <span data-testid="support-thread-sync" data-state={syncState} role="status" className={healthy ? "sr-only" : "support-connection-banner flex shrink-0 items-center justify-center gap-1.5 border-b border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-200"}>
        {!healthy && <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />}{status}
        {isError && <button type="button" onClick={() => void refetch()} className="min-h-8 px-1 underline">{ar ? "إعادة المحاولة" : "Retry"}</button>}
      </span>
    </> : sender === "support" && headerActionsHost ? createPortal(staffToolbar, headerActionsHost) : <div className="support-thread-toolbar text-xs">{sender === "support" ? staffToolbar : threadActions}</div>}
    {additionDrawerOpen && <section aria-label={ar?"طلبات الإضافة المعلقة":"Pending additions"} className="max-h-[35%] shrink-0 overflow-y-auto border-b border-border bg-card p-2">{additions.isError ? <button type="button" onClick={()=>void additions.refetch()} className="min-h-10 text-xs text-destructive underline">{ar?"تعذر التحميل. إعادة المحاولة":"Could not load. Retry"}</button> : additions.isPending ? <p role="status" className="text-xs">{ar?"جارٍ التحميل…":"Loading…"}</p> : !pendingAdditions.length ? <p className="text-xs">{ar?"لا توجد طلبات إضافة معلقة. يجب أن يختار الزبون إضافة إلى طلبية في بطاقة المنتج ويؤكد الطلب، ثم تظهر الموافقة هنا.":"No pending requests. The customer must choose Add item to order on a product card and submit a request before approval is available."}</p> : <SupportOrderAdditionCards customerId={customerId} viewerId={viewerId} staff={sender==="support"} ar={ar} canSend={canSend} rows={pendingAdditions}/>}</section>}
    {confirmAction && <div role="group" aria-label={ar ? "تأكيد الإجراء" : "Confirm action"} className="shrink-0 space-y-2 border-b border-border bg-card p-3 text-xs"><p>{confirmAction === "close" ? (ar ? "إنهاء المحادثة الحالية؟ يمكنك فتحها مجدداً لاحقاً." : "End this conversation? You can reopen it later.") : confirmAction === "block" ? (ar ? "حظر الزبون مع الاحتفاظ بالمحادثة؟ لن يرى المحادثة ولن يستطيع المراسلة، وتبقى الرسائل عندك. حسابه وطلباته لا تتأثر." : "Block this customer and keep the chat? They can no longer see it or write, and you keep the messages. Their account and orders are not affected.") : confirmAction === "block_delete" ? (ar ? "حظر الزبون وحذف المحادثة نهائياً؟ ستُحذف كل الرسائل والمرفقات من عندك ومن عند الزبون، ولا يمكن استرجاعها. حسابه وطلباته لا تتأثر." : "Block this customer and permanently delete the chat? All messages and attachments are deleted for you and for the customer, and cannot be recovered. Their account and orders are not affected.") : (chatDeleted ? (ar ? "السماح بالمراسلة مجدداً؟ الرسائل المحذوفة لن تعود." : "Allow support messaging again? Deleted messages will not come back.") : (ar ? "السماح بالمراسلة مجدداً؟ سيرى الزبون المحادثة من جديد." : "Allow support messaging again? The customer will see the chat again."))}</p><div className="flex gap-2"><button type="button" data-testid="support-confirm-action" onClick={() => void changeLifecycle(confirmAction)} className={"min-h-9 rounded-lg px-3 " + (confirmAction === "block" || confirmAction === "block_delete" ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground")}>{confirmAction === "block_delete" ? (ar ? "حظر وحذف نهائي" : "Block and delete") : confirmAction === "block" ? (ar ? "حظر" : "Block") : (ar ? "تأكيد" : "Confirm")}</button><button type="button" onClick={() => setConfirmAction(null)} className="min-h-9 rounded-lg border border-border px-3">{ar ? "إلغاء" : "Cancel"}</button></div></div>}
    {lifecycleError && <p role="alert" className="shrink-0 px-3 py-1 text-xs text-destructive">{lifecycleError}</p>}
    {notificationStatus && <p role="status" className="bg-muted/40 px-3 py-1 text-xs text-muted-foreground">{notificationStatus}</p>}
    {historySearchOpen && <div className="shrink-0 space-y-1 border-b border-border bg-card p-2"><div className="flex gap-2"><input autoFocus value={historyTerm} onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeHistorySearch(); } }} onChange={event => { setHistoryTerm(event.target.value); setArchiveSearchTerm(""); }} maxLength={100} placeholder={ar ? "ابحث في هذه الصفحة…" : "Search this page…"} aria-label={ar ? "البحث في صفحة الرسائل" : "Search this message page"} className="min-h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm"/><button type="button" aria-label={ar ? "إغلاق البحث" : "Close search"} onClick={closeHistorySearch} className="grid size-10 place-items-center rounded-lg hover:bg-muted"><X className="size-4"/></button></div><button type="button" disabled={historyTerm.trim().length < 2 || archiveLoading} onClick={() => {setArchiveStarts([firstArchiveStart]);setArchiveSearchTerm(historyTerm.trim());}} className="min-h-10 rounded-lg border border-border px-3 text-xs font-medium text-primary disabled:opacity-50">{ar ? "ابحث في آخر 500 رسالة" : "Search last 500 messages"}</button>{archiveLoading && <p role="status" className="text-xs text-muted-foreground">{ar ? "جارٍ البحث في السجل…" : "Searching history…"}</p>}{archiveError && archiveActive && <p role="alert" className="text-xs text-destructive">{ar ? "تعذر البحث في السجل." : "History search failed."}</p>}<p role="status" className="text-xs text-muted-foreground">{archiveActive && archiveResults ? (ar ? "نتائج البحث في السجل:" : "History matches:") : (ar ? "النتائج في الصفحة الحالية:" : "Results on this page:")} {visibleMessages.length} · {ar ? "الدفعة" : "Batch"} {archiveActive?archiveStarts.length:1}</p>{archiveActive && <div className="flex items-center gap-2">{archiveStarts.length>1 && <button type="button" disabled={archiveLoading} onClick={()=>setArchiveStarts(starts=>starts.slice(0,-1))} className="min-h-9 text-xs text-primary underline">{ar?"نتائج أحدث":"Newer results"}</button>}{archiveResults?.next && <button type="button" disabled={archiveLoading} onClick={()=>{const next=archiveResults.next;if(next)setArchiveStarts(starts=>[...starts,next]);}} className="min-h-9 text-xs text-primary underline">{ar?"البحث في 500 رسالة أقدم":"Search 500 older messages"}</button>}</div>}</div>}
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} role="log" data-compact-history={page === 0 && !historySearchOpen && messages.length > 0 ? "true" : undefined} aria-label={ar ? "المحادثة" : "Conversation"} onScroll={event => {
        const node = event.currentTarget;
        if (node.clientHeight === 0) return;
        const bottom = node.scrollHeight - node.scrollTop - node.clientHeight < 64;
        stickToEnd.current = bottom;
        setNearBottom(bottom);
      }} className="support-transcript min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-2.5 py-3 sm:px-5">
        {(thread?.has_older || thread?.has_newer) && <div className="flex justify-center gap-2">
          {thread.has_older && <button type="button" disabled={isPending} onClick={() => navigateHistory("older")} className="flex min-h-9 items-center gap-1 rounded-full border border-border bg-card px-3 text-xs text-muted-foreground"><ChevronUp className="size-3.5"/>{ar ? "رسائل أقدم" : "Older messages"}</button>}
          {thread.has_newer && <button type="button" onClick={() => navigateHistory("newer")} className="min-h-9 rounded-full border border-border bg-card px-3 text-xs">{ar ? "رسائل أحدث" : "Newer messages"}</button>}
        </div>}
        {isPending && <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true"/>{ar ? "جارٍ التحميل…" : "Loading…"}</p>}
        {isError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">{ar ? "تعذّر تحميل الرسائل. سنعيد المحاولة تلقائياً." : "Could not load messages. Retrying automatically."}</p>}
        {lifecycle && !blocked && !isPending && !isError && !messages.length && !pending && page === 0 && <div data-testid="support-welcome" className="support-welcome mx-auto w-full max-w-sm space-y-4 rounded-2xl border border-border bg-card p-4 text-center">
          <span className="support-welcome-mark mx-auto grid size-12 place-items-center rounded-2xl text-primary"><Headphones className="size-6" aria-hidden="true"/></span>
          <div className="space-y-1"><p className="text-sm font-semibold">{ar ? "مرحباً! كيف يمكننا مساعدتك؟" : "Hello! How can we help you?"}</p>{sender === "customer" ? <p className="text-xs text-muted-foreground">{selectedOrder ? (ar ? "اكتب سؤالك عن الطلب أدناه، أو اختر سؤالاً جاهزاً." : "Type your question about the order below, or pick a ready one.") : (ar ? "اختر موضوعاً للبدء أو اكتب رسالتك مباشرة." : "Pick a topic to start, or type your message below.")}</p> : <p className="text-xs text-muted-foreground">{ar ? "لا توجد رسائل في هذه المحادثة بعد." : "No messages in this conversation yet."}</p>}</div>
          {sender === "customer" && !selectedOrder && orderChooserOpen && !toolsOpen && <SupportOrderChooser viewerId={viewerId} ar={ar} disabled={sending} onSelect={chooseOrder} onCancel={() => setOrderChooserOpen(false)}/>}
          {sender === "customer" && !selectedOrder && !orderChooserOpen && suggestedOrder && <button type="button" data-testid="support-welcome-order" disabled={sending} onClick={() => chooseOrder(suggestedOrder)} className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-primary/25 bg-primary/[0.04] px-3 py-2 text-start hover:bg-primary/[0.08] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><Package className="size-5 shrink-0 text-primary" aria-hidden="true"/><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{ar ? "اسأل عن طلبك" : "Ask about your order"} <bdi className="tabular-nums">#{suggestedOrder.number}</bdi></span><span className="block text-xs text-muted-foreground">{customerStatusLabel(suggestedOrder.status, ar)}</span></span><ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:rotate-180" aria-hidden="true"/></button>}
          {sender === "customer" && !selectedOrder && !orderChooserOpen && <div className="grid grid-cols-2 gap-2 text-start">{suggestions.map((value, index) => { const Icon = suggestionIcons[index] ?? MessageSquareText; return <button key={value} type="button" data-testid="support-topic" disabled={sending} onClick={() => index === 1 ? setOrderChooserOpen(true) : insertText(value)} className="support-topic flex min-h-14 items-center gap-2 rounded-xl border border-border px-2.5 py-2 text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><span className="support-topic-icon grid size-8 shrink-0 place-items-center rounded-lg text-primary"><Icon className="size-4" aria-hidden="true"/></span><span className="min-w-0 break-words">{value}</span></button>; })}</div>}
        </div>}
        {page === 0 && !historySearchOpen && messages.length > 0 && !thread?.has_older && intro}
        {historySearchOpen && historyTerm.trim() && !visibleMessages.length && !isPending && !isError && <p className="p-3 text-center text-sm text-muted-foreground">{ar ? "لا توجد نتائج في هذه الصفحة." : "No matches on this page."}</p>}
        {visibleMessages.map((message, index) => {
          const linkedAddition = linkedAdditions.get(message.id);
          const linkedDecision = linkedDecisions.get(message.id);
          const mine = message.sender === sender;
          const display = displayMessage(message);
          const previous = visibleMessages[index - 1];
          const newDay = !previous || dayKey(previous.created_at) !== dayKey(message.created_at);
          const grouped = previous?.sender === message.sender && !newDay;
          const quote = message.reply_to_message_id ? null : /^(?:In reply to: |رداً على: )([^\n]+)\n\n([\s\S]+)$/.exec(display.body);
          const matchingQuotes = quote ? visibleMessages.slice(0, index).filter(candidate => {
            const normalized = displayMessage(candidate).body.replace(/\s+/g, " ").trim();
            return normalized.slice(0, 160) + (normalized.length > 160 ? "…" : "") === quote[1];
          }) : [];
          const original = matchingQuotes.length === 1 ? matchingQuotes[0] : undefined;
          const preview = message.reply_preview;
          const quoteTarget = message.reply_to_message_id ?? original?.id;
          const quoteSender = preview?.sender ?? original?.sender;
          const excerpt = preview ? [
            (ar && preview.product_title_ar) || preview.product_title,
            preview.body.length > 160 ? preview.body.slice(0, 160) + "…" : preview.body,
          ].filter(Boolean).join(" · ") : quote?.[1];
          const read = wasRead(message);
          const delivered = Boolean(message.delivered_at);
          const receipt = read ? (ar ? "تمت القراءة" : "Read") : delivered ? (ar ? "تم التسليم" : "Delivered") : (ar ? "حُفظت الرسالة" : "Sent");
          const copyText = linkedDecision && ar ? (linkedDecision.status==="approved" ? "تمت إضافة المنتج إلى الطلبية #" + linkedDecision.public_order_number + " · الحساب الجديد: " + linkedDecision.currency + " " + linkedDecision.new_total : "تم رفض طلب إضافة المنتج: " + linkedDecision.title) : quote?.[2] ?? display.body;
          const messageTools = <>
            {!linkedAddition && <ThreadMenu.Root dir={ar ? "rtl" : "ltr"} modal={false} open={contextMenuMessageId === message.id} onOpenChange={open => setContextMenuMessageId(open ? message.id : null)}>
              <ThreadMenu.Trigger asChild>
                <button type="button" data-testid="support-message-actions" aria-label={ar ? "إجراءات الرسالة" : "Message actions"} onClick={event => { infoTriggerRef.current = event.currentTarget; }} className="support-message-tool grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary">
                  <MoreHorizontal className="size-3.5" aria-hidden="true"/>
                </button>
              </ThreadMenu.Trigger>
              <ThreadMenu.Portal>
                <ThreadMenu.Content align="end" sideOffset={4} collisionPadding={8} className="z-50 min-w-44 rounded-xl border border-border bg-popover p-1 text-sm text-popover-foreground shadow-md">
                  <ThreadMenu.Item data-testid="support-message-menu-info" onSelect={() => setInfoMessageId(current => current === message.id ? null : message.id)} className="flex min-h-10 items-center gap-2 rounded-lg px-3 outline-none data-[highlighted]:bg-muted">
                    <Info className="size-4" aria-hidden="true"/>{ar ? "معلومات الرسالة" : "Message info"}
                  </ThreadMenu.Item>
                  <ThreadMenu.Item data-testid="support-message-menu-reply" disabled={!canSend || sending || outbox.full} onSelect={() => quoteMessage(message)} className="flex min-h-10 items-center gap-2 rounded-lg px-3 outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted">
                    <Reply className="size-4" aria-hidden="true"/>{ar ? "الرد على الرسالة" : "Reply to message"}
                  </ThreadMenu.Item>
                  {copyText.trim() && <ThreadMenu.Item data-testid="support-message-menu-copy" onSelect={() => void copyMessageText(copyText)} className="flex min-h-10 items-center gap-2 rounded-lg px-3 outline-none data-[highlighted]:bg-muted">
                    <Copy className="size-4" aria-hidden="true"/>{ar ? "نسخ نص الرسالة" : "Copy message text"}
                  </ThreadMenu.Item>}
                </ThreadMenu.Content>
              </ThreadMenu.Portal>
            </ThreadMenu.Root>}
            {!linkedAddition && copyText.trim() && <button type="button" data-testid="support-copy-message" aria-label={ar ? "نسخ نص الرسالة" : "Copy message text"} title={ar ? "نسخ نص الرسالة" : "Copy message text"} onClick={() => void copyMessageText(copyText)} className="support-message-tool grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"><Copy className="size-3.5" aria-hidden="true"/></button>}
          </>;
          const replyButton = <button type="button" disabled={sending || outbox.full || !canSend} data-testid="support-reply-quote" aria-label={ar ? "اقتباس الرسالة والرد عليها" : "Quote and reply to message"} onClick={() => quoteMessage(message)} className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground/70 hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 [@media(hover:hover)_and_(pointer:fine)]:opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"><Reply className="size-3.5" aria-hidden="true"/></button>;
          // Staff get the tools beside the bubble, so a short message is not stretched by an empty row.
          const besideBubble = sender === "support" ? <div className="support-message-tools">{replyButton}{messageTools}</div> : replyButton;
          return <div key={message.id} data-support-message-id={message.id} data-support-highlight={highlighted === message.id ? "true" : undefined} tabIndex={-1} className={grouped ? "space-y-0.5 rounded-lg" : "space-y-1 rounded-lg pt-2"}>
            {newDay && <div data-testid="support-date-divider" className={sender === "support" && !previous && !thread?.has_older && dayKey(message.created_at) === dayKey(new Date().toISOString()) ? "sr-only" : "flex justify-center py-2"}><span className="rounded-full border border-border/50 bg-card/90 px-3 py-1 text-[11px] font-medium text-muted-foreground">{dayLabel(message.created_at, ar)}</span></div>}
            {unreadDivider === message.id && <div className="py-1 text-center text-xs font-medium text-primary">{ar ? "رسائل جديدة" : "New messages"}</div>}
            <div className={"group flex min-w-0 touch-pan-y items-center gap-1 motion-safe:translate-x-[var(--support-swipe-x,0px)] motion-safe:transition-transform " + (mine ? "justify-end" : "justify-start")}
              onContextMenu={event => {
                const target = event.target;
                if (target instanceof Element && target.closest("button, a, input, textarea, summary, video, audio, [role=button]")) return;
                event.preventDefault();
                setContextMenuMessageId(message.id);
              }}
              onTouchStart={event => {
                const target = event.target;
                if (!canSend || outbox.full || event.touches.length !== 1 || (target instanceof Element && target.closest("button, a, input, textarea, summary, video, audio"))) { replyGesture.current = null; return; }
                const touch = event.touches[0];
                replyGesture.current = { id: message.id, x: touch.clientX, y: touch.clientY, active: false };
              }}
              onTouchMove={event => {
                const start = replyGesture.current;
                if (!start || start.id !== message.id) return;
                const touch = event.touches[0];
                if (!touch || event.touches.length !== 1) return;
                const delta = touch.clientX - start.x;
                const dx = delta * (ar ? -1 : 1);
                const dy = Math.abs(touch.clientY - start.y);
                if (!start.active && dy > 15 && dx < dy * 2) { replyGesture.current = null; return; }
                if (dx <= 12 || dx <= dy * 2) return;
                start.active = true;
                event.currentTarget.style.setProperty("--support-swipe-x", String(Math.min(dx * 0.72, 52) * (ar ? -1 : 1)) + "px");
              }}
              onTouchCancel={event => { replyGesture.current = null; event.currentTarget.style.removeProperty("--support-swipe-x"); }}
              onTouchEnd={event => {
                const start = replyGesture.current; replyGesture.current = null;
                event.currentTarget.style.removeProperty("--support-swipe-x");
                const touch = event.changedTouches[0];
                if (!start || start.id !== message.id || !touch) return;
                const dx = (touch.clientX - start.x) * (ar ? -1 : 1);
                const dy = Math.abs(touch.clientY - start.y);
                if (dx > 52 && dy < 30 && dx > dy * 2) quoteMessage(message);
              }}>
              {mine && besideBubble}
              {!mine && sender === "customer" && <span aria-hidden="true" className={"grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary " + (grouped ? "invisible" : "")}>{sender === "customer" ? <Headphones className="size-3.5"/> : <MessageSquareText className="size-3.5"/>}</span>}
              <div data-side={mine ? "outgoing" : "incoming"} data-grouped={grouped ? "true" : undefined} className={"support-message-bubble text-sm" + (highlighted === message.id ? " ring-2 ring-primary" : "")}>
                {message.product_context && <div className="mb-1.5 space-y-1"><SupportProductCard product={message.product_context} ar={ar} onNavigate={onNavigate}/>
                  {!linkedAddition && !linkedDecision && message.product_context.variant_id && (sender==="customer" ?
                    <><button type="button" data-testid="support-message-add-item" aria-expanded={additionMessageId===message.id} disabled={!canSend||sending} onClick={()=>{stickToEnd.current=false;setAdditionMessageId(current=>current===message.id?null:message.id);}} className="flex min-h-10 w-full items-center justify-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2 text-xs font-semibold text-primary disabled:opacity-50"><Plus className="size-4" aria-hidden="true"/>{ar?"إضافة إلى طلبية":"Add item to order"}</button>
                    {additionMessageId===message.id && <SupportMessageAddition key={message.id} product={message.product_context} viewerId={viewerId} ar={ar} disabled={!canSend||sending} onDone={()=>{setAdditionMessageId(null);latest();}}/>}</> :
                    message.sender==="customer" && <button type="button" data-testid="support-invite-add-item" disabled={!canSend||sending||outbox.full} onClick={()=>prepareAdditionInvitation(message)} className="flex min-h-10 w-full items-center justify-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2 text-xs font-semibold text-primary disabled:opacity-50"><ShoppingBag className="size-4" aria-hidden="true"/>{ar?"طلب تأكيد الإضافة من الزبون":"Request addition confirmation"}</button>)}
                </div>}
                {(message.reply_to_message_id || quote) && <div data-testid="support-reply-message" className="mb-1.5 min-w-0 rounded-md border-s-[3px] border-primary bg-background/60 text-xs text-muted-foreground">
                  {quoteTarget && quoteSender ? <button type="button" onClick={() => jumpToMessage(quoteTarget)} className="block min-h-9 w-full min-w-0 px-2 py-1.5 text-start focus-visible:outline-2 focus-visible:outline-primary"><span className="block font-semibold text-primary">{replyAuthor(quoteSender)}</span><span dir="auto" className="line-clamp-2 break-words [overflow-wrap:anywhere]">{excerpt}</span></button> : <div className="px-2 py-1.5"><span className="block font-semibold text-primary">{ar ? "رد على رسالة" : "Reply to message"}</span><span dir="auto" className="line-clamp-2 break-words [overflow-wrap:anywhere]">{excerpt || (ar ? "الرسالة غير متاحة" : "Message unavailable")}</span></div>}
                </div>}
                {linkedAddition ? <SupportOrderAdditionCards key={linkedAddition.id} customerId={customerId} viewerId={viewerId} staff={sender==="support"} ar={ar} canSend={canSend} rows={[linkedAddition]} inline/> : <p dir="auto" className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{linkedDecision && ar ? (linkedDecision.status==="approved" ? "تمت إضافة المنتج إلى الطلبية #" + linkedDecision.public_order_number + " · الحساب الجديد: " + linkedDecision.currency + " " + linkedDecision.new_total : "تم رفض طلب إضافة المنتج: " + linkedDecision.title) : message.unavailable ? <span data-testid="support-message-unavailable" className="text-muted-foreground">{ar ? "🔒 تعذر فتح الرسالة حالياً، عم نحاول من جديد…" : "🔒 This message can't be opened right now. Trying again…"}</span> : quote?.[2] ?? display.body}</p>}
                {display.folded && <details className="mt-1 text-[11px] opacity-90" onToggle={event => { const open = event.currentTarget.open; setExpandedMessages(current => { if (current.has(message.id) === open) return current; const next = new Set(current); if (open) next.add(message.id); else next.delete(message.id); return next; }); }}><summary className="cursor-pointer">{ar ? "النص الكامل" : "Full message"}</summary>{expandedMessages.has(message.id) && <p dir="auto" className="mt-1 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{message.body}</p>}</details>}
                {mediaMetadata.filter(meta=>meta.message_id===message.id).map(meta=><SupportMediaMessage key={meta.message_id} meta={meta} customerId={customerId} sender={sender} ar={ar}/>)}
                <div className="support-message-meta mt-0.5 flex items-center justify-end gap-1 text-[10px] leading-tight tabular-nums text-muted-foreground">
                  {sender === "customer" && messageTools}
                  <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}</time>
                  {mine && <span title={receipt} className={"flex items-center gap-0.5 " + (read ? "text-primary" : "")}>{delivered || read ? <CheckCheck className="size-3.5" aria-hidden="true"/> : <Check className="size-3.5" aria-hidden="true"/>}<span className={read ? "" : "sr-only"}>{receipt}</span></span>}
                </div>
                {infoMessageId === message.id && <div data-testid="support-message-info" role="region" aria-label={ar ? "معلومات الرسالة" : "Message info"} className="mt-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
                    <dt className="text-muted-foreground">{ar ? "المرسل" : "Sender"}</dt><dd>{mine ? (ar ? "أنت" : "You") : message.sender === "customer" ? (ar ? "الزبون" : "Customer") : (ar ? "الدعم" : "Support")}</dd>
                    <dt className="text-muted-foreground">{ar ? "وقت الإرسال" : "Sent"}</dt><dd><time dateTime={message.created_at}>{new Date(message.created_at).toLocaleString(locale)}</time></dd>
                    {mine && <><dt className="text-muted-foreground">{ar ? "التسليم" : "Delivered"}</dt><dd>{message.delivered_at ? <time dateTime={message.delivered_at}>{new Date(message.delivered_at).toLocaleString(locale)}</time> : (ar ? "لم يُؤكد بعد" : "Not confirmed yet")}</dd><dt className="text-muted-foreground">{ar ? "القراءة" : "Read"}</dt><dd>{message.read_at ? <time dateTime={message.read_at}>{new Date(message.read_at).toLocaleString(locale)}</time> : (ar ? "لم تُقرأ بعد" : "Not read yet")}</dd></>}
                  </dl>
                  <button type="button" data-testid="support-message-info-close" aria-label={ar ? "إغلاق معلومات الرسالة" : "Close message info"} onClick={closeMessageInfo} className="mt-2 min-h-9 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">{ar ? "إغلاق" : "Close"}</button>
                </div>}
              </div>
              {!mine && besideBubble}
            </div>
          </div>;
        })}
        {page === 0 && !historySearchOpen && <SupportOutboxMessages entries={outbox.entries} ar={ar} offline={offline} canSend={canSend} onRetry={outbox.retry} onDiscard={outbox.discard}/>}
        {page === 0 && !historySearchOpen && canSend && !!suggestedReplies?.length && messages[messages.length - 1]?.sender === "customer" && !outbox.entries.length && <div role="group" data-testid="support-suggested-replies" aria-label={ar ? "ردود مقترحة" : "Suggested replies"} className="support-suggestions">{suggestedReplies.map(reply => <button key={reply.label} type="button" disabled={sending} title={reply.text} onClick={() => insertText(reply.text)} className="sc-btn">{reply.label}</button>)}</div>}
      </div>
      {(page > 0 || !nearBottom || newIncoming > 0) && <button type="button" data-testid="support-jump-latest" onClick={latest} className="absolute bottom-3 end-3 flex min-h-10 items-center gap-2 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-md"><ArrowDown className="size-4"/>{newIncoming > 0 ? (ar ? "رسائل جديدة: " : "New messages: ") + newIncoming : (ar ? "أحدث الرسائل" : "Latest messages")}</button>}
    </div>

    {copyMessageStatus && <p role="status" aria-live="polite" className="shrink-0 px-3 py-1 text-xs text-muted-foreground">{copyMessageStatus}</p>}
    {closed && !blocked && lifecycle && <div data-testid="support-conversation-closed" className="shrink-0 space-y-2 border-t border-border bg-card p-3 text-center"><p className="text-xs text-muted-foreground">{lifecycle.closed_by === "customer" ? (sender === "customer" ? (ar ? "لقد غادرت المحادثة" : "You left the conversation") : (ar ? "غادر الزبون المحادثة" : "Customer left the conversation")) : (ar ? "أنهى فريق الدعم المحادثة" : "Support ended the conversation")}</p>{sender === "customer" && lifecycle.rating === null && <div data-testid="support-post-chat-rating" className="space-y-1"><p className="text-sm font-medium">{ar ? "كيف كانت تجربتك مع الدعم؟" : "How was your support experience?"}</p><div className="flex justify-center gap-1" role="group" aria-label={ar ? "التقييم من خمس نجوم" : "Rating out of five stars"}>{[1,2,3,4,5].map(value => <button key={value} type="button" disabled={lifecycleBusy} aria-label={String(value) + (ar ? " من 5" : " out of 5")} aria-pressed={rating === value} onClick={() => setRating(value)} className="grid size-11 place-items-center rounded-lg hover:bg-muted"><Star className={"size-6 " + (value <= rating ? "fill-amber-400 text-amber-500" : "text-muted-foreground")} aria-hidden="true"/></button>)}</div><button type="button" disabled={!rating || lifecycleBusy || lifecycleFailed} onClick={() => void changeLifecycle("rate", rating)} className="min-h-10 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground disabled:opacity-50">{ar ? "إرسال التقييم" : "Submit rating"}</button></div>}{lifecycle.rating !== null && <p className="text-sm font-medium">{ar ? "التقييم" : "Rating"}: {lifecycle.rating}/5 ★</p>}<button type="button" data-testid="support-reopen-chat" disabled={lifecycleBusy || lifecycleFailed} onClick={() => void changeLifecycle("reopen")} className="min-h-10 rounded-lg border border-border px-3 text-xs font-medium text-primary">{ar ? "إعادة فتح المحادثة" : "Reopen conversation"}</button></div>}
    {blocked && <div data-testid="support-conversation-blocked" className="shrink-0 space-y-2 border-t border-border bg-card p-3 text-center"><p role="status" className="text-sm text-destructive">{chatDeleted ? (ar ? "هذا الزبون محظور، وحُذفت محادثته نهائياً." : "This customer is blocked and the chat was permanently deleted.") : (ar ? "هذا الزبون محظور ولا يرى المحادثة." : "This customer is blocked and cannot see the chat.")}</p><button type="button" data-testid="support-unblock" disabled={lifecycleBusy} onClick={() => setConfirmAction("unblock")} className="min-h-10 rounded-lg border border-border px-4 text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">{ar ? "إلغاء الحظر" : "Unblock"}</button></div>}
    {lifecycleFailed && <p role="alert" className="shrink-0 p-3 text-xs text-destructive">{ar ? "تعذر التحقق من حالة المحادثة." : "Could not verify conversation status."} <button type="button" onClick={() => void refreshLifecycle()} className="underline">{ar ? "إعادة المحاولة" : "Retry"}</button></p>}
    {signals.typing && canSend && <p role="status" data-testid="support-typing" className="support-typing flex shrink-0 items-center gap-2 px-3 py-1 text-xs text-muted-foreground"><span className="support-typing-dots" aria-hidden="true"><span/><span/><span/></span>{sender === "customer" ? (ar ? "فريق الدعم يكتب…" : "Support is typing…") : (ar ? "الزبون يكتب…" : "Customer is typing…")}</p>}
    <form className={"flex max-h-[55%] shrink-0 flex-col gap-1.5 border-t border-border/70 bg-card px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" + (sender === "support" ? " sm:px-4 sm:pt-3" : "") + (!canSend ? " hidden" : "")} onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {sendError && <p role="alert" className="text-xs text-destructive">{sendError}</p>}

      <div className="min-h-0 space-y-2 overflow-y-auto overscroll-contain" data-testid="support-composer-tools">
      {sender === "customer" && canSend && toolsOpen && <div id="support-attachment-actions" className="space-y-2 rounded-2xl border border-border/70 bg-background p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" data-testid="support-order-toggle" disabled={sending} aria-expanded={orderChooserOpen} onClick={() => { setPicker(false); setPurchasedOpen(false); setOrderChooserOpen(value => !value); }} className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-muted/60 px-2 text-xs font-medium text-foreground disabled:opacity-50"><Package aria-hidden="true" className="size-4 shrink-0"/>{ar ? "طلب" : "An order"}</button>
          <button type="button" data-testid="support-purchased-toggle" disabled={sending} aria-expanded={purchasedOpen} onClick={() => { setPicker(false); setOrderChooserOpen(false); setPurchasedOpen(value => !value); }} className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-muted/60 px-2 text-xs font-medium text-foreground disabled:opacity-50"><ShoppingBag aria-hidden="true" className="size-4 shrink-0"/>{ar ? "منتجات طلباتي" : "My ordered products"}</button>
          <button type="button" data-testid="support-catalog-toggle" disabled={sending} aria-expanded={picker} onClick={() => { setPurchasedOpen(false); setOrderChooserOpen(false); setPicker(value => !value); }} className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-muted/60 px-2 text-xs font-medium text-foreground disabled:opacity-50"><Search aria-hidden="true" className="size-4 shrink-0"/>{ar ? "البحث عن منتج" : "Find a product"}</button>
        </div>
        {orderChooserOpen && <SupportOrderChooser viewerId={viewerId} ar={ar} disabled={sending} onSelect={value => { chooseOrder(value); setToolsOpen(false); }} onCancel={() => setOrderChooserOpen(false)}/>}
        {purchasedOpen && <SupportPurchasedPicker viewerId={viewerId} ar={ar} disabled={sending} onSelect={selection => { clearProduct(); clearOrder(); setPurchased(selection); setPurchasedOpen(false); setToolsOpen(false); }}/>}
        {picker && <div data-testid="support-customer-catalog" className="space-y-2 rounded-xl border border-border p-2"><div className="flex gap-2"><input value={term} onChange={e => setTerm(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); setSubmittedTerm(term.trim()); } }} placeholder={ar ? "اسم المنتج…" : "Product name…"} maxLength={100} aria-label={ar ? "بحث في الكتالوج" : "Search catalog"} className="min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm" /><button type="button" disabled={term.trim().length < 2} onClick={() => setSubmittedTerm(term.trim())} className="min-h-9 rounded-lg bg-primary px-2 text-xs text-primary-foreground">{ar ? "بحث" : "Search"}</button></div>{term.trim().length >= 2 && (submittedTerm !== term.trim() || catalogLoading) && <p role="status" className="text-xs text-muted-foreground">{ar ? "جارٍ البحث…" : "Searching…"}</p>}{submittedTerm === term.trim() && catalogError && <p role="alert" className="text-xs text-destructive">{ar ? "تعذر البحث" : "Search failed"}</p>}{submittedTerm.length >= 2 && submittedTerm === term.trim() && !catalogLoading && !catalogError && catalog?.products.length === 0 && <p className="py-2 text-xs text-muted-foreground">{ar ? "لم نجد منتجات مطابقة." : "No matching products."}</p>}<div className="max-h-[min(32dvh,16rem)] divide-y divide-border/50 overflow-y-auto overscroll-contain">{submittedTerm === term.trim() && term.trim().length >= 2 && !catalogLoading && catalog?.products.slice(0, 12).flatMap(item => { const variants = item.node.variants.edges.map(edge => edge.node); return (variants.length ? variants : [productPrimaryVariant(item) ?? undefined]).map(variant => { const candidate = supportProductPreview(item, variant); return <button key={candidate.product_id + ":" + candidate.variant_id} data-testid="support-catalog-item" type="button" disabled={sending} onClick={() => { clearProduct(); setPickedProduct(candidate); setPicker(false); setToolsOpen(false); }} className="flex min-h-14 w-full items-center gap-2.5 rounded-xl p-2 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><SupportSearchResult product={candidate} ar={ar}/></button>; }); })}</div></div>}
      </div>}
      {canSend && selectedOrder && <div data-testid="support-order-draft" className="space-y-1.5 rounded-xl border border-border p-2">
        <div className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2 text-xs"><Package className="size-4 shrink-0 text-primary" aria-hidden="true"/><span className="min-w-0 truncate"><span className="font-semibold">{ar ? "عن الطلب" : "About order"} <bdi className="tabular-nums">#{selectedOrder.number}</bdi></span><span className="text-muted-foreground"> · {customerStatusLabel(selectedOrder.status, ar)}</span></span></span><button type="button" disabled={sending} onClick={clearOrder} className="min-h-8 shrink-0 text-xs text-muted-foreground underline">{ar ? "إزالة" : "Remove"}</button></div>
        <div className="flex gap-1.5 overflow-x-auto pb-1" aria-label={ar ? "أسئلة سريعة" : "Quick questions"}>{orderQuestions.map(question => <button key={question} type="button" disabled={sending} onClick={() => insertText(question)} className="min-h-9 shrink-0 rounded-full border border-border px-2.5 text-xs hover:bg-muted">{question}</button>)}</div>
      </div>}
      {canSend && purchased && sender === "customer" && <div data-testid="support-purchased-draft" className="space-y-1.5 rounded-xl border border-border p-2">
        <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-primary">{ar ? "المنتج من طلبك" : "Product from your order"}</span><button type="button" disabled={sending} onClick={clearProduct} className="min-h-8 text-xs text-muted-foreground underline">{ar ? "إزالة" : "Remove"}</button></div>
        <PurchasedItemPreview selection={purchased} ar={ar}/>
        <div className="flex gap-1.5 overflow-x-auto pb-1" aria-label={ar ? "أسئلة سريعة" : "Quick questions"}>{purchasedQuestions.map(question => <button key={question} type="button" disabled={sending} onClick={() => insertText(question)} className="min-h-9 shrink-0 rounded-full border border-border px-2.5 text-xs hover:bg-muted">{question}</button>)}</div>
      </div>}
      {canSend && selectedProduct && !purchased && <div className="space-y-1.5" data-testid="support-product-draft"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-primary">{ar ? "المنتج المرفق" : "Attached product"}</span><button type="button" disabled={sending} onClick={clearProduct} className="min-h-8 text-xs text-muted-foreground underline">{ar ? "إزالة" : "Remove"}</button></div><SupportProductCard product={selectedProduct} ar={ar} preview/>
        {sender === "customer" && <SupportAddItemComposer key={selectedProduct.product_id + ":" + selectedProduct.variant_id} product={selectedProduct} viewerId={viewerId} ar={ar} disabled={sending || !canSend} onDone={() => {clearProduct();setToolsOpen(false);latest();}}/>}
        {sender === "customer" && <div className="flex gap-1.5 overflow-x-auto pb-1" aria-label={ar ? "أسئلة سريعة" : "Quick questions"}>{productQuestions.map(question => <button key={question} type="button" disabled={sending} onClick={() => insertText(question)} className="min-h-9 shrink-0 rounded-full border border-border px-2.5 text-xs hover:bg-muted">{question}</button>)}</div>}
      </div>}
      {sender === "support" && canSend && toolsOpen && <div id="support-attachment-actions" className="space-y-2 rounded-2xl border border-border/70 bg-background p-2">
        <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-foreground">{ar ? "أدوات الرد" : "Reply tools"}</span><span className="text-[11px] text-muted-foreground">{ar ? "تُضاف للرسالة قبل إرسالها" : "Review before sending"}</span></div>
        <div className="flex flex-wrap gap-1.5" aria-label={ar ? "أدوات الرد السريع" : "Quick reply tools"}>
          <button type="button" aria-expanded={quickRepliesOpen} data-testid="support-quick-replies" onClick={() => { setPicker(false); setOrderOpen(false); setRelatedOpen(false); setQuickRepliesOpen(value => !value); }} className={"flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring " + (quickRepliesOpen ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-foreground hover:bg-muted")}><MessageSquareText className="size-4" aria-hidden="true"/>{ar ? "ردود سريعة" : "Quick replies"}</button>
          <button type="button" aria-expanded={picker} onClick={() => { setQuickRepliesOpen(false); setOrderOpen(false); setRelatedOpen(false); setPicker(value => !value); }} className={"flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring " + (picker ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-foreground hover:bg-muted")}><ShoppingBag className="size-4" aria-hidden="true"/>{ar ? "بطاقة منتج" : "Product card"}</button>
          <button type="button" aria-expanded={orderOpen} onClick={() => { setQuickRepliesOpen(false); setPicker(false); setRelatedOpen(false); setOrderOpen(value => !value); }} className={"flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring " + (orderOpen ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-foreground hover:bg-muted")}><Check className="size-4" aria-hidden="true"/>{ar ? "حالة الطلب" : "Order status"}</button>
          {inquiryProduct && <button type="button" aria-expanded={relatedOpen} onClick={() => { setQuickRepliesOpen(false); setOrderOpen(false); setPicker(false); setRelatedOpen(value => !value); }} className={"flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium focus-visible:ring-2 focus-visible:ring-ring " + (relatedOpen ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-foreground hover:bg-muted")}><ShoppingBag className="size-4" aria-hidden="true"/>{ar ? "منتجات مشابهة" : "Related products"}</button>}
        </div>
        {quickRepliesOpen && <SupportQuickReplies key={viewerId+":"+ar} viewerId={viewerId} ar={ar} defaults={replies} disabled={sending} onPick={insertText}/>}
        {orderOpen && <div className="mb-2 flex items-center gap-2 rounded-xl border border-border p-2"><input dir="ltr" value={orderNumber} maxLength={11} onChange={e => setOrderNumber(e.target.value)} aria-label={ar ? "رقم الطلب" : "Order number"} placeholder="12345-67890" className="min-w-0 flex-1 rounded-lg border border-input bg-background px-2 py-2 text-sm"/><button type="button" onClick={() => void shareOrder()} disabled={sending || !/^\d{5}-\d{5}$/.test(orderNumber.trim())} className="min-h-9 rounded-lg bg-primary px-2 text-xs text-primary-foreground disabled:opacity-50">{ar ? "إرسال الحالة" : "Send status"}</button></div>}
        {relatedOpen && <div className="max-h-32 overflow-auto rounded-xl border border-border p-2">{relatedLoading ? <p className="text-xs">{ar ? "جارٍ التحميل…" : "Loading…"}</p> : relatedError ? <p role="alert" className="text-xs text-destructive">{ar ? "تعذر التحميل" : "Could not load products"}</p> : related.length === 0 ? <p className="text-xs text-muted-foreground">{ar ? "لا توجد منتجات مشابهة" : "No related products"}</p> : related.map(item => { const candidate = supportProductPreview(item, productPrimaryVariant(item)); return <button key={candidate.product_id} type="button" disabled={sending} onClick={() => { setPickedProduct(candidate); setRelatedOpen(false); if (!draft.trim()) setDraft(ar ? "قد يناسبك هذا المنتج أيضاً." : "You may also like this product."); }} className="flex w-full items-center gap-2 rounded-xl p-2 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"><SupportSearchResult product={candidate} ar={ar}/></button>; })}</div>}
        {picker && <div className="mb-2 space-y-2 rounded-xl border border-border p-2"><div className="flex gap-2"><input value={term} onChange={e => setTerm(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); setSubmittedTerm(term.trim()); } }} placeholder={ar ? "اسم المنتج…" : "Product name…"} maxLength={100} aria-label={ar ? "بحث في الكتالوج" : "Search catalog"} className="min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm" /><button type="button" disabled={term.trim().length < 2} onClick={() => setSubmittedTerm(term.trim())} className="min-h-9 rounded-lg bg-primary px-2 text-xs text-primary-foreground">{ar ? "بحث" : "Search"}</button></div>{term.trim().length >= 2 && (submittedTerm !== term.trim() || catalogLoading) && <p role="status" className="text-xs text-muted-foreground">{ar ? "جارٍ البحث…" : "Searching…"}</p>}{submittedTerm === term.trim() && catalogError && <p role="alert" className="text-xs text-destructive">{ar ? "تعذر البحث" : "Search failed"}</p>}{submittedTerm.length >= 2 && submittedTerm === term.trim() && !catalogLoading && !catalogError && catalog?.products.length === 0 && <p className="py-2 text-xs text-muted-foreground">{ar ? "لم نجد منتجات مطابقة." : "No matching products."}</p>}<div className="max-h-[min(32dvh,16rem)] divide-y divide-border/50 overflow-y-auto overscroll-contain">{submittedTerm === term.trim() && term.trim().length >= 2 && !catalogLoading && catalog?.products.slice(0, 12).flatMap(item => { const variants = item.node.variants.edges.map(edge => edge.node); return (variants.length ? variants : [productPrimaryVariant(item) ?? undefined]).map(variant => { const candidate = supportProductPreview(item, variant); return <button key={candidate.product_id + ":" + candidate.variant_id} type="button" disabled={sending} onClick={() => { setPickedProduct(candidate); setPicker(false); if (!draft.trim()) setDraft(ar ? "نقترح عليك هذا المنتج." : "We recommend this product."); }} className="flex min-h-14 w-full items-center gap-2.5 rounded-xl p-2 text-start hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><SupportSearchResult product={candidate} ar={ar}/></button>; }); })}</div></div>}
      </div>}
      <SupportMediaComposer customerId={customerId} viewerId={viewerId} sender={sender} ar={ar} disabled={sending || !canSend} actionsOpen={toolsOpen && canSend}/>
      </div>
      {replyTo && <div data-testid="support-reply-preview" className="flex shrink-0 items-center gap-1.5 rounded-xl bg-muted/45 p-1.5">
        <div className="min-w-0 flex-1 rounded-md border-s-[3px] border-primary px-2 py-1">
          <p className="text-xs font-semibold text-primary">{replyAuthor(replyTo.sender)}</p>
          <p dir="auto" className="truncate text-xs text-muted-foreground">{replyTo.excerpt}{replyTo.truncated ? "…" : ""}</p>
        </div>
        <button type="button" data-testid="support-reply-cancel" aria-label={ar ? "إلغاء الرد" : "Cancel reply"} disabled={sending} onClick={() => { setReplyTo(null); composer.current?.focus(); }} className="grid size-10 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" aria-hidden="true"/></button>
      </div>}
      {draft.length > messageLimit && <p role="alert" className="text-xs text-destructive">{ar ? "اختصر الرسالة لإرفاق الاقتباس أو بيانات الطلب." : "Shorten the message to include the quote or order reference."}</p>}
      <div className="support-composer-row">
        <button type="button" data-testid="support-tools-toggle" aria-expanded={toolsOpen} aria-label={ar ? "أدوات المحادثة والمرفقات" : "Chat tools and attachments"} onClick={() => { if (toolsOpen) { setPicker(false); setPurchasedOpen(false); setOrderChooserOpen(false); setQuickRepliesOpen(false); setRelatedOpen(false); setOrderOpen(false); } setToolsOpen(value => !value); }} className={"grid size-11 shrink-0 place-items-center rounded-xl transition-colors focus-visible:ring-2 focus-visible:ring-ring " + (toolsOpen ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-background")}><Plus className={"size-5 transition-transform motion-reduce:transition-none " + (toolsOpen ? "rotate-45" : "")} aria-hidden="true"/></button>
        <textarea ref={composer} data-testid="support-message-input" aria-label={ar ? "اكتب رسالتك" : "Write your message"} rows={1} maxLength={messageLimit} value={draft} disabled={sending} onChange={(e) => { setDraft(e.target.value); notifyTyping(e.target.value); }} onKeyDown={e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} dir={sender === "support" && !draft ? (ar ? "rtl" : "ltr") : "auto"} placeholder={sender === "support" ? (ar ? "اكتب رد…" : "Write a reply…") : (ar ? "اكتب رسالة…" : "Message…")} className="min-h-11 max-h-[120px] min-w-0 flex-1 resize-none rounded-lg px-1.5 py-2.5 text-base leading-6 text-foreground placeholder:text-muted-foreground" />
        {sender === "support" && <button type="button" data-testid="support-product-toggle" aria-expanded={toolsOpen && picker} title={ar ? "أرفق منتج" : "Attach a product"} aria-label={ar ? "أرفق منتج" : "Attach a product"} onClick={() => { const open = !(toolsOpen && picker); setQuickRepliesOpen(false); setOrderOpen(false); setRelatedOpen(false); setPicker(open); setToolsOpen(open); }} className="sc-btn is-icon is-tall"><Package aria-hidden="true"/></button>}
        <button data-testid="support-message-send" type="submit" aria-label={ar ? "إرسال" : "Send"} disabled={!thread || !canSend || sending || outbox.full || !draft.trim() || draft.length > messageLimit} className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">{sending ? <Loader2 className="size-4 animate-spin" aria-hidden="true"/> : sender === "support" ? (ar ? "إرسال" : "Send") : <Send className="size-4 rtl:rotate-180" aria-hidden="true"/>}</button>
      </div>
      <p className={"shrink-0 text-center text-[10px] leading-tight text-muted-foreground " + (sender === "support" && !toolsOpen ? "sr-only" : "")}>{ar ? "لا ترسل كلمات المرور أو بيانات البطاقات." : "Never send passwords or card details."}</p>
    </form>
  </div>;
}
