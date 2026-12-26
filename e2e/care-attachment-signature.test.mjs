// Care attachments: the bytes an uploader actually stored are checked against
// the type they declared before the file can be confirmed. Covers every allowed
// format, spoofed types, broken signatures, truncated files, size limits and
// active content in PDFs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(
  new URL("../supabase/functions/_shared/fileSignature.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});
const mod = { exports: {} };
vm.runInNewContext(outputText, {
  exports: mod.exports,
  module: mod,
  TextDecoder,
  Uint8Array,
  DataView,
});
const { inspectAttachmentBytes, CARE_ATTACHMENT_TYPES, careAttachmentMaxBytes } = mod.exports;

const enc = (text) => new TextEncoder().encode(text);
const cat = (...parts) => {
  const arrays = parts.map((p) =>
    typeof p === "string" ? enc(p) : p instanceof Uint8Array ? p : Uint8Array.from(p),
  );
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of arrays) {
    out.set(a, at);
    at += a.length;
  }
  return out;
};
const u32be = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u32le = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const box = (type, body = new Uint8Array(8)) => cat(u32be(8 + body.length), type, body);
const ftyp = (major, ...compatible) => box("ftyp", cat(major, [0, 0, 0, 0], ...compatible));

const files = {
  "image/jpeg": () =>
    cat([0xff, 0xd8, 0xff, 0xe0, 0, 16], "JFIF\0", new Uint8Array(64), [0xff, 0xd9]),
  "image/png": () =>
    cat(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
      u32be(13),
      "IHDR",
      new Uint8Array(13),
      [0, 0, 0, 0],
      u32be(4),
      "IDAT",
      [1, 2, 3, 4],
      [0, 0, 0, 0],
      u32be(0),
      "IEND",
      [0xae, 0x42, 0x60, 0x82],
    ),
  "image/webp": () => {
    const body = cat("WEBP", "VP8 ", u32le(10), new Uint8Array(10));
    return cat("RIFF", u32le(body.length), body);
  },
  "image/heic": () =>
    cat(ftyp("heic", "mif1", "heic"), box("meta"), box("mdat", new Uint8Array(32))),
  "image/heif": () =>
    cat(ftyp("mif1", "mif1", "heif"), box("meta"), box("mdat", new Uint8Array(32))),
  "video/mp4": () =>
    cat(ftyp("isom", "isom", "mp41"), box("moov"), box("mdat", new Uint8Array(64))),
  "video/quicktime": () => cat(ftyp("qt  ", "qt  "), box("moov"), box("mdat", new Uint8Array(64))),
  "video/webm": () => {
    // EBML header with DocType "webm", then a Segment of known size.
    const docType = cat([0x42, 0x82, 0x84], "webm");
    const header = cat([0x1a, 0x45, 0xdf, 0xa3, 0x80 | docType.length], docType);
    const payload = new Uint8Array(20);
    return cat(header, [0x18, 0x53, 0x80, 0x67, 0x80 | payload.length], payload);
  },
  "application/pdf": () =>
    cat("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<<>>\n%%EOF"),
};

// The module runs in another realm; copy results so deepEqual compares plain objects.
const check = (bytes, mime) => JSON.parse(JSON.stringify(inspectAttachmentBytes(bytes, mime)));

test("the allowed types match the database allowlist", () => {
  assert.deepEqual([...CARE_ATTACHMENT_TYPES].map(String).sort(), Object.keys(files).sort());
  assert.equal(careAttachmentMaxBytes("image/jpeg"), 15 * 1024 * 1024);
  assert.equal(careAttachmentMaxBytes("application/pdf"), 15 * 1024 * 1024);
  assert.equal(careAttachmentMaxBytes("video/mp4"), 50 * 1024 * 1024);
});

test("a valid file of every allowed type passes", () => {
  for (const [mime, make] of Object.entries(files)) {
    assert.deepEqual(check(make(), mime), { ok: true, mime }, mime);
  }
});

test("a file declared as another allowed type is refused (spoofed MIME)", () => {
  const swaps = [
    ["image/jpeg", "image/png"],
    ["image/png", "image/jpeg"],
    ["application/pdf", "image/jpeg"],
    ["video/mp4", "image/heic"],
    ["image/heic", "video/mp4"],
    ["video/webm", "video/mp4"],
    ["image/webp", "image/png"],
    ["video/quicktime", "video/mp4"],
  ];
  for (const [actual, declared] of swaps) {
    const result = check(files[actual](), declared);
    assert.equal(result.ok, false, `${actual} as ${declared}`);
    assert.equal(result.reason, "signature_mismatch", `${actual} as ${declared}`);
  }
});

test("executables, scripts, archives and HTML with an image type are refused", () => {
  const impostors = [
    cat("MZ", new Uint8Array(64)),
    cat([0x7f], "ELF", new Uint8Array(64)),
    cat("#!/bin/sh\nrm -rf /\n"),
    cat("PK", [3, 4], new Uint8Array(64)),
    cat("<!doctype html><script>alert(1)</script>"),
    cat("<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>"),
  ];
  for (const bytes of impostors) {
    for (const mime of ["image/jpeg", "image/png", "application/pdf", "video/mp4"]) {
      const result = check(bytes, mime);
      assert.equal(result.ok, false);
      assert.equal(result.reason, "signature_mismatch");
    }
  }
});

test("a broken signature is refused even with the right first bytes", () => {
  const png = files["image/png"]();
  png[3] = 0x00; // 89 50 4E 00 ...
  assert.equal(check(png, "image/png").reason, "signature_mismatch");
  const webp = files["image/webp"]();
  webp.set(enc("WAVE"), 8);
  assert.equal(check(webp, "image/webp").reason, "signature_mismatch");
  const webm = files["video/webm"]();
  webm.set(enc("mkvx"), 8);
  assert.equal(check(webm, "video/webm").reason, "signature_mismatch");
  const heic = files["image/heic"]();
  heic.set(enc("avif"), 8);
  heic.set(enc("avif"), 16);
  heic.set(enc("avif"), 20);
  assert.equal(check(heic, "image/heic").reason, "signature_mismatch");
});

test("truncated files of every type are refused", () => {
  for (const [mime, make] of Object.entries(files)) {
    const whole = make();
    for (const cut of [1, 2, 5]) {
      const result = check(whole.slice(0, whole.length - cut), mime);
      assert.equal(result.ok, false, `${mime} minus ${cut}`);
      assert.equal(result.reason, "truncated", `${mime} minus ${cut}`);
    }
  }
});

test("a JPEG cut right after a marker byte, with no end-of-image marker, is truncated", () => {
  const jpeg = files["image/jpeg"]();
  const cut = cat(jpeg.slice(0, -2), [0xff, 0xc4]);
  assert.equal(check(cut, "image/jpeg").reason, "truncated");
});

test("a box or chunk that claims more bytes than the file holds is truncation", () => {
  const mp4 = files["video/mp4"]();
  const lastBox = mp4.length - 72;
  mp4.set(u32be(72 + 1000), lastBox);
  assert.equal(check(mp4, "video/mp4").reason, "truncated");
  const webp = files["image/webp"]();
  webp.set(u32le(1000), 4);
  assert.equal(check(webp, "image/webp").reason, "truncated");
});

test("empty and oversized files are refused", () => {
  assert.equal(check(new Uint8Array(0), "image/jpeg").reason, "empty");
  const big = new Uint8Array(careAttachmentMaxBytes("image/jpeg") + 1);
  big.set([0xff, 0xd8, 0xff, 0xe0]);
  big.set([0xff, 0xd9], big.length - 2);
  assert.equal(check(big, "image/jpeg").reason, "too_large");
});

test("an unknown declared type is refused", () => {
  assert.equal(check(files["image/png"](), "image/svg+xml").reason, "unsupported_type");
  assert.equal(check(files["image/png"](), "text/html").reason, "unsupported_type");
});

test("PDFs with scripts, launch actions or embedded files are refused", () => {
  for (const marker of [
    "/JavaScript",
    "/JS (app.alert(1))",
    "/Launch",
    "/EmbeddedFile",
    "/RichMedia",
    "/XFA",
  ]) {
    const pdf = cat(
      `%PDF-1.7\n1 0 obj\n<< /Type /Catalog /OpenAction << ${marker} >> >>\nendobj\n%%EOF\n`,
    );
    const result = check(pdf, "application/pdf");
    assert.equal(result.ok, false, marker);
    assert.equal(result.reason, "active_content", marker);
  }
  const plain = cat("%PDF-1.7\n<< /Type /Catalog /JSON-like-name >>\n%%EOF\n");
  assert.deepEqual(check(plain, "application/pdf"), { ok: true, mime: "application/pdf" });
});

test("bytes after a JPEG end marker or PDF trailer are tolerated within a small margin", () => {
  const jpeg = cat(files["image/jpeg"](), [0, 0, 0, 0]);
  assert.equal(check(jpeg, "image/jpeg").ok, true);
  const pdf = cat(files["application/pdf"](), "\r\n");
  assert.equal(check(pdf, "application/pdf").ok, true);
});
