import assert from "node:assert/strict";
import { test } from "node:test";
import { androidAuthRelay } from "../src/lib/android-auth-relay.mjs";

const endpoint = "https://www.spacecallapp.store/auth/android";
const code = "7b17d94d-b073-454a-9a84-0f4a999ce4de";
const state = "7".repeat(64);

test("the canonical return advertises readiness without a session or redirects", async () => {
  const probe = androidAuthRelay(new Request(endpoint + "?probe=1"));
  assert.equal(probe.status, 204);
  assert.equal(probe.headers.get("X-SpaceCall-Android-Auth"), "1");
  assert.equal(probe.headers.get("Referrer-Policy"), "no-referrer");
  assert.match(probe.headers.get("Cache-Control"), /no-store/);
  assert.equal(await probe.text(), "");
  assert.equal(androidAuthRelay(new Request(endpoint + "/other")), null);
  assert.equal(androidAuthRelay(new Request("https://app.spacecallapp.store/auth/android")), null);
});

test("returns only a bound code and state to each known application package", async () => {
  for (const [build, scheme] of [["debug", "store.spacecallapp.app.debug"], ["release", "store.spacecallapp.app"]]) {
    const result = androidAuthRelay(new Request(`${endpoint}?app_state=${state}&code=${code}&build=${build}&lang=ar`));
    assert.equal(result.status, 200);
    const html = await result.text();
    assert.ok(html.includes(`intent://auth/callback?app_state=${state}&amp;code=${code}#Intent;scheme=${scheme};package=${scheme};end`));
    assert.match(html, /lang="ar" dir="rtl"/);
    assert.doesNotMatch(html, /<script|access_token/);
  }
});

test("does not reflect diagnostics, duplicate values, tokens or other application targets", async () => {
  const target = `${endpoint}?app_state=${state}&build=debug`;
  const cancelled = await androidAuthRelay(new Request(target + "&error=access_denied&error_description=private")).text();
  assert.match(cancelled, /error=cancelled/);
  assert.doesNotMatch(cancelled, /private|access_denied/);
  for (const input of [
    target + "&code=%22%3E",
    target + "&access_token=opaque",
    target + "&app_state=" + state,
    target + "&code=" + code + "&code=" + code,
    target.replace("build=debug", "build=other"),
  ]) {
    const result = androidAuthRelay(new Request(input));
    assert.equal(result.status, 400);
    assert.doesNotMatch(await result.text(), /intent:\/\//);
  }
  assert.equal(androidAuthRelay(new Request(target, { method: "POST" })).status, 405);
});
