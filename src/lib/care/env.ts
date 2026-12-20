// Build-time Care switches for the browser bundle.

/** On only when exactly "true": production shoppers see nothing of Care otherwise. */
export const CARE_PORTAL_BUILD_ENABLED = import.meta.env.VITE_CARE_PORTAL_ENABLED === "true";

/** Turnstile site key for Care guest requests; falls back to the store's key. */
export const careTurnstileSiteKey = String(
  import.meta.env.VITE_CARE_TURNSTILE_SITE_KEY || import.meta.env.VITE_TURNSTILE_SITE_KEY || "",
).trim();
