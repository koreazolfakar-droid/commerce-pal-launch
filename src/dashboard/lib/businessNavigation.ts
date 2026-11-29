export const BUSINESS_CHAT_PATH = "/dashboard/business-chat";
export const BUSINESS_CONNECT_PATH = "/dashboard/business-connect";
const KEY = "space-call:business-login-return";
const PAIR = "space-call:business-pair-v1";
const TTL = 5 * 60 * 1000;
export type BusinessConnectRequest = { state: string; publicKey: string; created: number };
const b64 = /^[A-Za-z0-9_-]+$/;

export function captureBusinessConnect() {
  if (typeof window === "undefined" || window.location.pathname.replace(/\/$/, "") !== BUSINESS_CONNECT_PATH) return;
  const params = new URLSearchParams(window.location.hash.slice(1));
  const state = params.get("state") || "";
  const publicKey = params.get("key") || "";
  if (!state && !publicKey) return;
  try {
    sessionStorage.removeItem(PAIR);
    if (state.length === 43 && b64.test(state) && publicKey.length >= 350 && publicKey.length <= 650 && b64.test(publicKey)) {
      sessionStorage.setItem(PAIR, JSON.stringify({state, publicKey, created: Date.now()}));
      rememberBusinessDestination();
    }
    // Neither access tokens nor private keys are ever present in the browser URL.
    history.replaceState(history.state, "", window.location.pathname + window.location.search);
  } catch { /* fail closed when browser storage is unavailable */ }
}
export function getBusinessConnect(): BusinessConnectRequest | null {
  if (typeof window === "undefined") return null;
  try {
    const value = JSON.parse(sessionStorage.getItem(PAIR) || "null") as BusinessConnectRequest | null;
    if (value && Date.now() >= value.created && Date.now() - value.created <= TTL &&
        value.state.length === 43 && b64.test(value.state) && value.publicKey.length >= 350 &&
        value.publicKey.length <= 650 && b64.test(value.publicKey)) return value;
  } catch { /* invalid request */ }
  return null;
}
export function clearBusinessConnect() {
  try { sessionStorage.removeItem(PAIR); } catch { /* no persistent secrets */ }
}
export function rememberBusinessDestination() {
  if (typeof window === "undefined") return;
  const path = window.location.pathname.replace(/\/$/, "");
  if (path !== BUSINESS_CHAT_PATH && path !== BUSINESS_CONNECT_PATH) return;
  try { sessionStorage.setItem(KEY, JSON.stringify({path, time: Date.now()})); } catch { /* optional navigation */ }
}
export function consumeBusinessDestination() {
  if (typeof window === "undefined") return "/dashboard";
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) || "null") as {path: string; time: number} | null;
    sessionStorage.removeItem(KEY);
    const age = Date.now() - (value?.time ?? 0);
    // An expired pairing must still end on the dedicated explanation screen,
    // never on the ordinary admin homepage. Approval independently enforces TTL.
    if (value?.path === BUSINESS_CONNECT_PATH && age >= 0) return BUSINESS_CONNECT_PATH;
    if (value?.path === BUSINESS_CHAT_PATH && age >= 0 && age <= TTL) return BUSINESS_CHAT_PATH;
  } catch { /* default destination */ }
  return "/dashboard";
}
