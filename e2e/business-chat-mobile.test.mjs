import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("business chat stays behind the dashboard gate and uses existing support RPC client", () => {
  const app = read("src/dashboard/App.tsx");
  const mount = read("src/dashboard/AppMount.tsx");
  const page = read("src/dashboard/pages/BusinessChatPage.tsx");
  assert.match(app, /<Route component=\{DashboardGate\}/);
  assert.match(app, /if \(route === BUSINESS_CHAT_PATH\)/);
  assert.match(mount, /<Auth0DashboardSecurity>/);
  assert.match(page, /loadSupportInbox/);
  assert.match(page, /loadSupportCustomerProfiles/);
  assert.match(page, /<SupportThread[^>]+sender="support"/);
});
test("business login return is fixed and Android opens only the first-party chat route", () => {
  const navigation = read("src/dashboard/lib/businessNavigation.ts");
  const activity = read("android-business/app/src/main/java/store/spacecallapp/business/MainActivity.kt");
  assert.match(navigation, /BUSINESS_CHAT_PATH = "\/dashboard\/business-chat"/);
  assert.match(navigation, /sessionStorage\.removeItem\(KEY\)/);
  assert.match(activity, /CustomTabsIntent/);
  assert.match(activity, /https:\/\/www\.spacecallapp\.store\/dashboard\/business-chat/);
  assert.doesNotMatch(activity, /WebView|service_role/);
});
