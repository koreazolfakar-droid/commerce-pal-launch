import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const login = await readFile(
  new URL("../src/dashboard/pages/LoginPage.tsx", import.meta.url),
  "utf8",
);

const loginCss = await readFile(
  new URL("../src/dashboard/styles/login.css", import.meta.url),
  "utf8",
);

test("dashboard login is a focused form without welcome or marketing copy", () => {
  assert.match(login, /<main className="login-panel">/);
  assert.match(login, /<footer className="login-footer">/);
  assert.match(login, /step === "password" \? copy\.passwordTitle : copy\.signIn/);
  assert.match(login, /view !== "signin"/);
  assert.doesNotMatch(login, /WorkspacePreview|login-showcase|Welcome back|مرحبًا بعودتك/);
  assert.doesNotMatch(login, /heroTitle|heroBody|authorizedOnly|signInDescription/);
});

test("both themes retain readable input fields and neutral actions", () => {
  assert.match(login, /data-login-theme=\{theme\}/);
  assert.match(loginCss, /\.login-root\[data-login-theme="dark"\]/);
  assert.match(loginCss, /\.login-input:focus/);
  assert.match(loginCss, /\.login-submit \{[^}]*background: var\(--login-action\)/);
  assert.doesNotMatch(loginCss, /gradient/);
  assert.match(login, /className="login-label"/);
});

test("visual simplification preserves staff authentication and recovery routes", () => {
  assert.match(login, /await signInDashboard\(email, password, captchaToken \?\? undefined\)/);
  assert.match(login, /getDashboardMfaStatus\(\)/);
  assert.match(login, /<DashboardMfaStep/);
  assert.match(login, /<TurnstileChallenge/);
  assert.match(login, /requestDashboardPasswordReset/);
  assert.match(login, /updateDashboardPassword/);
  assert.doesNotMatch(login, /login-privacy-shield|privacyShielded/);
  assert.doesNotMatch(login, /submitPasskey|signInDashboardWithPasskey/);
});
