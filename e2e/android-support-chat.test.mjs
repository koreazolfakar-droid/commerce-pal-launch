import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const native = "android/app/src/main/kotlin/store/spacecallapp/app/";
const api = read(native + "SupportChatHistory.kt");
const ui = read(native + "AndroidSupportChatActivity.kt");
const manifest = read("android/app/src/main/AndroidManifest.xml");
const backend = read("supabase/migrations/20261130090701_support_chat_v2_thread.sql");
test("customer chat reads only its verified session through the scoped read RPC", () => {
  assert.match(api, /\/rest\/v1\/rpc\/read_store_support_thread/);
  assert.match(api, /val customerId = session\.customerId/);
  assert.match(api, /session\.accessToken\(\).*throw/);
  assert.match(api, /optString\("customer_id"\) != customerId\) rejected\(\)/);
  assert.doesNotMatch(api, /send_store_support|\/rest\/v1\/store_support_messages/);
  assert.match(backend, /auth\.uid\(\) = p_customer_id and coalesce\(auth\.jwt\(\)->>'is_anonymous','false'\) <> 'true'/);
});
test("chat is internal, sign-in gated, and bounded to the current session", () => {
  assert.match(manifest, /<activity\s+android:name="\.AndroidSupportChatActivity"\s+android:exported="false"/);
  assert.match(ui, /collectAsStateWithLifecycle/);
  assert.match(ui, /FLAG_SECURE/);
  assert.match(ui, /if \(account == null\)/);
  assert.match(ui, /AndroidAccountActivity::class.java/);
  assert.match(ui, /else key\(account\)/);
  assert.doesNotMatch(ui, /End.to.End|E2EE|WebView/i);
  assert.match(read(native + "StorefrontScreenChrome.kt"), /fun chat\(\) = start\(AndroidSupportChatActivity::class.java\)/);
});

test("history refreshes only while the native conversation is foregrounded", () => {
  assert.match(ui, /repeatOnLifecycle\(Lifecycle\.State\.RESUMED\)/);
  assert.match(ui, /SupportChatHistoryApi\.latest\(account\)/);
  assert.match(ui, /AppCustomerSession\.state\.value !== account/);
  assert.match(ui, /catch \(e: CancellationException\) \{ throw e \}/);
  assert.doesNotMatch(ui, /send_store_support|rememberSaveable/);
});

test("signed-in text sends use the same idempotent customer RPC without exposing drafts", () => {
  const send = read(native + "SupportChatSend.kt");
  assert.match(send, /\/rest\/v1\/rpc\/send_store_support_thread_message/);
  assert.match(send, /AppCustomerSession\.state\.value !== session/);
  assert.match(send, /put\("p_customer_id", customerId\)[\s\S]*put\("p_viewer_id", customerId\)[\s\S]*put\("p_sender", "customer"\)/);
  assert.match(send, /put\("p_request_id", attempt\.requestId\)/);
  assert.match(ui, /SupportTextAttempt\.prepare\(draft, attempt, replyingTo\?\.id, attachedProduct,/);
  assert.match(ui, /SupportChatSendApi\.send\(account, pending\)[\s\S]*draft = ""[\s\S]*refresh\.trySend\(Unit\)/);
  assert.match(ui, /content\.imePadding\(\)/);
  assert.doesNotMatch(send, /Log\.|getSharedPreferences|\/rest\/v1\/store_support_messages/);
});

test("profile hub replaces the placeholder and routes its quick actions natively", () => {
  const account = read(native + "AndroidAccountActivity.kt");
  const profile = read(native + "CustomerProfileHome.kt");
  assert.match(account, /CustomerProfileHome\(ar = ar, email = account\.displayEmail/);
  assert.match(account, /onWishlist = .*AndroidWishlistActivity::class\.java/);
  assert.match(account, /onSupport = .*AndroidSupportChatActivity::class\.java/);
  assert.match(account, /onAddresses = \{ showAddresses = true \}/);
  assert.doesNotMatch(account, /Text\(l\("Signed in"/);
  assert.match(profile, /ProfileShortcut\(l\("My orders"/);
  assert.match(profile, /ProfileRow\(l\("Settings"/);
  assert.match(account, /onSettings = StorefrontScreenLinks\(this@AndroidAccountActivity, preference\)::settings/);
});

test("profile reads only its own contact fields, separately from sign-in identity", () => {
  const data = read(native + "CustomerProfileSummary.kt");
  const profile = read(native + "CustomerProfileHome.kt");
  assert.match(data, /AppCustomerSession\.state\.value !== session/);
  assert.match(data, /TABLE = "store_customer_profiles"/);
  assert.match(data, /CustomerStoreApi\.rows\(TABLE, session/);
  assert.match(data, /"user_id" to "eq\.\$id"/);
  assert.match(data, /row\.optString\("user_id"\) != id/);
  assert.doesNotMatch(data, /DELETE|Log\.|\/auth\/v1/);
  assert.match(profile, /Contact email[\s\S]*Sign-in email/);
});

test("native profile editing guards against overwriting the website or the account identity", () => {
  const data = read(native + "CustomerProfileSummary.kt");
  const profile = read(native + "CustomerProfileHome.kt");
  const schema = read("supabase/migrations/20260922210000_customer_profile_saved_addresses.sql");
  assert.match(data, /appendQueryParameter\("user_id", "eq\.\$id"\)/);
  assert.match(data, /appendQueryParameter\("updated_at", "eq\.\$\{previous\.version\}"\)/);
  assert.match(data, /if \(previous == null\) "POST" else "PATCH"/);
  assert.match(data, /resolution=ignore-duplicates,return=representation/);
  assert.match(data, /decode\(JSONArray\(result\), id\) \?: throw StoreApiError\("profile_changed"\)/);
  assert.match(profile, /onSave\(old, draft\)[\s\S]*onClose\(\)/);
  assert.match(schema, /create policy customer_profiles_owner_update\s+on public\.store_customer_profiles for update to authenticated\s+using \(\(select auth\.uid\(\)\) = user_id\)\s+with check \(\(select auth\.uid\(\)\) = user_id\);/i);
});

test("native replies use existing scoped reply IDs and bounded server-quoted previews", () => {
  const send = read(native + "SupportChatSend.kt");
  assert.match(send, /it\.body == body && it\.replyToId == target/);
  assert.match(send, /payload\.put\("p_reply_to_id", it\)/);
  assert.match(api, /optJSONObject\("reply_preview"\)[\s\S]*take\(161\)/);
  assert.match(ui, /replyingTo = message/);
  assert.match(ui, /Cancel reply/);
  assert.match(backend, /m\.id = p_reply_to_id and m\.customer_id = p_customer_id/);
});

test("delivery labels reflect only the server-provided receipt on the customer's own messages", () => {
  const delivery = read(native + "SupportDelivery.kt");
  const thread = read("src/components/support/SupportThread.tsx");
  assert.match(api, /SupportDelivery\.fromServer\(own, item\.opt\("delivered_at"\) as\? String, item\.opt\("read_at"\) as\? String\)/);
  assert.match(delivery, /if \(!own\) return null/);
  assert.match(delivery, /readAt[^\n]* -> READ[\s\S]*deliveredAt[^\n]* -> DELIVERED[\s\S]*else -> SENT/);
  for (const text of ["حُفظت الرسالة", "تم التسليم", "تمت القراءة"]) {
    assert.ok(ui.includes(text) && thread.includes(text));
  }
  assert.doesNotMatch(ui, /ack_support_messages/);
});
