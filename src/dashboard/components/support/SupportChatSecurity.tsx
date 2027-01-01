import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, LockKeyhole, ShieldAlert, ShieldCheck } from "lucide-react";
import Dialog from "@/dashboard/components/page/Dialog";
import { dashboardLocale } from "@/dashboard/lib/format";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { sealedChat } from "@/lib/supportChat";
import { SealedChatError } from "@/lib/supportSealedChat";
import { ChangeKey, KeySetup, TurnOff, secondary } from "./SupportChatKey";
import { SupportSecurityLog } from "./SupportSecurityLog";

export type SealStatus = {
  enabled: boolean;
  master_id: string | null;
  worker_key: string | null;
  messages: number;
  waiting: number;
  old_keys: number;
  /** Chat keys that need a master key which is not at Cloudflare. */
  missing_keys: number;
  /** Absent from a database without 20261227120000. */
  previous_id?: string | null;
  alerts?: number;
  /** The keys at Cloudflare, and how many chat keys each one protects. */
  slots?: { name: string; id: string; chats: number }[];
};
const REFRESH_MS = 5 * 60_000;
const RETRY_MS = 15_000;

/**
 * Admin only. The button stays hidden until the database has sealed chats. It lives in the
 * inbox's tools menu (`host`); what needs attention shows on the menu's own button.
 */
export function SupportChatSecurity({
  viewerId,
  ar,
  host,
  onOpen,
}: {
  viewerId: string;
  ar: boolean;
  host: HTMLElement | null;
  onOpen: () => void;
}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = ["support-seal-status", viewerId];
  const {
    data: status,
    dataUpdatedAt,
    error,
  } = useQuery({
    queryKey,
    queryFn: () => sealedChat.call<SealStatus>({ action: "status" }),
    staleTime: 60_000,
    refetchInterval: ({ state }) => (state.status === "error" ? RETRY_MS : REFRESH_MS),
    retry: false,
  });
  const healthy = Boolean(status?.enabled && status.worker_key === status.master_id);
  const work =
    status && healthy ? status.waiting + Math.max(0, status.old_keys - status.missing_keys) : 0;

  // Older messages, and notices written by the database, are sealed while this page is open.
  // One run per refresh of the status: progress asks for a new status, and a failure for one a
  // little later, so an interruption never needs a reload.
  useEffect(() => {
    if (!work) return;
    let stopped = false;
    let timer: number | undefined;
    const again = () =>
      void queryClient.invalidateQueries({ queryKey: ["support-seal-status", viewerId] });
    void (async () => {
      const skip = new Set<string>();
      let progress = false;
      let failed = false;
      try {
        while (!stopped) {
          const { saved, skipped } = await sealedChat.call<{ saved: number; skipped: string[] }>({
            action: "upkeep",
            skip: [...skip].slice(0, 200),
          });
          skipped.forEach((id) => skip.add(id));
          if (saved) progress = true;
          if (!saved && !skipped.length) break;
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      } catch {
        failed = true;
      }
      if (stopped) return;
      if (failed) timer = window.setTimeout(again, RETRY_MS);
      else if (progress) again();
    })();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [work, dataUpdatedAt, viewerId, queryClient]);

  // The site's own refusals start with SEAL_; without sealed chats in the database there are none.
  const unreachable = error instanceof SealedChatError && error.code.startsWith("SEAL_");
  if (!status && !unreachable) return null;
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const alerts = status?.alerts ?? 0;
  const alarm = unreachable || alerts > 0 || Boolean(status?.enabled && !healthy);
  const Icon = alarm ? ShieldAlert : healthy ? ShieldCheck : LockKeyhole;
  return (
    <>
      {host &&
        createPortal(
          <button
            type="button"
            data-testid="support-seal-open"
            onClick={() => {
              onOpen();
              setOpen(true);
            }}
            className={`sc-more-item${alarm ? " is-danger" : ""}`}
          >
            <Icon aria-hidden="true" />
            <span className="grow">{ar ? "أمان المحادثات" : "Chat security"}</span>
            {healthy && !alarm && <Check aria-hidden="true" />}
          </button>,
          host,
        )}
      {alarm && (
        <span
          className="scm-alarm"
          title={ar ? "أمان المحادثات بدو انتباهك" : "Chat security needs attention"}
          {...(alerts > 0 ? { "data-testid": "support-seal-alerts" } : {})}
        >
          {alerts > 0 ? alerts : "!"}
          <span className="sr-only">
            {alerts > 0
              ? ar
                ? " تنبيهات جديدة"
                : " new alerts"
              : ar
                ? " أمان المحادثات بدو انتباهك"
                : " Chat security needs attention"}
          </span>
        </span>
      )}
      {open && (
        <Dialog
          typed
          title={ar ? "أمان المحادثات" : "Chat security"}
          subtitle={
            ar
              ? "مفتاح الرسائل بيكون عند Cloudflare، مش بقاعدة البيانات."
              : "The key to the messages stays at Cloudflare, not in the database."
          }
          onClose={() => setOpen(false)}
        >
          {unreachable || !status ? (
            <Unreachable ar={ar} onRetry={refresh} />
          ) : (
            <div className="space-y-4 text-sm">
              {healthy ? (
                <Enabled status={status} ar={ar} />
              ) : (
                <KeySetup status={status} ar={ar} onChanged={refresh} />
              )}
              {status.alerts !== undefined && (
                <SupportSecurityLog viewerId={viewerId} alerts={alerts} ar={ar} onSeen={refresh} />
              )}
              {healthy && <Advanced status={status} ar={ar} onChanged={refresh} />}
            </div>
          )}
        </Dialog>
      )}
    </>
  );
}

function Enabled({ status, ar }: { status: SealStatus; ar: boolean }) {
  const sealed = status.messages - status.waiting;
  return (
    <div className="space-y-4" data-testid="support-seal-enabled">
      <p className="flex items-center gap-2 font-semibold sc-good">
        <ShieldCheck className="size-5" aria-hidden="true" />
        {ar ? "الحماية شغّالة" : "Protection is on"}
      </p>
      <div className="space-y-1.5">
        <div className="scm-line text-xs text-muted-foreground">
          <span>{ar ? "الرسائل المحمية" : "Protected messages"}</span>
          <span className="tabular-nums" data-testid="support-seal-count">
            {sealed} / {status.messages}
          </span>
        </div>
        <progress
          className="scm-seal-progress"
          max={Math.max(1, status.messages)}
          value={status.messages ? sealed : 1}
        />
        {status.waiting > 0 && (
          <p role="status" className="text-xs text-muted-foreground">
            {ar
              ? "عم ننقل الرسائل القديمة. خلّي صفحة الرسائل مفتوحة."
              : "Moving older messages. Keep the Messages page open."}
          </p>
        )}
      </div>
      {status.missing_keys > 0 && (
        <p
          data-testid="support-seal-missing"
          className="rounded-lg border border-border p-3 text-xs leading-relaxed"
        >
          {ar
            ? "في رسائل قديمة محمية بمفتاح مش موجود بـ Cloudflare، فما بتفتح. إذا لقيته، حطه باسم SUPPORT_CHAT_MASTER_KEY_PREVIOUS وبترجع تفتح."
            : "Some older messages need a key that is not at Cloudflare, so they do not open. If you find it, add it as SUPPORT_CHAT_MASTER_KEY_PREVIOUS and they open again."}
        </p>
      )}
      <p className="rounded-lg bg-muted p-3 text-xs leading-relaxed">
        {ar
          ? "احتفظ بالنسخة الاحتياطية من المفتاح بمكان آمن. إذا ضاعت وانحذف المفتاح من Cloudflare، ما حدا بيقدر يفتح الرسائل."
          : "Keep the backup copy of the key safe. If it is lost and the key is removed from Cloudflare, nobody can open the messages."}
      </p>
    </div>
  );
}

/** Kept out of the way, and open by itself while a key change is not finished. */
function Advanced({
  status,
  ar,
  onChanged,
}: {
  status: SealStatus;
  ar: boolean;
  onChanged: () => unknown;
}) {
  const changing = Boolean(status.slots?.some((slot) => slot.id !== status.master_id));
  const [open, setOpen] = useState(false);
  return (
    <details
      data-testid="support-seal-advanced"
      className="scm-fold is-boxed"
      open={open || changing}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {ar ? "خيارات متقدمة" : "Advanced options"}
        <ChevronDown aria-hidden="true" />
      </summary>
      <div className="space-y-4 pb-3">
        <ChangeKey status={status} ar={ar} onChanged={onChanged} />
        <p className="text-xs text-muted-foreground">
          {ar ? "بصمة المفتاح: " : "Key fingerprint: "}
          <code dir="ltr">{status.master_id}</code>
        </p>
        <TurnOff ar={ar} onChanged={onChanged} />
      </div>
    </details>
  );
}

function Unreachable({ ar, onRetry }: { ar: boolean; onRetry: () => unknown }) {
  return (
    <div className="space-y-4 text-sm" data-testid="support-seal-unreachable">
      <p
        role="alert"
        className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-destructive"
      >
        {ar
          ? "ما قدرنا نفحص الحماية هلق. الرسائل ما بتنبعت لحد ما يرجع الاتصال، ومنضل نجرّب لحالنا."
          : "Protection could not be checked. Messages are not sent until the connection is back; this page keeps trying."}
      </p>
      <button type="button" className={secondary} onClick={() => void onRetry()}>
        {ar ? "جرّب مرة تانية" : "Try again"}
      </button>
    </div>
  );
}

type AccessEntry = {
  who: string;
  purpose: "open" | "preview" | "search";
  messages: number;
  first_at: string;
  last_at: string;
};

/** Admin only: which staff account opened this customer's sealed messages. */
export function SupportAccessLog({
  customerId,
  viewerId,
  ar,
}: {
  customerId: string;
  viewerId: string;
  ar: boolean;
}) {
  const [open, setOpen] = useState(false);
  const log = useQuery({
    queryKey: ["support-access-log", viewerId, customerId],
    queryFn: async () => {
      const { data, error } = await looseSupabase.rpc("support_access_log", {
        p_customer_id: customerId,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as AccessEntry[];
    },
    enabled: open,
    staleTime: 10_000,
    gcTime: 0,
    retry: false,
  });
  const purposes = {
    open: ar ? "فتح المحادثة" : "Opened the chat",
    preview: ar ? "شاف آخر رسالة بالقائمة" : "Saw the last message in the list",
    search: ar ? "بحث بالرسائل" : "Searched messages",
  };
  return (
    <details
      data-testid="support-access-log"
      className="scm-fold"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        {ar ? "مين فتح هالمحادثة" : "Who opened this chat"}
        <ChevronDown aria-hidden="true" />
      </summary>
      {log.isError ? (
        <p role="alert" className="pt-2 text-xs text-destructive">
          {ar ? "تعذّر تحميل السجل." : "Could not load the record."}
        </p>
      ) : !log.data ? (
        <p role="status" className="pt-2 text-xs text-muted-foreground">
          {ar ? "جارٍ التحميل…" : "Loading…"}
        </p>
      ) : !log.data.length ? (
        <p className="pt-2 text-xs text-muted-foreground">
          {ar ? "ما في سجل بعد." : "Nothing recorded yet."}
        </p>
      ) : (
        <ul className="divide-y divide-border pt-1">
          {log.data.map((entry) => (
            <li
              key={entry.who + entry.purpose + entry.first_at}
              className="space-y-0.5 py-2 text-xs"
            >
              <p dir="ltr" className="break-all text-start font-medium">
                {entry.who || "—"}
              </p>
              <p className="text-muted-foreground">
                {purposes[entry.purpose]} ·{" "}
                {new Date(entry.last_at).toLocaleString(dashboardLocale(ar ? "ar" : "en"))}
              </p>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
