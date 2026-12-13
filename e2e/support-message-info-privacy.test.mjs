import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("message info exposes delivery metadata without rendering message content or customer PII", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  const start = source.indexOf('data-testid="support-message-info"');
  assert.notEqual(start, -1, "message info region must remain available");
  const end = source.indexOf("</div>}", start);
  assert.ok(end > start, "message info region must have a bounded container");
  const info = source.slice(start, end);

  assert.match(info, /role="region"/);
  assert.match(info, /message\.sender/);
  assert.match(info, /message\.created_at/);
  assert.match(info, /message\.delivered_at/);
  assert.match(info, /message\.read_at/);
  assert.doesNotMatch(info, /message\.(body|phone|email|address)/);
  assert.doesNotMatch(info, /console\.(log|info|debug)/);
});

test("delivery and read timestamps in message info are shown only for the current viewer's messages", async () => {
  const source = await readFile(new URL("../src/components/support/SupportThread.tsx", import.meta.url), "utf8");
  const start = source.indexOf('data-testid="support-message-info"');
  const end = source.indexOf("</div>}", start);
  const info = source.slice(start, end);
  assert.match(info, /\{mine && <><dt[^]*?message\.delivered_at[^]*?message\.read_at/);
});
