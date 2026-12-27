// Care attachments in the staff interface after the byte check and the
// quarantine: uploads are confirmed only through the care-attachments Edge
// Function, nothing starts shared, sharing waits for a clean virus scan, and
// the card says so plainly instead of implying malware protection.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  attachmentPayload,
  attachmentScanState,
  canShareWithCustomerNow,
  emptyAttachmentDraft,
} from "../src/dashboard/care/attachments.ts";

const { careArabic } = await import("../src/dashboard/care/i18n.ts");
const { careErrorMessage } = await import("../src/dashboard/care/messages.ts");
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const draft = {
  ...emptyAttachmentDraft(),
  file: { name: "IMG_0001.JPG", type: "image/jpeg", size: 1200 },
  kind: "damage",
};

test("a new file is always reserved as staff only", () => {
  assert.equal(attachmentPayload(draft).visibility, "internal");
  assert.ok(!("shareWithCustomer" in emptyAttachmentDraft()));
  const card = read("src/dashboard/components/care/CareAttachmentsCard.tsx");
  assert.doesNotMatch(card, /Share this file with the customer/);
});

test("only a clean scan allows sharing; stopping a share is always allowed", () => {
  for (const status of ["pending", "failed", "infected", undefined]) {
    assert.equal(
      canShareWithCustomerNow({ visibility: "internal", scan_status: status }),
      false,
      String(status),
    );
  }
  assert.equal(canShareWithCustomerNow({ visibility: "internal", scan_status: "clean" }), true);
  assert.equal(
    canShareWithCustomerNow({ visibility: "customer", scan_status: "pending" }),
    true,
    "can always stop sharing",
  );
});

test("the scan state reads plainly and never claims protection it does not have", () => {
  assert.deepEqual(attachmentScanState("pending"), {
    label: "Waiting for a virus scan",
    hint: "Customers can't see this file until a virus scan marks it clean.",
    tone: "waiting",
  });
  assert.equal(attachmentScanState("failed").label, "Virus scan didn't finish");
  assert.equal(attachmentScanState("clean").label, "Virus scan: clean");
  assert.equal(attachmentScanState(undefined).label, "Waiting for a virus scan");
  for (const status of ["pending", "failed", "clean"]) {
    const { label, hint } = attachmentScanState(status);
    for (const text of [label, hint].filter(Boolean)) {
      assert.match(careArabic[text] ?? "", /[\u0600-\u06FF]/, `${text} has Arabic`);
      assert.doesNotMatch(text, /safe|protected|virus-free/i);
    }
  }
});

test("uploads are confirmed only through the care-attachments Edge Function", () => {
  const source = read("src/dashboard/data/care.ts");
  const attach = source.match(/export async function attachCareFile[\s\S]*?\n\}\n/)[0];
  assert.match(attach, /verifyCareFile\(prepared\.id\)/);
  assert.doesNotMatch(attach, /care_confirm_attachment/);
  assert.match(
    source,
    /functions\.invoke\("care-attachments", \{\s*body: \{ action: "verify", attachment_id: attachmentId \},?\s*\}\)/,
  );
});

test("every new error code reads well in both languages, with the reason for a refused file", () => {
  const migration = read("supabase/migrations/20261220210000_care_attachment_verification.sql");
  const codes = new Set([...migration.matchAll(/'(care_[a-z_]+)'/g)].map(([, code]) => code));
  for (const code of [...codes, "care_attachment_rejected", "care_attachment_check_failed"]) {
    const generic = careErrorMessage("care_unknown_code_for_test", "en");
    assert.notEqual(careErrorMessage(code, "en"), generic, `${code} has no English text`);
    assert.match(careErrorMessage(code, "ar"), /[\u0600-\u06FF]/, `${code} has no Arabic text`);
  }
});

test("a refused file says why, in both languages", async () => {
  const { careRejectedFileMessage } = await import("../src/dashboard/care/messages.ts");
  const reasons = [
    "signature_mismatch",
    "truncated",
    "too_large",
    "empty",
    "unsupported_type",
    "active_content",
    "size_mismatch",
  ];
  const texts = new Set();
  for (const reason of reasons) {
    const en = careRejectedFileMessage(reason, "en");
    texts.add(en);
    assert.match(careRejectedFileMessage(reason, "ar"), /[\u0600-\u06FF]/, reason);
  }
  assert.equal(texts.size, reasons.length, "each reason has its own text");
  assert.equal(
    careRejectedFileMessage("made_up", "en"),
    careErrorMessage("care_attachment_rejected", "en"),
  );
});
