// File types the private "procurement-private" storage bucket accepts
// (storage.buckets.allowed_mime_types in production). Keep these three in sync:
// the bucket, the file pickers' accept attribute and the upload check.
export const PROCUREMENT_ATTACHMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
] as const;

export type ProcurementAttachmentMimeType = (typeof PROCUREMENT_ATTACHMENT_MIME_TYPES)[number];

export const PROCUREMENT_ATTACHMENT_ACCEPT = PROCUREMENT_ATTACHMENT_MIME_TYPES.join(",");

export const PROCUREMENT_ATTACHMENT_TYPE_ERROR =
  "Only PDF, JPEG, PNG, WebP, HEIC or HEIF files can be attached.";

// Some browsers report no type for HEIC/HEIF photos; fall back to the extension.
const EXTENSION_TYPES: Record<string, ProcurementAttachmentMimeType> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

/** The allowed MIME type to upload the file as, or null when the bucket would refuse it. */
export function procurementAttachmentMimeType(file: {
  name: string;
  type: string;
}): ProcurementAttachmentMimeType | null {
  const reported = file.type.trim().toLowerCase();
  if (reported) {
    return (PROCUREMENT_ATTACHMENT_MIME_TYPES as readonly string[]).includes(reported)
      ? (reported as ProcurementAttachmentMimeType)
      : null;
  }
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return file.name.includes(".") ? EXTENSION_TYPES[extension] ?? null : null;
}
