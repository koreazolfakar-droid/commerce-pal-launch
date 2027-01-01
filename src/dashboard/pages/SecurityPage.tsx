import Dialog from "@/dashboard/components/page/Dialog";
import Pill from "@/dashboard/components/page/Pill";
import {
  SettingsError,
  SettingsRow,
  SettingsSkeleton,
} from "@/dashboard/components/settings/SettingsParts";
import SettingsShell from "@/dashboard/components/settings/SettingsShell";
import { useLanguage } from "@/dashboard/i18n";
import { Fingerprint, Loader2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { dashboardLocale, formatDateTime } from "@/dashboard/lib/format";
import { useCallback, useEffect, useMemo, useState } from "react";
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

const EVENTS: Record<string, readonly [string, string]> = {
  login_success: ["Secure login", "دخول آمن"],
  mfa_verified: ["Authenticator verified", "تأكيد برمز المصادقة"],
  mfa_enabled: ["MFA enabled", "تفعيل التحقق بخطوتين"],
  password_changed: ["Password changed", "تغيير كلمة المرور"],
  signout_local: ["Current session signed out", "تسجيل خروج من هذا الجهاز"],
  signout_others: ["Other sessions revoked", "تسجيل خروج الأجهزة الأخرى"],
  signout_global: ["All sessions revoked", "تسجيل خروج كل الأجهزة"],
  passkey_registered: ["Passkey added", "إضافة مفتاح مرور"],
  passkey_renamed: ["Passkey renamed", "تغيير اسم مفتاح مرور"],
  passkey_deleted: ["Passkey removed", "حذف مفتاح مرور"],
};

function eventLabel(type: string, arabic: boolean) {
  return EVENTS[type]?.[arabic ? 1 : 0] ?? type.replaceAll("_", " ");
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
  const { lang } = useLanguage();
  return (
    <li className="sc-set-item">
      <div className="sc-set-item-main">
        <strong>{eventLabel(event.eventType, lang === "ar")}</strong>
        <p>
          {lang === "ar"
            ? deviceLabel(event.userAgent)
                .replace("Unknown device", "جهاز غير معروف")
                .replace(/Browser$/, "متصفح")
            : deviceLabel(event.userAgent)}
        </p>
      </div>
      <time dateTime={event.createdAt}>{formatDateTime(event.createdAt, lang)}</time>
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

  const shell = {
    place: "security" as const,
    eyebrow: "System / Security",
    title: "Security Center",
    actions: (
      <button
        type="button"
        onClick={() => void load()}
        disabled={loading}
        className="dashboard-button"
      >
        <RefreshCw className={loading ? "animate-spin" : undefined} aria-hidden="true" />
        <span>{t("Refresh")}</span>
      </button>
    ),
  };

  if (loading && !snapshot)
    return (
      <SettingsShell {...shell} busy>
        <div className="sc-set-form">
          <SettingsSkeleton label={L("Loading security", "جارٍ تحميل الأمان")} rows={5} />
        </div>
      </SettingsShell>
    );

  if (!snapshot)
    return (
      <SettingsShell {...shell}>
        <div className="sc-set-form">
          <SettingsError
            title={t("Security information is unavailable for this session.")}
            text={L(
              "Check your connection, then try again. If it keeps failing, sign in again.",
              "تحقق من الاتصال ثم أعد المحاولة. إذا استمر الخطأ، سجّل الدخول من جديد.",
            )}
            onRetry={() => void load()}
          />
        </div>
      </SettingsShell>
    );

  const mfaOk =
    snapshot.passkeyStepUpReady || (snapshot.mfaRequired && snapshot.currentLevel === "aal2");
  const shortDate = (value: string) =>
    new Date(value).toLocaleDateString(dashboardLocale(lang), {
      month: "short",
      day: "numeric",
      year: "numeric",
    });

  return (
    <SettingsShell {...shell} busy={loading}>
      <div className="sc-set-form">
        <SettingsRow
          heading
          label={L("Two-step sign-in", "التحقق بخطوتين")}
          hint={L(
            "A second proof after the password, for this account.",
            "إثبات تاني بعد كلمة المرور، لهالحساب.",
          )}
        >
          <div className="sc-set-state">
            <Pill tone={mfaOk ? "good" : "warn"}>
              {snapshot.passkeyStepUpReady
                ? t("Passkey verified")
                : snapshot.mfaRequired && snapshot.currentLevel === "aal2"
                  ? t("AAL2 active")
                  : t("Attention required")}
            </Pill>
          </div>
          <p className="sc-set-help">
            {snapshot.passkeyStepUpReady
              ? t("This password session completed a server-verified WebAuthn second step.")
              : snapshot.mfaEnrolledAt
                ? `${L("Enrolled", "مفعّل منذ")} ${shortDate(snapshot.mfaEnrolledAt)}`
                : t("Authenticator enrollment incomplete")}
          </p>
        </SettingsRow>

        <SettingsRow
          heading
          label={t("Passkeys & biometrics")}
          hint={L(
            "Use fingerprint, face unlock, device PIN or a hardware security key. Your biometric data never leaves your device.",
            "استخدم البصمة أو التعرّف على الوجه أو رمز الجهاز أو مفتاح أمان. بياناتك الحيوية لا تغادر جهازك أبدًا.",
          )}
        >
          <div className="sc-set-tools">
            <Pill tone={passkeyError ? "warn" : passkeys.length ? "good" : "neutral"}>
              {passkeyError
                ? t("Needs attention")
                : ar
                  ? `${passkeys.length} مسجّل`
                  : `${passkeys.length} registered`}
            </Pill>
            <button
              type="button"
              onClick={() => void addPasskey()}
              disabled={passkeyAction !== null || Boolean(passkeyError) || !passkeySupported}
              className="sc-btn is-primary is-end"
            >
              {passkeyAction === "register" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Fingerprint aria-hidden="true" />
              )}
              {t("Add passkey")}
            </button>
          </div>

          {passkeyError ? (
            <div className="sc-set-notice is-warn" role="status">
              <p>{localizeMessage(passkeyError)}</p>
              <p className="sc-set-help">
                {t("Passkey service is not ready on this device or project.")}
              </p>
            </div>
          ) : passkeys.length ? (
            <ul className="sc-set-list">
              {passkeys.map((passkey) => {
                const renaming = editingPasskeyId === passkey.id;
                const busy = passkeyAction?.endsWith(passkey.id) ?? false;
                return (
                  <li key={passkey.id} className="sc-set-item">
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
                          className="sc-btn is-tall is-primary"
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
                          className="sc-btn is-tall"
                        >
                          {L("Cancel", "إلغاء")}
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="sc-set-item-main">
                          <strong>
                            <bdi>{passkey.friendlyName || L("Passkey", "مفتاح مرور")}</bdi>
                          </strong>
                          <p>
                            {L("Added", "أُضيف")} {formatDateTime(passkey.createdAt, lang)}
                            {passkey.lastUsedAt
                              ? ` · ${L("Last used", "آخر استخدام")} ${formatDateTime(passkey.lastUsedAt, lang)}`
                              : ""}
                          </p>
                        </div>
                        <div className="sc-set-item-actions">
                          <button
                            type="button"
                            disabled={busy || passkeyAction === "register"}
                            onClick={() => beginRenamePasskey(passkey)}
                            className="sc-btn is-icon is-ghost"
                            aria-label={t("Rename passkey")}
                            title={t("Rename passkey")}
                          >
                            <Pencil aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={busy || passkeyAction === "register"}
                            onClick={() => void removePasskey(passkey)}
                            className="sc-btn is-icon is-ghost is-danger"
                            aria-label={t("Remove passkey")}
                            title={t("Remove passkey")}
                          >
                            {passkeyAction === `delete:${passkey.id}` ? (
                              <Loader2 className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Trash2 aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="sc-set-notice">
              <p>{t("No passkeys registered")}</p>
              <p className="sc-set-help">
                {t("Add one after MFA verification to enable passwordless sign-in.")}
              </p>
            </div>
          )}
        </SettingsRow>

        <SettingsRow
          heading
          label={t("Session controls")}
          hint={L(
            "Where this account is signed in to the dashboard.",
            "وين هالحساب فاتح لوحة التحكم.",
          )}
        >
          <ul className="sc-set-list">
            <li className="sc-set-item">
              <div className="sc-set-item-main">
                <strong>
                  {L("This device", "هذا الجهاز")} · <bdi dir="ltr">{snapshot.email}</bdi>
                </strong>
                <p>
                  {t("Access token expiry:")}{" "}
                  <bdi>{ar && sessionExpiry === "Unavailable" ? "غير متاح" : sessionExpiry}</bdi>
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOutCurrent()}
                disabled={action !== null}
                className="sc-btn"
              >
                {action === "local" ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : null}
                {t("Sign out this device")}
              </button>
            </li>
            <li className="sc-set-item">
              <div className="sc-set-item-main">
                <strong>{L("Other devices", "الأجهزة الأخرى")}</strong>
                <p>{L("This device stays signed in.", "هالجهاز بيضل مسجّل دخول.")}</p>
              </div>
              <button
                type="button"
                onClick={() => void signOutOthers()}
                disabled={action !== null}
                className="sc-btn"
              >
                {action === "others" ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : null}
                {t("Sign out all other sessions")}
              </button>
            </li>
            <li className="sc-set-item">
              <div className="sc-set-item-main">
                <strong>{L("Every device", "كل الأجهزة")}</strong>
                <p>
                  {L("Including this one: you sign in again.", "ومعهن هالجهاز: بترجع تسجّل دخول.")}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOutAll()}
                disabled={action !== null}
                className="sc-btn is-danger"
              >
                {action === "global" ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : null}
                {t("Sign out all sessions")}
              </button>
            </li>
          </ul>
        </SettingsRow>

        <SettingsRow
          heading
          label={t("Bot protection")}
          hint={L(
            "Site key status only. Supabase Auth must also have Cloudflare Turnstile enabled with the matching Secret Key.",
            "حالة مفتاح الموقع فقط. يجب أيضًا تفعيل Cloudflare Turnstile في Supabase Auth بالمفتاح السري المطابق.",
          )}
        >
          <Pill tone={snapshot.turnstileConfigured ? "good" : "warn"}>
            {snapshot.turnstileConfigured ? t("Client configured") : t("Site key missing")}
          </Pill>
        </SettingsRow>

        <SettingsRow
          heading
          label={t("Recent security activity")}
          hint={t("Only authenticated Space Call dashboard security events are shown.")}
        >
          {snapshot.events.length ? (
            <ul className="sc-set-list">
              {snapshot.events.map((event) => (
                <SecurityEventRow key={event.id} event={event} />
              ))}
            </ul>
          ) : (
            <p className="sc-set-help">{t("No security events recorded yet.")}</p>
          )}
        </SettingsRow>
      </div>

      {passkeyStepUp ? (
        <Dialog
          title={
            passkeyStepUp.type === "register"
              ? t("Verify before adding a passkey")
              : t("Verify before removing this passkey")
          }
          busy={passkeyStepUpBusy}
          typed={Boolean(passkeyTotpCode)}
          onClose={closePasskeyStepUp}
          footer={
            <>
              <button
                type="button"
                onClick={closePasskeyStepUp}
                disabled={passkeyStepUpBusy}
                className="sc-btn"
              >
                {L("Cancel", "إلغاء")}
              </button>
              <button
                type="button"
                onClick={() => void confirmPasskeyStepUp()}
                disabled={passkeyStepUpBusy || !/^\d{6,10}$/.test(passkeyTotpCode)}
                className="sc-btn is-primary"
              >
                {passkeyStepUpBusy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {t("Verify & continue")}
              </button>
            </>
          }
        >
          <div className="sc-set-stack">
            <p>
              {L(
                "Enter a fresh code from your authenticator app. This verification is required for this operation only and is not reused.",
                "أدخل رمزًا جديدًا من تطبيق المصادقة. هذا التحقق مطلوب لهذه العملية فقط ولا يُعاد استخدامه.",
              )}
            </p>
            <div className="sc-set-field">
              <label htmlFor="passkey-totp-code">{t("Authenticator code")}</label>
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
                }}
                className="sc-set-input sc-set-code"
                aria-describedby={passkeyStepUpError ? "passkey-step-up-error" : undefined}
              />
            </div>
            {passkeyStepUpError ? (
              <div id="passkey-step-up-error" role="alert" className="sc-set-notice is-bad">
                <p>{localizeMessage(passkeyStepUpError)}</p>
              </div>
            ) : null}
          </div>
        </Dialog>
      ) : null}
    </SettingsShell>
  );
}
