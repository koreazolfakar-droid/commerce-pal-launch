import { Copy, Eye, EyeOff, Fingerprint, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { useLanguage } from "@/dashboard/i18n";
import {
  beginDashboardTotpEnrollment,
  ensureDashboardMfaActivated,
  getDashboardMfaStatus,
  isDashboardPasskeySupported,
  prepareDashboardPasskeySecondFactor,
  signOutDashboard,
  verifyDashboardPasskeySecondFactor,
  verifyDashboardTotp,
  type DashboardTotpEnrollment,
  type DashboardMfaStatus,
} from "@/dashboard/data/catalog";

type MfaMode = "loading" | "choice" | "enroll" | "challenge";
type LoginTheme = "light" | "dark";

const mfaCopy = {
  en: {
    setupTitle: "Set up verification",
    verifyTitle: "Confirm your identity",
    setupDescription: "Scan the QR code with your authenticator app, then enter the current code.",
    verifyDescription: "Enter the current code from your authenticator app to continue.",
    choiceTitle: "Choose your second step",
    choiceDescription:
      "Use your device's fingerprint, face unlock or PIN, or enter a code from your authenticator app.",
    authenticatorOption: "Use an authenticator code",
    passkeyOption: "Continue with fingerprint",
    passkeyFailed:
      "Fingerprint verification didn't complete. Try again or use an authenticator code.",
    preparing: "Preparing verification…",
    cannotScan: "Can't scan the QR? The setup key is hidden by default.",
    hideKey: "Hide setup key",
    revealKey: "Reveal setup key",
    copyKey: "Copy setup key",
    keyNotice: "The setup key hides automatically. Never share the QR code or setup key.",
    openApp: "Open authenticator app",
    codeLabel: "Verification code",
    enableContinue: "Enable and continue",
    verifyContinue: "Verify and continue",
    signOut: "Sign out",
    expired: "Verification expired. Sign in again to continue.",
    notReady: "Verification is not ready yet.",
    invalidCode: "Enter the numeric code from your authenticator app.",
    verified: "Identity verified.",
    failed: "The code could not be confirmed. Check the current code and try again.",
    tooMany: "Too many attempts. Wait a moment and try again.",
    unavailable: "Verification is temporarily unavailable. Try again shortly.",
    revealBeforeCopy: "Reveal the setup key before copying it.",
    copied: "Setup key copied and hidden again.",
    copyFailed: "Could not copy the setup key.",
    setupKeyLabel: "Authenticator setup key",
    qrAlt: "Authenticator setup QR code",
  },
  ar: {
    setupTitle: "إعداد التحقق",
    verifyTitle: "تأكيد الهوية",
    setupDescription: "امسح رمز QR بتطبيق المصادقة ثم أدخل الرمز الحالي.",
    verifyDescription: "أدخل الرمز الحالي من تطبيق المصادقة للمتابعة.",
    choiceTitle: "أكّد أنك صاحب الحساب",
    choiceDescription: "استخدم بصمة جهازك أو الوجه أو رمز PIN، أو أدخل رمزًا من تطبيق المصادقة.",
    authenticatorOption: "استخدام رمز تطبيق المصادقة",
    passkeyOption: "المتابعة بالبصمة",
    passkeyFailed: "لم يكتمل التحقق بالبصمة. حاول مجددًا أو استخدم رمز تطبيق المصادقة.",
    preparing: "جارٍ تجهيز التحقق…",
    cannotScan: "تعذر مسح رمز QR؟ مفتاح الإعداد مخفي افتراضيًا.",
    hideKey: "إخفاء مفتاح الإعداد",
    revealKey: "إظهار مفتاح الإعداد",
    copyKey: "نسخ مفتاح الإعداد",
    keyNotice: "يُخفى مفتاح الإعداد تلقائيًا. لا تشارك رمز QR أو مفتاح الإعداد.",
    openApp: "فتح تطبيق المصادقة",
    codeLabel: "رمز التحقق",
    enableContinue: "تفعيل ومتابعة",
    verifyContinue: "تحقق ومتابعة",
    signOut: "تسجيل الخروج",
    expired: "انتهت مهلة التحقق. سجّل الدخول من جديد للمتابعة.",
    notReady: "التحقق غير جاهز بعد.",
    invalidCode: "أدخل الرمز الرقمي من تطبيق المصادقة.",
    verified: "تم تأكيد الهوية.",
    failed: "تعذر تأكيد الرمز. تحقق من الرمز الحالي وحاول مجددًا.",
    tooMany: "محاولات كثيرة. انتظر قليلًا ثم حاول مجددًا.",
    unavailable: "التحقق غير متاح مؤقتًا. حاول بعد قليل.",
    revealBeforeCopy: "أظهر مفتاح الإعداد قبل نسخه.",
    copied: "تم نسخ مفتاح الإعداد وإخفاؤه مجددًا.",
    copyFailed: "تعذر نسخ مفتاح الإعداد.",
    setupKeyLabel: "مفتاح إعداد المصادقة",
    qrAlt: "رمز QR لإعداد المصادقة",
  },
} as const;

const MFA_CHALLENGE_WINDOW_MS = 5 * 60 * 1000;
const MFA_SECRET_REVEAL_MS = 15 * 1000;

function qrImageSource(value: string) {
  if (value.startsWith("data:")) return value;
  if (value.trim().startsWith("<svg")) {
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(value)}`;
  }
  return value;
}

export default function DashboardMfaStep({
  onSuccess,
  onCancel,
  initialStatus = null,
  requireAuthenticator = false,
  theme = "dark",
}: {
  onSuccess: () => void;
  onCancel: () => void;
  initialStatus?: DashboardMfaStatus | null;
  /** Changing the password needs the authenticator code; the server refuses a passkey for it. */
  requireAuthenticator?: boolean;
  theme?: LoginTheme;
}) {
  const { lang, t } = useLanguage();
  const copy = mfaCopy[lang];
  // Only use the authenticated handoff once. Direct MFA links still fetch fresh status.
  const initialStatusRef = useRef(initialStatus);
  const [mode, setMode] = useState<MfaMode>("loading");
  const [factorId, setFactorId] = useState("");
  const [enrollment, setEnrollment] = useState<DashboardTotpEnrollment | null>(null);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [secretRevealed, setSecretRevealed] = useState(false);
  const [challengeExpiresAt, setChallengeExpiresAt] = useState(
    () => Date.now() + MFA_CHALLENGE_WINDOW_MS,
  );
  const [remainingSeconds, setRemainingSeconds] = useState(() =>
    Math.ceil(MFA_CHALLENGE_WINDOW_MS / 1000),
  );
  const [challengeExpired, setChallengeExpired] = useState(false);
  const passkeySupported = useMemo(
    () => !requireAuthenticator && isDashboardPasskeySupported(),
    [requireAuthenticator],
  );

  const initialize = useCallback(async () => {
    setError("");
    setMode("loading");

    try {
      const status = initialStatusRef.current ?? (await getDashboardMfaStatus());
      initialStatusRef.current = null;
      if (!status) {
        await signOutDashboard().catch(() => undefined);
        onCancel();
        return;
      }

      const verified = requireAuthenticator
        ? status.ready && status.currentLevel === "aal2"
        : status.ready;

      if (!status.ready) {
        const authenticatedAt = status.authenticatedAt
          ? new Date(status.authenticatedAt).getTime()
          : Number.NaN;
        const deadline = authenticatedAt + MFA_CHALLENGE_WINDOW_MS;

        if (!Number.isFinite(authenticatedAt) || Date.now() >= deadline) {
          setCode("");
          setEnrollment(null);
          setSecretRevealed(false);
          await signOutDashboard().catch(() => undefined);
          onCancel();
          return;
        }

        setChallengeExpiresAt(deadline);
      }

      if (verified) {
        onSuccess();
        return;
      }

      if (status.currentLevel === "aal2" && status.verifiedFactorId) {
        await ensureDashboardMfaActivated();
        onSuccess();
        return;
      }

      if (status.verifiedFactorId) {
        setFactorId(status.verifiedFactorId);
        setEnrollment(null);
        setMode(passkeySupported ? "choice" : "challenge");
        return;
      }

      const nextEnrollment = await beginDashboardTotpEnrollment();
      setEnrollment(nextEnrollment);
      setFactorId(nextEnrollment.factorId);
      setMode("enroll");
    } catch {
      setError(copy.notReady);
      setMode("challenge");
    }
  }, [copy.notReady, onCancel, onSuccess, passkeySupported, requireAuthenticator]);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    if (mode === "choice") prepareDashboardPasskeySecondFactor();
  }, [mode]);

  useEffect(() => {
    const updateRemaining = () => {
      const remaining = Math.max(0, Math.ceil((challengeExpiresAt - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      if (remaining === 0) {
        setChallengeExpired(true);
        setCode("");
        setEnrollment(null);
        setSecretRevealed(false);
      }
    };

    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [challengeExpiresAt]);

  useEffect(() => {
    if (!challengeExpired) return;

    let cancelled = false;
    void signOutDashboard()
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) onCancel();
      });

    return () => {
      cancelled = true;
    };
  }, [challengeExpired, onCancel]);

  useEffect(() => {
    if (!secretRevealed) return;

    const timer = window.setTimeout(() => {
      setSecretRevealed(false);
    }, MFA_SECRET_REVEAL_MS);

    return () => window.clearTimeout(timer);
  }, [secretRevealed]);

  const verifyPasskey = async () => {
    setError("");
    if (challengeExpired || remainingSeconds <= 0) {
      setError(copy.expired);
      return;
    }

    setLoading(true);
    try {
      await verifyDashboardPasskeySecondFactor();
      toast.success(copy.verified);
      onSuccess();
    } catch {
      setError(copy.passkeyFailed);
      toast.error(copy.passkeyFailed);
    } finally {
      setLoading(false);
    }
  };

  const verify = async () => {
    setError("");
    if (challengeExpired || remainingSeconds <= 0) {
      setError(copy.expired);
      return;
    }
    if (!factorId) {
      setError(copy.notReady);
      return;
    }

    const normalizedCode = code.replace(/\s+/g, "");
    if (!/^\d{6,10}$/.test(normalizedCode)) {
      setError(copy.invalidCode);
      return;
    }

    setLoading(true);
    try {
      await verifyDashboardTotp(factorId, normalizedCode);
      toast.success(copy.verified);
      onSuccess();
    } catch (cause) {
      const safeMessage =
        cause instanceof Error &&
        cause.message === "Too many verification attempts. Wait a moment and try again."
          ? copy.tooMany
          : cause instanceof Error &&
              cause.message ===
                "Verification service is temporarily unavailable. Try again shortly."
            ? copy.unavailable
            : copy.failed;
      setError(safeMessage);
      toast.error(safeMessage);
      setCode("");
    } finally {
      setLoading(false);
    }
  };

  const cancel = async () => {
    setLoading(true);
    setCode("");
    setEnrollment(null);
    setSecretRevealed(false);
    await signOutDashboard().catch(() => undefined);
    setLoading(false);
    onCancel();
  };

  const copySecret = async () => {
    if (!enrollment?.secret || !secretRevealed) {
      toast.error(copy.revealBeforeCopy);
      return;
    }
    try {
      await navigator.clipboard.writeText(enrollment.secret);
      setSecretRevealed(false);
      toast.success(copy.copied);
    } catch {
      toast.error(copy.copyFailed);
    }
  };

  const title =
    mode === "enroll" ? copy.setupTitle : mode === "choice" ? copy.choiceTitle : copy.verifyTitle;
  const description =
    mode === "enroll"
      ? copy.setupDescription
      : mode === "choice"
        ? copy.choiceDescription
        : copy.verifyDescription;

  const qrSource = useMemo(
    () => (enrollment?.qrCode ? qrImageSource(enrollment.qrCode) : ""),
    [enrollment?.qrCode],
  );

  const errorMessage = error ? (
    <div role="alert" className="login-message login-error">
      {error}
    </div>
  ) : null;

  const signOutButton = (
    <button type="button" onClick={() => void cancel()} disabled={loading} className="login-link">
      {copy.signOut}
    </button>
  );

  if (mode === "loading") {
    return (
      <div role="status" className="login-intro login-description">
        <div className="flex items-center gap-2.5">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          {copy.preparing}
        </div>
      </div>
    );
  }

  return (
    <div data-testid="dashboard-mfa-step" data-theme={theme} className="login-step">
      <div className="login-intro">
        <h1 className="login-heading">{t(title)}</h1>
        <p className="login-description">{t(description)}</p>
      </div>

      <div className={mode === "enroll" ? "login-form is-tall" : "login-form"}>
        {mode === "choice" ? (
          <>
            {errorMessage}
            <div className="login-actions is-first">
              <button
                type="button"
                onClick={() => void verifyPasskey()}
                disabled={loading || !passkeySupported || challengeExpired}
                aria-busy={loading}
                className="login-submit"
              >
                {loading ? (
                  <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Fingerprint className="size-5" aria-hidden="true" />
                )}
                {copy.passkeyOption}
              </button>
              <button
                type="button"
                onClick={() => {
                  setError("");
                  setMode("challenge");
                }}
                disabled={loading}
                className="login-secondary"
              >
                {copy.authenticatorOption}
              </button>
              {signOutButton}
            </div>
          </>
        ) : null}

        {mode === "enroll" && enrollment ? (
          <>
            <div className="login-qr">
              <img
                src={qrSource}
                alt={copy.qrAlt}
                className="aspect-square w-full object-contain"
                draggable={false}
              />
            </div>

            {enrollment.uri.startsWith("otpauth://") ? (
              <a href={enrollment.uri} className="login-secondary">
                {copy.openApp}
              </a>
            ) : null}

            <p className="login-message">{copy.cannotScan}</p>
            <div className="login-secret" dir="ltr">
              <code aria-label={copy.setupKeyLabel}>
                {secretRevealed ? enrollment.secret : "•••• •••• •••• ••••"}
              </code>
              <button
                type="button"
                onClick={() => setSecretRevealed((value) => !value)}
                className="login-icon-button"
                aria-label={secretRevealed ? copy.hideKey : copy.revealKey}
              >
                {secretRevealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
              <button
                type="button"
                onClick={() => void copySecret()}
                disabled={!secretRevealed}
                className="login-icon-button"
                aria-label={copy.copyKey}
              >
                <Copy className="size-4" />
              </button>
            </div>
            <p className="login-message">{copy.keyNotice}</p>
          </>
        ) : null}

        {mode !== "choice" ? (
          <>
            <label className="login-field">
              <input
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 10))}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void verify();
                }}
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                disabled={challengeExpired}
                dir="ltr"
                placeholder=" "
                aria-invalid={Boolean(error)}
                className="login-input login-code"
              />
              <span className="login-label">{copy.codeLabel}</span>
            </label>
            {errorMessage}
            <div className="login-actions is-row">
              <button
                type="button"
                onClick={() => void verify()}
                disabled={loading || challengeExpired}
                aria-busy={loading}
                className="login-submit"
              >
                {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {mode === "enroll" ? copy.enableContinue : copy.verifyContinue}
              </button>
              {signOutButton}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
