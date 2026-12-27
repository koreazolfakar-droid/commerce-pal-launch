// Checks the bytes of a Care repair attachment against the type the uploader
// declared. Pure functions with no Deno or Node APIs, so the Edge Function and
// the Node tests share one implementation.
//
// This is a format check, not malware protection: it refuses files whose
// signature or structure does not match the declared type, truncated files,
// oversized files and PDFs with active content. Customer sharing also needs a
// clean malware scan (database scan_status), which is a separate gate.

export const CARE_ATTACHMENT_TYPES = [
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

export type CareAttachmentType = (typeof CARE_ATTACHMENT_TYPES)[number];

export type AttachmentInspection =
  | { ok: true; mime: CareAttachmentType }
  | {
      ok: false;
      reason:
        | "unsupported_type"
        | "empty"
        | "too_large"
        | "signature_mismatch"
        | "truncated"
        | "active_content";
    };

const MB = 1024 * 1024;

/** Same limits as private.care_attachment_max_bytes. */
export function careAttachmentMaxBytes(mime: string): number {
  return mime.startsWith("video/") ? 50 * MB : 15 * MB;
}

type Verdict = "ok" | "signature_mismatch" | "truncated";

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

const startsWith = (bytes: Uint8Array, prefix: number[]) =>
  bytes.length >= prefix.length && prefix.every((value, index) => bytes[index] === value);

const u32be = (bytes: Uint8Array, at: number) =>
  ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;

const u32le = (bytes: Uint8Array, at: number) =>
  (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;

/** Trailing zero bytes and whitespace that tools add after a valid end marker. */
function trimmedEnd(bytes: Uint8Array): number {
  let end = bytes.length;
  const limit = Math.max(0, bytes.length - 16);
  while (end > limit && [0x00, 0x09, 0x0a, 0x0d, 0x20].includes(bytes[end - 1])) end -= 1;
  return end;
}

function checkJpeg(bytes: Uint8Array): Verdict {
  if (!startsWith(bytes, [0xff, 0xd8, 0xff])) return "signature_mismatch";
  const end = trimmedEnd(bytes);
  return end >= 4 && bytes[end - 2] === 0xff && bytes[end - 1] === 0xd9 ? "ok" : "truncated";
}

function checkPng(bytes: Uint8Array): Verdict {
  if (!startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "signature_mismatch";
  let at = 8;
  while (at < bytes.length) {
    if (at + 8 > bytes.length) return "truncated";
    const length = u32be(bytes, at);
    const type = ascii(bytes, at + 4, 4);
    if (!/^[A-Za-z]{4}$/.test(type)) return "signature_mismatch";
    const next = at + 12 + length;
    if (next > bytes.length) return "truncated";
    if (type === "IEND") return next === bytes.length ? "ok" : "signature_mismatch";
    at = next;
  }
  return "truncated";
}

function checkWebp(bytes: Uint8Array): Verdict {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== "RIFF" || ascii(bytes, 8, 4) !== "WEBP") {
    return "signature_mismatch";
  }
  const declared = u32le(bytes, 4) + 8;
  if (declared > bytes.length) return "truncated";
  return declared === bytes.length ? "ok" : "signature_mismatch";
}

const HEIC_BRANDS = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx"]);
const HEIF_BRANDS = new Set(["mif1", "msf1", "heif"]);
const MP4_BRANDS = new Set([
  "isom",
  "iso2",
  "iso3",
  "iso4",
  "iso5",
  "iso6",
  "iso7",
  "iso8",
  "iso9",
  "mp41",
  "mp42",
  "mp71",
  "avc1",
  "dash",
  "M4V ",
  "mmp4",
  "3gp4",
  "3gp5",
  "3gp6",
  "MSNV",
  "f4v ",
]);
const QUICKTIME_LEGACY_FIRST_BOXES = new Set(["moov", "mdat", "wide", "free", "skip", "pnot"]);

type IsoKind = "image/heic" | "image/heif" | "video/mp4" | "video/quicktime";

/** Walks the top-level boxes of an ISO base media file (MP4, MOV, HEIF). */
function checkIsoBmff(bytes: Uint8Array): { verdict: Verdict; kind?: IsoKind } {
  if (bytes.length < 8) return { verdict: "signature_mismatch" };
  const firstType = ascii(bytes, 4, 4);
  let kind: IsoKind | undefined;
  if (firstType === "ftyp") {
    const size = u32be(bytes, 0);
    if (size < 16) return { verdict: "signature_mismatch" };
    const brands = [ascii(bytes, 8, 4)];
    for (let at = 16; at + 4 <= Math.min(size, bytes.length); at += 4)
      brands.push(ascii(bytes, at, 4));
    if (brands.includes("qt  ")) kind = "video/quicktime";
    else if (brands.some((brand) => HEIC_BRANDS.has(brand))) kind = "image/heic";
    else if (brands.some((brand) => HEIF_BRANDS.has(brand))) kind = "image/heif";
    else if (brands.some((brand) => MP4_BRANDS.has(brand))) kind = "video/mp4";
    else return { verdict: "signature_mismatch" };
  } else if (QUICKTIME_LEGACY_FIRST_BOXES.has(firstType)) {
    kind = "video/quicktime";
  } else {
    return { verdict: "signature_mismatch" };
  }

  let at = 0;
  while (at < bytes.length) {
    if (at + 8 > bytes.length) return { verdict: "truncated", kind };
    let size = u32be(bytes, at);
    const type = ascii(bytes, at + 4, 4);
    if (!/^[\x20-\x7e]{4}$/.test(type)) return { verdict: "signature_mismatch", kind };
    if (size === 0) return { verdict: "ok", kind }; // box runs to the end of the file
    if (size === 1) {
      if (at + 16 > bytes.length) return { verdict: "truncated", kind };
      const high = u32be(bytes, at + 8);
      const low = u32be(bytes, at + 12);
      size = high * 2 ** 32 + low;
      if (size < 16) return { verdict: "signature_mismatch", kind };
    } else if (size < 8) {
      return { verdict: "signature_mismatch", kind };
    }
    if (at + size > bytes.length) return { verdict: "truncated", kind };
    at += size;
  }
  return { verdict: "ok", kind };
}

/** Reads an EBML variable-length integer; unknown sizes come back as null. */
function readVint(
  bytes: Uint8Array,
  at: number,
): { length: number; value: number | null } | undefined {
  const first = bytes[at];
  if (first === undefined || first === 0) return undefined;
  let length = 1;
  while (length <= 8 && (first & (0x80 >> (length - 1))) === 0) length += 1;
  if (at + length > bytes.length) return undefined;
  let value = first & (0xff >> length);
  let allOnes = value === 0xff >> length;
  for (let index = 1; index < length; index += 1) {
    value = value * 256 + bytes[at + index];
    if (bytes[at + index] !== 0xff) allOnes = false;
  }
  return { length, value: allOnes ? null : value };
}

function checkWebm(bytes: Uint8Array): Verdict {
  if (!startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return "signature_mismatch";
  const headerSize = readVint(bytes, 4);
  if (!headerSize || headerSize.value === null) return "truncated";
  const headerStart = 4 + headerSize.length;
  const headerEnd = headerStart + headerSize.value;
  if (headerEnd > bytes.length) return "truncated";
  let docType = "";
  for (let at = headerStart; at + 2 < headerEnd; at += 1) {
    if (bytes[at] === 0x42 && bytes[at + 1] === 0x82) {
      const size = readVint(bytes, at + 2);
      if (!size || size.value === null) break;
      docType = ascii(bytes, at + 2 + size.length, size.value);
      break;
    }
  }
  if (docType !== "webm") return "signature_mismatch";
  if (headerEnd + 4 > bytes.length) return "truncated";
  if (!startsWith(bytes.subarray(headerEnd), [0x18, 0x53, 0x80, 0x67])) return "signature_mismatch";
  const segmentSize = readVint(bytes, headerEnd + 4);
  if (!segmentSize) return "truncated";
  // A recording written as a stream has an unknown segment size; its end cannot be checked.
  if (segmentSize.value === null) return "ok";
  const end = headerEnd + 4 + segmentSize.length + segmentSize.value;
  if (end > bytes.length) return "truncated";
  return end === bytes.length ? "ok" : "signature_mismatch";
}

const PDF_ACTIVE_CONTENT = /\/(?:JavaScript|JS\b|Launch|EmbeddedFiles?|RichMedia|XFA)/;

function checkPdf(bytes: Uint8Array): Verdict | "active_content" {
  if (bytes.length < 8 || !/^%PDF-[12]\.\d/.test(ascii(bytes, 0, 8))) return "signature_mismatch";
  const end = trimmedEnd(bytes);
  if (ascii(bytes, Math.max(0, end - 5), Math.min(5, end)) !== "%%EOF") return "truncated";
  // Names may hide letters as #xx escapes (/J#61vaScript), so decode them first.
  const text = new TextDecoder("latin1")
    .decode(bytes)
    .replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return PDF_ACTIVE_CONTENT.test(text) ? "active_content" : "ok";
}

export function inspectAttachmentBytes(
  bytes: Uint8Array,
  declaredMime: string,
): AttachmentInspection {
  if (!(CARE_ATTACHMENT_TYPES as readonly string[]).includes(declaredMime)) {
    return { ok: false, reason: "unsupported_type" };
  }
  const mime = declaredMime as CareAttachmentType;
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes.length > careAttachmentMaxBytes(mime)) return { ok: false, reason: "too_large" };

  let verdict: Verdict | "active_content";
  switch (mime) {
    case "image/jpeg":
      verdict = checkJpeg(bytes);
      break;
    case "image/png":
      verdict = checkPng(bytes);
      break;
    case "image/webp":
      verdict = checkWebp(bytes);
      break;
    case "video/webm":
      verdict = checkWebm(bytes);
      break;
    case "application/pdf":
      verdict = checkPdf(bytes);
      break;
    default: {
      const iso = checkIsoBmff(bytes);
      const fits = iso.kind === mime || (mime === "image/heif" && iso.kind === "image/heic");
      verdict = iso.kind === undefined || !fits ? "signature_mismatch" : iso.verdict;
    }
  }
  return verdict === "ok" ? { ok: true, mime } : { ok: false, reason: verdict };
}
