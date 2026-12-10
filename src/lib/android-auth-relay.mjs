const path = "/auth/android";
const origin = "https://www.spacecallapp.store";
const packages = new Map([
  ["debug", "store.spacecallapp.app.debug"],
  ["release", "store.spacecallapp.app"],
]);
const statePattern = /^[a-f0-9]{64}$/;
const codePattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

export function androidAuthRelay(request) {
  const url = new URL(request.url);
  if (url.pathname !== path || url.origin !== origin) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  }
  if (url.search === "?probe=1") {
    return new Response(null, { status: 204, headers: { ...headers, "X-SpaceCall-Android-Auth": "1" } });
  }

  const params = url.searchParams;
  const only = key => params.getAll(key).length === 1 ? params.get(key) : "";
  const state = only("app_state") ?? "";
  const scheme = packages.get(only("build"));
  const ar = only("lang") === "ar";
  const code = only("code") ?? "";
  // Only the app's one-time state and an authorization code enter the link.
  // No provider diagnostics, destinations, or session tokens appear in the page.
  const valid = url.search.length <= 2048 && scheme && statePattern.test(state)
    && params.getAll("code").length <= 1 && (!code || codePattern.test(code))
    && !params.has("access_token") && !params.has("refresh_token")
    && (!code || !params.has("error"));
  const handoff = valid
    ? "intent://auth/callback?app_state=" + state + (code ? "&amp;code=" + code : "&amp;error=cancelled")
      + "#Intent;scheme=" + scheme + ";package=" + scheme + ";end"
    : "";
  const title = ar ? "الرجوع إلى Space Call" : "Return to Space Call";
  const instruction = ar
    ? "افتح التطبيق لإكمال تسجيل الدخول."
    : "Open the app to finish signing in.";
  const noApp = ar ? "افتح تطبيق Space Call وحاول تسجيل الدخول مجدداً."
    : "Open the Space Call app and try signing in again.";
  const html = `<!doctype html><html lang="${ar ? "ar" : "en"}" dir="${ar ? "rtl" : "ltr"}">
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
:root{color-scheme:light dark;font-family:system-ui,sans-serif;color:#0b1014;background:#fafbfc}
body{margin:0;min-height:100svh;display:grid;place-items:center;padding:20px;box-sizing:border-box}
main{box-sizing:border-box;background:#fff;border:1px solid #e0e5e6;border-radius:24px;padding:28px;width:min(100%,430px)}
h1{margin:0;font-size:24px;line-height:1.3}p{color:#646d73;line-height:1.6;margin:10px 0 20px}
a{display:flex;align-items:center;justify-content:center;min-height:48px;border-radius:12px;background:#146bdc;color:#fff;
text-decoration:none;font-weight:650;padding-inline:14px}
a:focus-visible{outline:3px solid #146bdc;outline-offset:4px}
@media(prefers-color-scheme:dark){:root{color:#f5f7f9;background:#0f1215}main{background:#24272a;border-color:#41454c}p{color:#acb2b9}}
</style><main><h1>${title}</h1><p>${handoff ? instruction : noApp}</p>${handoff ? `<a href="${handoff}">${title}</a>` : ""}</main></html>`;
  return new Response(request.method === "HEAD" ? null : html, {
    status: handoff ? 200 : 400,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}

export default {
  fetch(request) {
    return androidAuthRelay(request) ?? fetch(request);
  },
};
