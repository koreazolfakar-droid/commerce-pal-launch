import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const [login, mfa, catalog, app] = await Promise.all([
  readFile(new URL("../src/dashboard/pages/LoginPage.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/dashboard/components/auth/DashboardMfaStep.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/dashboard/data/catalog.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/dashboard/App.tsx", import.meta.url), "utf8"),
]);

test("password authentication still enforces the fail-closed pre-auth throttle", () => {
  assert.match(catalog, /const throttle = await dashboardLoginThrottle\(email, "attempt"\)/);
  assert.match(catalog, /if \(!throttle.allowed\)/);
  assert.match(catalog, /supabase\.auth\.signInWithPassword/);
  assert.match(catalog, /const mfaStatus = await getDashboardMfaStatus\(\)/);
  assert.match(catalog, /clearDashboardAuthCaches\(\);\s*\/\/ One validated authorization/);
  assert.match(catalog, /return mfaStatus;/);
  assert.match(catalog, /await supabase\.auth\.signOut\(\{ scope: "local" \}\)/);
  assert.doesNotMatch(catalog, /export async function signInDashboardWithPasskey/);
});

test("successful throttle cleanup no longer blocks the MFA handoff", () => {
  assert.match(catalog, /void dashboardLoginThrottle\(email, "success"\)\.catch\(\(\) => undefined\)/);
  assert.doesNotMatch(catalog, /await dashboardLoginThrottle\(email, "success"\)/);
});

test("sign-in prevents duplicate requests before React state updates", () => {
  assert.match(login, /const signInPendingRef = useRef\(false\)/);
  assert.match(login, /if \(signInPendingRef.current\) return/);
  assert.match(login, /signInPendingRef.current = true/);
  assert.match(login, /signInPendingRef.current = false/);
  assert.match(login, /await signInDashboard\(email, password, captchaToken \?\? undefined\)/);
});

test("MFA handoff reuses freshly verified status once, but direct links still revalidate", () => {
  assert.match(login, /const mfaStatus = await signInDashboard\(email, password, captchaToken \?\? undefined\)/);
  assert.doesNotMatch(login, /const mfaStatus = await getDashboardMfaStatus\(\)/);
  assert.match(login, /setMfaInitialStatus\(mfaStatus\);\s*setView\("mfa"\)/);
  assert.match(login, /initialStatus=\{mfaInitialStatus\}/);
  assert.match(mfa, /initialStatusRef = useRef\(initialStatus\)/);
  assert.match(mfa, /initialStatusRef\.current \?\? \(await getDashboardMfaStatus\(\)\)/);
  assert.match(mfa, /initialStatusRef\.current = null/);
  assert.match(mfa, /if \(!status\) \{/);
  assert.match(mfa, /await ensureDashboardMfaActivated\(\)/);
});

test("mobile browser focus does not trigger an obstructive security overlay", () => {
  assert.doesNotMatch(login, /privacyShielded|setPrivacyShielded|login-privacy-shield/);
  assert.doesNotMatch(login, /window\.addEventListener\("blur"/);
  assert.match(login, /<TurnstileChallenge/);
  assert.match(login, /autoComplete="username"/);
});

test("MFA checks run concurrently only after a validated session, then enforce all gates", () => {
  const start = catalog.indexOf("export async function getDashboardMfaStatus()");
  const end = catalog.indexOf("export async function beginDashboardTotpEnrollment()", start);
  const source = catalog.slice(start, end);
  assert.match(source, /const user = await getValidatedDashboardUser\(\)/);
  assert.match(source, /if \(!user\) return null/);
  assert.match(source, /Promise\.all\(\[/);
  assert.match(source, /\.from\("user_roles"\)/);
  assert.match(source, /supabase\.auth\.mfa\.getAuthenticatorAssuranceLevel\(\)/);
  assert.match(source, /supabase\.auth\.mfa\.listFactors\(\)/);
  assert.match(source, /getDashboardPasskeyStepUpReady\(\)/);
  assert.match(source, /if \(roleError \|\| !roleRow\) return null/);
  assert.match(source, /roleRow\.role !== "admin" && roleRow\.role !== "editor"/);
  assert.match(source, /throwIfError\(aalResult\.error/);
  assert.match(source, /throwIfError\(factorsResult\.error/);
  assert.match(source, /roleRow\.mfa_required === true/);
  assert.match(source, /currentLevel === "aal2"/);
});

test("unauthenticated login visits avoid unnecessary MFA network calls", () => {
  assert.match(login, /void supabase\s*\.auth\s*\.getSession\(\)/);
  assert.match(login, /if \(cancelled \|\| !session\) return null/);
  assert.match(login, /return getDashboardMfaStatus\(\)/);
  assert.match(login, /const mfaStatus = await signInDashboard\(/);
  assert.doesNotMatch(login, /await signInDashboard\([^\n]+\);[\s\S]*const mfaStatus = await getDashboardMfaStatus/);
});

test("login security functions run beside the database without a CORS-blocked header", () => {
  // The browser is routed to its nearest edge region by default, so every database
  // step inside these functions would otherwise cross the world and back.
  assert.match(catalog, /DASHBOARD_SECURITY_FUNCTION_REGION = "ap-southeast-2"/);
  assert.match(catalog, /\$\{name\}\?forceFunctionRegion=\$\{DASHBOARD_SECURITY_FUNCTION_REGION\}/);
  // The SDK `region` option adds an x-region header that these functions do not allow.
  assert.doesNotMatch(catalog, /region: (?:FunctionRegion|DASHBOARD_SECURITY_FUNCTION_REGION)/);
  assert.doesNotMatch(
    catalog,
    /functions\.invoke\(\s*"dashboard-(?:auth-throttle|passkey-stepup)"/,
  );
  assert.equal(
    [...catalog.matchAll(/invokeDashboardSecurityFunction\(\s*"dashboard-/g)].length,
    4,
    "throttle, status, begin and complete must all use the pinned region",
  );
});

test("dashboard entry reuses only a fresh, ready status from the same session", () => {
  const start = catalog.indexOf("export async function getDashboardEntryStatus()");
  const source = catalog.slice(start, catalog.indexOf("\n}\n", start));
  assert.ok(start > 0);
  assert.match(source, /verified\.expiresAt > Date\.now\(\)/);
  assert.match(source, /session\?\.access_token === verified\.accessToken/);
  assert.match(source, /return getDashboardMfaStatus\(\)/);
  assert.match(catalog, /DASHBOARD_VERIFIED_ENTRY_TTL_MS = 10_000/);
  assert.match(catalog, /if \(!status\.ready\) return;/);
  assert.match(
    catalog,
    /function clearDashboardAuthCaches\(\) \{[^}]*dashboardVerifiedEntry = null/,
  );
  assert.match(app, /getDashboardEntryStatus\(\)\s*\.then/);
  // Returning to the tab must always check the server again.
  assert.match(
    app,
    /revalidateVisibleSession[\s\S]*const status = await getDashboardMfaStatus\(\)/,
  );
});

test("authenticator sign-in repeats activation and status only when enrollment needs it", () => {
  const start = catalog.indexOf("export async function verifyDashboardTotp(");
  const source = catalog.slice(start, catalog.indexOf("\n}\n", start));
  assert.match(
    source,
    /if \(!status\?\.required \|\| !status\.enrolledAt\) \{\s*await activateDashboardMfaRequirement\(\);\s*status = await getDashboardMfaStatus\(\);/,
  );
  assert.match(source, /if \(!status\?\.ready\)/);
  assert.doesNotMatch(source, /await logDashboardSecurityEvent/);
});

test("a user that Auth has just returned is not fetched again before the status checks", () => {
  assert.match(catalog, /clearDashboardAuthCaches\(\);[\s\S]{0,400}rememberValidatedDashboardUser\(data\.user\);\s*const mfaStatus/);
  assert.match(catalog, /rememberValidatedDashboardUser\(verified\.user\)/);
});

test("the passkey ticket is requested early but used once, and never after it may expire", () => {
  assert.match(mfa, /if \(mode === "choice"\) prepareDashboardPasskeySecondFactor\(\)/);
  assert.match(catalog, /DASHBOARD_PASSKEY_TICKET_REUSE_MS = 4 \* 60 \* 1000/);
  const start = catalog.indexOf("async function takeDashboardPasskeyTicket()");
  const source = catalog.slice(start, catalog.indexOf("\n}\n", start));
  assert.ok(start > 0);
  assert.match(source, /dashboardPasskeyTicket = null/);
  assert.match(source, /prepared\.expiresAt > Date\.now\(\)/);
  assert.match(source, /requestDashboardPasskeyTicket\(\)/);
  assert.match(catalog, /function clearDashboardAuthCaches\(\) \{[^}]*dashboardPasskeyTicket = null/);
});

test("passkey completion proves the step-up while role and factors are checked alongside it", () => {
  const start = catalog.indexOf("export async function verifyDashboardPasskeySecondFactor()");
  const source = catalog.slice(start, catalog.indexOf("\n}\n", start));
  assert.match(catalog, /if \(completeError \|\| completeData\?\.ok !== true\) \{\s*throw/);
  assert.match(source, /Promise\.all\(\[readDashboardMfaStatus\(stepUp\), stepUp\]\)/);
  assert.match(source, /if \(!status\?\.ready \|\| !status\.passkeyStepUpReady\)/);
});

test("browsers may cache the CORS permission of the login functions", async () => {
  for (const name of ["dashboard-auth-throttle", "dashboard-passkey-stepup"]) {
    const source = await readFile(
      new URL(`../supabase/functions/${name}/index.ts`, import.meta.url),
      "utf8",
    );
    assert.match(source, /"Access-Control-Max-Age": "7200"/);
  }
});

test("one parent route keeps the dashboard mounted between its home and its sections", async () => {
  const read = (name) => readFile(new URL(`../src/routes/${name}`, import.meta.url), "utf8");
  assert.match(await read("dashboard.tsx"), /component: AppMount/);
  assert.doesNotMatch(await read("dashboard.index.tsx"), /AppMount/);
  assert.doesNotMatch(await read("dashboard.$.tsx"), /AppMount/);
});
