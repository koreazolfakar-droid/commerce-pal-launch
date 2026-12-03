import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
const read = path => readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

test("the native app uses a required checked-in public Google Web client even with no CI variables", () => {
  const gradle = read("android/app/build.gradle");
  assert.ok(gradle.includes('rootProject.file("config/google-web-client-id.txt")'), "generic builds still turn Google sign-in off");
  const id = read("android/config/google-web-client-id.txt");
  assert.match(id, /^[0-9]{6,24}-[A-Za-z0-9_-]{3,100}\.apps\.googleusercontent\.com\n$/);
  assert.match(gradle, /buildConfigField "String", "GOOGLE_WEB_CLIENT_ID"/);
  assert.doesNotMatch(gradle, /googleWebClientId = .*\?: ""/);
  const ci = read(".github/workflows/android-storefront-ci.yml");
  assert.doesNotMatch(ci, /vars\.SPACE_CALL_GOOGLE_WEB_CLIENT_ID/);
  assert.match(ci, /apksigner" verify --verbose --print-certs/);
});
