// Space Call Care attachments (Phase 3B): file rules, payloads and who sees
// which controls. Framework-free. The database and the storage policies
// decide every permission; these rules only shape the interface and mirror
// the server's checks so mistakes are caught before an upload starts.

export const CARE_ATTACHMENT_KINDS = [
  "intake",
  "damage",
  "diagnostic",
  "progress",
  "final",
  "document",
] as const;
export type CareAttachmentKind = (typeof CARE_ATTACHMENT_KINDS)[number];

export const CARE_ATTACHMENT_KIND_LABELS: Record<CareAttachmentKind, string> = {
  intake: "Intake condition",
  damage: "Damage",
  diagnostic: "Diagnosis evidence",
  progress: "Repair progress",
  final: "Final state",
  document: "Document",
};

/** Same list as the repair-private bucket and the server. */
export const CARE_ATTACHMENT_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "application/pdf",
] as const;

export const CARE_ATTACHMENT_ACCEPT = CARE_ATTACHMENT_MIME_TYPES.join(",");

const MB = 1024 * 1024;
const FILE_NAME_MAX = 200;
const CAPTION_MAX = 500;

/** Images and PDF up to 15 MB, video up to 50 MB. */
export function careAttachmentMaxBytes(mimeType: string) {
  return mimeType.startsWith("video/") ? 50 * MB : 15 * MB;
}

export const CARE_ATTACHMENT_FIELD_MESSAGES: Record<string, string> = {
  file: "Choose a file to attach.",
  kind: "Choose what the file shows.",
  mime_type: "Use a photo (JPEG, PNG, WebP, HEIC), a video (MP4, WebM, MOV) or a PDF.",
  size_bytes: "Photos and PDFs can be up to 15 MB, videos up to 50 MB.",
  file_name: "Give the file a name.",
  caption: "Keep the caption under 500 characters.",
  visibility: "Choose who can see the file.",
  reason: "Give a reason of up to 500 characters.",
  payload: "Check the file details.",
};

export type CareAttachment = {
  id: string;
  repair_request_id: string;
  kind: CareAttachmentKind;
  visibility: "internal" | "customer";
  storage_path: string;
  mime_type: string;
  declared_size_bytes: number;
  size_bytes: number | null;
  file_name: string;
  caption: string | null;
  uploaded_by: string | null;
  created_at: string;
  confirmed_at: string | null;
  archived_at: string | null;
  archived_by: string | null;
  archive_reason: string | null;
  version: number;
  /** Malware scan (quarantine). Only "clean" files can reach a customer. */
  scan_status?: CareAttachmentScanStatus;
};

export type CareAttachmentScanStatus = "pending" | "clean" | "infected" | "failed";

/** The parts of a browser File these rules need (a File satisfies it). */
export type CareAttachmentFile = { name: string; type: string; size: number };

export type CareAttachmentDraft = {
  file: CareAttachmentFile | null;
  kind: CareAttachmentKind | "";
  caption: string;
};

const has = (caps: readonly string[], ...wanted: string[]) =>
  wanted.some((cap) => caps.includes(cap));

/** The internal-notes group: reception, managers, admins, the assigned technician. */
export function canAttachFiles(caps: readonly string[], assignedToMe: boolean) {
  return (
    has(caps, "care.admin", "care.manage", "care.reception") ||
    (has(caps, "care.technician") && assignedToMe)
  );
}

export function canShareAttachment(
  caps: readonly string[],
  userId: string | null,
  attachment: { uploaded_by: string | null },
) {
  if (has(caps, "care.admin", "care.manage")) return true;
  if (!has(caps, "care.reception", "care.technician")) return false;
  return Boolean(userId) && attachment.uploaded_by === userId;
}

/**
 * Sharing waits for a clean virus scan; the server refuses it otherwise.
 * Taking a file back from the customer is always possible.
 */
export function canShareWithCustomerNow(attachment: {
  visibility: "internal" | "customer";
  scan_status?: CareAttachmentScanStatus;
}) {
  return attachment.visibility === "customer" || attachment.scan_status === "clean";
}

export type CareAttachmentScanState = {
  label: string;
  hint: string | null;
  tone: "waiting" | "warning" | "clean";
};

/** What the staff card says about the scan. It never implies more than was checked. */
export function attachmentScanState(
  status: CareAttachmentScanStatus | undefined,
): CareAttachmentScanState {
  if (status === "clean") return { label: "Virus scan: clean", hint: null, tone: "clean" };
  if (status === "failed") {
    return {
      label: "Virus scan didn't finish",
      hint: "Customers can't see this file until a virus scan marks it clean.",
      tone: "warning",
    };
  }
  return {
    label: "Waiting for a virus scan",
    hint: "Customers can't see this file until a virus scan marks it clean.",
    tone: "waiting",
  };
}

export function canArchiveAttachment(caps: readonly string[]) {
  return has(caps, "care.admin", "care.manage");
}

/** Not while only requested (the device is not in the shop) or once cancelled. */
export function attachmentsOpenFor(status: string) {
  return status !== "requested" && status !== "cancelled";
}

export function emptyAttachmentDraft(): CareAttachmentDraft {
  return { file: null, kind: "", caption: "" };
}

const allowedType = (type: string) =>
  (CARE_ATTACHMENT_MIME_TYPES as readonly string[]).includes(type);

/** Keeps the end of a long name so the extension survives. */
function fileName(name: string) {
  const trimmed = name.trim();
  return trimmed.length > FILE_NAME_MAX ? trimmed.slice(-FILE_NAME_MAX) : trimmed;
}

/** The field the server would refuse, or null. */
export function validateAttachmentDraft(draft: CareAttachmentDraft): string | null {
  if (!draft.file) return "file";
  if (!draft.kind) return "kind";
  if (!allowedType(draft.file.type)) return "mime_type";
  if (draft.file.size < 1 || draft.file.size > careAttachmentMaxBytes(draft.file.type)) {
    return "size_bytes";
  }
  if (!fileName(draft.file.name)) return "file_name";
  if (draft.caption.trim().length > CAPTION_MAX) return "caption";
  return null;
}

export function attachmentPayload(draft: CareAttachmentDraft) {
  const file = draft.file as CareAttachmentFile;
  return {
    kind: draft.kind,
    // Nothing starts shared: a new file has not been scanned yet.
    visibility: "internal",
    mime_type: file.type,
    size_bytes: file.size,
    file_name: fileName(file.name),
    caption: draft.caption.trim() || null,
  };
}

/** HEIC/HEIF, video and PDF open as links; browsers cannot show HEIC inline. */
export function isPreviewableImage(mimeType: string) {
  return mimeType === "image/jpeg" || mimeType === "image/png" || mimeType === "image/webp";
}

export function formatAttachmentSize(bytes: number | null | undefined) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes)) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / MB).toFixed(1)} MB`;
}
