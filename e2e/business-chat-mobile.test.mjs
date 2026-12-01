import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("native transport stays behind authenticated existing RPC boundaries", () => {
  const api = read("android-business/app/src/main/java/store/spacecallapp/business/SupportApi.kt");
  assert.match(api, /list_store_support_inbox/);
  assert.match(api, /read_store_support_messages_v2/);
  assert.match(api, /send_store_support_message/);
  assert.match(api, /instanceFollowRedirects = false/);
  const screen = read("android-business/app/src/main/java/store/spacecallapp/business/MainActivity.kt");
  assert.doesNotMatch(screen, /demoInbox|\/dashboard\/business-chat|WebView/);
  assert.match(screen, /api\.thread/);
  assert.match(screen, /api\.send/);
});
test("browser is only the protected pairing approval with existing MFA and one-time request", () => {
  assert.match(read("src/dashboard/AppMount.tsx"), /<Auth0DashboardSecurity>/);
  assert.match(read("src/dashboard/App.tsx"), /<Route component=\{DashboardGate\}/);
  const page = read("src/dashboard/pages/BusinessConnectPage.tsx");
  assert.match(page, /status.currentLevel !== "aal2"/);
  assert.match(page, /getUser\(session.access_token\)/);
  assert.match(page, /AES-GCM/);
  assert.match(page, /RSA-OAEP/);
  assert.doesNotMatch(page, /session\.refresh_token/);
  const pair = read("android-business/app/src/main/java/store/spacecallapp/business/Pairing.kt");
  assert.match(pair, /state/);
  assert.match(pair, /deadline/);
});

test("Android checks deployed capability before opening any verification browser", () => {
  const screen = read("android-business/app/src/main/java/store/spacecallapp/business/MainActivity.kt");
  assert.match(screen, /if \(!BusinessAvailability.ready\(\)\)/);
  const availability = read("android-business/app/src/main/java/store/spacecallapp/business/BusinessAvailability.kt");
  assert.match(availability, /instanceFollowRedirects = false/);
  assert.equal(JSON.parse(read("public/.well-known/space-call-business.json")).enabled, false);
  assert.match(read("src/dashboard/lib/businessNavigation.ts"), /value\?\.path === BUSINESS_CONNECT_PATH/);
});

test("experimental token approval remains unreachable until a reviewed rollout", () => {
  const page = read("src/dashboard/pages/BusinessConnectPage.tsx");
  assert.match(page, /BUSINESS_PAIRING_ENABLED: boolean = false/);
  assert.match(page, /if \(!BUSINESS_PAIRING_ENABLED\) return/);
  assert.match(page, /if \(!BUSINESS_PAIRING_ENABLED \|\| !request/);
});

test("standalone Android app reuses staff Messages behind verified origin", () => {
  const page = read("src/dashboard/pages/BusinessChatPage.tsx");
  assert.match(page, /import SupportMessagesPage from/);
  assert.match(page, /<SupportMessagesPage\s*\/>/);
  const app = read("src/dashboard/App.tsx");
  assert.match(app, /data-business-standalone="true"/);
  assert.match(app, /getDashboardMfaStatus/);
  const launcher = read("android-business/app/src/main/java/store/spacecallapp/business/BusinessLauncherActivity.kt");
  assert.match(launcher, /RELATION_HANDLE_ALL_URLS/);
  assert.match(launcher, /TrustedWebActivityIntentBuilder\(messages\)/);
  assert.match(launcher, /if \(!result\)/);
  const manifest = read("android-business/app/src/main/AndroidManifest.xml");
  assert.match(manifest, /\.BusinessLauncherActivity/);
  assert.match(manifest, /\.MainActivity" android:exported="false"/);
});
