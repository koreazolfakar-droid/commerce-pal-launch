import { ChevronDown, Eye, EyeOff, Loader2 } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import { useLanguage } from "@/dashboard/i18n";
import { useTheme, type Theme } from "@/dashboard/contexts/ThemeContext";
import { supabase } from "@/integrations/supabase/client";
import DashboardMfaStep from "@/dashboard/components/auth/DashboardMfaStep";
import TurnstileChallenge from "@/dashboard/components/auth/TurnstileChallenge";
import "@/dashboard/styles/login.css";
import {
  getDashboardMfaStatus,
  type DashboardMfaStatus,
  isDashboardTurnstileConfigured,
  openDashboardRecoveryLink,
  requestDashboardPasswordReset,
  signInDashboard,
  updateDashboardPassword,
} from "@/dashboard/data/catalog";
import { preloadDashboardRoute } from "@/dashboard/config/routes";
import { clearDashboardRecoveryLink, readDashboardRecoveryLink } from "@/lib/dashboardRecoveryLink";

type LoginView = "signin" | "forgot" | "recovery" | "mfa" | "opening";
type SignInStep = "email" | "password";
// Older versions could remember the email here. It is only ever cleared now.
const LEGACY_EMAIL_STORAGE_KEY = "spacecall-dashboard-email";

const loginCopy = {
  en: {
    brandSubtitle: "Continue to the Space Call dashboard",
    next: "Next",
    passwordTitle: "Enter your password",
    changeEmail: "Use a different email",
    forgotTitle: "Reset your password",
    forgotDescription: "Enter your account email to request a recovery link.",
    recoveryOpening: "Opening your recovery link…",
    recoveryLinkInvalid:
      "This link has expired, was already used, or was opened in a different browser. Request a new one and open it in this browser.",
    recoveryTitle: "Create a new password",
    recoveryDescription: "Choose a strong, unique password for your account.",
    email: "Email",
    password: "Password",
    newPassword: "New password",
    confirmPassword: "Confirm new password",
    forgotPassword: "Forgot password?",
    signIn: "Sign in",
    signInWithPasskey: "Sign in with fingerprint / passkey",
    passkeyHint: "Use your device fingerprint, face unlock, PIN or security key.",
    passkeyUnavailable: "Passkey sign-in is not available on this device or browser.",
    passkeyFailed: "Passkey sign-in could not be completed.",
    passkeyCancelled: "Passkey request was cancelled or timed out.",
    or: "or",
    sendRecovery: "Send recovery link",
    updatePassword: "Update password",
    backToSignIn: "Back to sign in",
    recoveryReceived: "Recovery request received",
    recoveryBody:
      "If this email belongs to an authorized account, a recovery link will arrive shortly. Open it in this browser; it works once.",
    passwordHint: "Use at least 10 characters and avoid passwords you use on other services.",
    antiPhishing:
      "Never share your password or verification code. Space Call support will never ask for them.",
    capsLock: "Caps Lock is on. Check your password before continuing.",
    showPassword: "Show password",
    hidePassword: "Hide password",
    lightMode: "Light mode",
    darkMode: "Dark mode",
    switchLanguage: "العربية",
    required: "Enter your password.",
    emailRequired: "Enter your email first.",
    passwordShort: "Use at least 10 characters for your new password.",
    mismatch: "The two passwords do not match.",
    signedIn: "Signed in successfully.",
    resetRequested: "If this email is authorized, a recovery link will be sent.",
    passwordUpdated: "Password updated. Sign in with your new password.",
    passwordRejected: "Choose a different strong, unique password.",
    verified: "Identity verified.",
    invalidEmail: "Enter a valid email address.",
    verificationRequired: "Complete the security check before continuing.",
    tooMany: "Too many attempts. Wait a moment and try again.",
    unavailable: "This service is temporarily unavailable. Try again shortly.",
    signInFailed: "Unable to sign in with those credentials.",
    resetFailed: "Password recovery could not be completed. Try again.",
    genericError: "Something went wrong. Try again.",
  },
  ar: {
    brandSubtitle: "للمتابعة إلى لوحة إدارة Space Call",
    next: "التالي",
    passwordTitle: "أدخل كلمة المرور",
    changeEmail: "استخدام بريد آخر",
    forgotTitle: "استعادة كلمة المرور",
    forgotDescription: "أدخل بريد حسابك لطلب رابط الاستعادة.",
    recoveryOpening: "جارٍ فتح رابط الاستعادة…",
    recoveryLinkInvalid:
      "انتهت صلاحية هذا الرابط أو استُخدم من قبل أو فُتح في متصفح آخر. اطلب رابطًا جديدًا وافتحه في هذا المتصفح.",
    recoveryTitle: "إنشاء كلمة مرور جديدة",
    recoveryDescription: "اختر كلمة مرور قوية وفريدة لحسابك.",
    email: "البريد الإلكتروني",
    password: "كلمة المرور",
    newPassword: "كلمة المرور الجديدة",
    confirmPassword: "تأكيد كلمة المرور الجديدة",
    forgotPassword: "نسيت كلمة المرور؟",
    signIn: "تسجيل الدخول",
    signInWithPasskey: "الدخول بالبصمة / Passkey",
    passkeyHint: "استخدم بصمة الجهاز أو فتح الوجه أو PIN أو مفتاح الأمان.",
    passkeyUnavailable: "تسجيل الدخول عبر Passkey غير متاح على هذا الجهاز أو المتصفح.",
    passkeyFailed: "تعذر إكمال تسجيل الدخول عبر Passkey.",
    passkeyCancelled: "تم إلغاء طلب Passkey أو انتهت مهلته.",
    or: "أو",
    sendRecovery: "إرسال رابط الاستعادة",
    updatePassword: "تحديث كلمة المرور",
    backToSignIn: "العودة لتسجيل الدخول",
    recoveryReceived: "تم استلام طلب الاستعادة",
    recoveryBody:
      "إذا كان البريد مرتبطًا بحساب مصرح له، سيصل رابط الاستعادة قريبًا. افتحه في هذا المتصفح، وهو يعمل مرة واحدة.",
    passwordHint: "استخدم 10 أحرف على الأقل وتجنب كلمات المرور المستخدمة في خدمات أخرى.",
    antiPhishing: "لا تشارك كلمة المرور أو رمز التحقق. دعم Space Call لن يطلبهما منك.",
    capsLock: "زر الأحرف الكبيرة مفعّل. تحقق من كلمة المرور قبل المتابعة.",
    showPassword: "إظهار كلمة المرور",
    hidePassword: "إخفاء كلمة المرور",
    lightMode: "الوضع النهاري",
    darkMode: "الوضع الليلي",
    switchLanguage: "English",
    required: "أدخل كلمة المرور.",
    emailRequired: "أدخل بريدك الإلكتروني أولًا.",
    passwordShort: "استخدم 10 أحرف على الأقل لكلمة المرور الجديدة.",
    mismatch: "كلمتا المرور غير متطابقتين.",
    signedIn: "تم تسجيل الدخول بنجاح.",
    resetRequested: "إذا كان البريد مصرحًا له، سيتم إرسال رابط الاستعادة.",
    passwordUpdated: "تم تحديث كلمة المرور. سجّل الدخول بكلمة المرور الجديدة.",
    passwordRejected: "اختر كلمة مرور قوية وفريدة مختلفة.",
    verified: "تم تأكيد الهوية.",
    invalidEmail: "أدخل بريدًا إلكترونيًا صالحًا.",
    verificationRequired: "أكمل التحقق الأمني قبل المتابعة.",
    tooMany: "محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.",
    unavailable: "الخدمة غير متاحة مؤقتًا. حاول بعد قليل.",
    signInFailed: "تعذر تسجيل الدخول بهذه البيانات.",
    resetFailed: "تعذر إكمال استعادة كلمة المرور. حاول مجددًا.",
    genericError: "حدث خطأ. حاول مجددًا.",
  },
} as const;

function ThemeLanguageControls({
  theme,
  onThemeToggle,
}: {
  theme: Theme;
  onThemeToggle: () => void;
}) {
  const { lang, setLang } = useLanguage();
  const copy = loginCopy[lang];

  return (
    <div className="login-controls">
      <button
        type="button"
        onClick={() => setLang(lang === "en" ? "ar" : "en")}
        className="login-control"
        lang={lang === "en" ? "ar" : "en"}
      >
        {copy.switchLanguage}
      </button>
      <button type="button" onClick={onThemeToggle} className="login-control">
        {theme === "dark" ? copy.lightMode : copy.darkMode}
      </button>
    </div>
  );
}

function EmailField({
  value,
  onChange,
  autoComplete,
  invalid,
  onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  invalid: boolean;
  onEnter: () => void;
}) {
  const { lang } = useLanguage();
  return (
    <label className="login-field">
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        type="email"
        inputMode="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        autoComplete={autoComplete}
        dir="ltr"
        onKeyDown={(event) => {
          if (event.key === "Enter") onEnter();
        }}
        placeholder=" "
        aria-invalid={invalid}
        className="login-input"
      />
      <span className="login-label">{loginCopy[lang].email}</span>
    </label>
  );
}

function PasswordField({
  value,
  onChange,
  visible,
  onToggle,
  label,
  autoComplete = "current-password",
  autoFocus = false,
  invalid,
  onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  visible: boolean;
  onToggle: () => void;
  label?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  invalid: boolean;
  onEnter?: () => void;
}) {
  const { lang } = useLanguage();
  const copy = loginCopy[lang];
  const inputId = useId();
  const [capsLockOn, setCapsLockOn] = useState(false);

  return (
    <div className="login-field has-toggle">
      <label htmlFor={inputId} className="login-label">
        {label ?? copy.password}
      </label>
      <input
        id={inputId}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        autoFocus={autoFocus}
        placeholder=" "
        aria-invalid={invalid}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        dir="ltr"
        onKeyDown={(event) => {
          setCapsLockOn(event.getModifierState("CapsLock"));
          if (event.key === "Enter") onEnter?.();
        }}
        onKeyUp={(event) => setCapsLockOn(event.getModifierState("CapsLock"))}
        onBlur={() => setCapsLockOn(false)}
        className="login-input"
      />
      <button
        type="button"
        onClick={onToggle}
        className="login-icon-button"
        aria-label={visible ? copy.hidePassword : copy.showPassword}
      >
        {visible ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
      </button>
      {capsLockOn ? (
        <div role="status" className="login-message login-caps">
          {copy.capsLock}
        </div>
      ) : null}
    </div>
  );
}

function SubmitButton({
  label,
  loading,
  disabled = false,
  onClick,
}: {
  label: string;
  loading: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading || disabled}
      aria-busy={loading}
      className="login-submit"
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
      {label}
    </button>
  );
}

export default function LoginPage() {
  const [, navigate] = useLocation();
  const { lang, setLang, t } = useLanguage();
  const copy = loginCopy[lang];
  const isRtl = lang === "ar";
  const requestedMode =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("mode") : null;
  const recoveryMode = requestedMode === "recovery";
  const mfaMode = requestedMode === "mfa";

  const [recoveryLink] = useState(readDashboardRecoveryLink);
  const [recoveryLinkFailed, setRecoveryLinkFailed] = useState(recoveryLink?.code === null);
  const [view, setView] = useState<LoginView>(() => {
    if (recoveryLink) return recoveryLink.code ? "opening" : "forgot";
    return recoveryMode || mfaMode ? "mfa" : "signin";
  });
  const [step, setStep] = useState<SignInStep>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [inlineError, setInlineError] = useState("");
  const [mfaInitialStatus, setMfaInitialStatus] = useState<DashboardMfaStatus | null>(null);
  const signInPendingRef = useRef(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetNonce, setCaptchaResetNonce] = useState(0);
  const { theme, toggleTheme } = useTheme();

  useEffect(() => {
    try {
      window.localStorage.removeItem(LEGACY_EMAIL_STORAGE_KEY);
    } catch {
      // Storage can be blocked by the browser; sign-in does not depend on it.
    }
  }, []);

  useEffect(() => {
    if (!recoveryLink) return;
    clearDashboardRecoveryLink();
    if (!recoveryLink.code) return;

    let cancelled = false;
    void openDashboardRecoveryLink(recoveryLink.code)
      .then(
        () => true,
        () => false,
      )
      .then((opened) => {
        if (cancelled) return;
        setRecoveryLinkFailed(!opened);
        setView(opened ? "mfa" : "forgot");
      });
    return () => {
      cancelled = true;
    };
  }, [recoveryLink]);

  useEffect(() => {
    // Download the home page while the person confirms the second factor.
    if (view === "mfa" && !recoveryMode) void preloadDashboardRoute("/dashboard");
  }, [recoveryMode, view]);

  useEffect(() => {
    if (recoveryMode) return;

    let cancelled = false;
    // Most visits to the sign-in page have no session. Avoid a pointless
    // server MFA check (and token-refresh attempt) in that case.
    void supabase.auth
      .getSession()
      .then(({ data: { session } }) => {
        if (cancelled || !session) return null;
        return getDashboardMfaStatus();
      })
      .then((status) => {
        if (cancelled || !status) return;
        if (status.ready) {
          navigate("/dashboard");
          return;
        }
        setView("mfa");
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [navigate, recoveryMode]);

  const handleCaptchaToken = useCallback((token: string | null) => {
    setCaptchaToken(token);
  }, []);

  const resetCaptcha = useCallback(() => {
    setCaptchaToken(null);
    setCaptchaResetNonce((value) => value + 1);
  }, []);

  const localizeAuthError = useCallback(
    (message: string) => {
      const normalized = message.toLowerCase();
      if (normalized.includes("valid dashboard email") || normalized.includes("valid email")) {
        return copy.invalidEmail;
      }
      if (normalized.includes("security verification") || normalized.includes("captcha")) {
        return copy.verificationRequired;
      }
      if (
        normalized.includes("too many") ||
        normalized.includes("rate limit") ||
        normalized.includes("for security purposes")
      ) {
        return copy.tooMany;
      }
      if (normalized.includes("temporarily unavailable")) return copy.unavailable;
      if (normalized.includes("passkey")) {
        if (
          normalized.includes("not supported") ||
          normalized.includes("not available") ||
          normalized.includes("site origin")
        ) {
          return copy.passkeyUnavailable;
        }
        if (normalized.includes("cancelled") || normalized.includes("timed out")) {
          return copy.passkeyCancelled;
        }
        return copy.passkeyFailed;
      }
      if (normalized.includes("unable to sign in") || normalized.includes("sign in failed")) {
        return copy.signInFailed;
      }
      if (normalized.includes("password reset") || normalized.includes("recovery")) {
        return copy.resetFailed;
      }
      if (
        normalized.includes("breach") ||
        normalized.includes("compromised") ||
        normalized.includes("unique password")
      ) {
        return copy.passwordRejected;
      }
      if (normalized.includes("aal2") || normalized.includes("multi-factor")) {
        return copy.verificationRequired;
      }
      return copy.genericError;
    },
    [copy],
  );

  const title = useMemo(() => {
    if (view === "forgot" || view === "opening") return copy.forgotTitle;
    if (view === "recovery") return copy.recoveryTitle;
    return step === "password" ? copy.passwordTitle : copy.signIn;
  }, [copy, step, view]);

  const description = useMemo(() => {
    if (view === "opening") return copy.recoveryOpening;
    if (view === "forgot") return copy.forgotDescription;
    if (view === "recovery") return copy.recoveryDescription;
    return copy.brandSubtitle;
  }, [copy, view]);

  // Local step only: the server is never asked whether an email exists.
  const continueWithEmail = () => {
    const address = email.trim();
    if (!address) return setInlineError(copy.emailRequired);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return setInlineError(copy.invalidEmail);
    setInlineError("");
    setStep("password");
  };

  const changeEmail = () => {
    setInlineError("");
    setPassword("");
    setShowPassword(false);
    setStep("email");
  };

  const submit = async () => {
    // Reject rapid taps and Enter repeats before React updates the disabled button.
    if (signInPendingRef.current) return;
    setInlineError("");
    if (!email.trim() || !password) {
      setInlineError(copy.required);
      return;
    }

    signInPendingRef.current = true;
    setLoading(true);
    try {
      setMfaInitialStatus(null);
      const mfaStatus = await signInDashboard(email, password, captchaToken ?? undefined);

      if (mfaStatus.ready) {
        toast.success(copy.signedIn);
        navigate("/dashboard");
      } else {
        setPassword("");
        // The server-validated MFA state is reused by the next screen.
        setMfaInitialStatus(mfaStatus);
        setView("mfa");
        window.history.replaceState({}, "", "/dashboard/login?mode=mfa");
      }
    } catch (cause) {
      const rawMessage = cause instanceof Error ? cause.message : "Unable to sign in.";
      const message = localizeAuthError(rawMessage);
      setPassword("");
      setShowPassword(false);
      setInlineError(message);
      toast.error(message);
    } finally {
      signInPendingRef.current = false;
      setLoading(false);
      resetCaptcha();
    }
  };

  const sendReset = async () => {
    setInlineError("");
    setRecoveryLinkFailed(false);
    if (!email.trim()) {
      setInlineError(copy.emailRequired);
      return;
    }

    setLoading(true);
    try {
      await requestDashboardPasswordReset(email, captchaToken ?? undefined);
      setResetSent(true);
      toast.success(copy.resetRequested);
    } catch (cause) {
      const rawMessage = cause instanceof Error ? cause.message : "Password reset request failed.";
      const message = localizeAuthError(rawMessage);
      setInlineError(message);
      toast.error(message);
    } finally {
      setLoading(false);
      resetCaptcha();
    }
  };

  const saveNewPassword = async () => {
    setInlineError("");
    if (newPassword.length < 10) {
      setInlineError(copy.passwordShort);
      return;
    }
    if (newPassword !== confirmPassword) {
      setInlineError(copy.mismatch);
      return;
    }

    setLoading(true);
    try {
      await updateDashboardPassword(newPassword);
      window.history.replaceState({}, "", "/dashboard/login");
      setNewPassword("");
      setConfirmPassword("");
      setStep("email");
      setView("signin");
      toast.success(copy.passwordUpdated);
    } catch (cause) {
      const rawMessage = cause instanceof Error ? cause.message : "Password update failed.";
      const message = localizeAuthError(rawMessage);
      setInlineError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const backToSignIn = () => {
    setInlineError("");
    setRecoveryLinkFailed(false);
    setResetSent(false);
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    resetCaptcha();
    setMfaInitialStatus(null);
    setStep("email");
    setView("signin");
  };

  const handleMfaSuccess = useCallback(() => {
    toast.success(copy.verified);

    if (recoveryMode) {
      window.history.replaceState({}, "", "/dashboard/login?mode=recovery");
      setInlineError("");
      setView("recovery");
      return;
    }

    window.history.replaceState({}, "", "/dashboard/login");
    navigate("/dashboard");
  }, [copy.verified, navigate, recoveryMode]);

  const handleMfaCancel = useCallback(() => {
    window.history.replaceState({}, "", "/dashboard/login");
    setPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setMfaInitialStatus(null);
    setStep("email");
    setView("signin");
    setInlineError("");
  }, []);

  const captchaPending = isDashboardTurnstileConfigured && !captchaToken;
  const shownError =
    inlineError || (view === "forgot" && recoveryLinkFailed ? copy.recoveryLinkInvalid : "");
  const hasError = Boolean(shownError);
  const errorMessage = hasError ? (
    <div role="alert" className="login-message login-error">
      {shownError}
    </div>
  ) : null;

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      data-login-theme={theme}
      className="login-root min-h-[100dvh] print:hidden"
    >
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
        }
      `}</style>
      <main className="login-panel">
        <img src="/logo.svg" alt="Space Call" width={84} height={57} className="login-logo" />

        {view === "mfa" ? (
          <DashboardMfaStep
            initialStatus={mfaInitialStatus}
            requireAuthenticator={recoveryMode}
            onSuccess={handleMfaSuccess}
            onCancel={handleMfaCancel}
            theme={theme}
          />
        ) : (
          <div className="login-intro">
            <h1 className="login-heading">{t(title)}</h1>
            {view !== "signin" || step === "email" ? (
              <p className="login-description">{t(description)}</p>
            ) : (
              <button
                type="button"
                onClick={changeEmail}
                disabled={loading}
                className="login-account"
                title={copy.changeEmail}
              >
                <bdi>{email.trim()}</bdi>
                <ChevronDown className="size-4" aria-hidden="true" />
                <span className="sr-only">{copy.changeEmail}</span>
              </button>
            )}
          </div>
        )}

        {view === "signin" ? (
          <div className="login-form">
            {step === "email" ? (
              <EmailField
                value={email}
                onChange={setEmail}
                autoComplete="username"
                invalid={hasError}
                onEnter={continueWithEmail}
              />
            ) : (
              <>
                {/* Lets password managers match the saved password to this account. */}
                <input
                  type="email"
                  autoComplete="username"
                  value={email}
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                  className="sr-only"
                />
                <PasswordField
                  value={password}
                  onChange={setPassword}
                  visible={showPassword}
                  onToggle={() => setShowPassword((value) => !value)}
                  autoFocus
                  invalid={hasError}
                  onEnter={() => void submit()}
                />
              </>
            )}

            {errorMessage}

            <TurnstileChallenge
              onTokenChange={handleCaptchaToken}
              resetNonce={captchaResetNonce}
              theme={theme}
            />

            <div className="login-actions is-row">
              {step === "email" ? (
                <SubmitButton label={copy.next} loading={false} onClick={continueWithEmail} />
              ) : (
                <>
                  <SubmitButton
                    label={copy.signIn}
                    loading={loading}
                    disabled={captchaPending}
                    onClick={() => void submit()}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setInlineError("");
                      setPassword("");
                      setShowPassword(false);
                      resetCaptcha();
                      setView("forgot");
                    }}
                    className="login-link"
                  >
                    {copy.forgotPassword}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : null}

        {view === "forgot" ? (
          <div className="login-form">
            {resetSent ? (
              <div role="status">
                <div className="text-lg font-semibold">{copy.recoveryReceived}</div>
                <p className="login-description">{copy.recoveryBody}</p>
              </div>
            ) : (
              <>
                <EmailField
                  value={email}
                  onChange={setEmail}
                  autoComplete="email"
                  invalid={hasError}
                  onEnter={() => void sendReset()}
                />

                {errorMessage}

                <TurnstileChallenge
                  onTokenChange={handleCaptchaToken}
                  resetNonce={captchaResetNonce}
                  theme={theme}
                />
              </>
            )}

            <div className="login-actions is-row">
              {resetSent ? null : (
                <SubmitButton
                  label={copy.sendRecovery}
                  loading={loading}
                  disabled={captchaPending}
                  onClick={() => void sendReset()}
                />
              )}
              <button type="button" onClick={backToSignIn} className="login-link">
                {copy.backToSignIn}
              </button>
            </div>
          </div>
        ) : null}

        {view === "recovery" ? (
          <div className="login-form">
            <PasswordField
              label={copy.newPassword}
              value={newPassword}
              onChange={setNewPassword}
              visible={showNewPassword}
              onToggle={() => setShowNewPassword((value) => !value)}
              autoComplete="new-password"
              invalid={hasError}
            />
            <PasswordField
              label={copy.confirmPassword}
              value={confirmPassword}
              onChange={setConfirmPassword}
              visible={showConfirmPassword}
              onToggle={() => setShowConfirmPassword((value) => !value)}
              autoComplete="new-password"
              invalid={hasError}
              onEnter={() => void saveNewPassword()}
            />
            <p className="login-message">{copy.passwordHint}</p>

            {errorMessage}

            <div className="login-actions is-row">
              <SubmitButton
                label={copy.updatePassword}
                loading={loading}
                onClick={() => void saveNewPassword()}
              />
            </div>
          </div>
        ) : null}
      </main>

      <footer className="login-footer">
        <p>{copy.antiPhishing}</p>
        <ThemeLanguageControls theme={theme} onThemeToggle={toggleTheme} />
      </footer>
    </div>
  );
}
