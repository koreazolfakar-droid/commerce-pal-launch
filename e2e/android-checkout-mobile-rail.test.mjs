import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const kotlin = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/CheckoutScreen.kt", "utf8");

test("native checkout keeps a labelled verified total outside the accessible confirmation button", () => {
  const rail = kotlin.split("// Keep the mobile checkout action")[1].split("private fun CheckoutSection")[0];
  assert.match(rail, /summary\?\.takeUnless \{ waitingForRetry \}/);
  assert.match(rail, /StorefrontActionPanel \{[\s\S]*CheckoutTotalRow\(l\("Total to pay", "المبلغ المطلوب"\), actionTotal, total = true\)[\s\S]*StorefrontPrimaryAction\(label/);
  assert.doesNotMatch(rail.split("StorefrontPrimaryAction(label")[1], /actionTotal/);
  assert.match(rail, /summary != null && items.size == lines.size && canPay/);
  assert.match(rail, /if \(account == null\) \{\s+signIn\(\)/);
});

test("checkout field labels and required marks align and preserve localized accessible names", () => {
  const field = kotlin.split("private fun CheckoutField(")[1].split("private fun CheckoutPaymentOption(")[0];
  assert.match(field, /Text\(buildAnnotatedString[\s\S]*append\(label.removeSuffix\(" \*"\)\)/);
  assert.match(field, /contentDescription = label/);
  assert.match(field, /KeyboardType.Phone\) TextDirection.Ltr/);
  assert.doesNotMatch(field, /icon\?\.let/);
});


test("checkout uses shared reading sizes and checks actual field focus without invoking sign-in", () => {
  const field = kotlin.split("private fun CheckoutField(")[1].split("private fun CheckoutPaymentOption(")[0];
  assert.match(field, /typography\.bodyLarge/);
  assert.match(field, /heightIn\(min = StorefrontLayout\.minTouch\)/);
  const smoke = readFileSync("android/parity/smoke.sh", "utf8");
  const keyboard = smoke.split("# Focus only a local field")[1].split("KEYCODE_BACK")[0];
  assert.match(keyboard, /tap_owned_node .*'Full name \*'/);
  assert.match(keyboard, /check-filled-checkout\.py" --ime/);
  assert.doesNotMatch(keyboard, /tap_owned_node.*'Sign in to confirm order'/);
});
