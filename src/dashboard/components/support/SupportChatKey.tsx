import { useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, KeyRound, ShieldCheck } from "lucide-react";
import { sealedChat } from "@/lib/supportChat";
import { SealedChatError } from "@/lib/supportSealedChat";
import { MASTER_KEY_SECRETS, masterKeyId, newMasterKey, parseMasterKey } from "@/lib/supportSeal";
import type { SealStatus } from "./SupportChatSecurity";

const [FIRST_SECRET, , ...SPARE_SECRETS] = MASTER_KEY_SECRETS;
const CLOUDFLARE_SETTINGS =
  "https://dash.cloudflare.com/?to=/:account/workers/services/view/space-call-staging/production/settings";

const button =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const primary = `${button} bg-primary text-primary-foreground`;
export const secondary = `${button} border border-border hover:bg-muted`;
const field = "block min-h-11 w-full rounded-lg border border-input bg-card px-3";
type Refresh = () => unknown;

/** Also offered when the key is missing or different: chats must be able to go on. */
export function TurnOff({ ar, onChanged }: { ar: boolean; onChanged: Refresh }) {
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const word = ar ? "إيقاف" : "OFF";
  const matches = typed.trim().toUpperCase() === word;
  const off = useMutation({
    mutationFn: () => sealedChat.call({ action: "enable", enabled: false }),
    onSuccess: onChanged,
  });
  if (!confirming)
    return (
      <button
        type="button"
        className="min-h-10 text-xs text-muted-foreground underline"
        onClick={() => setConfirming(true)}
      >
        {ar ? "إيقاف الحماية…" : "Turn off protection…"}
      </button>
    );
  return (
    <form
      className="space-y-3 rounded-lg border border-border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (matches) off.mutate();
      }}
    >
      <p>
        {ar
          ? "الرسائل الجديدة رح ترجع تنحفظ بمفتاح قاعدة البيانات. الرسائل المحمية بتضل محمية، وبتفتح طول ما المفتاح موجود بـ Cloudflare."
          : "New messages will use the database's own key again. Protected messages stay protected, and open as long as the key is at Cloudflare."}
      </p>
      <label className="block space-y-1.5">
        <span className="font-medium">
          {ar ? `للتأكيد، اكتب كلمة: ${word}` : `To confirm, type: ${word}`}
        </span>
        <input
          data-testid="support-seal-off-word"
          autoComplete="off"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          className={field}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={secondary} disabled={!matches || off.isPending}>
          {ar ? "إيقاف الحماية" : "Turn off protection"}
        </button>
        <button
          type="button"
          className={primary}
          onClick={() => {
            setConfirming(false);
            setTyped("");
          }}
        >
          {ar ? "خلّيها شغّالة" : "Keep it on"}
        </button>
      </div>
      {off.isError && <Failed ar={ar} />}
    </form>
  );
}

/** Protection is off, or the key in use is not at Cloudflare. */
export function KeySetup({
  status,
  ar,
  onChanged,
}: {
  status: SealStatus;
  ar: boolean;
  onChanged: Refresh;
}) {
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
      {status.worker_key ? (
        <ConfirmKey
          ar={ar}
          onChanged={onChanged}
          action={ar ? "تشغيل الحماية" : "Turn on protection"}
        />
      ) : (
        <KeySteps ar={ar} create={!status.enabled} secret={FIRST_SECRET} onCheck={onChanged} />
      )}
      {status.enabled && <TurnOff ar={ar} onChanged={onChanged} />}
    </div>
  );
}

/**
 * Replaces the master key without a moment in which chats stop: the new key is added next to the
 * old one, its copy is confirmed, the chats move, and only then is the old one deleted.
 */
export function ChangeKey({
  status,
  ar,
  onChanged,
}: {
  status: SealStatus;
  ar: boolean;
  onChanged: Refresh;
}) {
  const [started, setStarted] = useState(false);
  const slots = status.slots ?? [];
  const inUse = slots.find((slot) => slot.id === status.master_id);
  const others = slots.filter((slot) => slot.id !== status.master_id);
  const old = others.find((slot) => slot.id === status.previous_id || slot.chats > 0);
  const waiting = others.find((slot) => slot !== old);
  if (old)
    return (
      <div className="space-y-2 rounded-lg border border-border p-3" data-testid="support-seal-old">
        {old.chats > 0 ? (
          <p role="status">
            {ar
              ? "عم ننقل المحادثات للمفتاح الجديد. لا تحذف القديم من Cloudflare لسا."
              : "Chats are moving to the new key. Do not delete the old one at Cloudflare yet."}
          </p>
        ) : (
          <>
            <p className="font-semibold">
              {ar
                ? "المفتاح الجديد شغّال. احذف القديم من Cloudflare:"
                : "The new key is in use. Delete the old one at Cloudflare:"}
            </p>
            <Code>{old.name}</Code>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {ar
                ? "احذف هالاسم بس، واترك كل الأسطر التانية متل ما هي. في أسماء بتشبه بعضها وبتبلّش بـ SU: إذا الاسم مقصوص على الموبايل، اضغط القلم لتشوفه كامل قبل الحذف."
                : "Delete only this name and leave every other line as it is. Several names look alike and start with SU: if one is cut short on a phone, press the pencil to see all of it before deleting."}
              {inUse && (
                <>
                  {ar ? " المفتاح الشغّال اسمه " : " The key in use is called "}
                  <code dir="ltr">{inUse.name}</code>.
                </>
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <CloudflareLink ar={ar} />
              <CheckButton
                ar={ar}
                label={ar ? "حذفته، تأكد" : "I deleted it, check"}
                missing={ar ? "لسا موجود بـ Cloudflare." : "It is still at Cloudflare."}
                onCheck={onChanged}
              />
            </div>
          </>
        )}
      </div>
    );
  if (!started && !waiting)
    return (
      <div className="space-y-1.5">
        <button
          type="button"
          data-testid="support-seal-change"
          className={secondary}
          onClick={() => setStarted(true)}
        >
          <KeyRound className="size-4" aria-hidden="true" />
          {ar ? "تغيير المفتاح" : "Change the key"}
        </button>
        <p className="text-xs text-muted-foreground">
          {ar
            ? "بس إذا بتشك إن حدا شاف المفتاح. الرسائل ما بتضيع والدردشة ما بتوقف."
            : "Only if someone may have seen the key. No message is lost and chats do not stop."}
        </p>
      </div>
    );
  return (
    <div
      className="space-y-3 rounded-lg border border-border p-3"
      data-testid="support-seal-changing"
    >
      <p className="font-semibold">{ar ? "تغيير المفتاح" : "Change the key"}</p>
      {waiting ? (
        <ConfirmKey
          ar={ar}
          expected={waiting.id}
          onChanged={onChanged}
          action={ar ? "استعمل المفتاح الجديد" : "Use the new key"}
        />
      ) : (
        <KeySteps
          ar={ar}
          create
          secret={
            SPARE_SECRETS.find((name) => slots.every((slot) => slot.name !== name)) ?? FIRST_SECRET
          }
          onCheck={onChanged}
        >
          {ar
            ? "ضيفه كسطر جديد. لا تمسح ولا تعدّل المفتاح القديم هلق."
            : "Add it as a new line. Do not delete or edit the old key now."}
        </KeySteps>
      )}
    </div>
  );
}

function KeySteps({
  ar,
  create,
  secret,
  onCheck,
  children,
}: {
  ar: boolean;
  create: boolean;
  secret: string;
  onCheck: Refresh;
  children?: ReactNode;
}) {
  // The new key lives only in this open window and is never sent anywhere from here.
  const [key, setKey] = useState("");
  return (
    <ol className="space-y-5">
      {create && (
        <li className="space-y-2">
          <h3 className="font-semibold">{ar ? "1. اعمل مفتاح جديد" : "1. Create a new key"}</h3>
          {key ? (
            <div className="space-y-2">
              <Code testId="support-seal-key" copy ar={ar}>
                {key}
              </Code>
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
        {children && <p className="text-muted-foreground">{children}</p>}
        <CloudflareLink ar={ar} />
        {/* Cloudflare's own words, also inside Arabic text. "Key" there means the name. */}
        <p dir="ltr" className="text-start text-xs font-medium">
          Runtime variables and secrets → Production → Add variable
        </p>
        <p className="text-muted-foreground">
          {ar ? "بخانة Key حط هالاسم، مش المفتاح:" : "In the field Key put this name, not the key:"}
        </p>
        <Code copy ar={ar}>
          {secret}
        </Code>
        <p className="text-muted-foreground">
          {ar
            ? "بخانة Value الصق المفتاح، وعلّم على Secret، واضغط الزر الأزرق."
            : "In the field Value paste the key, tick Secret, and press the blue button."}
        </p>
      </li>
      <li>
        <CheckButton
          ar={ar}
          main
          label={ar ? "حطيته، تأكد" : "I added it, check"}
          missing={
            ar
              ? "لسا ما وصل. انطر نص دقيقة وجرّب مرة تانية."
              : "It is not there yet. Wait half a minute and try again."
          }
          onCheck={onCheck}
        />
      </li>
    </ol>
  );
}

/** `expected`: the new key. Without it a copy of the old one would pass and change nothing. */
function ConfirmKey({
  ar,
  action,
  expected,
  onChanged,
}: {
  ar: boolean;
  action: string;
  expected?: string;
  onChanged: Refresh;
}) {
  const [backup, setBackup] = useState("");
  const [lost, setLost] = useState(false);
  const enable = useMutation({
    mutationFn: async () => {
      // Only the fingerprint of the pasted copy leaves this page.
      const fingerprint = await Promise.resolve()
        .then(() => masterKeyId(parseMasterKey(backup)))
        .catch(() => "");
      if (!fingerprint || (expected && fingerprint !== expected))
        throw new SealedChatError(400, "SEAL_BACKUP", "Not this key");
      await sealedChat.call({ action: "enable", enabled: true, fingerprint, lost });
    },
    onSuccess: async () => {
      setBackup("");
      await onChanged();
    },
  });
  const refusal = enable.error instanceof SealedChatError ? enable.error.code : "";
  const needsPrevious = refusal === "SEAL_PREVIOUS" || lost;
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        enable.mutate();
      }}
    >
      <p className="flex items-center gap-2 font-medium">
        <Check className="size-4 text-emerald-600" aria-hidden="true" />
        {expected
          ? ar
            ? "المفتاح الجديد وصل لـ Cloudflare"
            : "The new key is at Cloudflare"
          : ar
            ? "المفتاح موجود بـ Cloudflare"
            : "The key is at Cloudflare"}
      </p>
      <label className="block space-y-1.5">
        <span className="font-semibold">
          {expected
            ? ar
              ? "3. الصق نسخة المفتاح الجديد"
              : "3. Paste your copy of the new key"
            : ar
              ? "3. الصق النسخة الاحتياطية"
              : "3. Paste your backup copy"}
        </span>
        <span className="block text-xs text-muted-foreground">
          {ar
            ? "منتأكد إنها محفوظة عندك صح. النسخة ما بتطلع من هالصفحة."
            : "This checks that you saved it correctly. The copy does not leave this page."}
        </span>
        <input
          type="password"
          autoComplete="off"
          dir="ltr"
          data-testid="support-seal-backup"
          value={backup}
          onChange={(event) => setBackup(event.target.value)}
          className={field}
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
        {action}
      </button>
      {refusal === "SEAL_BACKUP" ? (
        <p role="alert" className="text-xs text-destructive">
          {expected
            ? ar
              ? "هالنسخة مش المفتاح الجديد الموجود بـ Cloudflare. ما تغيّر شي."
              : "This copy is not the new key at Cloudflare. Nothing was changed."
            : ar
              ? "هالنسخة مش نفس المفتاح الموجود بـ Cloudflare. ما تغيّر شي."
              : "This copy is not the key at Cloudflare. Nothing was changed."}
        </p>
      ) : (
        enable.isError && refusal !== "SEAL_PREVIOUS" && <Failed ar={ar} />
      )}
    </form>
  );
}

const CloudflareLink = ({ ar }: { ar: boolean }) => (
  <a href={CLOUDFLARE_SETTINGS} target="_blank" rel="noopener noreferrer" className={secondary}>
    <ExternalLink className="size-4" aria-hidden="true" />
    {ar ? "افتح Cloudflare" : "Open Cloudflare"}
  </a>
);

/** Asks again. When this is still shown after the answer, nothing had changed. */
function CheckButton({
  ar,
  label,
  missing,
  main,
  onCheck,
}: {
  ar: boolean;
  label: string;
  missing: string;
  main?: boolean;
  onCheck: Refresh;
}) {
  const check = useMutation({ mutationFn: async () => void (await onCheck()) });
  return (
    <div className="space-y-1.5">
      <button
        type="button"
        className={main ? primary : secondary}
        disabled={check.isPending}
        onClick={() => check.mutate()}
      >
        {label}
      </button>
      {check.isSuccess && (
        <p role="status" className="text-xs text-muted-foreground">
          {missing}
        </p>
      )}
      {check.isError && <Failed ar={ar} />}
    </div>
  );
}

function Code({
  children,
  copy,
  ar,
  testId,
}: {
  children: string;
  copy?: boolean;
  ar?: boolean;
  testId?: string;
}) {
  const [copied, setCopied] = useState(false);
  const Icon = copied ? Check : Copy;
  return (
    <div className="flex items-center gap-2 rounded-lg border border-border bg-muted p-2">
      <code dir="ltr" data-testid={testId} className="min-w-0 flex-1 break-all text-xs">
        {children}
      </code>
      {copy && (
        <button
          type="button"
          onClick={() =>
            void navigator.clipboard.writeText(children).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium hover:bg-card"
        >
          <Icon className="size-4" aria-hidden="true" />
          <span role="status">{copied ? (ar ? "تم النسخ" : "Copied") : ar ? "نسخ" : "Copy"}</span>
        </button>
      )}
    </div>
  );
}

const Failed = ({ ar }: { ar: boolean }) => (
  <p role="alert" className="text-xs text-destructive">
    {ar ? "ما زبطت العملية. جرّب مرة تانية." : "That did not work. Try again."}
  </p>
);
