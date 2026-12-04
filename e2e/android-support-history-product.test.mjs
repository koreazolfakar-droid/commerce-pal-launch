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

test("product page preserves the website WhatsApp shortcut and a separate native inquiry", () => {
  const detail = read("AndroidProductActivity.kt");
  const support = read("AndroidSupportChatActivity.kt");
  const smoke = readFileSync(new URL("../android/parity/smoke.sh", import.meta.url), "utf8");
  assert.ok(detail.includes('l("Ask us", "اسألنا"), ::ask'));
  assert.ok(detail.includes('openStoreWhatsApp(context, settings, message)'));
  assert.ok(detail.includes('TextButton(onClick = openNativeInquiry)'));
  assert.ok(detail.includes('askProduct(detail, selected)'));
  assert.ok(detail.includes('.putExtra("inquiryProductId", detail.id).putExtra("inquiryVariantId", variant?.id)'));
  assert.ok(support.includes('intent.getStringExtra("inquiryProductId")?.takeIf(NativeCatalog::validCategoryId)'));
  assert.ok(support.includes('SupportTextAttempt.prepare(draft, attempt, replyingTo?.id, attachedProduct, inquiryVariantId'));
  const tap = smoke.indexOf('native-inquiry-entry-ui.xml');
  const chat = smoke.indexOf('capture_native_destination AndroidSupportChatActivity native-inquiry-chat');
  const returned = smoke.indexOf('capture_native_destination AndroidProductActivity native-inquiry-return');
  assert.ok(tap >= 0 && tap < chat && chat < returned);
});
