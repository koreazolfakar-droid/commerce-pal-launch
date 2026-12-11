import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("support message context gesture opens the existing accessible action menu", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  const row = source.slice(source.indexOf('data-testid="support-date-divider"'), source.indexOf("onTouchStart={event"));
  assert.match(row, /onContextMenu=\{event =>/);
  assert.match(row, /target\.closest\("button, a, input, textarea, summary, video, audio, \[role=button\]"\)/);
  assert.match(row, /querySelector<HTMLButtonElement>\('\[data-testid="support-message-actions"\]'\)/);
  assert.match(row, /event\.preventDefault\(\)/);
  assert.match(row, /trigger\.click\(\)/);
  assert.doesNotMatch(row, /console\.(log|info|debug)/);
});

test("long-press gesture preserves the existing horizontal swipe-to-reply path", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  assert.match(source, /onTouchStart=\{event =>/);
  assert.match(source, /onTouchEnd=\{event =>/);
  assert.match(source, /if \(dx > 52 && dy < 30 && dx > dy \* 2\) quoteMessage\(message\)/);
});
