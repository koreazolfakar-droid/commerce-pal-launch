import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  PROCUREMENT_ATTACHMENT_ACCEPT,
  PROCUREMENT_ATTACHMENT_MIME_TYPES,
  procurementAttachmentMimeType,
} from "../src/dashboard/lib/procurementAttachments.ts";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the allowed types are exactly the procurement-private bucket's allowed_mime_types", () => {
  const migration = read("../supabase/migrations/20260919152000_procurement_management_upgrade.sql");
  const bucket = migration.slice(migration.indexOf("'procurement-private',"));
  const list = bucket.match(/array\[([^\]]+)\]::text\[\]/)[1];
  const bucketTypes = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.deepEqual([...PROCUREMENT_ATTACHMENT_MIME_TYPES], bucketTypes);
  assert.equal(PROCUREMENT_ATTACHMENT_ACCEPT, bucketTypes.join(","));
  assert.doesNotMatch(PROCUREMENT_ATTACHMENT_ACCEPT, /\*/);
});

test("files the bucket accepts keep their type; others are refused before upload", () => {
  for (const type of PROCUREMENT_ATTACHMENT_MIME_TYPES) {
    assert.equal(procurementAttachmentMimeType({ name: "doc", type }), type);
  }
  assert.equal(procurementAttachmentMimeType({ name: "a.PDF", type: "APPLICATION/PDF" }), "application/pdf");
  for (const type of ["image/gif", "image/avif", "image/svg+xml", "image/bmp", "text/plain", "application/zip"]) {
    assert.equal(procurementAttachmentMimeType({ name: "file.png", type }), null, type);
  }
});

test("a file the browser reports without a type is judged by its extension", () => {
  assert.equal(procurementAttachmentMimeType({ name: "IMG_0001.HEIC", type: "" }), "image/heic");
  assert.equal(procurementAttachmentMimeType({ name: "scan.heif", type: "" }), "image/heif");
  assert.equal(procurementAttachmentMimeType({ name: "invoice.jpg", type: "" }), "image/jpeg");
  assert.equal(procurementAttachmentMimeType({ name: "photo.gif", type: "" }), null);
  assert.equal(procurementAttachmentMimeType({ name: "pdf", type: "" }), null);
  assert.equal(procurementAttachmentMimeType({ name: "archive.pdf.exe", type: "" }), null);
});

test("both file pickers and the upload use the shared allow-list", () => {
  for (const page of ["PurchaseOrderDetailPage", "ReceivingDetailPage"]) {
    const source = read(`../src/dashboard/pages/${page}.tsx`);
    assert.match(source, /accept=\{PROCUREMENT_ATTACHMENT_ACCEPT\}/, page);
    assert.doesNotMatch(source, /accept="application\/pdf,image\/\*"/, page);
  }
  const data = read("../src/dashboard/data/receiving.ts");
  const upload = data.slice(data.indexOf("export async function uploadProcurementAttachment"));
  const check = upload.indexOf("procurementAttachmentMimeType(input.file)");
  assert.ok(check > 0, "type check present");
  assert.ok(check < upload.indexOf(".upload("), "type check runs before the storage upload");
  assert.match(upload, /contentType: mimeType,/);
  assert.match(upload, /mime_type: mimeType,/);
  assert.doesNotMatch(upload, /application\/octet-stream/);
});
