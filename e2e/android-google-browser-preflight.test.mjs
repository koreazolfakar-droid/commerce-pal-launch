import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { googleBrowserPreflight } from "../android/parity/google-browser-preflight.mjs";

const audience = readFileSync(new URL("../android/config/google-web-client-id.txt", import.meta.url), "utf8").trim();
const callback = "https://rtwyankpxtffqqrasyzw.supabase.co/auth/v1/callback";
const app = "store.spacecallapp.app.debug";
function fixture({ ready = true, clientId = audience, packageId = app } = {}) {
  let call = 0;
  let state;
  return (raw, options) => {
    assert.equal(options.redirect, "manual");
    const url = new URL(raw);
    if (++call === 1) {
      assert.equal(url.search, "?probe=1");
      return new Response(null, { status: 204, headers: {
        "x-spacecall-android-auth": ready ? "1" : "0", "cache-control": "private, no-store" } });
    }
    if (call === 2) {
      assert.equal(url.pathname, "/auth/v1/authorize");
      const back = new URL(url.searchParams.get("redirect_to"));
      state = back.searchParams.get("app_state");
      assert.match(state, /^[0-9a-f]{64}$/);
      assert.equal(back.searchParams.get("build"), "debug");
      assert.equal(url.searchParams.get("code_challenge_method"), "s256");
      assert.match(url.searchParams.get("code_challenge"), /^[A-Za-z0-9_-]{43}$/);
      const query = new URLSearchParams({ client_id: clientId, redirect_uri: callback, response_type: "code" });
      return new Response(null, { status: 302, headers: { location: `https://accounts.google.com/o/oauth2/v2/auth?${query}` } });
    }
    assert.equal(call, 3);
    assert.equal(url.searchParams.get("app_state"), state);
    assert.equal(url.searchParams.get("error"), "access_denied");
    const href = `intent://auth/callback?app_state=${state}&amp;error=cancelled#Intent;scheme=${app};package=${packageId};end`;
    return new Response(`<a href="${href}">Cancel</a>`, { headers: { "cache-control": "no-store" } });
  };
}
test("public Google preflight checks readiness, Google redirect and cancellation without following links", async () => {
  assert.deepEqual(await googleBrowserPreflight(fixture()), ["Relay ready", "Google redirect verified", "Cancellation handoff verified"]);
});
test("public Google preflight rejects a false readiness, wrong OAuth audience or wrong app return", async () => {
  await assert.rejects(googleBrowserPreflight(fixture({ ready: false })), /return endpoint is not ready/);
  await assert.rejects(googleBrowserPreflight(fixture({ clientId: "other" })), /expected Google authorization redirect/);
  await assert.rejects(googleBrowserPreflight(fixture({ packageId: "other" })), /did not target the debug app/);
});
