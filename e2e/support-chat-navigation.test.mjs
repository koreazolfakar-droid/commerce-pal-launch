import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = () => readFile(new URL("../src/dashboard/pages/SupportMessagesPage.tsx", import.meta.url), "utf8");

test("mobile browser back returns from a selected support conversation to the inbox", async () => {
  const source = await read();
  assert.match(source, /window\\.history\\.pushState\\([\\s\\S]{0,300}supportConversation: customerId/);
  assert.match(source, /window\.addEventListener\("popstate", onPopState\)/);
  assert.match(source, /new URLSearchParams\(window\.location\.search\)\.get\("customer"\)/);
  assert.match(source, /selectedConversationRef\.current = next;\s*setSelected\(next\)/);
  assert.match(source, /onClick=\{returnToInbox\}/);
});

test("all inbox conversation entry points use the history-aware selector", async () => {
  const source = await read();
  assert.match(source, /selectConversation\(row\.customer_id\)/);
  assert.match(source, /selectConversation\(ids\[next\]\)/);
  assert.doesNotMatch(source, /setSelected\(row\.customer_id\)/);
  assert.doesNotMatch(source, /setSelected\(ids\[next\]\)/);
});
