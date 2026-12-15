import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { copyVisibleSupportMessageText } from "../src/components/support/supportMessageActions.js";

test("copies the exact visible text without transforming it", async () => {
  let copied;
  const visible = "Reply excerpt\n\nVisible customer text";
  const result = await copyVisibleSupportMessageText(visible, {
    async writeText(value) { copied = value; },
  });
  assert.equal(result, true);
  assert.equal(copied, visible);
});

test("does not call the clipboard for empty content or unsupported browsers", async () => {
  let calls = 0;
  const clipboard = { async writeText() { calls += 1; } };
  assert.equal(await copyVisibleSupportMessageText("  ", clipboard), false);
  assert.equal(await copyVisibleSupportMessageText("message", undefined), false);
  assert.equal(calls, 0);
});

test("surfaces clipboard failures to the caller", async () => {
  await assert.rejects(
    copyVisibleSupportMessageText("message", {
      async writeText() { throw new Error("permission denied"); },
    }),
    /permission denied/,
  );
});

test("support thread exposes an accessible copy action and local status only", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  assert.match(source, /data-testid="support-copy-message"/);
  assert.match(source, /data-testid="support-message-actions"/);
  assert.match(source, /data-testid="support-message-menu-reply"/);
  assert.match(source, /data-testid="support-message-menu-copy"/);
  assert.match(source, /aria-label=\{ar \? "نسخ نص الرسالة" : "Copy message text"\}/);
  assert.match(source, /copyVisibleSupportMessageText\(value\)/);
  assert.match(source, /role="status" aria-live="polite"/);
  assert.match(source, /setCopyMessageStatus\(""\).*\[customerId, viewerId, sender\]/);
});

test("structured message copy uses the decrypted presentation body, never the stored payload", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  const assignment = source.match(/const copyText = ([^;]+);/)?.[1];
  assert.ok(assignment, "copy text must have one explicit presentation source");
  assert.match(assignment, /display\.body/);
  assert.doesNotMatch(assignment, /message\.body|body_ciphertext|ciphertext/);
  assert.match(source, /copyVisibleSupportMessageText\(value\)/);
});
