// Space Call Care Phase 3B interface: who sees the attachment controls, how a
// chosen file becomes a payload, and how files reach staff and the owner. The
// server and the storage policies decide; these rules only shape the UI.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  CARE_ATTACHMENT_ACCEPT,
  CARE_ATTACHMENT_FIELD_MESSAGES,
  CARE_ATTACHMENT_KIND_LABELS,
  CARE_ATTACHMENT_KINDS,
  CARE_ATTACHMENT_MIME_TYPES,
  attachmentPayload,
  attachmentsOpenFor,
  canArchiveAttachment,
  canAttachFiles,
  canShareAttachment,
  careAttachmentMaxBytes,
  emptyAttachmentDraft,
  formatAttachmentSize,
  isPreviewableImage,
  validateAttachmentDraft,
} from "../src/dashboard/care/attachments.ts";

const { careArabic } = await import("../src/dashboard/care/i18n.ts");
const { careErrorMessage } = await import("../src/dashboard/care/messages.ts");
const { CARE_COPY: careCopy } = await import("../src/lib/care/copy.ts");
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const MB = 1024 * 1024;

const file = (overrides = {}) => ({
  name: "IMG_0001.JPG",
  type: "image/jpeg",
  size: 120000,
  ...overrides,
});
const draft = (overrides = {}) => ({
  ...emptyAttachmentDraft(),
  file: file(),
  kind: "damage",
  ...overrides,
});

test("the file types and limits match the bucket and the server", () => {
  const migration = read("supabase/migrations/20261220200000_care_phase3b_attachments.sql");
  const bucket = migration.match(/insert into storage\.buckets[\s\S]*?;/)[0];
  const allowed = [...bucket.matchAll(/'([a-z]+\/[a-z0-9.+-]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual([...CARE_ATTACHMENT_MIME_TYPES].sort(), allowed);
  assert.equal(CARE_ATTACHMENT_ACCEPT, CARE_ATTACHMENT_MIME_TYPES.join(","));
  assert.equal(careAttachmentMaxBytes("image/jpeg"), 15 * MB);
  assert.equal(careAttachmentMaxBytes("application/pdf"), 15 * MB);
  assert.equal(careAttachmentMaxBytes("video/mp4"), 50 * MB);
  const kinds = migration.match(/check \(kind in \(([^)]*)\)\)/)[1];
  assert.deepEqual(
    [...CARE_ATTACHMENT_KINDS],
    [...kinds.matchAll(/'([a-z]+)'/g)].map((m) => m[1]),
  );
});

test("attaching: the internal-notes group, technicians on their own repair only", () => {
  for (const caps of [["care.admin"], ["care.manage"], ["care.reception"]]) {
    assert.equal(canAttachFiles(caps, false), true, caps.join());
  }
  assert.equal(canAttachFiles(["care.technician"], true), true);
  assert.equal(canAttachFiles(["care.technician"], false), false);
  for (const caps of [["care.finance"], ["care.reports"], []]) {
    assert.equal(canAttachFiles(caps, true), false, caps.join());
  }
});

test("sharing: the uploader or a manager; archiving: managers only", () => {
  const mine = { uploaded_by: "u1" };
  assert.equal(canShareAttachment(["care.reception"], "u1", mine), true);
  assert.equal(canShareAttachment(["care.reception"], "u2", mine), false);
  assert.equal(canShareAttachment(["care.manage"], "u2", mine), true);
  assert.equal(canShareAttachment(["care.admin"], null, mine), true);
  assert.equal(canShareAttachment(["care.finance"], "u1", { uploaded_by: "u1" }), false);
  assert.equal(canArchiveAttachment(["care.manage"]), true);
  assert.equal(canArchiveAttachment(["care.admin"]), true);
  for (const caps of [["care.reception"], ["care.technician"], ["care.finance"]]) {
    assert.equal(canArchiveAttachment(caps), false, caps.join());
  }
});

test("files can be added in every status except requested and cancelled", () => {
  for (const status of ["requested", "cancelled"]) assert.equal(attachmentsOpenFor(status), false);
  for (const status of [
    "received",
    "inspection",
    "awaiting_approval",
    "waiting_parts",
    "in_repair",
    "quality_control",
    "ready_for_pickup",
    "delivered",
    "on_hold",
    "rejected",
    "unrepairable",
  ]) {
    assert.equal(attachmentsOpenFor(status), true, status);
  }
});

test("validation names the field the server would refuse", () => {
  assert.equal(validateAttachmentDraft(draft()), null);
  assert.equal(validateAttachmentDraft(draft({ file: null })), "file");
  assert.equal(validateAttachmentDraft(draft({ kind: "" })), "kind");
  assert.equal(
    validateAttachmentDraft(draft({ file: file({ type: "image/svg+xml" }) })),
    "mime_type",
  );
  assert.equal(validateAttachmentDraft(draft({ file: file({ type: "" }) })), "mime_type");
  assert.equal(validateAttachmentDraft(draft({ file: file({ size: 0 }) })), "size_bytes");
  assert.equal(validateAttachmentDraft(draft({ file: file({ size: 15 * MB + 1 }) })), "size_bytes");
  assert.equal(
    validateAttachmentDraft(draft({ file: file({ type: "video/mp4", size: 50 * MB }) })),
    null,
  );
  assert.equal(
    validateAttachmentDraft(draft({ file: file({ type: "video/mp4", size: 50 * MB + 1 }) })),
    "size_bytes",
  );
  assert.equal(validateAttachmentDraft(draft({ caption: "x".repeat(501) })), "caption");
  assert.equal(validateAttachmentDraft(draft({ file: file({ name: "   " }) })), "file_name");
});

test("a draft becomes the server payload; long names keep their ending", () => {
  assert.deepEqual(attachmentPayload(draft({ caption: "  Cracked corner  " })), {
    kind: "damage",
    visibility: "internal",
    mime_type: "image/jpeg",
    size_bytes: 120000,
    file_name: "IMG_0001.JPG",
    caption: "Cracked corner",
  });
  // Nothing starts shared since the virus-scan quarantine (see
  // e2e/care-attachment-quarantine-ui.test.mjs).
  const blank = attachmentPayload(draft({ caption: "   " }));
  assert.equal(blank.visibility, "internal");
  assert.equal(blank.caption, null);
  const long = attachmentPayload(draft({ file: file({ name: `${"a".repeat(300)}.jpeg` }) }));
  assert.equal(long.file_name.length, 200);
  assert.ok(long.file_name.endsWith(".jpeg"));
});

test("only images a browser can show are previewed inline", () => {
  for (const mime of ["image/jpeg", "image/png", "image/webp"]) {
    assert.equal(isPreviewableImage(mime), true, mime);
  }
  for (const mime of ["image/heic", "image/heif", "video/mp4", "application/pdf"]) {
    assert.equal(isPreviewableImage(mime), false, mime);
  }
});

test("sizes read naturally", () => {
  assert.equal(formatAttachmentSize(900), "900 B");
  assert.equal(formatAttachmentSize(120000), "117 KB");
  assert.equal(formatAttachmentSize(15 * MB), "15.0 MB");
  assert.equal(formatAttachmentSize(null), "");
});

test("every label and message has Arabic", () => {
  for (const label of Object.values(CARE_ATTACHMENT_KIND_LABELS)) {
    assert.ok(label in careArabic, `${label} has no Arabic`);
  }
  for (const message of Object.values(CARE_ATTACHMENT_FIELD_MESSAGES)) {
    assert.ok(message in careArabic, `${message} has no Arabic`);
  }
});

test("every 3B error code reads well in both languages", () => {
  const migration = read("supabase/migrations/20261220200000_care_phase3b_attachments.sql");
  const codes = new Set([...migration.matchAll(/'(care_[a-z_]+)'/g)].map(([, code]) => code));
  assert.ok(codes.size >= 7, [...codes].join(", "));
  const generic = careErrorMessage("care_unknown_code_for_test", "en");
  for (const code of codes) {
    assert.notEqual(careErrorMessage(code, "en"), generic, `${code} has no English text`);
    assert.match(careErrorMessage(code, "ar"), /[\u0600-\u06FF]/, `${code} has no Arabic text`);
  }
});

test("staff upload only into the reserved name, never overwrite, and sign for minutes", () => {
  const source = read("src/dashboard/data/care.ts");
  // Confirmation goes through the care-attachments Edge Function, which
  // checks the stored bytes first.
  for (const name of [
    "care_prepare_attachment",
    "care_set_attachment_visibility",
    "care_archive_attachment",
  ]) {
    assert.match(source, new RegExp(`careRpc<[^>]+>\\(\\s*"${name}"`), name);
  }
  assert.match(source, /\.from\(CARE_FILES_BUCKET\)\s*\.upload\(prepared\.storage_path, file, \{/);
  assert.match(source, /upsert: false/);
  assert.match(source, /createSignedUrl\(path, CARE_FILE_LINK_SECONDS\)/);
  assert.match(source, /const CARE_FILES_BUCKET = "repair-private";/);
  assert.match(source, /const CARE_FILE_LINK_SECONDS = (\d+);/);
  assert.ok(Number(source.match(/const CARE_FILE_LINK_SECONDS = (\d+);/)[1]) <= 300);
  assert.doesNotMatch(
    source,
    /\.remove\(|\.update\(\s*path|upsert: true/,
    "no delete or overwrite",
  );
  assert.doesNotMatch(source, /repair_attachments/, "no direct table access");
});

test("previews never send a referrer, and links open without an opener", () => {
  for (const path of [
    "src/dashboard/components/care/CareAttachmentsCard.tsx",
    "src/components/care/CareOwnerAttachments.tsx",
  ]) {
    const source = read(path);
    assert.match(source, /referrerPolicy="no-referrer"/, path);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/, path);
    for (const anchor of source.match(/<a\b[\s\S]*?>/g) ?? []) {
      if (anchor.includes('target="_blank"')) {
        assert.match(anchor, /rel="noopener noreferrer"/, `${path}: ${anchor}`);
      }
    }
    assert.doesNotMatch(source, /console\.(log|info|debug)/, `${path} logs`);
  }
});

test("the owner gets files through care-customer only, by id, never by path", () => {
  const api = read("src/lib/care/api.ts");
  assert.match(
    api,
    /callCare\("care-customer", \{\s*action: "attachment",\s*reference,\s*attachment_id: attachmentId,?\s*\}\)/,
  );
  const types = read("src/lib/care/types.ts");
  const ownerFile = types.match(/export type CareOwnerAttachment = \{[\s\S]*?\n\};/)[0];
  for (const field of ["storage_path", "file_name", "uploaded_by"]) {
    assert.doesNotMatch(ownerFile, new RegExp(field), field);
  }
  assert.match(types, /attachments\??: CareOwnerAttachment\[\]/);
  const publicType = types.match(/export type CarePublicRepair = \{[\s\S]*?\n\};/)[0];
  assert.doesNotMatch(publicType, /attachments/);
  const component = read("src/components/care/CareOwnerAttachments.tsx");
  assert.doesNotMatch(component, /supabase|storage_path|repair-private/);
  const track = read("src/routes/repairs.track.tsx");
  assert.doesNotMatch(track, /attachment/i);
  const page = read("src/routes/my-repairs_.$reference.tsx");
  assert.match(page, /<CareOwnerAttachments\b/);
});

test("owner copy exists in both languages", () => {
  for (const key of [
    "mine.files",
    "mine.file.open",
    "mine.file.show",
    "mine.file.loading",
    "mine.file.error",
    "mine.file.intake",
    "mine.file.damage",
    "mine.file.diagnostic",
    "mine.file.progress",
    "mine.file.final",
    "mine.file.document",
  ]) {
    assert.ok(careCopy.en[key], `en ${key}`);
    assert.match(careCopy.ar[key] ?? "", /[\u0600-\u06FF]/, `ar ${key}`);
  }
});
