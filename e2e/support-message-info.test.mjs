import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("message info is available from the accessible message context menu", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  assert.match(source, /data-testid="support-message-menu-info"/);
  assert.match(source, /setInfoMessageId\(current => current === message\.id \? null : message\.id\)/);
  assert.match(source, /data-testid="support-message-info" role="region"/);
  assert.match(source, /<dt[^>]*>\{ar \? "وقت الإرسال" : "Sent"\}<\/dt>/);
});

test("message info exposes only sender and delivery metadata, never message plaintext", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  const start = source.indexOf('data-testid="support-message-info"');
  assert.notEqual(start, -1);
  const end = source.indexOf("</div>}", start);
  const panel = source.slice(start, end);
  assert.match(panel, /message\.created_at/);
  assert.match(panel, /message\.delivered_at/);
  assert.match(panel, /message\.read_at/);
  assert.doesNotMatch(panel, /message\.body|copyText|display\.body/);
});

test("switching conversations clears the open message info panel", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  assert.match(source, /setInfoMessageId\(null\).*\[customerId, viewerId, sender\]/);
});

test("message info has a keyboard- and screen-reader-accessible close control", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  assert.match(source, /data-testid="support-message-info-close"/);
  assert.match(source, /aria-label=\{ar \? "إغلاق معلومات الرسالة" : "Close message info"\}/);
  assert.match(source, /onClick=\{\(\) => setInfoMessageId\(null\)\}/);
});

test("message info closes on Escape while the panel is open", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!infoMessageId\) return;[\s\S]*event\.key === "Escape"[\s\S]*setInfoMessageId\(null\)/);
  assert.match(source, /addEventListener\("keydown", dismissOnEscape\)/);
  assert.match(source, /removeEventListener\("keydown", dismissOnEscape\)/);
});

test("dismissing message info restores focus to its message actions trigger", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  assert.match(source, /infoTriggerRef = useRef<HTMLButtonElement \| null>\(null\)/);
  assert.match(source, /onClick=\{event => \{ infoTriggerRef\.current = event\.currentTarget; \}\}/);
  assert.match(source, /const closeMessageInfo = useCallback\(\(\) => \{[\s\S]*trigger\?\.isConnected[\s\S]*trigger\.focus\(\)/);
  assert.match(source, /if \(event\.key === "Escape"\) closeMessageInfo\(\)/);
  assert.match(source, /onClick=\{closeMessageInfo\}/);
  assert.match(source, /infoTriggerRef\.current = null;[\s\S]*\[customerId, viewerId, sender\]/);
});
