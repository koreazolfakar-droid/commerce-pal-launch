import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { loadSupportMessages, sendSupportMessage, SUPPORT_MAX_LENGTH, SUPPORT_PAGE_SIZE, SUPPORT_THREAD_REFRESH_MS, SUPPORT_ERROR_REFRESH_MS, type SupportMessage } from "@/lib/supportChat";

export function SupportThread({ customerId, viewerId, sender, ar }: { customerId: string; viewerId: string; sender: SupportMessage["sender"]; ar: boolean }) {
  const [draft, setDraft] = useState("");
  const [page, setPage] = useState(0);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const lock = useRef(false);
  const end = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const queryKey = ["support-chat", viewerId, sender, customerId, page] as const;
  const { data: messages = [], isPending, isError, fetchStatus, refetch } = useQuery({
    queryKey, queryFn: () => loadSupportMessages(customerId, page),
    refetchInterval: (query) => page === 0 ? (query.state.status === "error" ? SUPPORT_ERROR_REFRESH_MS : SUPPORT_THREAD_REFRESH_MS) : false,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: "always", refetchOnReconnect: "always", gcTime: 0, retry: false,
  });
  const lastMessage = messages.at(-1)?.id;
  useEffect(() => {
    if (page === 0) end.current?.scrollIntoView({ block: "nearest" });
  }, [lastMessage, page]);
  async function send() {
    if (!draft.trim() || lock.current) return;
    lock.current = true;
    setSending(true); setSendError("");
    try {
      await sendSupportMessage(customerId, sender, draft);
      setDraft(""); setPage(0);
      await queryClient.invalidateQueries({ queryKey: ["support-chat", viewerId, sender, customerId] });
      if (sender === "support") await queryClient.invalidateQueries({ queryKey: ["support-inbox", viewerId] });
    } catch {
      setSendError(ar ? "تعذّر إرسال الرسالة. تحقق من الاتصال أو حاول بعد دقيقة." : "Message could not be sent. Check your connection or try again in a minute.");
    } finally { lock.current = false; setSending(false); }
  }
  return <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs text-muted-foreground">
      <button type="button" disabled={isPending || messages.length < SUPPORT_PAGE_SIZE} onClick={() => setPage((p) => p + 1)} className="min-h-8 underline disabled:opacity-40">{ar ? "رسائل أقدم" : "Older messages"}</button>
      {page > 0 && <button type="button" onClick={() => setPage((p) => Math.max(0, p - 1))} className="min-h-8 underline">{ar ? "رسائل أحدث" : "Newer messages"}</button>}
      <span data-testid="support-thread-sync" role="status" className="flex items-center gap-1.5"><span aria-hidden="true" className={"size-2 rounded-full " + (isError || fetchStatus === "paused" ? "bg-amber-500" : "bg-emerald-500")} />{fetchStatus === "paused" ? (ar ? "غير متصل" : "Offline") : isError ? (ar ? "إعادة الاتصال…" : "Reconnecting…") : isPending ? (ar ? "جارٍ الاتصال…" : "Connecting…") : page === 0 ? (ar ? "تحديث تلقائي" : "Auto refresh") : (ar ? "رسائل سابقة" : "History")}</span>
      <button type="button" onClick={() => void refetch()} className="min-h-8 underline">{ar ? "تحديث" : "Refresh"}</button>
    </div>
    <div role="log" aria-label={ar ? "المحادثة" : "Conversation"} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3">
      {isPending && <p className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>}
      {isError && <p role="alert" className="text-sm text-destructive">{ar ? "تعذّر تحميل الرسائل. سنعيد المحاولة تلقائياً." : "Could not load messages. Retrying automatically."}</p>}
      {!isPending && !isError && !messages.length && <p className="text-sm text-muted-foreground">{ar ? "مرحباً! كيف يمكننا مساعدتك؟" : "Hello! How can we help you?"}</p>}
      {messages.map((message) => <div key={message.id} className={"flex " + (message.sender === sender ? "justify-end" : "justify-start")}>
        <div className={"max-w-[85%] min-w-0 rounded-2xl px-3 py-2 text-sm " + (message.sender === sender ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}>
          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{message.body}</p>
          <p className="mt-1 text-[10px] opacity-75">{new Date(message.created_at).toLocaleString(ar ? "ar-LB" : "en-GB", { dateStyle: "short", timeStyle: "short" })}</p>
        </div>
      </div>)}
      <div ref={end} />
    </div>
    <form className="space-y-2 border-t border-border p-3" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      {sendError && <p role="alert" className="text-xs text-destructive">{sendError}</p>}
      <div className="flex items-end gap-2">
        <textarea data-testid="support-message-input" aria-label={ar ? "اكتب رسالتك" : "Write your message"} rows={2} maxLength={SUPPORT_MAX_LENGTH} value={draft} disabled={sending} onChange={(e) => setDraft(e.target.value)} placeholder={ar ? "اكتب رسالتك…" : "Write a message…"} className="min-w-0 flex-1 resize-none rounded-xl border border-input bg-background p-2 text-base text-foreground" />
        <button data-testid="support-message-send" type="submit" aria-label={ar ? "إرسال" : "Send"} disabled={sending || !draft.trim()} className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground disabled:opacity-50"><Send className="size-4 rtl:rotate-180" /></button>
      </div>
      <p className="text-xs text-muted-foreground">{ar ? "لا ترسل كلمات المرور أو بيانات البطاقات." : "Never send passwords or card details."}</p>
    </form>
  </div>;
}
