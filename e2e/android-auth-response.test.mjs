import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";

const read = name => readFileSync(new URL(`../android/app/src/main/kotlin/store/spacecallapp/app/${name}.kt`,import.meta.url),"utf8");
test("Supabase Auth machine-readable errors map to safe diagnostics without changing commerce errors", () => {
  const api = read("CustomerStoreApi");
  assert.ok(api.includes('path.startsWith("/auth/v1/")'), "Auth errors are not decoded separately");
  assert.match(api, /AndroidAuthPolicy\.authResponseCode\(status,/);
  assert.match(api, /payload\?\.optString\("code"\)/);
  assert.match(api, /getHeaderField\("x-sb-error-code"\)/);
  assert.doesNotMatch(api, /getHeaderField\("x-sb-error-message"\)/);
  assert.match(api, /val code = payload\?\.errorCode\(\)/);
});
test("the token exchange still requires a server-confirmed customer identity", () => {
  const login = read("AndroidCustomerAuth");
  assert.match(login, /request\("\/user", "GET", bearer = token, trace = trace\)/);
  assert.match(login, /AndroidAuthPolicy\.confirmedCustomer\(/);
  assert.match(login, /customer\.optBoolean\("is_anonymous", false\)/);
  assert.match(login, /\.put\("nonce", rawNonce\)/);
});
