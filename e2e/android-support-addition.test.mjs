import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
const read = name => readFileSync(new URL("../android/app/src/main/kotlin/store/spacecallapp/app/" + name, import.meta.url), "utf8");
test("native addition uses scoped RPC and fresh catalog quote; only staff can approve", () => {
  const api = read("SupportAdditionApi.kt");
  assert.match(api, /AppCustomerSession\.state\.value !== session/);
  assert.match(api, /AndroidProductDetail\.load\(NativeCatalog\(\), snapshot\.handle\)/);
  assert.match(api, /product\.id != snapshot\.productId/);
  assert.match(api, /p_expected_price/);
  assert.match(api, /p_expected_total/);
  assert.match(api, /request\(session, "request", payload\)/);
  assert.doesNotMatch(api, /request\(session, "(approve|reject)"/);
});
test("ambiguous requests retain same id and quote on retry", () => {
  const dialog = read("SupportAdditionDialog.kt");
  assert.match(dialog, /attempt \?: AdditionAttempt\(order, live, qty\)/);
  assert.match(dialog, /SupportAdditionApi\.submit\(session, pending\)/);
  assert.match(dialog, /staff approval/);
});

test("order-addition confirm observes session changes and revalidates when tapped", () => {
  const dialog = read("SupportAdditionDialog.kt");
  assert.match(dialog, /val activeSession by AppCustomerSession.state.collectAsStateWithLifecycle/);
  assert.match(dialog, /Button[(]enabled = !busy && live != null && order != null && activeSession === session/);
  assert.match(dialog, /AppCustomerSession.state.value !== session[)] return@Button/);
});

test("new addition is unavailable until the linked request list has been verified", () => {
  const chat = read("AndroidSupportChatActivity.kt");
  assert.match(chat, /var additionsReady by remember [{] mutableStateOf[(]false[)]/);
  assert.match(chat, /additions = result; additionsReady = true/);
  assert.match(chat, /linked.isEmpty[(][)] && additionsReady && snapshot.productId != null/);
  assert.ok(chat.indexOf("additionsReady = false", chat.indexOf("LaunchedEffect(account, additionsRevision)")) <
    chat.indexOf("SupportAdditionApi.list(account)"));
});
