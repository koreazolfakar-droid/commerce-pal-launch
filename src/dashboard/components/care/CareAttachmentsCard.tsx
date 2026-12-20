import { Loader2, Paperclip } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { CareCard } from "@/dashboard/components/care/CareCard";
import { careInputClass } from "@/dashboard/components/care/CareChecklist";
import {
  CARE_ATTACHMENT_ACCEPT,
  CARE_ATTACHMENT_FIELD_MESSAGES,
  CARE_ATTACHMENT_KIND_LABELS,
  CARE_ATTACHMENT_KINDS,
  attachmentPayload,
  attachmentScanState,
  attachmentsOpenFor,
  canArchiveAttachment,
  canAttachFiles,
  canShareAttachment,
  canShareWithCustomerNow,
  emptyAttachmentDraft,
  formatAttachmentSize,
  isPreviewableImage,
  validateAttachmentDraft,
  type CareAttachment,
  type CareAttachmentDraft,
  type CareAttachmentKind,
} from "@/dashboard/care/attachments";
import { careErrorMessage, careRejectedFileMessage } from "@/dashboard/care/messages";
import { useCareText } from "@/dashboard/care/useCareText";
import {
  CareError,
  archiveCareAttachment,
  attachCareFile,
  careFileLink,
  setCareAttachmentVisibility,
} from "@/dashboard/data/care";

const CONFLICT = "care_version_conflict";
const codeOf = (cause: unknown) => (cause instanceof CareError ? cause.code : "care_unexpected");

/** Photos, videos and documents kept with a repair. */
export function CareAttachmentsCard({
  repairId,
  status,
  attachments,
  capabilities,
  assignedToMe,
  userId,
  staffName,
  formatDate,
  onChanged,
  onConflict,
}: {
  repairId: string;
  status: string;
  attachments: readonly CareAttachment[];
  capabilities: readonly string[];
  assignedToMe: boolean;
  userId: string | null;
  staffName: (user: string | null) => string;
  formatDate: (value: string | null) => string | null;
  /** A new or updated file; an archived one is removed from the list. */
  onChanged: (attachment: CareAttachment) => void;
  onConflict: () => void;
}) {
  const { t, lang } = useCareText();
  const [draft, setDraft] = useState<CareAttachmentDraft>(emptyAttachmentDraft);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const lock = useRef(false);
  const canAdd = canAttachFiles(capabilities, assignedToMe) && attachmentsOpenFor(status);
  const ordered = [...attachments].reverse();

  const fieldMessage = (field: string | null) =>
    t(CARE_ATTACHMENT_FIELD_MESSAGES[field ?? ""] ?? CARE_ATTACHMENT_FIELD_MESSAGES.payload);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current) return;
    const invalid = validateAttachmentDraft(draft);
    if (invalid || !file) {
      setError(fieldMessage(invalid ?? "file"));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await attachCareFile({ repairId, file, payload: attachmentPayload(draft) });
      onChanged(saved);
      setDraft(emptyAttachmentDraft());
      setFile(null);
      setFormKey((key) => key + 1);
      toast.success(t("File attached."));
    } catch (cause) {
      const code = codeOf(cause);
      setError(
        code === "care_attachment_invalid" && cause instanceof CareError
          ? fieldMessage(cause.detail)
          : code === "care_attachment_rejected" && cause instanceof CareError
            ? careRejectedFileMessage(cause.detail, lang)
            : careErrorMessage(code, lang),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <CareCard title={t("Attachments")} testId="care-attachments">
      {ordered.length ? (
        <ul aria-label={t("Attachments")} className="space-y-3">
          {ordered.map((attachment) => (
            <AttachmentRow
              key={attachment.id}
              attachment={attachment}
              canShare={canShareAttachment(capabilities, userId, attachment)}
              canArchive={canArchiveAttachment(capabilities)}
              staffName={staffName}
              formatDate={formatDate}
              onChanged={onChanged}
              onConflict={onConflict}
            />
          ))}
        </ul>
      ) : (
        <p className="text-[13px] text-muted-foreground">{t("No files yet.")}</p>
      )}

      {canAdd ? (
        <form key={formKey} onSubmit={submit} className="mt-4 space-y-3" noValidate>
          <h3 className="text-[12px] font-bold">{t("Attach a file")}</h3>
          <label className="block text-[12px] font-semibold">
            {t("File")}
            <input
              type="file"
              accept={CARE_ATTACHMENT_ACCEPT}
              onChange={(event) => {
                const chosen = event.target.files?.[0] ?? null;
                setFile(chosen);
                setDraft((current) => ({
                  ...current,
                  file: chosen ? { name: chosen.name, type: chosen.type, size: chosen.size } : null,
                }));
              }}
              className="mt-1 block w-full text-[12px] file:me-3 file:rounded-lg file:border-0 file:bg-muted file:px-3 file:py-2 file:text-[12px] file:font-semibold"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold">
              {t("What it shows")}
              <select
                value={draft.kind}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    kind: event.target.value as CareAttachmentKind | "",
                  }))
                }
                className={careInputClass}
              >
                <option value="">{t("Choose…")}</option>
                {CARE_ATTACHMENT_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(CARE_ATTACHMENT_KIND_LABELS[kind])}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[12px] font-semibold">
              {t("Caption (optional)")}
              <input
                value={draft.caption}
                maxLength={500}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, caption: event.target.value }))
                }
                className={careInputClass}
              />
            </label>
          </div>
          {error ? (
            <p role="alert" className="text-[12px] font-semibold text-rose-700 dark:text-rose-300">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-foreground px-4 py-2 text-[12px] font-bold text-background disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Paperclip className="size-3.5" aria-hidden="true" />
            )}
            {busy ? t("Uploading…") : t("Attach file")}
          </button>
        </form>
      ) : canAttachFiles(capabilities, assignedToMe) ? (
        <p className="mt-3 text-[12px] text-muted-foreground">
          {t("Files can be added once the device is received.")}
        </p>
      ) : null}
    </CareCard>
  );
}

function AttachmentRow({
  attachment,
  canShare,
  canArchive,
  staffName,
  formatDate,
  onChanged,
  onConflict,
}: {
  attachment: CareAttachment;
  canShare: boolean;
  canArchive: boolean;
  staffName: (user: string | null) => string;
  formatDate: (value: string | null) => string | null;
  onChanged: (attachment: CareAttachment) => void;
  onConflict: () => void;
}) {
  const { t, lang } = useCareText();
  const [link, setLink] = useState<string | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const shared = attachment.visibility === "customer";
  const scan = attachmentScanState(attachment.scan_status);
  const shareAllowed = canShareWithCustomerNow(attachment);
  const image = isPreviewableImage(attachment.mime_type);
  const label = t(CARE_ATTACHMENT_KIND_LABELS[attachment.kind] ?? "Document");

  const run = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      const code = codeOf(cause);
      if (code === CONFLICT) onConflict();
      setError(
        code === "care_attachment_invalid" && cause instanceof CareError
          ? t(CARE_ATTACHMENT_FIELD_MESSAGES[cause.detail ?? ""] ?? "Check the file details.")
          : careErrorMessage(code, lang),
      );
    } finally {
      setBusy(false);
    }
  };

  const view = () =>
    run(async () => {
      if (link) {
        setLink(null);
        return;
      }
      setLink(await careFileLink(attachment.storage_path));
    });

  const toggleSharing = () =>
    run(async () => {
      const saved = await setCareAttachmentVisibility({
        attachmentId: attachment.id,
        visibility: shared ? "internal" : "customer",
        expectedVersion: attachment.version,
      });
      onChanged(saved);
      toast.success(
        saved.visibility === "customer"
          ? t("The customer can now see this file.")
          : t("The customer no longer sees this file."),
      );
    });

  const archive = (event: FormEvent) => {
    event.preventDefault();
    if (!reason.trim()) {
      setError(t(CARE_ATTACHMENT_FIELD_MESSAGES.reason));
      return;
    }
    void run(async () => {
      const saved = await archiveCareAttachment({
        attachmentId: attachment.id,
        reason,
        expectedVersion: attachment.version,
      });
      onChanged(saved);
      toast.success(t("File archived."));
    });
  };

  return (
    <li className="rounded-xl bg-muted/50 px-3 py-2" data-testid="care-attachment">
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <span className="font-semibold text-foreground">{label}</span>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${shared ? "bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200" : "bg-muted text-muted-foreground"}`}
        >
          {shared ? t("Shared with the customer") : t("Staff only")}
        </span>
        <span
          data-testid="care-attachment-scan"
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            scan.tone === "clean"
              ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              : scan.tone === "warning"
                ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                : "bg-muted text-muted-foreground"
          }`}
        >
          {t(scan.label)}
        </span>
        <span>
          {staffName(attachment.uploaded_by)} · {formatDate(attachment.created_at)}
        </span>
      </div>
      {attachment.caption ? (
        <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-[13px]">
          {attachment.caption}
        </p>
      ) : null}
      <p dir="auto" className="mt-0.5 break-all text-[11px] text-muted-foreground">
        {attachment.file_name} · {formatAttachmentSize(attachment.size_bytes)}
      </p>
      {scan.hint ? (
        <p className="mt-0.5 text-[11px] text-muted-foreground">{t(scan.hint)}</p>
      ) : null}

      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={view}
          disabled={busy}
          className="rounded-lg border border-border px-3 py-1 text-[11px] font-semibold disabled:opacity-60"
        >
          {link ? t("Hide") : image ? t("View") : t("Get link")}
        </button>
        {canShare ? (
          <button
            type="button"
            onClick={toggleSharing}
            disabled={busy || !shareAllowed}
            title={shareAllowed ? undefined : t(scan.hint ?? "")}
            className="rounded-lg border border-border px-3 py-1 text-[11px] font-semibold disabled:opacity-60"
          >
            {shared ? t("Stop sharing") : t("Share with the customer")}
          </button>
        ) : null}
        {canArchive && !archiving ? (
          <button
            type="button"
            onClick={() => setArchiving(true)}
            disabled={busy}
            className="rounded-lg border border-rose-200 px-3 py-1 text-[11px] font-semibold text-rose-700 disabled:opacity-60 dark:border-rose-900 dark:text-rose-300"
          >
            {t("Archive")}
          </button>
        ) : null}
      </div>

      {link && image ? (
        <img
          src={link}
          alt={attachment.caption ?? label}
          referrerPolicy="no-referrer"
          className="mt-2 max-h-72 rounded-lg border border-border object-contain"
        />
      ) : null}
      {link && !image ? (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          className="mt-2 inline-block text-[12px] font-semibold underline"
        >
          {t("Open file")}
        </a>
      ) : null}

      {archiving ? (
        <form onSubmit={archive} className="mt-2 space-y-2" noValidate>
          <label className="block text-[12px] font-semibold">
            {t("Why archive this file?")}
            <input
              value={reason}
              maxLength={500}
              onChange={(event) => setReason(event.target.value)}
              className={careInputClass}
            />
          </label>
          <p className="text-[11px] text-muted-foreground">
            {t("Archived files are hidden from staff and the customer. They are not deleted.")}
          </p>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-rose-700 px-3 py-1 text-[11px] font-bold text-white disabled:opacity-60"
            >
              {t("Archive file")}
            </button>
            <button
              type="button"
              onClick={() => {
                setArchiving(false);
                setReason("");
                setError("");
              }}
              className="rounded-lg border border-border px-3 py-1 text-[11px] font-semibold"
            >
              {t("Cancel")}
            </button>
          </div>
        </form>
      ) : null}

      {error ? (
        <p role="alert" className="mt-2 text-[12px] font-semibold text-rose-700 dark:text-rose-300">
          {error}
        </p>
      ) : null}
    </li>
  );
}
