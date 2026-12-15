import test from "node:test";
import assert from "node:assert/strict";
import { copyVisibleSupportMessageText } from "../src/components/support/supportMessageActions.js";

test("copy action writes exactly the visible message text without trimming it", async () => {
  const writes = [];
  const clipboard = { writeText: async value => { writes.push(value); } };
  assert.equal(await copyVisibleSupportMessageText("  visible reply  ", clipboard), true);
  assert.deepEqual(writes, ["  visible reply  "]);
});

test("copy action refuses empty or whitespace-only content without touching clipboard", async () => {
  let calls = 0;
  const clipboard = { writeText: async () => { calls += 1; } };
  assert.equal(await copyVisibleSupportMessageText("", clipboard), false);
  assert.equal(await copyVisibleSupportMessageText(" \n\t ", clipboard), false);
  assert.equal(calls, 0);
});

test("copy action fails closed when clipboard access is unavailable", async () => {
  assert.equal(await copyVisibleSupportMessageText("visible text", undefined), false);
  assert.equal(await copyVisibleSupportMessageText("visible text", {}), false);
  assert.equal(await copyVisibleSupportMessageText("visible text", { writeText: true }), false);
});

test("copy action propagates clipboard permission failures instead of reporting success", async () => {
  const failure = new Error("clipboard permission denied");
  await assert.rejects(
    copyVisibleSupportMessageText("visible text", { writeText: async () => { throw failure; } }),
    error => error === failure,
  );
});

test("copy action preserves Arabic RTL text, emoji, line breaks and bidi marks exactly", async () => {
  const visible = "\u200fمرحباً 👋\n\u2067طلبك #123\u2069\nتم الاستلام";
  let copied;
  assert.equal(await copyVisibleSupportMessageText(visible, {
    async writeText(value) { copied = value; },
  }), true);
  assert.equal(copied, visible);
});
