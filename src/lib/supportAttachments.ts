// Client preflight only. Server must independently verify size, signature, MIME,
// ownership, scan status, and quotas. No upload or persistence occurs here.
export const SUPPORT_ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const SUPPORT_VOICE_MAX_MS = 60_000;
const imageTypes = ["image/jpeg", "image/png", "image/webp"] as const;
const documentTypes = ["application/pdf"] as const;
const audioTypes = ["audio/webm", "audio/ogg", "audio/mp4"] as const;
export const SUPPORT_ATTACHMENT_ACCEPT = [...imageTypes, ...documentTypes, ...audioTypes].join(",");
export type SupportAttachmentKind = "image" | "document" | "voice";
export function supportAttachmentKind(mimeType: string): SupportAttachmentKind | null {
  const mime = mimeType.toLowerCase().split(";")[0].trim();
  if (imageTypes.some(type => type === mime)) return "image";
  if (documentTypes.some(type => type === mime)) return "document";
  if (audioTypes.some(type => type === mime)) return "voice";
  return null;
}
export function validateSupportAttachment(file: Pick<Blob, "size" | "type">): "empty" | "too-large" | "unsupported" | null {
  if (file.size <= 0) return "empty";
  if (file.size > SUPPORT_ATTACHMENT_MAX_BYTES) return "too-large";
  if (!supportAttachmentKind(file.type)) return "unsupported";
  return null;
}
export function supportVoiceMimeType(): string | null {
  if (typeof MediaRecorder === "undefined" || typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) return null;
  return ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"].find(type => MediaRecorder.isTypeSupported(type)) ?? null;
}
