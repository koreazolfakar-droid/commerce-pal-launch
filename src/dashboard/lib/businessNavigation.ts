export const BUSINESS_CHAT_PATH = "/dashboard/business-chat";
const KEY = "space-call:business-login-return";
const TTL = 15 * 60 * 1000;

// A fixed, local navigation destination only, never an arbitrary URL or auth proof.
export function rememberBusinessDestination() {
  if (typeof window === "undefined" || window.location.pathname.replace(/\/$/, "") !== BUSINESS_CHAT_PATH) return;
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* optional navigation state */ }
}
export function consumeBusinessDestination() {
  if (typeof window === "undefined") return "/dashboard";
  try {
    const value = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    const age = Date.now() - Number(value);
    if (value && age >= 0 && age <= TTL) return BUSINESS_CHAT_PATH;
  } catch { /* default destination */ }
  return "/dashboard";
}
