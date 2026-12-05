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

test("wizard instrumentation is a required separate test APK with no network mutation", () => {
  const workflow = readFileSync(".github/workflows/android-storefront-ci.yml", "utf8");
  const runner = readFileSync("android/app/src/androidTest/kotlin/store/spacecallapp/app/AddressWizardInstrumentation.kt", "utf8");
  const script = readFileSync("android/parity/address-wizard-instrumentation.sh", "utf8");
  assert.match(workflow, /:app:assembleDebugAndroidTest/);
  assert.match(workflow, /bash android\/parity\/address-wizard-instrumentation\.sh \|\| wizard_status=\$\?; smoke_status=0; bash android\/parity\/smoke\.sh/);
  assert.match(workflow, /test "\$wizard_status" -eq 0 && test "\$smoke_status" -eq 0/);
  assert.match(script, /INSTRUMENTATION_CODE: -1/);
  assert.match(script, /address_wizard=PASS:/);
  assert.match(runner, /AppCustomerSession\.state\.value == null/);
  assert.match(runner, /FLAG_RETRIEVE_INTERACTIVE_WINDOWS/);
  assert.match(runner, /ACTION_SET_TEXT/);
  assert.doesNotMatch(runner, /NativeAddressApi|CustomerStoreApi|https?:/);
});

test("wizard text entry uses stable input-node IDs, not painted labels", () => {
  const runner = readFileSync("android/app/src/androidTest/kotlin/store/spacecallapp/app/AddressWizardInstrumentation.kt", "utf8");
  assert.match(native, /testTagsAsResourceId = true/);
  assert.match(native, /modifier[.]testTag[(]it[)]/);
  assert.match(runner, /FLAG_REPORT_VIEW_IDS/);
  assert.match(runner, /it[.]viewIdResourceName == id && it[.]isEditable && it[.]isEnabled/);
  for (const id of ["latitude", "longitude", "nickname", "street", "phone"]) {
    assert.ok(native.includes(`fieldId = "address_${id}"`));
    assert.ok(runner.includes(`edit("address_${id}",`));
  }
});

test("isolated address runner wakes its emulator before requiring the native window", () => {
  const script = readFileSync("android/parity/address-wizard-instrumentation.sh", "utf8");
  const runner = readFileSync("android/app/src/androidTest/kotlin/store/spacecallapp/app/AddressWizardInstrumentation.kt", "utf8");
  assert.match(script, /KEYCODE_WAKEUP\nadb shell wm dismiss-keyguard\ntimeout 100s adb shell am instrument/);
  assert.match(runner, /check\(power\.isInteractive && !keyguard\.isKeyguardLocked\)/);
  assert.match(runner, /address_wizard_windows/);
  assert.match(runner, /applicationRoots \+ listOfNotNull\(uiAutomation\.rootInActiveWindow\)/);
  assert.doesNotMatch(runner, /window\.title|address_wizard.*\.text/);
});

test("isolated address test distinguishes form entry, enabled Save and callback completion", () => {
  const runner = readFileSync("android/app/src/androidTest/kotlin/store/spacecallapp/app/AddressWizardInstrumentation.kt", "utf8");
  for (const stage of ["enter address nickname", "enter address street", "enter address phone",
    "wait for enabled save", "tap save", "wait for isolated callback", "verify isolated callback values"]) {
    assert.ok(runner.includes(`stage = "${stage}"`));
  }
  assert.match(runner, /check\(!unfilled\.isEnabled \|\| !unfilled\.isClickable\)/);
  assert.match(runner, /if \(verify\) awaitNode\(scroll = false\)/);
  assert.match(runner, /successfulSaves\.get\(\) == 1 && AppCustomerSession\.state\.value == null/);
});
