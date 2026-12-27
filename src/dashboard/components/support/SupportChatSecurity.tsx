import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, LockKeyhole, ShieldAlert, ShieldCheck } from "lucide-react";
import DashboardModal from "@/dashboard/components/DashboardModal";
import { dashboardLocale } from "@/dashboard/lib/format";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { sealedChat } from "@/lib/supportChat";
import { SealedChatError } from "@/lib/supportSealedChat";
import { masterKeyId, newMasterKey, parseMasterKey } from "@/lib/supportSeal";

type SealStatus = {
  enabled: boolean;
  master_id: string | null;
  worker_key: string | null;
  messages: number;
  waiting: number;
  old_keys: number;
  /** Chat keys that need a master key which is not at Cloudflare. */
  missing_keys: number;
};
const SECRET_NAME = "SUPPORT_CHAT_MASTER_KEY";
const REFRESH_MS = 5 * 60_000;
const RETRY_MS = 15_000;

/** Admin only. The button stays hidden until the database has sealed chats. */
export function SupportChatSecurity({ viewerId, ar }: { viewerId: string; ar: boolean }) {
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
  const alarm = unreachable || Boolean(status?.enabled && !healthy);
  const Icon = alarm ? ShieldAlert : healthy ? ShieldCheck : LockKeyhole;
  return (
    <>
      <button
        type="button"
        data-testid="support-seal-open"
        onClick={() => setOpen(true)}
        className="flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon
          className={`size-4 ${alarm ? "text-destructive" : healthy ? "text-emerald-600" : "text-muted-foreground"}`}
          aria-hidden="true"
        />
        {ar ? "أمان المحادثات" : "Chat security"}
      </button>
      {open && (
        <DashboardModal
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
          ) : healthy ? (
            <Enabled status={status} ar={ar} onChanged={refresh} />
          ) : (
            <Setup status={status} ar={ar} onChanged={refresh} />
          )}
        </DashboardModal>
      )}
    </>
  );
}

const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const primary = `${button} bg-primary text-primary-foreground`;
const secondary = `${button} border border-border hover:bg-muted`;

function Enabled({
  status,
  ar,
  onChanged,
}: {
  status: SealStatus;
  ar: boolean;
  onChanged: () => unknown;
}) {
  const sealed = status.messages - status.waiting;
  return (
    <div className="space-y-4 text-sm" data-testid="support-seal-enabled">
      <p className="flex items-center gap-2 font-semibold text-emerald-700 dark:text-emerald-400">
        <ShieldCheck className="size-5" aria-hidden="true" />
        {ar ? "الحماية شغّالة" : "Protection is on"}
      </p>
      <div className="space-y-1.5">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>
            {ar ? "الرسائل المحمية بالمفتاح الجديد" : "Messages protected by the new key"}
          </span>
          <span className="tabular-nums" data-testid="support-seal-count">
            {sealed} / {status.messages}
          </span>
        </div>
        <progress
          className="h-2 w-full accent-emerald-600"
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
      <p className="text-xs text-muted-foreground">
        {ar ? "بصمة المفتاح: " : "Key fingerprint: "}
        <code dir="ltr">{status.master_id}</code>
      </p>
      <p className="rounded-lg bg-muted p-3 text-xs leading-relaxed">
        {ar
          ? "احتفظ بالنسخة الاحتياطية من المفتاح بمكان آمن. إذا ضاعت وانحذف المفتاح من Cloudflare، ما حدا بيقدر يفتح الرسائل."
          : "Keep the backup copy of the key safe. If it is lost and the key is removed from Cloudflare, nobody can open the messages."}
      </p>
      <TurnOff ar={ar} onChanged={onChanged} />
    </div>
  );
}

/** Also offered when the key is missing or different: chats must be able to go on. */
function TurnOff({ ar, onChanged }: { ar: boolean; onChanged: () => unknown }) {
  const [confirming, setConfirming] = useState(false);
  const off = useMutation({
    mutationFn: () => sealedChat.call({ action: "enable", enabled: false }),
    onSuccess: onChanged,
  });
  return (
    <div className="space-y-2">
      {confirming ? (
        <div className="space-y-3 rounded-lg border border-border p-3">
          <p>
            {ar
              ? "الرسائل الجديدة رح ترجع تنحفظ بمفتاح قاعدة البيانات. الرسائل المحمية بتضل محمية، وبتفتح طول ما المفتاح موجود بـ Cloudflare."
              : "New messages will use the database's own key again. Protected messages stay protected, and open as long as the key is at Cloudflare."}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className={secondary}
              disabled={off.isPending}
              onClick={() => off.mutate()}
            >
              {ar ? "إيقاف الحماية" : "Turn off protection"}
            </button>
            <button type="button" className={primary} onClick={() => setConfirming(false)}>
              {ar ? "خلّيها شغّالة" : "Keep it on"}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="min-h-10 text-xs text-muted-foreground underline"
          onClick={() => setConfirming(true)}
        >
          {ar ? "إيقاف الحماية…" : "Turn off protection…"}
        </button>
      )}
      {off.isError && <Failed ar={ar} />}
    </div>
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

function Setup({
  status,
  ar,
  onChanged,
}: {
  status: SealStatus;
  ar: boolean;
  onChanged: () => unknown;
}) {
  // The new key lives only in this open window and is never sent anywhere from here.
  const [key, setKey] = useState("");
  const [copied, setCopied] = useState("");
  const [backup, setBackup] = useState("");
  const [checking, setChecking] = useState(false);
  const [lost, setLost] = useState(false);
  const enable = useMutation({
    mutationFn: async () => {
      // Only the fingerprint of the pasted copy leaves this page.
      let fingerprint = "";
      try {
        fingerprint = await masterKeyId(parseMasterKey(backup));
      } catch {
        throw new SealedChatError(400, "SEAL_BACKUP", "Not a key");
      }
      await sealedChat.call({ action: "enable", enabled: true, fingerprint, lost });
    },
    onSuccess: async () => {
      setBackup("");
      setKey("");
      await onChanged();
    },
  });
  const refusal = enable.error instanceof SealedChatError ? enable.error.code : "";
  const wrongBackup = refusal === "SEAL_BACKUP";
  const needsPrevious = refusal === "SEAL_PREVIOUS" || lost;
  const copy = (name: string, text: string) =>
    void navigator.clipboard.writeText(text).then(
      () => setCopied(name),
      () => setCopied(""),
    );
  return (
    <div className="space-y-5 text-sm" data-testid="support-seal-setup">
      {status.enabled && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-destructive"
        >
          {status.worker_key
            ? ar
              ? "المفتاح الموجود بـ Cloudflare تغيّر. أكّد المفتاح الجديد تحت، وخلّي القديم باسم SUPPORT_CHAT_MASTER_KEY_PREVIOUS."
              : "The key at Cloudflare changed. Confirm the new key below, and keep the old one as SUPPORT_CHAT_MASTER_KEY_PREVIOUS."
            : ar
              ? "المفتاح ناقص من Cloudflare، والرسائل المحمية ما بتفتح. رجّع المفتاح من النسخة الاحتياطية."
              : "The key is missing from Cloudflare, so protected messages cannot be opened. Put it back from your backup copy."}
        </p>
      )}
      {!status.worker_key ? (
        <ol className="space-y-5">
          {!status.enabled && (
            <li className="space-y-2">
              <h3 className="font-semibold">{ar ? "1. اعمل مفتاح جديد" : "1. Create a new key"}</h3>
              {key ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-muted p-2">
                    <code
                      dir="ltr"
                      data-testid="support-seal-key"
                      className="min-w-0 flex-1 break-all text-xs"
                    >
                      {key}
                    </code>
                    <CopyButton ar={ar} done={copied === "key"} onClick={() => copy("key", key)} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {ar
                      ? "احفظه هلق ببرنامج كلمات السر عندك. ما رح يظهر مرة تانية، وما تبعته لحدا."
                      : "Save it in your password manager now. It will not be shown again. Do not send it to anyone."}
                  </p>
                </div>
              ) : (
                <button type="button" className={secondary} onClick={() => setKey(newMasterKey())}>
                  <KeyRound className="size-4" aria-hidden="true" />
                  {ar ? "إنشاء مفتاح" : "Create key"}
                </button>
              )}
            </li>
          )}
          <li className="space-y-2">
            <h3 className="font-semibold">
              {ar ? "2. حط المفتاح بـ Cloudflare" : "2. Add the key at Cloudflare"}
            </h3>
            <p className="text-muted-foreground">
              {ar ? "افتح برنامج الموقع باسم " : "Open the site's Worker, "}
              <code dir="ltr">space-call-staging</code>
              {ar ? "، وروح على:" : ", and go to:"}
            </p>
            {/* Menu names in Cloudflare's own order, also inside Arabic text. */}
            <p dir="ltr" className="text-start text-xs font-medium">
              Settings → Variables and Secrets → Add
            </p>
            <p className="text-muted-foreground">
              {ar
                ? "اختار النوع Secret، وحط هالاسم وبعده المفتاح:"
                : "Choose type Secret, then add this name and the key:"}
            </p>
            <div className="flex items-center gap-2 rounded-lg border border-border bg-muted p-2">
              <code dir="ltr" className="min-w-0 flex-1 break-all text-xs">
                {SECRET_NAME}
              </code>
              <CopyButton
                ar={ar}
                done={copied === "name"}
                onClick={() => copy("name", SECRET_NAME)}
              />
            </div>
          </li>
          <li>
            <button
              type="button"
              className={primary}
              disabled={checking}
              onClick={() => {
                setChecking(true);
                void Promise.resolve(onChanged()).finally(() => setChecking(false));
              }}
            >
              {ar ? "حطيته، تأكد" : "I added it, check"}
            </button>
          </li>
        </ol>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            enable.mutate();
          }}
        >
          <p className="flex items-center gap-2 font-medium">
            <Check className="size-4 text-emerald-600" aria-hidden="true" />
            {ar ? "المفتاح موجود بـ Cloudflare" : "The key is at Cloudflare"}
          </p>
          <label className="block space-y-1.5">
            <span className="font-semibold">
              {ar ? "3. الصق النسخة الاحتياطية" : "3. Paste your backup copy"}
            </span>
            <span className="block text-xs text-muted-foreground">
              {ar
                ? "منتأكد إنها صحيحة قبل التشغيل. النسخة ما بتطلع من هالصفحة."
                : "This checks that it is right before turning protection on. The copy does not leave this page."}
            </span>
            <input
              type="password"
              autoComplete="off"
              dir="ltr"
              data-testid="support-seal-backup"
              value={backup}
              onChange={(event) => setBackup(event.target.value)}
              className="block min-h-11 w-full rounded-lg border border-input bg-card px-3"
            />
          </label>
          {needsPrevious && (
            <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs leading-relaxed">
              <p role="alert">
                {ar
                  ? "في رسائل محمية بالمفتاح القديم. إذا عندك نسخة منه، حطه بـ Cloudflare باسم SUPPORT_CHAT_MASTER_KEY_PREVIOUS وجرّب مرة تانية، وبيضل كل شي يفتح."
                  : "Some messages are protected by the previous key. If you have a copy, add it at Cloudflare as SUPPORT_CHAT_MASTER_KEY_PREVIOUS and try again, and everything keeps opening."}
              </p>
              <label className="flex min-h-10 items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  data-testid="support-seal-lost"
                  checked={lost}
                  onChange={(event) => setLost(event.target.checked)}
                  className="size-4"
                />
                {ar
                  ? "المفتاح القديم ضاع. كمّل بالجديد، والرسائل القديمة المحمية ما رح تفتح."
                  : "The previous key is lost. Continue with the new one; older protected messages will not open."}
              </label>
            </div>
          )}
          <button
            type="submit"
            className={primary}
            disabled={!backup.trim() || enable.isPending}
            data-testid="support-seal-enable"
          >
            <ShieldCheck className="size-4" aria-hidden="true" />
            {ar ? "تشغيل الحماية" : "Turn on protection"}
          </button>
          {wrongBackup ? (
            <p role="alert" className="text-xs text-destructive">
              {ar
                ? "هالنسخة مش نفس المفتاح الموجود بـ Cloudflare. ما تغيّر شي."
                : "This copy is not the key at Cloudflare. Nothing was changed."}
            </p>
          ) : (
            enable.isError && refusal !== "SEAL_PREVIOUS" && <Failed ar={ar} />
          )}
        </form>
      )}
      {status.enabled && <TurnOff ar={ar} onChanged={onChanged} />}
    </div>
  );
}

function CopyButton({ ar, done, onClick }: { ar: boolean; done: boolean; onClick: () => void }) {
  const Icon = done ? Check : Copy;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium hover:bg-card"
    >
      <Icon className="size-4" aria-hidden="true" />
      <span role="status">{done ? (ar ? "تم النسخ" : "Copied") : ar ? "نسخ" : "Copy"}</span>
    </button>
  );
}

const Failed = ({ ar }: { ar: boolean }) => (
  <p role="alert" className="text-xs text-destructive">
    {ar ? "ما زبطت العملية. جرّب مرة تانية." : "That did not work. Try again."}
  </p>
);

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
      className="scm-profile-section"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer text-sm font-semibold">
        {ar ? "مين فتح هالمحادثة" : "Who opened this chat"}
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
