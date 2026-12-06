import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = path => readFileSync(new URL("../android/app/src/main/" + path, import.meta.url), "utf8");

test("the native guest account uses a bottom sheet but retains existing Google authentication and chat return", () => {
  const account = read("kotlin/store/spacecallapp/app/AndroidAccountActivity.kt");
  assert.match(account, /if \(account == null\) \{\s*GuestSignInSheet\(/);
  assert.match(account, /\.setNonce\(AndroidAuthPolicy.hashNonce\(nonce\)\)/);
  assert.match(account, /api.signIn\(idToken, nonce, trace\)/);
  assert.match(account, /AppCustomerSession.accept\(verified\)/);
  assert.match(account, /if \(intent.getBooleanExtra\("returnToSupportChat", false\)\) finish\(\)/);
  assert.doesNotMatch(account, /\/otp|sendPhoneCode|verifyPhoneCode/);
});

test("the sign-in presentation supports cancel and accessible errors but no unverified sign-in action", () => {
  const sheet = read("kotlin/store/spacecallapp/app/GuestSignInSheet.kt");
  assert.match(sheet, /ModalBottomSheet\(/);
  assert.match(sheet, /onDismissRequest = \{ if \(!busy\) onClose\(\) \}/);
  assert.match(sheet, /enabled = enabled && !busy/);
  assert.match(sheet, /LiveRegionMode.Polite/);
  assert.doesNotMatch(sheet, /Continue with phone|WebView/);
  const manifest = read("AndroidManifest.xml");
  assert.match(manifest, /android:name="\.AndroidAccountActivity"\s+android:exported="false"\s+android:theme="@style\/Theme.SpaceCall.Account"/);
});

test("support and account have separate bilingual entry copy without changing the auth choices", () => {
  const sheet = read("kotlin/store/spacecallapp/app/GuestSignInSheet.kt");
  const account = read("kotlin/store/spacecallapp/app/AndroidAccountActivity.kt");
  const chat = read("kotlin/store/spacecallapp/app/AndroidSupportChatActivity.kt");
  assert.match(account, /fromSupport = intent.getBooleanExtra\("returnToSupportChat", false\)/);
  assert.match(chat, /FLAG_SECURE/);
  assert.match(chat, /putExtra\("returnToSupportChat", true\)/);
  assert.match(sheet, /if \(fromSupport\) l\("Sign in to contact support", "سجّل الدخول للتواصل مع الدعم"\)/);
  assert.match(sheet, /else l\("Welcome to Space Call", "مرحبًا بك في Space Call"\)/);
  for (const text of ["Continue with Google", "Sign in with Google in browser"]) assert.ok(sheet.includes(text));
});
