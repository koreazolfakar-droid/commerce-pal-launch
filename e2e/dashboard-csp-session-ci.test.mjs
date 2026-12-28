import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const server = await readFile(
  new URL("../src/server.ts", import.meta.url),
  "utf8",
);
const storage = await readFile(
  new URL(
    "../src/integrations/supabase/previewAuthStorage.ts",
    import.meta.url,
  ),
  "utf8",
);
const client = await readFile(
  new URL("../src/integrations/supabase/client.ts", import.meta.url),
  "utf8",
);
const auth0 = await readFile(
  new URL(
    "../src/dashboard/security/Auth0DashboardSecurity.tsx",
    import.meta.url,
  ),
  "utf8",
);
const workflow = await readFile(
  new URL("../.github/workflows/storefront-ci.yml", import.meta.url),
  "utf8",
);
const router = await readFile(
  new URL("../src/router.tsx", import.meta.url),
  "utf8",
);
const root = await readFile(
  new URL("../src/routes/__root.tsx", import.meta.url),
  "utf8",
);
const csp = await readFile(
  new URL("../src/lib/contentSecurityPolicy.ts", import.meta.url),
  "utf8",
);
const errorPage = await readFile(
  new URL("../src/lib/error-page.ts", import.meta.url),
  "utf8",
);

test("dashboard responses are explicitly non-cacheable", () => {
  assert.match(server, /function withDashboardNoStore/);
  assert.match(server, /pathname\.startsWith\("\/dashboard"\)/);
  assert.match(
    server,
    /Cache-Control", "no-store, max-age=0, must-revalidate"/,
  );
  assert.match(server, /CDN-Cache-Control", "no-store"/);
  assert.match(server, /Surrogate-Control", "no-store"/);
  assert.match(server, /Pragma", "no-cache"/);

  assert.match(
    server,
    /return withDashboardNoStore\([\s\S]*withSecurityHeaders\(await normalizeCatastrophicSsrResponse\(request, response\)\)/,
  );
});

test("CSP uses a per-request nonce and removes script unsafe-inline", () => {
  assert.match(router, /createIsomorphicFn\(\)\.server/);
  assert.match(router, /crypto\.getRandomValues\(bytes\)/);
  assert.match(router, /ssr: getSSROptions\(\)/);

  assert.match(root, /headers: \(\{ ssr \}\)/);
  assert.match(root, /buildContentSecurityPolicy\(nonce\)/);
  assert.match(root, /<ScriptOnce>\{THEME_INIT_SCRIPT\}<\/ScriptOnce>/);
  assert.match(root, /<ScriptOnce>\{LANGUAGE_INIT_SCRIPT\}<\/ScriptOnce>/);
  assert.doesNotMatch(root, /HOME_HERO_DISCOVERY_SCRIPT/);
  // Fonts are self-hosted: no third-party stylesheet or font origin in the document or CSP.
  assert.doesNotMatch(root, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.match(root, /as: "font"/);
  assert.doesNotMatch(csp, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  assert.doesNotMatch(root, /dangerouslySetInnerHTML/);

  assert.match(csp, /'nonce-\$\{nonce\}'/);
  assert.match(csp, /script-src-attr 'none'/);
  assert.doesNotMatch(csp, /script-src[^\n]*unsafe-inline/);
  assert.match(csp, /style-src-attr 'unsafe-inline'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
  assert.match(csp, /upgrade-insecure-requests/);

  assert.match(server, /!headers\.has\("Content-Security-Policy"\)/);
  assert.match(server, /buildContentSecurityPolicy\(\)/);
  assert.doesNotMatch(errorPage, /onclick=|javascript:/i);
});

test("production Supabase sessions are tab-scoped, migrate legacy auth, and survive blocked storage", () => {
  assert.match(storage, /return useTabScopedProductionStorage\(\)/);
  assert.doesNotMatch(
    storage,
    /if \(!projectId \|\| !framed\) return localStorage/,
  );
  assert.match(
    storage,
    /SPACE_CALL_SUPABASE_AUTH_KEY = 'sb-rtwyankpxtffqqrasyzw-auth-token'/,
  );
  assert.match(storage, /safeBrowserStorage\('session'\)/);
  assert.match(storage, /safeBrowserStorage\('local'\)/);
  assert.match(
    storage,
    /tabStorage\.setItem\(SPACE_CALL_SUPABASE_AUTH_KEY, legacySession\)/,
  );
  assert.match(
    storage,
    /legacyStorage\?\.removeItem\(SPACE_CALL_SUPABASE_AUTH_KEY\)/,
  );
  assert.match(storage, /return createMemoryStorage\(\)/);
  assert.match(storage, /window\.sessionStorage/);
  assert.match(storage, /window\.localStorage/);
  assert.match(client, /storage: brokeredPreviewStorage\(\)/);
  assert.match(client, /persistSession: true/);
  assert.match(client, /autoRefreshToken: true/);

  assert.doesNotMatch(storage, /postMessage|editorOrigins|lovable-preview-auth/);
});

test("Auth0 dashboard tokens remain memory-only", () => {
  assert.match(auth0, /cacheLocation="memory"/);
  assert.doesNotMatch(auth0, /cacheLocation="localstorage"/i);
  assert.doesNotMatch(auth0, /clientSecret|CLIENT_SECRET/);
});

test("GitHub CI automatically validates important dashboard and storefront updates", () => {
  assert.match(workflow, /workflow_dispatch/);
  assert.match(workflow, /\n  push:/);
  assert.match(workflow, /\n  pull_request:/);
  assert.match(workflow, /Source security gate/);
  assert.match(workflow, /Dependency security gate/);
  // Runs every e2e/*.test.mjs, so every dashboard-*.test.mjs too.
  assert.match(workflow, /Unit, security regression and architecture tests/);
  assert.match(workflow, /bun run test:unit/);
  assert.match(workflow, /bun run typecheck/);
  assert.match(workflow, /bun run lint/);
  assert.match(workflow, /bun run build/);
  assert.match(workflow, /bun run test:ssr/);
});


test("dashboard denies all framing while preserving the SSR nonce CSP", () => {
  const start = server.indexOf("function withDashboardNoStore(");
  const end = server.indexOf("function withDocumentCache(", start);
  assert.ok(start >= 0 && end > start);
  const dashboard = server.slice(start, end);
  assert.match(dashboard, /headers\.append\("Content-Security-Policy", "frame-ancestors 'none'"\)/);
  assert.match(dashboard, /headers\.set\("X-Frame-Options", "DENY"\)/);
  assert.doesNotMatch(dashboard, /headers\.set\("Content-Security-Policy"/);
});
