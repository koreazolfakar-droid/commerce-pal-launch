import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const kotlin = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/CheckoutScreen.kt", "utf8");

test("native checkout keeps a labelled verified total outside the accessible confirmation button", () => {
  const rail = kotlin.split("// Keep the mobile checkout action")[1].split("private fun CheckoutSection")[0];
  assert.match(rail, /summary\?\.takeUnless \{ waitingForRetry \}/);
  assert.match(rail, /StorefrontActionPanel \{[\s\S]*CheckoutTotalRow\(l\("Total to pay", "المبلغ المطلوب"\), actionTotal, total = true\)[\s\S]*Button\(onClick/);
  assert.doesNotMatch(rail.split("Button(onClick")[1], /actionTotal/);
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
