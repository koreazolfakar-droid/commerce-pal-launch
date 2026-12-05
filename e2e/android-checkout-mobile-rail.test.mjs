import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("native sticky checkout rail follows the mobile breakpoint and preserves verified totals", () => {
  const web = readFileSync("src/components/CheckoutDetailsForm.tsx", "utf8");
  const kotlin = readFileSync("android/app/src/main/kotlin/store/spacecallapp/app/CheckoutScreen.kt", "utf8");
  const rail = kotlin.split("// Keep the mobile checkout action")[1].split("private fun checkoutFailure")[0];
  assert.match(web, /min-\[390px\]:min-h-14/);
  assert.match(web, /min-\[390px\]:inline-flex/);
  assert.match(rail, /maxWidth >= 390\.dp/);
  assert.match(rail, /if \(roomy\) 56\.dp else 52\.dp/);
  assert.match(rail, /if \(roomy && actionTotal != null\)/);
  assert.match(rail, /if \(!roomy && actionTotal != null\)[\s\S]*?stateDescription/);
  assert.match(rail, /summary\?\.takeUnless \{ waitingForRetry \}/);
  assert.match(rail, /summary != null && items.size == lines.size && canPay/);
  assert.match(rail, /if \(account == null\) \{\s+signIn\(\)/);
});
