import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";

// The whole "Forgot password" journey against an intercepted Auth server that
// checks the PKCE proof the way Supabase does. Nothing reaches a real backend.
const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const shots = process.env.SPACE_CALL_RECOVERY_SHOTS;
const RECOVERY_URL = `${origin}/dashboard/login?mode=recovery`;
const EXPIRED_LINK = `${RECOVERY_URL}&error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired`;
const NEW_PASSWORD = "Recovered-by-test-2026";
const LINK_PROBLEM = /link has expired, was already used, or was opened in a different browser/i;
const STORE_DIALOG = "Google sign-in could not be completed";

const id = "00000000-0000-4000-8000-000000000001";
const factorId = "00000000-0000-4000-8000-0000000000f1";
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = (aal) =>
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64({
    sub: id,
    aud: "authenticated",
    role: "authenticated",
    aal,
    amr: [{ method: aal === "aal2" ? "totp" : "otp", timestamp: Math.floor(Date.now() / 1000) }],
    exp: Math.floor(Date.now() / 1000) + 3600,
    session_id: id,
  })}.local-test-signature`;

const browser = await chromium.launch({
  headless: true,
  ...(process.env.SPACE_CALL_CHROMIUM_EXECUTABLE
    ? { executablePath: process.env.SPACE_CALL_CHROMIUM_EXECUTABLE }
    : {}),
});

async function newDevice(server) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
  });
  const user = () => ({
    id,
    email: "reviewer@example.test",
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    last_sign_in_at: new Date().toISOString(),
    factors: [{ id: factorId, status: "verified", factor_type: "totp", friendly_name: "Test" }],
  });
  const session = (aal) => ({
    access_token: token(aal),
    refresh_token: `local-refresh-${aal}`,
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: user(),
  });

  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin) return route.continue();
    const path = url.pathname;
    const bearer = request.headers().authorization ?? "";

    if (path.endsWith("/auth/v1/recover")) {
      if (server.recoverLimited)
        return route.fulfill({
          status: 429,
          json: {
            code: "over_email_send_rate_limit",
            error_code: "over_email_send_rate_limit",
            msg: "For security purposes, you can only request this after 31 seconds.",
          },
        });
      server.challenge = request.postDataJSON().code_challenge;
      server.redirectTo = url.searchParams.get("redirect_to");
      return route.fulfill({ json: {} });
    }
    if (path.endsWith("/auth/v1/token") && url.searchParams.get("grant_type") === "pkce") {
      const { auth_code: code, code_verifier: verifier } = request.postDataJSON();
      const proof = createHash("sha256").update(String(verifier)).digest("base64url");
      if (code !== server.code || proof !== server.challenge)
        return route.fulfill({
          status: 400,
          json: { code: "bad_code_verifier", msg: "code challenge does not match" },
        });
      server.code = null;
      return route.fulfill({ json: session("aal1") });
    }
    if (path.endsWith("/auth/v1/user")) return route.fulfill({ json: user() });
    if (path.endsWith(`/factors/${factorId}/challenge`))
      return route.fulfill({
        json: { id: "challenge", type: "totp", expires_at: Math.floor(Date.now() / 1000) + 300 },
      });
    if (path.endsWith(`/factors/${factorId}/verify`))
      return route.fulfill({ json: session("aal2") });
    if (path.endsWith("/functions/v1/dashboard-passkey-stepup"))
      return route.fulfill({ json: { ready: false } });
    if (path.endsWith("/functions/v1/dashboard-update-password")) {
      // Same rule as the real function: only an authenticator-app session may change it.
      const claims = JSON.parse(Buffer.from(bearer.split(".")[1], "base64url").toString());
      if (claims.aal !== "aal2")
        return route.fulfill({ status: 403, json: { error: "aal2_required" } });
      server.savedPassword = request.postDataJSON().password;
      return route.fulfill({ json: { ok: true } });
    }
    if (path.includes("/rest/v1/user_roles"))
      return route.fulfill({
        json: { user_id: id, role: "admin", mfa_required: true, mfa_enrolled_at: "2026-09-19" },
      });
    if (url.hostname === "api.pwnedpasswords.com")
      return route.fulfill({ contentType: "text/plain", body: "" });
    if (path.includes("/rest/v1/")) return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  context.setDefaultTimeout(10_000);
  return context;
}

async function shot(page, name) {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png` });
}

async function openForgotPassword(page) {
  await page.goto(`${origin}/dashboard/login`);
  await page.getByLabel("Email").fill("reviewer@example.test");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Forgot password?" }).click();
}

const sendLink = (page) => page.getByRole("button", { name: "Send recovery link" });

const checks = [];
function check(name, run) {
  checks.push(
    run().then(
      () => console.log(`ok - ${name}`),
      (error) => {
        console.error(`not ok - ${name}\n${error.stack}`);
        process.exitCode = 1;
      },
    ),
  );
}

try {
  check("a recovery link opened from the email in a new tab sets a new password", async () => {
    const server = { code: "11111111-1111-4111-8111-111111111111" };
    const context = await newDevice(server);
    const asking = await context.newPage();
    await openForgotPassword(asking);
    await sendLink(asking).click();
    await asking.getByText("Recovery request received").waitFor();
    assert.equal(server.redirectTo, RECOVERY_URL);

    // Mail apps always open the link in a new tab, which has its own sessionStorage.
    const page = await context.newPage();
    await page.goto(`${RECOVERY_URL}&code=${server.code}`);
    const code = page.locator('input[autocomplete="one-time-code"]');
    await code.waitFor({ timeout: 10_000 });
    // A fingerprint cannot authorize a password change, so it is not offered here.
    assert.equal(await page.getByRole("button", { name: /fingerprint|passkey/i }).count(), 0);
    assert.equal(new URL(page.url()).searchParams.get("code"), null, "the code leaves the address");
    await shot(page, "1-code");
    await code.fill("123456");
    await code.press("Enter");

    await page.getByRole("heading", { name: "Create a new password" }).waitFor();
    await page.getByLabel("New password", { exact: true }).fill(NEW_PASSWORD);
    await page.getByLabel("Confirm new password").fill(NEW_PASSWORD);
    await shot(page, "2-new-password");
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    assert.doesNotMatch(stored, /access_token|refresh_token|local-refresh/);
    await page.getByRole("button", { name: "Update password" }).click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    assert.equal(server.savedPassword, NEW_PASSWORD);
    await context.close();
  });

  check("a used or expired link says so and offers a new one", async () => {
    const context = await newDevice({});
    const page = await context.newPage();
    await page.goto(EXPIRED_LINK);
    await page.getByRole("alert").filter({ hasText: LINK_PROBLEM }).waitFor({ timeout: 10_000 });
    await sendLink(page).waitFor();
    assert.equal(await page.getByText(STORE_DIALOG).count(), 0, "no store sign-in on the dashboard");
    assert.equal(new URL(page.url()).searchParams.get("error"), null);
    await shot(page, "3-expired-link");
    await context.close();
  });

  check("a link opened in a browser that did not ask for it says so", async () => {
    const context = await newDevice({ code: "22222222-2222-4222-8222-222222222222" });
    const page = await context.newPage();
    await page.goto(`${RECOVERY_URL}&code=22222222-2222-4222-8222-222222222222`);
    await page.getByRole("alert").filter({ hasText: LINK_PROBLEM }).waitFor({ timeout: 10_000 });
    assert.equal(await page.getByText(STORE_DIALOG).count(), 0, "no store sign-in on the dashboard");
    await context.close();
  });

  check("asking again too soon says to wait instead of reporting a failure", async () => {
    const context = await newDevice({ recoverLimited: true });
    const page = await context.newPage();
    await openForgotPassword(page);
    await sendLink(page).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Too many attempts. Wait a moment and try again." })
      .waitFor({ timeout: 10_000 });
    await context.close();
  });

  // Every journey has its own browser context, so they can run side by side.
  await Promise.all(checks);
} finally {
  await browser.close();
}
