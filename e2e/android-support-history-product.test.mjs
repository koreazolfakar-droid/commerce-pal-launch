import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = name => readFileSync(new URL("../android/app/src/main/kotlin/store/spacecallapp/app/" + name, import.meta.url), "utf8");
test("history cursors stay inside authenticated RPC and support both directions", () => {
  const api = read("SupportChatHistory.kt");
  const screen = read("AndroidSupportChatActivity.kt");
  assert.ok(api.includes('payload.put("p_anchor_id", it.id)'));
  assert.ok(api.includes('setOf("older", "newer")'));
  assert.ok(api.includes('json.optBoolean("has_newer")'));
  assert.ok(screen.includes('SupportHistoryCursor("older", ready.messages.first().id)'));
  assert.ok(screen.includes('SupportHistoryCursor("newer", ready.messages.last().id)'));
});
test("historical cards only navigate native product handles with allowlisted public photos", () => {
  const card = read("SupportProductSnapshot.kt");
  const screen = read("AndroidSupportChatActivity.kt");
  assert.ok(card.includes("NativeProduct.safeHandle(handle)"));
  assert.ok(card.includes("NativeCatalog::allowedPhoto"));
  assert.ok(card.includes("At time of sending"));
  assert.ok(screen.includes('AndroidProductActivity::class.java).putExtra("productHandle", product.handle)'));
});
