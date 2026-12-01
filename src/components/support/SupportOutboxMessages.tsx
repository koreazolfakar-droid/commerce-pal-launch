import type { SupportOutboxEntry } from "@/lib/supportOutbox";

export function SupportOutboxMessages({
  entries, ar, offline, canSend, onRetry, onDiscard,
}: {
  entries: readonly SupportOutboxEntry[];
  ar: boolean;
  offline: boolean;
  canSend: boolean;
  onRetry: (requestId: string) => void;
  onDiscard: (requestId: string) => void;
}) {
  return <>{entries.map(pending=><div key={pending.requestId} data-testid="support-outbox-message" className="flex justify-end pt-2">
          <div className="min-w-0 max-w-[min(78%,34rem)] rounded-xl rounded-ee-sm bg-primary/10 px-3 py-2 text-sm">
            <p dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">{pending.body}</p>
            <p role="status" className="mt-1 text-end text-[11px] text-muted-foreground">{pending.status === "sent" ? (ar ? "حُفظت الرسالة" : "Sent") : pending.status === "failed" ? (ar ? "تعذّر الإرسال" : "Send failed") : offline ? (ar ? "بانتظار الاتصال" : "Waiting for connection") : (ar ? "جارٍ الإرسال…" : "Sending…")}</p>
            {(pending.status === "failed" || pending.status === "queued") && <div className="flex justify-end gap-2">
              {pending.status === "failed" && <button type="button" disabled={!canSend} onClick={()=>onRetry(pending.requestId)} className="min-h-9 px-1 text-xs font-medium text-primary disabled:opacity-50">{ar ? "إعادة المحاولة" : "Retry"}</button>}
              <button type="button" onClick={() => { onDiscard(pending.requestId); }} className="min-h-9 px-1 text-xs text-muted-foreground">{ar ? "إزالة من قائمة الإرسال" : "Remove from outbox"}</button>
            </div>}
          </div>
        </div>)}</>;
}
