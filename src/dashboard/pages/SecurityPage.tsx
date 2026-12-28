import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { useLanguage } from "@/dashboard/i18n";
import { AlertCircle, Fingerprint, KeyRound, Loader2, LogOut, Pencil, RefreshCw, Trash2 } from "lucide-react";
import "@/dashboard/styles/settings.css";
import { dashboardLocale, formatDateTime } from "@/dashboard/lib/format";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDashboardDialogFocus } from "@/dashboard/hooks/useDashboardDialogFocus";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { useLocation } from "wouter";
import {
  deleteDashboardPasskey,
  getDashboardMfaStatus,
  getDashboardSecuritySnapshot,
  isDashboardPasskeySupported,
  listDashboardPasskeys,
  registerDashboardPasskey,
  renameDashboardPasskey,
  signOutAllDashboardSessions,
  signOutDashboard,
  signOutOtherDashboardSessions,
  verifyDashboardTotp,
  type DashboardPasskey,
  type DashboardSecurityEvent,
  type DashboardSecuritySnapshot,
} from "@/dashboard/data/catalog";

function eventLabel(type: string) {
  const labels: Record<string, string> = {
    login_success: "Secure login",
    mfa_verified: "Authenticator verified",
    mfa_enabled: "MFA enabled",
    password_changed: "Password changed",
    signout_local: "Current session signed out",
    signout_others: "Other sessions revoked",
    signout_global: "All sessions revoked",
    passkey_registered: "Passkey added",
    passkey_renamed: "Passkey renamed",
    passkey_deleted: "Passkey removed",
  };
  return labels[type] ?? type.replaceAll("_", " ");
}

function deviceLabel(userAgent: string) {
  const ua = userAgent.toLowerCase();
  const platform = ua.includes("android")
    ? "Android"
    : ua.includes("iphone") || ua.includes("ipad")
      ? "iOS / iPadOS"
      : ua.includes("windows")
        ? "Windows"
        : ua.includes("mac os") || ua.includes("macintosh")
          ? "macOS"
          : ua.includes("linux")
            ? "Linux"
            : "Unknown device";

  const browser = ua.includes("edg/")
    ? "Edge"
    : ua.includes("chrome/")
      ? "Chrome"
      : ua.includes("firefox/")
        ? "Firefox"
        : ua.includes("safari/")
          ? "Safari"
          : "Browser";

  return `${platform} · ${browser}`;
}

function SecurityEventRow({ event }: { event: DashboardSecurityEvent }) {
  const { t, lang } = useLanguage();
  return (
    <li className="sc-set-row">
      <div className="sc-set-row-main">
        <div className="sc-set-row-title">{t(eventLabel(event.eventType))}</div>
        <div className="sc-set-row-meta">
          {lang === "ar"
            ? deviceLabel(event.userAgent)
                .replace("Unknown device", "جهاز غير معروف")
                .replace(/Browser$/, "متصفح")
            : deviceLabel(event.userAgent)}
        </div>
      </div>
      <time className="sc-set-row-time" dateTime={event.createdAt}>
        {formatDateTime(event.createdAt, lang)}
      </time>
    </li>
  );
}

export default function SecurityPage() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const L = (en: string, arabic: string) => (ar ? arabic : en);
  const [, navigate] = useLocation();
  const [snapshot, setSnapshot] = useState<DashboardSecuritySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<"local" | "others" | "global" | null>(null);
  const [passkeys, setPasskeys] = useState<DashboardPasskey[]>([]);
  const [passkeyError, setPasskeyError] = useState("");
  const [passkeyAction, setPasskeyAction] = useState<string | null>(null);
  const [editingPasskeyId, setEditingPasskeyId] = useState<string | null>(null);
  const [passkeyName, setPasskeyName] = useState("");
  const [passkeyStepUp, setPasskeyStepUp] = useState<
    { type: "register" } | { type: "delete"; passkey: DashboardPasskey } | null
  >(null);
  const [passkeyTotpCode, setPasskeyTotpCode] = useState("");
  const [passkeyStepUpError, setPasskeyStepUpError] = useState("");
  const [passkeyStepUpBusy, setPasskeyStepUpBusy] = useState(false);
  const passkeySupported = useMemo(() => isDashboardPasskeySupported(), []);
  const passkeyDialogRef = useRef<HTMLDivElement>(null);

  const loadPasskeys = useCallback(async () => {
    if (!passkeySupported) {
      setPasskeys([]);
      setPasskeyError("Passkeys are not supported by this browser or secure context.");
      return;
    }

    try {
      setPasskeys(await listDashboardPasskeys());
      setPasskeyError("");
    } catch (cause) {
      setPasskeys([]);
      setPasskeyError(cause instanceof Error ? cause.message : "Unable to load passkeys.");
    }
  }, [passkeySupported]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSnapshot(await getDashboardSecuritySnapshot());
      await loadPasskeys();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Unable to load security center.");
    } finally {
      setLoading(false);
    }
  }, [loadPasskeys]);

  useEffect(() => {
    void load();
  }, [load]);

  const sessionExpiry = useMemo(() => {
    if (!snapshot?.expiresAt) return "Unavailable";
    const expires = new Date(snapshot.expiresAt);
    return Number.isNaN(expires.getTime()) ? "Unavailable" : formatDateTime(expires, lang);
  }, [snapshot?.expiresAt, lang]);

  const signOutCurrent = async () => {
    setAction("local");
    try {
      await signOutDashboard();
      navigate("/dashboard/login");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Sign out failed.");
    } finally {
      setAction(null);
    }
  };

  const signOutOthers = async () => {
    if (
      !window.confirm(
        localizeMessage(
          "Sign out every other Space Call dashboard session and keep this device signed in?",
        ),
      )
    )
      return;
    setAction("others");
    try {
      await signOutOtherDashboardSessions();
      toast.success("All other sessions were revoked.");
      await load();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not revoke other sessions.");
    } finally {
      setAction(null);
    }
  };

  const signOutAll = async () => {
    if (
      !window.confirm(
        localizeMessage("Sign out every Space Call dashboard session on every device?"),
      )
    )
      return;
    setAction("global");
    try {
      await signOutAllDashboardSessions();
      navigate("/dashboard/login");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not revoke all sessions.");
    } finally {
      setAction(null);
    }
  };

  const openPasskeyStepUp = (
    request: { type: "register" } | { type: "delete"; passkey: DashboardPasskey },
  ) => {
    setPasskeyTotpCode("");
    setPasskeyStepUpError("");
    setPasskeyStepUp(request);
  };

  const closePasskeyStepUp = () => {
    if (passkeyStepUpBusy) return;
    setPasskeyStepUp(null);
    setPasskeyTotpCode("");
    setPasskeyStepUpError("");
  };

  useDashboardDialogFocus(
    Boolean(passkeyStepUp),
    passkeyDialogRef,
    passkeyStepUpBusy ? undefined : closePasskeyStepUp,
  );

  const addPasskey = () => {
    openPasskeyStepUp({ type: "register" });
  };

  const confirmPasskeyStepUp = async () => {
    if (!passkeyStepUp) return;

    const normalizedCode = passkeyTotpCode.replace(/\s+/g, "");
    if (!/^\d{6,10}$/.test(normalizedCode)) {
      setPasskeyStepUpError("Enter the numeric code from your authenticator app.");
      return;
    }

    setPasskeyStepUpBusy(true);
    setPasskeyStepUpError("");
    try {
      const status = await getDashboardMfaStatus();
      if (!status?.verifiedFactorId) {
        throw new Error("A verified authenticator is required before changing passkeys.");
      }

      // Fresh step-up: require a new authenticator challenge immediately before
      // every passkey add/remove operation. The verification is not cached or reused.
      await verifyDashboardTotp(status.verifiedFactorId, normalizedCode);

      if (passkeyStepUp.type === "register") {
        setPasskeyAction("register");
        const passkey = await registerDashboardPasskey();
        toast.success(`Passkey added${passkey.friendlyName ? `: ${passkey.friendlyName}` : "."}`);
      } else {
        const target = passkeyStepUp.passkey;
        setPasskeyAction(`delete:${target.id}`);
        await deleteDashboardPasskey(target.id);
        toast.success("Passkey removed.");
      }

      setPasskeyStepUp(null);
      setPasskeyTotpCode("");
      await load();
    } catch (cause) {
      setPasskeyTotpCode("");
      setPasskeyStepUpError(
        cause instanceof Error ? cause.message : "Authenticator verification failed.",
      );
    } finally {
      setPasskeyStepUpBusy(false);
      setPasskeyAction(null);
    }
  };

  const beginRenamePasskey = (passkey: DashboardPasskey) => {
    setEditingPasskeyId(passkey.id);
    setPasskeyName(passkey.friendlyName || "My device");
  };

  const savePasskeyName = async (passkeyId: string) => {
    setPasskeyAction(`rename:${passkeyId}`);
    try {
      await renameDashboardPasskey(passkeyId, passkeyName);
      toast.success("Passkey renamed.");
      setEditingPasskeyId(null);
      setPasskeyName("");
      await load();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not rename passkey.");
    } finally {
      setPasskeyAction(null);
    }
  };

  const removePasskey = (passkey: DashboardPasskey) => {
    if (
      !window.confirm(
        localizeMessage(
          `Remove ${passkey.friendlyName || "this passkey"}? You will no longer be able to use it to sign in.`,
        ),
      )
    )
      return;
    openPasskeyStepUp({ type: "delete", passkey });
  };

  if (loading && !snapshot) {
    return (
      <div className="sc-set" role="status" aria-label={L("Loading security", "جارٍ تحميل الأمان")}>
        <div className="sc-set-panel">
          <div className="sc-set-status">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="sc-set-status-item">
                <div className="sc-set-skeleton" style={{ width: "35%" }} />
                <div className="sc-set-skeleton is-short" style={{ width: "60%" }} />
              </div>
            ))}
          </div>
        </div>
        <div className="sc-set-panel grid min-h-[260px] place-items-center">
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="sc-set">
        <div className="sc-set-panel sc-set-empty is-error" role="alert">
          <AlertCircle className="sc-set-error-icon" aria-hidden="true" />
          <strong>{t("Security information is unavailable for this session.")}</strong>
          <p>
            {L(
              "Check your connection, then try again. If it keeps failing, sign in again.",
              "تحقق من الاتصال ثم أعد المحاولة. إذا استمر الخطأ، سجّل الدخول من جديد.",
            )}
          </p>
          <button type="button" onClick={() => void load()} className="sc-set-btn">
            <RefreshCw /> {t("Retry")}
          </button>
        </div>
      </div>
    );
  }

  const mfaOk = snapshot.passkeyStepUpReady || (snapshot.mfaRequired && snapshot.currentLevel === "aal2");
  const shortDate = (value: string) =>
    new Date(value).toLocaleDateString(dashboardLocale(lang), {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  return (
    <div className="sc-set">
      <PageHeader
        eyebrow="System / Security"
        title="Security Center"
        description={L(
          "Two-step verification, passkeys, bot protection, sessions and security activity.",
          "التحقق بخطوتين ومفاتيح المرور والحماية من الروبوتات والجلسات والنشاط الأمني.",
        )}
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5${loading ? " animate-spin" : ""}`} /> {t("Refresh")}
        </button>
      </PageHeader>

      <section className="sc-set-panel" aria-labelledby="security-status-title">
        <div className="sc-set-panel-head">
          <div>
            <h2 id="security-status-title" className="sc-set-panel-title">
              {L("Protection status", "حالة الحماية")}
            </h2>
            <p className="sc-set-panel-desc">
              {L("What protects this account right now.", "ما يحمي هذا الحساب الآن.")}
            </p>
          </div>
        </div>
        <dl className="sc-set-status">
          <div className="sc-set-status-item">
            <dt>{t("MFA protection")}</dt>
            <dd>
              <div className="sc-set-status-value">
                <span className={`sc-set-dot ${mfaOk ? "is-ok" : "is-warn"}`} aria-hidden="true" />
                {snapshot.passkeyStepUpReady
                  ? t("Passkey verified")
                  : snapshot.mfaRequired && snapshot.currentLevel === "aal2"
                    ? t("AAL2 active")
                    : t("Attention required")}
              </div>
              <div className="sc-set-status-detail">
                {snapshot.passkeyStepUpReady
                  ? t("This password session completed a server-verified WebAuthn second step.")
                  : snapshot.mfaEnrolledAt
                    ? `${L("Enrolled", "مفعّل منذ")} ${shortDate(snapshot.mfaEnrolledAt)}`
                    : t("Authenticator enrollment incomplete")}
              </div>
            </dd>
          </div>

          <div className="sc-set-status-item">
            <dt>{t("Bot protection")}</dt>
            <dd>
              <div className="sc-set-status-value">
                <span
                  className={`sc-set-dot ${snapshot.turnstileConfigured ? "is-ok" : "is-warn"}`}
                  aria-hidden="true"
                />
                {snapshot.turnstileConfigured ? t("Client configured") : t("Site key missing")}
              </div>
              <div className="sc-set-status-detail">
                {L(
                  "Site key status only. Supabase Auth must also have Cloudflare Turnstile enabled with the matching Secret Key.",
                  "حالة مفتاح الموقع فقط. يجب أيضًا تفعيل Cloudflare Turnstile في Supabase Auth بالمفتاح السري المطابق.",
                )}
              </div>
            </dd>
          </div>

          <div className="sc-set-status-item">
            <dt>{t("Current session")}</dt>
            <dd>
              <div className="sc-set-status-value">
                <bdi dir="ltr" className="min-w-0 truncate">{snapshot.email}</bdi>
              </div>
              <div className="sc-set-status-detail">
                {t("Access token expiry:")} <bdi>{ar && sessionExpiry === "Unavailable" ? "غير متاح" : sessionExpiry}</bdi>
              </div>
            </dd>
          </div>

          <div className="sc-set-status-item">
            <dt>{L("Passkeys", "مفاتيح المرور")}</dt>
            <dd>
              <div className="sc-set-status-value">
                <span className={`sc-set-dot ${passkeyError ? "is-warn" : passkeys.length ? "is-ok" : ""}`} aria-hidden="true" />
                {passkeyError
                  ? t("Needs attention")
                  : ar
                    ? `${passkeys.length} مسجّل`
                    : `${passkeys.length} registered`}
              </div>
              <div className="sc-set-status-detail">
                {passkeyError
                  ? t("Passkey service is not ready on this device or project.")
                  : t("Phishing-resistant sign-in credentials.")}
              </div>
            </dd>
          </div>
        </dl>
      </section>

      <section className="sc-set-panel" aria-labelledby="security-passkeys-title">
        <div className="sc-set-panel-head">
          <div>
            <h2 id="security-passkeys-title" className="sc-set-panel-title">
              {t("Passkeys & biometrics")}
            </h2>
            <p className="sc-set-panel-desc">
              {L(
                "Use fingerprint, face unlock, device PIN or a hardware security key. Your biometric data never leaves your device.",
                "استخدم البصمة أو التعرّف على الوجه أو رمز الجهاز أو مفتاح أمان. بياناتك الحيوية لا تغادر جهازك أبدًا.",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void addPasskey()}
            disabled={passkeyAction !== null || Boolean(passkeyError) || !passkeySupported}
            className="sc-set-btn is-primary"
          >
            {passkeyAction === "register" ? (
              <Loader2 className="animate-spin" />
            ) : (
              <Fingerprint />
            )}
            {t("Add passkey")}
          </button>
        </div>

        {passkeyError ? (
          <div className="p-4">
            <div className="sc-set-notice is-warn !mb-0" role="status">
              <p>{localizeMessage(passkeyError)}</p>
            </div>
          </div>
        ) : passkeys.length ? (
          <ul className="sc-set-rows">
            {passkeys.map((passkey) => {
              const renaming = editingPasskeyId === passkey.id;
              const busy = passkeyAction?.endsWith(passkey.id) ?? false;
              return (
                <li key={passkey.id} className="sc-set-row">
                  <div className="sc-set-row-main">
                    {renaming ? (
                      <div className="sc-set-rename">
                        <input
                          value={passkeyName}
                          onChange={(event) => setPasskeyName(event.target.value)}
                          maxLength={120}
                          autoFocus
                          aria-label={t("Rename passkey")}
                          className="sc-set-input"
                          onKeyDown={(event) => {
                            if (event.key === "Enter") void savePasskeyName(passkey.id);
                            if (event.key === "Escape") {
                              setEditingPasskeyId(null);
                              setPasskeyName("");
                            }
                          }}
                        />
                        <button
                          type="button"
                          disabled={busy || !passkeyName.trim()}
                          onClick={() => void savePasskeyName(passkey.id)}
                          className="sc-set-btn is-primary"
                        >
                          {t("Save")}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setEditingPasskeyId(null);
                            setPasskeyName("");
                          }}
                          className="sc-set-btn"
                        >
                          {L("Cancel", "إلغاء")}
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="sc-set-row-title">
                          {passkey.friendlyName || L("Passkey", "مفتاح مرور")}
                        </div>
                        <div className="sc-set-row-meta">
                          {L("Added", "أُضيف")} {formatDateTime(passkey.createdAt, lang)}
                          {passkey.lastUsedAt
                            ? ` · ${L("Last used", "آخر استخدام")} ${formatDateTime(passkey.lastUsedAt, lang)}`
                            : ""}
                        </div>
                      </>
                    )}
                  </div>
                  {!renaming ? (
                    <div className="sc-set-row-actions">
                      <button
                        type="button"
                        disabled={busy || passkeyAction === "register"}
                        onClick={() => beginRenamePasskey(passkey)}
                        className="sc-set-btn sc-set-icon-btn"
                        aria-label={t("Rename passkey")}
                        title={t("Rename passkey")}
                      >
                        <Pencil />
                      </button>
                      <button
                        type="button"
                        disabled={busy || passkeyAction === "register"}
                        onClick={() => void removePasskey(passkey)}
                        className="sc-set-btn sc-set-icon-btn is-danger"
                        aria-label={t("Remove passkey")}
                        title={t("Remove passkey")}
                      >
                        {passkeyAction === `delete:${passkey.id}` ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <Trash2 />
                        )}
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="sc-set-empty">
            <strong>{t("No passkeys registered")}</strong>
            <p>{t("Add one after MFA verification to enable passwordless sign-in.")}</p>
          </div>
        )}
      </section>

      <div className="sc-set-split">
        <section className="sc-set-panel" aria-labelledby="security-sessions-title">
          <div className="sc-set-panel-head">
            <div>
              <h2 id="security-sessions-title" className="sc-set-panel-title">
                {t("Session controls")}
              </h2>
              <p className="sc-set-panel-desc">
                {t("Revoke refresh sessions without exposing session tokens to the UI.")}
              </p>
            </div>
          </div>
          <ul className="sc-set-rows">
            <li className="sc-set-row">
              <div className="sc-set-row-main">
                <div className="sc-set-row-title">{L("This device", "هذا الجهاز")}</div>
                <div className="sc-set-row-meta">{t("Only end the current browser session.")}</div>
              </div>
              <button
                type="button"
                onClick={() => void signOutCurrent()}
                disabled={action !== null}
                className="sc-set-btn"
              >
                {action === "local" ? <Loader2 className="animate-spin" /> : <LogOut />}
                {t("Sign out this device")}
              </button>
            </li>
            <li className="sc-set-row">
              <div className="sc-set-row-main">
                <div className="sc-set-row-title">{L("Other devices", "الأجهزة الأخرى")}</div>
                <div className="sc-set-row-meta">
                  {t("Keep this device, revoke refresh tokens elsewhere.")}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void signOutOthers()}
                disabled={action !== null}
                className="sc-set-btn"
              >
                {action === "others" ? <Loader2 className="animate-spin" /> : <KeyRound />}
                {t("Sign out all other sessions")}
              </button>
            </li>
          </ul>
        </section>

        <section className="sc-set-panel" aria-labelledby="security-activity-title">
          <div className="sc-set-panel-head">
            <div>
              <h2 id="security-activity-title" className="sc-set-panel-title">
                {t("Recent security activity")}
              </h2>
              <p className="sc-set-panel-desc">
                {t("Only authenticated Space Call dashboard security events are shown.")}
              </p>
            </div>
          </div>
          {snapshot.events.length ? (
            <ul className="sc-set-rows">
              {snapshot.events.map((event) => (
                <SecurityEventRow key={event.id} event={event} />
              ))}
            </ul>
          ) : (
            <div className="sc-set-empty">
              <p>{t("No security events recorded yet.")}</p>
            </div>
          )}
        </section>
      </div>

      <section className="sc-set-panel is-danger mt-4" aria-labelledby="security-danger-title">
        <div className="sc-set-panel-head">
          <div>
            <h2 id="security-danger-title" className="sc-set-panel-title">
              {L("Danger zone", "منطقة الخطر")}
            </h2>
            <p className="sc-set-panel-desc">
              {t("Revoke refresh sessions on every device, including this one.")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOutAll()}
            disabled={action !== null}
            className="sc-set-btn is-danger"
          >
            {action === "global" ? <Loader2 className="animate-spin" /> : <LogOut />}
            {t("Sign out all sessions")}
          </button>
        </div>
      </section>

      {passkeyStepUp ? (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="passkey-step-up-title"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePasskeyStepUp();
          }}
        >
          <div
            ref={passkeyDialogRef}
            tabIndex={-1}
            className="sc-set sc-set-panel w-full max-w-md p-5 shadow-xl"
          >
            <h2 id="passkey-step-up-title" className="sc-set-panel-title">
              {passkeyStepUp.type === "register"
                ? t("Verify before adding a passkey")
                : t("Verify before removing this passkey")}
            </h2>
            <p className="sc-set-panel-desc">
              {L(
                "Enter a fresh code from your authenticator app. This verification is required for this operation only and is not reused.",
                "أدخل رمزًا جديدًا من تطبيق المصادقة. هذا التحقق مطلوب لهذه العملية فقط ولا يُعاد استخدامه.",
              )}
            </p>

            <label
              className="sc-set-label mt-5"
              htmlFor="passkey-totp-code"
            >
              {t("Authenticator code")}
            </label>
            <input
              id="passkey-totp-code"
              value={passkeyTotpCode}
              onChange={(event) =>
                setPasskeyTotpCode(event.target.value.replace(/\D+/g, "").slice(0, 10))
              }
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              disabled={passkeyStepUpBusy}
              dir="ltr"
              onKeyDown={(event) => {
                if (event.key === "Enter") void confirmPasskeyStepUp();
                if (event.key === "Escape") closePasskeyStepUp();
              }}
              className="sc-set-input !h-11 text-center !text-lg font-semibold tabular-nums tracking-[.28em]"
              aria-describedby={passkeyStepUpError ? "passkey-step-up-error" : undefined}
            />

            {passkeyStepUpError ? (
              <div
                id="passkey-step-up-error"
                role="alert"
                className="sc-set-notice is-danger mt-3 !mb-0"
              >
                <p>{passkeyStepUpError}</p>
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={closePasskeyStepUp}
                disabled={passkeyStepUpBusy}
                className="sc-set-btn"
              >
                {L("Cancel", "إلغاء")}
              </button>
              <button
                type="button"
                onClick={() => void confirmPasskeyStepUp()}
                disabled={passkeyStepUpBusy || !/^\d{6,10}$/.test(passkeyTotpCode)}
                className="sc-set-btn is-primary"
              >
                {passkeyStepUpBusy ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <KeyRound />
                )}
                {t("Verify & continue")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
