// Account-free reachability check for the two existing public sign-in endpoints.
// Do not follow Google, exchange a code, or record raw URLs, state or responses.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const relay = "https://www.spacecallapp.store/auth/android";
const auth = "https://rtwyankpxtffqqrasyzw.supabase.co/auth/v1";
const packageId = "store.spacecallapp.app.debug";
const webClient = readFileSync(new URL("../config/google-web-client-id.txt", import.meta.url), "utf8").trim();

function requireCheck(condition, message) {
  if (!condition) throw new Error(message);
}

export async function googleBrowserPreflight(fetcher = fetch) {
  const get = (url) => fetcher(url, { redirect: "manual", signal: AbortSignal.timeout(20000) });
  const noStore = (r) => /\bno-store\b/i.test(r.headers.get("cache-control") ?? "");
  const probe = await get(relay + "?probe=1");
  requireCheck(probe.status === 204 && probe.headers.get("x-spacecall-android-auth") === "1" &&
    noStore(probe), "The Android return endpoint is not ready.");

  const state = randomBytes(32).toString("hex");
  const params = new URLSearchParams({ app_state: state, build: "debug", lang: "en" });
  const returnTo = relay + "?" + params;
  const challenge = createHash("sha256").update(randomBytes(32).toString("hex"), "ascii").digest("base64url");
  const request = new URLSearchParams({ provider: "google", redirect_to: returnTo,
    code_challenge: challenge, code_challenge_method: "s256" });
  const authorize = await get(auth + "/authorize?" + request);
  let target;
  try { target = new URL(authorize.headers.get("location")); } catch { /* safe failure below */ }
  requireCheck([302, 303].includes(authorize.status) && target?.origin === "https://accounts.google.com" &&
    target.pathname === "/o/oauth2/v2/auth" && target.searchParams.get("client_id") === webClient &&
    target.searchParams.get("redirect_uri") === auth + "/callback" &&
    target.searchParams.get("response_type") === "code", "The store did not offer its expected Google authorization redirect.");

  const cancelled = await get(returnTo + "&error=access_denied");
  requireCheck(cancelled.status === 200 && noStore(cancelled), "The browser cancellation page is unavailable.");
  const handoffs = [...(await cancelled.text()).matchAll(/href="(intent:[^"]+)"/g)].map(([, href]) => href);
  const expected = "intent://auth/callback?app_state=" + state +
    "&amp;error=cancelled#Intent;scheme=" + packageId + ";package=" + packageId + ";end";
  requireCheck(handoffs.length === 1 && handoffs[0] === expected, "The browser cancellation page did not target the debug app.");
  return ["Relay ready", "Google redirect verified", "Cancellation handoff verified"];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    for (const step of await googleBrowserPreflight()) console.log(step);
    console.log("No Google account was used; Android return and sign-in were not exercised.");
  } catch (error) {
    const safe = new Set(["The Android return endpoint is not ready.",
      "The store did not offer its expected Google authorization redirect.",
      "The browser cancellation page is unavailable.", "The browser cancellation page did not target the debug app."]);
    console.error(safe.has(error?.message) ? error.message : "The public browser sign-in preflight could not reach an endpoint.");
    process.exitCode = 1;
  }
}
