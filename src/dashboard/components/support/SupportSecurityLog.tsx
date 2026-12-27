import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing } from "lucide-react";
import { dashboardLocale } from "@/dashboard/lib/format";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { secondary } from "./SupportChatKey";

type SecurityLog = {
  alerts: number;
  events: {
    id: number;
    kind: "turned_on" | "turned_off" | "master_changed" | "other_chat" | "refused";
    who: string;
    /** False when the change was made directly in the database. */
    account: boolean;
    attempts: number;
    at: string;
    alert: boolean;
  }[];
  renewals: { id: string; chat: string; version: number; at: string }[];
};

const attempt = (event: SecurityLog["events"][number]) =>
  event.kind === "other_chat" || event.kind === "refused";

async function readLog(seen: string | null) {
  const { data, error } = await looseSupabase.rpc("support_security_log", { p_seen: seen });
  if (error) throw new Error(error.message);
  return data as SecurityLog;
}

/** Attempts on chats, changes to protection, and key renewals. `alerts` comes with the status. */
export function SupportSecurityLog({
  viewerId,
  alerts,
  ar,
  onSeen,
}: {
  viewerId: string;
  alerts: number;
  ar: boolean;
  onSeen: () => unknown;
}) {
  const queryClient = useQueryClient();
  const queryKey = ["support-security-log", viewerId];
  const log = useQuery({
    queryKey: [...queryKey, alerts],
    queryFn: () => readLog(null),
    staleTime: 10_000,
    gcTime: 0,
    retry: false,
  });
  const seen = useMutation({
    mutationFn: (at: string) => readLog(at),
    onSuccess: async () => {
      await onSeen();
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const words = {
    turned_on: ar ? "اشتغلت الحماية" : "Protection was turned on",
    turned_off: ar ? "انطفت الحماية" : "Protection was turned off",
    master_changed: ar ? "تغيّر المفتاح الرئيسي" : "The master key was changed",
    other_chat: ar ? "حاول يفتح محادثة مش إله" : "Tried to open someone else's chat",
    refused: ar ? "حاول يعمل شي مش مسموحله" : "Tried something not allowed",
  };
  const when = (at: string) => new Date(at).toLocaleString(dashboardLocale(ar ? "ar" : "en"));
  const list = (events: SecurityLog["events"]) => (
    <ul className="divide-y divide-border">
      {events.map((event) => (
        <li key={event.id} className="space-y-0.5 py-2 text-xs">
          <p className="font-medium">
            {words[event.kind]}
            {event.attempts > 1 &&
              (ar ? ` · عدد المحاولات: ${event.attempts}` : ` · attempts: ${event.attempts}`)}
          </p>
          <p className="break-all text-muted-foreground">
            <bdi>
              {event.who ||
                (event.account
                  ? ar
                    ? "حساب محذوف"
                    : "Deleted account"
                  : ar
                    ? "مباشرة من قاعدة البيانات"
                    : "Directly in the database")}
            </bdi>{" "}
            · {when(event.at)}
          </p>
        </li>
      ))}
    </ul>
  );
  const urgent = log.data?.events.filter((event) => event.alert) ?? [];
  return (
    <div className="space-y-3" data-testid="support-security-log">
      {urgent.length > 0 && (
        <section
          role="alert"
          data-testid="support-security-alert"
          className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3"
        >
          <h3 className="flex items-center gap-2 font-semibold text-destructive">
            <BellRing className="size-4" aria-hidden="true" />
            {ar ? "انتبه لهالشي" : "Needs your attention"}
          </h3>
          {list(urgent)}
          {urgent.some(attempt) && (
            <p className="text-xs leading-relaxed">
              {ar
                ? "المحاولات انرفضت، وما شافوا شي. إذا تكررت، فيك تحظر الحساب."
                : "The attempts were refused, and they saw nothing. If they go on, you can block the account."}
            </p>
          )}
          {!urgent.every(attempt) && (
            <p className="text-xs leading-relaxed">
              {ar
                ? "إذا مش إنت اللي عملت هالتغيير، بدّل كلمة سر اللوحة فوراً."
                : "If you did not make this change yourself, change your dashboard password now."}
            </p>
          )}
          <button
            type="button"
            className={secondary}
            disabled={seen.isPending}
            onClick={() => seen.mutate(log.data!.events[0].at)}
          >
            {ar ? "شفتها" : "I have seen this"}
          </button>
        </section>
      )}
      <details className="rounded-lg border border-border px-3">
        <summary className="min-h-11 cursor-pointer content-center font-semibold">
          {ar ? "سجل الأمان" : "Security record"}
        </summary>
        <div className="space-y-3 pb-3">
          {log.isError || seen.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {ar ? "تعذّر تحميل السجل." : "Could not load the record."}
            </p>
          ) : !log.data ? (
            <p role="status" className="text-xs text-muted-foreground">
              {ar ? "جارٍ التحميل…" : "Loading…"}
            </p>
          ) : (
            <>
              {log.data.events.length ? (
                list(log.data.events)
              ) : (
                <p className="text-xs text-muted-foreground">
                  {ar ? "ما في سجل بعد." : "Nothing recorded yet."}
                </p>
              )}
              <h4 className="font-medium">{ar ? "تجديد مفاتيح المحادثات" : "Chat key renewals"}</h4>
              <p className="text-xs text-muted-foreground">
                {ar
                  ? "كل محادثة إلها مفتاح، وبيتجدد لحاله مع أول رسالة بعد 30 يوم."
                  : "Every chat has its own key. It is renewed by itself at the first message after 30 days."}
              </p>
              {log.data.renewals.length > 0 && (
                <ul className="divide-y divide-border">
                  {log.data.renewals.map((renewal) => (
                    <li key={renewal.id} className="py-2 text-xs">
                      <bdi className="break-all font-medium">{renewal.chat || "—"}</bdi>
                      <span className="text-muted-foreground">
                        {" "}
                        · {ar ? `المفتاح رقم ${renewal.version}` : `key ${renewal.version}`} ·{" "}
                        {when(renewal.at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </details>
    </div>
  );
}
