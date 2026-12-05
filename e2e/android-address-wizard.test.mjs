import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const native = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/NativeAddressDialog.kt", "utf8");
const web = readFileSync("src/components/customer-account/CustomerAddressHub.tsx", "utf8");

test("address wizard progresses from confirmed location to type selection to details", () => {
  for (const [en, ar] of [["Confirm delivery location", "تأكيد موقع التوصيل"],
    ["Choose your address type", "اختر نوع العنوان"], ["Complete your address details", "أكمل تفاصيل العنوان"]]) {
    for (const label of [en, ar]) assert.ok(native.includes(label) && web.includes(label));
  }
  assert.match(native, /enabled = coordinates != null && !locating, onClick = [{] step = AddressStep.TYPE/);
  assert.match(native, /OutlinedCard[(]onClick = [{] type = value; step = AddressStep.DETAILS/);
  assert.match(native, /if [(]step == AddressStep.DETAILS[)] Button/);
  assert.match(native, /NativeAddressApi.saveNew[(]session, id, pending[)]/);
  assert.doesNotMatch(native, /rememberSaveable|WebView/);
});
