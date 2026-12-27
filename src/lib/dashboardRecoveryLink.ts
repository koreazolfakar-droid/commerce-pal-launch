/** The emailed password link lands here; it is not a store Google sign-in callback. */
export function isDashboardRecoveryPage(): boolean {
  if (typeof window === "undefined") return false;
  const { pathname, search } = window.location;
  return (
    pathname.replace(/\/+$/, "") === "/dashboard/login" &&
    new URLSearchParams(search).get("mode") === "recovery"
  );
}

/** The one-time code of the link, `code: null` when Auth rejected the link, or null without one. */
export function readDashboardRecoveryLink(): { code: string | null } | null {
  if (!isDashboardRecoveryPage()) return null;
  const query = new URLSearchParams(window.location.search);
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  if (query.has("error") || fragment.has("error")) return { code: null };
  const code = query.get("code");
  return code ? { code } : null;
}

/** Drops the used code or error from the address bar and the browser history. */
export function clearDashboardRecoveryLink() {
  window.history.replaceState(window.history.state, "", "/dashboard/login?mode=recovery");
}
