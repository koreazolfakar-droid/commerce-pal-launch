import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const app = await readFile(new URL("../src/dashboard/App.tsx", import.meta.url), "utf8");
const routes = await readFile(
  new URL("../src/dashboard/config/routes.tsx", import.meta.url),
  "utf8",
);
const login = await readFile(
  new URL("../src/dashboard/pages/LoginPage.tsx", import.meta.url),
  "utf8",
);
const loginCss = await readFile(
  new URL("../src/dashboard/styles/login.css", import.meta.url),
  "utf8",
);
const catalog = await readFile(
  new URL("../src/dashboard/data/catalog.ts", import.meta.url),
  "utf8",
);

test("dashboard login route uses the dedicated lazy-loaded page", () => {
  assert.match(routes, /const loginPage = lazyPage\(\(\) => import\("@\/dashboard\/pages\/LoginPage"\)\)/);
  assert.match(routes, /export const DashboardLoginPage = loginPage\.Component/);
  assert.match(app, /<Route path="\/dashboard\/login">/);
  assert.match(app, /<DashboardLoginPage \/>/);
  assert.doesNotMatch(app, /import LoginPage from "@\/dashboard\/pages\/LoginPage"/);
  assert.doesNotMatch(app, /function LoginPage\(\)/);
});

test("login page keeps staff authentication and never stores passwords", () => {
  assert.match(login, /signInDashboard\(email, password, captchaToken/);
  // The remembered-email option was removed; values saved by older versions are cleared.
  assert.match(login, /localStorage\.removeItem\(LEGACY_EMAIL_STORAGE_KEY\)/);
  assert.doesNotMatch(login, /Remember email|تذكر البريد|rememberEmail/);
  assert.doesNotMatch(login, /localStorage\.(setItem|getItem)/);
  assert.doesNotMatch(login, /localStorage\.setItem\([^\n]*password/i);
  assert.doesNotMatch(catalog, /localStorage.*password/i);
});

test("login page exposes bilingual theme-aware mobile UX without public security internals", () => {
  assert.match(login, /Show password/);
  assert.match(login, /Hide password/);
  assert.match(login, /تسجيل الدخول/);
  assert.match(login, /useTheme\(\)/);
  assert.match(login, /ThemeLanguageControls/);
  assert.match(login, /min-h-\[100dvh\]/);
  // 16px inputs keep iOS from zooming the page on focus.
  assert.match(loginCss, /\.login-root \.login-input \{[^}]*font-size: 16px/);
  assert.match(loginCss, /max-width: 480px/);
  assert.doesNotMatch(login, /lg:grid-cols-\[1\.05fr_\.95fr\]/);
  assert.doesNotMatch(login, /Supabase authentication with staff-role authorization/);
  assert.doesNotMatch(login, /Cloudflare Turnstile bot protection/);
  assert.doesNotMatch(login, /AAL2 security verified/);
  assert.doesNotMatch(login, /HIBP receives only/);
  assert.doesNotMatch(login, /server-side data rules/);
  assert.doesNotMatch(login, /Automatic sign-out after 30 minutes of inactivity/);
});

test("email comes first and the server is never asked whether it exists", () => {
  assert.match(login, /type SignInStep = "email" \| "password"/);
  const start = login.indexOf("const continueWithEmail");
  const step = login.slice(start, login.indexOf("const changeEmail", start));
  assert.ok(start >= 0 && step.includes('setStep("password")'));
  assert.doesNotMatch(step, /await|fetch|supabase|Dashboard\(/);
});

test("password recovery flow is real and uses the protected auth path", () => {
  assert.match(login, /Forgot password\?/);
  assert.match(login, /requestDashboardPasswordReset\(email, captchaToken/);
  assert.match(login, /updateDashboardPassword\(newPassword\)/);
  assert.match(login, /mode=recovery/);
  assert.match(catalog, /resetPasswordForEmail/);
  assert.match(catalog, /functions\.invoke\("dashboard-update-password"/);
  assert.doesNotMatch(catalog, /auth\.updateUser\(\{ password \}\)/);
  assert.match(catalog, /\/dashboard\/login\?mode=recovery/);
  assert.match(catalog, /password\.length < 10/);
  assert.match(catalog, /Enter a valid dashboard email address/);
  assert.match(login, /If this email is authorized, a recovery link will be sent/);
  assert.match(login, /If this email belongs to an authorized account/);
});

test("login provides accessible inline errors and loading states", () => {
  assert.match(login, /role="alert"/);
  assert.match(login, /Loader2/);
  assert.match(login, /disabled=\{loading \|\| disabled\}/);
  assert.match(login, /aria-busy=\{loading\}/);
  assert.match(login, /autoComplete="username"/);
  assert.match(login, /autoComplete = "current-password"/);
  assert.match(login, /spellCheck=\{false\}/);
  assert.match(login, /getModifierState\("CapsLock"\)/);
  assert.match(login, /Caps Lock is on\. Check your password before continuing\./);
  assert.match(login, /Never share your password or verification code/);
});

test("login UI clears sensitive password state when changing authentication flows", () => {
  const forgotView = login.indexOf('setView("forgot");');
  const forgotPasswordClear = login.lastIndexOf('setPassword("");', forgotView);
  const forgotVisibilityClear = login.lastIndexOf("setShowPassword(false);", forgotView);
  assert.ok(
    forgotView >= 0 &&
      forgotPasswordClear >= 0 &&
      forgotVisibilityClear > forgotPasswordClear &&
      forgotVisibilityClear < forgotView,
    "forgot-password flow must clear password state before changing views",
  );

  const backStart = login.indexOf("const backToSignIn");
  const backPassword = login.indexOf('setPassword("");', backStart);
  const backNewPassword = login.indexOf('setNewPassword("");', backPassword);
  const backConfirm = login.indexOf('setConfirmPassword("");', backNewPassword);
  assert.ok(
    backStart >= 0 && backPassword > backStart && backNewPassword > backPassword && backConfirm > backNewPassword,
    "back-to-sign-in must clear all password fields",
  );

  const cancelStart = login.indexOf("const handleMfaCancel");
  const cancelPassword = login.indexOf('setPassword("");', cancelStart);
  const cancelNewPassword = login.indexOf('setNewPassword("");', cancelPassword);
  const cancelConfirm = login.indexOf('setConfirmPassword("");', cancelNewPassword);
  assert.ok(
    cancelStart >= 0 &&
      cancelPassword > cancelStart &&
      cancelNewPassword > cancelPassword &&
      cancelConfirm > cancelNewPassword,
    "MFA cancellation must clear all password fields",
  );
});

test("sign-in errors are sanitized and failed credentials are cleared", () => {
  assert.match(catalog, /DASHBOARD_SIGNIN_DENIED_MESSAGE = "Unable to sign in with those credentials\."/);
  assert.match(catalog, /dashboardSignInErrorMessage/);
  assert.match(catalog, /code === "captcha_failed"/);
  assert.match(catalog, /status === 429 \|\| code\.includes\("rate_limit"\)/);
  assert.match(catalog, /status >= 500/);
  assert.doesNotMatch(catalog, /throwIfError\(error, "Sign in failed"\)/);
  assert.doesNotMatch(catalog, /This account does not have dashboard access\./);
  const signInCatch = login.indexOf("catch (cause)");
  const signInPasswordClear = login.indexOf('setPassword("");', signInCatch);
  const signInVisibilityClear = login.indexOf("setShowPassword(false);", signInPasswordClear);
  const signInInlineError = login.indexOf("setInlineError(message);", signInVisibilityClear);
  assert.ok(
    signInCatch >= 0 &&
      signInPasswordClear > signInCatch &&
      signInVisibilityClear > signInPasswordClear &&
      signInInlineError > signInVisibilityClear,
    "failed sign-in must clear password state before showing the sanitized error",
  );
});

test("login supports Arabic RTL and a persisted light or dark appearance", () => {
  assert.match(login, /const \{ lang, setLang \} = useLanguage\(\)/);
  assert.match(login, /dir=\{isRtl \? "rtl" : "ltr"\}/);
  assert.match(login, /setLang\(lang === "en" \? "ar" : "en"\)/);
  assert.match(login, /useTheme\(\)/);
  assert.match(login, /toggleTheme/);
  assert.match(login, /data-login-theme=\{theme\}/);
});

test("password reset accepts real email addresses and rejects malformed ones", () => {
  const start = catalog.indexOf("export async function requestDashboardPasswordReset");
  const body = catalog.slice(start, catalog.indexOf("\n}\n", start));
  const literal = body.match(/!\/(.+)\/\.test\(normalizedEmail\)/);
  assert.ok(start >= 0 && literal, "the reset request must validate the email");
  const pattern = new RegExp(literal[1]);
  for (const email of ["staff@spacecall.com", "a.b+c@mail.example.co"]) {
    assert.match(email, pattern);
  }
  for (const email of ["staff", "staff@spacecall", "a b@example.com", "@example.com"]) {
    assert.doesNotMatch(email, pattern);
  }
});
