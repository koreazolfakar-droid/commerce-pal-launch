import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, Check, ChevronUp, Headphones, Loader2, LockKeyhole, MessageSquareText, Send } from "lucide-react";
import { loadSupportMessages, sendSupportMessage, SUPPORT_MAX_LENGTH, SUPPORT_PAGE_SIZE, SUPPORT_THREAD_REFRESH_MS, SUPPORT_ERROR_REFRESH_MS, type SupportMessage } from "@/lib/supportChat";

function dayKey(value: string) {
  const date = new Date(value);
  return [date.getFullYear(), date.getMonth(), date.getDate()].join("-");
}
function dayLabel(value: string, ar: boolean) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(value) === dayKey(today.toISOString())) return ar ? "اليوم" : "Today";
  if (dayKey(value) === dayKey(yesterday.toISOString())) return ar ? "أمس" : "Yesterday";
  return new Date(value).toLocaleDateString(ar ? "ar-LB" : "en-GB", { dateStyle: "medium" });
}

export function SupportThread({ customerId, viewerId, sender, ar }: { customerId: string; viewerId: string; sender: SupportMessage["sender"]; ar: boolean }) {
  const [draft, setDraft] = useState("");
  const [page, setPage] = useState(0);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [nearBottom, setNearBottom] = useState(true);
  const [quickRepliesOpen, setQuickRepliesOpen] = useState(false);
  const lock = useRef(false);
  const stickToEnd = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const queryClient = useQueryClient();
  const queryKey = ["support-chat", viewerId, sender, customerId, page] as const;
  const { data: messages = [], isPending, isError, fetchStatus, refetch } = useQuery({
    queryKey, queryFn: () => loadSupportMessages(customerId, page),
    refetchInterval: (query) => page === 0 ? (query.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : SUPPORT_THREAD_REFRESH_MS) : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: "always", refetchOnReconnect: "always", gcTime: 0, retry: false,
  });
  const lastMessage = messages.at(-1)?.id;
  const locale = ar ? "ar-LB" : "en-GB";
  useEffect(() => {
    if (page === 0 && stickToEnd.current && scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [lastMessage, page]);
  useEffect(() => {
    const input = composer.current;
    if (!input) return;
    input.style.height = "0px";
    input.style.height = Math.max(44, Math.min(input.scrollHeight, 120)) + "px";
  }, [draft]);
  function latest() {
    stickToEnd.current = true;
    setNearBottom(true);
    if (page !== 0) setPage(0);
    else if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }
  async function send() {
    if (!draft.trim() || lock.current) return;
    lock.current = true;
    setSending(true); setSendError("");
    try {
      await sendSupportMessage(customerId, sender, draft);
      setDraft(""); latest();
      await queryClient.invalidateQueries({ queryKey: ["support-chat", viewerId, sender, customerId] });
      if (sender === "support") await queryClient.invalidateQueries({ queryKey: ["support-inbox", viewerId] });
    } catch {
      setSendError(ar ? "تعذّر إرسال الرسالة. تحقق من الاتصال أو حاول بعد دقيقة." : "Message could not be sent. Check your connection or try again in a minute.");
    } finally { lock.current = false; setSending(false); }
  }
  const replies = ar
    ? ["مرحباً بك في Space Call! كيف يمكننا مساعدتك؟", "سأتحقق من توفر المنتج وأعود إليك.", "هل يمكنك إرسال رقم الطلب؟", "شكراً لتواصلك معنا."]
    : ["Welcome to Space Call! How can we help?", "I'll check product availability for you.", "Could you share your order number?", "Thank you for contacting us."];
  const suggestions = ar ? ["أريد الاستفسار عن منتج", "أحتاج مساعدة بطلبي", "استفسار عن التوصيل"] : ["Product inquiry", "Help with my order", "Delivery inquiry"];
  function insertText(value: string) {
    setDraft(current => (current.trim() ? current + "\n" + value : value).slice(0, SUPPORT_MAX_LENGTH));
    setQuickRepliesOpen(false);
    composer.current?.focus();
  }
  const status = fetchStatus === "paused" ? (ar ? "غير متصل" : "Offline") : isError ? (ar ? "إعادة الاتصال…" : "Reconnecting…") : isPending ? (ar ? "جارٍ الاتصال…" : "Connecting…") : page === 0 ? (ar ? "متزامن" : "Synced") : (ar ? "الأرشيف" : "History");
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
    <div className="flex min-h-9 items-center justify-between gap-2 border-b border-border/60 bg-card px-3 py-1.5 text-[11px] text-muted-foreground">
      <span className="flex min-w-0 items-center gap-1.5"><LockKeyhole className="size-3.5 shrink-0" aria-hidden="true"/><span className="truncate">{ar ? "محادثة مشفّرة" : "Encrypted chat"}</span></span>
      <span data-testid="support-thread-sync" role="status" className="flex shrink-0 items-center gap-1.5"><span aria-hidden="true" className={"size-1.5 rounded-full " + (isError || isPending || fetchStatus === "paused" ? "bg-amber-500" : "bg-emerald-500")} />{status}</span>
      {isError && <button type="button" onClick={() => void refetch()} className="min-h-8 underline">{ar ? "إعادة المحاولة" : "Retry"}</button>}
    </div>
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={scroller} role="log" aria-label={ar ? "المحادثة" : "Conversation"} onScroll={event => {
        const node = event.currentTarget;
        const bottom = node.scrollHeight - node.scrollTop - node.clientHeight < 64;
        stickToEnd.current = bottom;
        setNearBottom(bottom);
      }} className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-3 py-4 sm:px-4">
        {(page > 0 || messages.length >= SUPPORT_PAGE_SIZE) && <div className="flex justify-center gap-2">
          {messages.length >= SUPPORT_PAGE_SIZE && <button type="button" disabled={isPending} onClick={() => { stickToEnd.current = false; setPage(p => p + 1); }} className="flex min-h-9 items-center gap-1 rounded-full border border-border bg-card px-3 text-xs text-muted-foreground"><ChevronUp className="size-3.5"/>{ar ? "رسائل أقدم" : "Older messages"}</button>}
          {page > 0 && <button type="button" onClick={() => { stickToEnd.current = true; setPage(p => Math.max(0,p-1)); }} className="min-h-9 rounded-full border border-border bg-card px-3 text-xs">{ar ? "رسائل أحدث" : "Newer messages"}</button>}
        </div>}
        {isPending && <p className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true"/>{ar ? "جارٍ التحميل…" : "Loading…"}</p>}
        {isError && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive">{ar ? "تعذّر تحميل الرسائل. سنعيد المحاولة تلقائياً." : "Could not load messages. Retrying automatically."}</p>}
        {!isPending && !isError && !messages.length && page === 0 && <div className="mx-auto max-w-xs space-y-3 rounded-2xl border border-border bg-card p-4 text-center">
          <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary"><Headphones className="size-5"/></span>
          <p className="text-sm font-semibold">{ar ? "مرحباً! كيف يمكننا مساعدتك؟" : "Hello! How can we help you?"}</p>
          {sender === "customer" && <div className="flex flex-wrap justify-center gap-2">{suggestions.map(value => <button key={value} type="button" disabled={sending} onClick={() => insertText(value)} className="min-h-10 rounded-full border border-border px-3 text-xs hover:bg-muted disabled:opacity-50">{value}</button>)}</div>}
        </div>}
        {messages.map((message, index) => {
          const mine = message.sender === sender;
          const previous = messages[index - 1];
          const newDay = !previous || dayKey(previous.created_at) !== dayKey(message.created_at);
          const grouped = previous?.sender === message.sender && !newDay;
          return <div key={message.id} className="space-y-2">
            {newDay && <div data-testid="support-date-divider" className="flex justify-center py-2"><span className="rounded-full bg-muted px-3 py-1 text-[11px] font-medium text-muted-foreground">{dayLabel(message.created_at, ar)}</span></div>}
            <div className={"flex items-end gap-2 " + (mine ? "justify-end" : "justify-start")}>
              {!mine && <span aria-hidden="true" className={"grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary " + (grouped ? "invisible" : "")}>{sender === "customer" ? <Headphones className="size-3.5"/> : <MessageSquareText className="size-3.5"/>}</span>}
              <div className={"max-w-[83%] min-w-0 rounded-2xl px-3 py-2 text-[14px] leading-relaxed " + (mine ? "rounded-ee-md bg-primary text-primary-foreground" : "rounded-es-md border border-border/70 bg-card text-card-foreground")}>
                <p dir="auto" className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{message.body}</p>
                <div className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-75">
                  <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" })}</time>
                  {mine && <span title={ar ? "حُفظت الرسالة" : "Sent"} aria-label={ar ? "حُفظت الرسالة" : "Sent"}><Check className="size-3.5" aria-hidden="true"/></span>}
                </div>
              </div>
            </div>
          </div>;
        })}
      </div>
      {(page > 0 || !nearBottom) && <button type="button" data-testid="support-jump-latest" onClick={latest} className="absolute bottom-3 end-3 flex min-h-10 items-center gap-2 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground shadow-md"><ArrowDown className="size-4"/>{ar ? "أحدث الرسائل" : "Latest messages"}</button>}
    </div>
    <form className="shrink-0 space-y-2 border-t border-border bg-card px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {sendError && <p role="alert" className="text-xs text-destructive">{sendError}</p>}
      {sender === "support" && <div>
        <button type="button" aria-expanded={quickRepliesOpen} data-testid="support-quick-replies" onClick={() => setQuickRepliesOpen(value => !value)} className="flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-primary hover:bg-primary/10"><MessageSquareText className="size-4"/>{ar ? "ردود سريعة" : "Quick replies"}</button>
        {quickRepliesOpen && <div className="mb-2 grid max-h-36 gap-1 overflow-y-auto rounded-xl border border-border bg-background p-2">{replies.map(reply => <button key={reply} type="button" disabled={sending} onClick={() => insertText(reply)} className="rounded-lg px-2 py-2 text-start text-xs hover:bg-muted disabled:opacity-50">{reply}</button>)}</div>}
      </div>}
      <div className="flex items-end gap-2">
        <textarea ref={composer} data-testid="support-message-input" aria-label={ar ? "اكتب رسالتك" : "Write your message"} rows={1} maxLength={SUPPORT_MAX_LENGTH} value={draft} disabled={sending} onChange={(e) => setDraft(e.target.value)} placeholder={ar ? "اكتب رسالة…" : "Write a message…"} className="min-h-11 max-h-[120px] min-w-0 flex-1 resize-none rounded-2xl border border-input bg-background px-3 py-2.5 text-base leading-6 text-foreground focus-visible:outline-2 focus-visible:outline-primary" />
        <button data-testid="support-message-send" type="submit" aria-label={ar ? "إرسال" : "Send"} disabled={sending || !draft.trim()} className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground shadow-sm disabled:opacity-50">{sending ? <Loader2 className="size-4 animate-spin" aria-hidden="true"/> : <Send className="size-4 rtl:rotate-180" aria-hidden="true"/>}</button>
      </div>
      <p className="text-center text-[10px] text-muted-foreground">{ar ? "لا ترسل كلمات المرور أو بيانات البطاقات." : "Never send passwords or card details."}</p>
    </form>
  </div>;
}
