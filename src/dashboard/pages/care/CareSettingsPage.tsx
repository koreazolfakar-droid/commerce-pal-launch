import { CareNotice } from "@/dashboard/components/care/CareNotice";
import Pill from "@/dashboard/components/page/Pill";
import { dashboardLocale } from "@/dashboard/lib/format";
import { Info, Loader2, Pencil, Power, RefreshCw, UserPlus } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { toast } from "@/dashboard/lib/toast";

import DashboardResponsiveTable from "@/dashboard/components/DashboardResponsiveTable";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { CareDialog } from "@/dashboard/components/care/CareDialog";
import { careInputClass } from "@/dashboard/components/care/CareFieldInput";
import { CareFormField } from "@/dashboard/components/care/CareFormField";
import { CareGate } from "@/dashboard/components/care/CareGate";
import { CareSwitch } from "@/dashboard/components/care/CareSwitch";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import {
  CARE_CAPABILITIES,
  CARE_STAFF_PRESETS,
  presetForCapabilities,
  type CareStaffPresetId,
} from "@/dashboard/care/domain";
import {
  CARE_CAPABILITY_LABELS,
  CARE_DASHBOARD_ROLE_LABELS,
  CARE_PRESET_HINTS,
  CARE_PRESET_LABELS,
} from "@/dashboard/care/labels";
import { careErrorMessage } from "@/dashboard/care/messages";
import {
  CARE_MANUAL_ACCOUNT,
  addableAccounts,
  careTeamRows,
  settingsChange,
  settingsDraft,
  staffAccountId,
  staffCapabilities,
  staffDraft,
  validateSettingsDraft,
  validateStaffDraft,
  type CareSettingsDraft,
  type CareStaffDraft,
  type CareTeamRow,
} from "@/dashboard/care/team";
import { useCareText } from "@/dashboard/care/useCareText";
import {
  CareError,
  getCareSettings,
  listCareStaff,
  listDashboardStaffForCare,
  saveCareStaff,
  updateCareSettings,
  type CareDashboardAccount,
  type CareSettings,
  type CareStaffMember,
} from "@/dashboard/data/care";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";

const PRESET_CHOICES: (CareStaffPresetId | "custom")[] = [
  ...CARE_STAFF_PRESETS.map((preset) => preset.id),
  "custom",
];

const errorCode = (error: unknown) => (error instanceof CareError ? error.code : "care_unexpected");

const shortId = (id: string) => id.slice(0, 8);

export default function CareSettingsPage() {
  return (
    <CareGate area="settings">
      <CareSettingsView />
    </CareGate>
  );
}

function CareSettingsView() {
  const { t, lang } = useCareText();
  const access = useCareAccess();
  const [staff, setStaff] = useState<CareStaffMember[] | null>(null);
  const [roles, setRoles] = useState<CareDashboardAccount[]>([]);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [settings, setSettings] = useState<CareSettings | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadTeam = useCallback(async () => {
    try {
      const [members, accounts] = await Promise.all([listCareStaff(), listDashboardStaffForCare()]);
      setStaff(members);
      setRoles(accounts);
      setTeamError(null);
    } catch (error) {
      setTeamError(errorCode(error));
    }
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const next = await getCareSettings();
      if (!next) throw new CareError("care_settings_missing");
      setSettings(next);
      setSettingsError(null);
    } catch (error) {
      setSettingsError(errorCode(error));
    }
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadTeam(), loadSettings()]);
    setRefreshing(false);
  }, [loadSettings, loadTeam]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <div className="sc-page has-late-actions">
      <PageHeader
        eyebrow="Care / Settings"
        title="Repair settings"
        description="Who works in Care, and how repairs are received."
      >
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={refreshing}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
          {t("Refresh")}
        </button>
      </PageHeader>

      <div className="cr-stack">
        <TeamCard
          staff={staff}
          roles={roles}
          error={teamError}
          currentUserId={access.userId}
          onRetry={() => void loadTeam()}
          onChanged={async (self) => {
            await loadTeam();
            if (self) access.refresh();
          }}
        />
        <div className="cr-columns">
          {settings ? (
            <OperationsCard
              key={settings.version}
              settings={settings}
              notice={settingsNotice}
              onSaved={(next) => {
                setSettingsNotice(null);
                setSettings(next);
              }}
              onConflict={async () => {
                setSettingsNotice(
                  t(
                    "Someone else changed these settings. The latest values are shown; review them and save again.",
                  ),
                );
                await loadSettings();
              }}
            />
          ) : (
            <Card title={t("Operations")}>
              <LoadState error={settingsError} lang={lang} onRetry={() => void loadSettings()} />
            </Card>
          )}
          <CustomerFeaturesCard settings={settings} />
        </div>
      </div>
    </div>
  );
}

function Card({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="sc-box cr-card">
      <div className="cr-bar">
        <h2 id={headingId} className="sc-side-title grow">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function LoadState({
  error,
  lang,
  onRetry,
}: {
  error: string | null;
  lang: "en" | "ar";
  onRetry: () => void;
}) {
  const { t } = useCareText();
  if (!error) {
    return (
      <div className="sc-empty">
        <Loader2 className="size-5 animate-spin" aria-hidden="true" />
        <span className="sr-only">{t("Loading…")}</span>
      </div>
    );
  }
  return (
    <CareNotice
      tone="bad"
      action={
        <button type="button" onClick={onRetry} className="sc-link">
          {t("Try again")}
        </button>
      }
    >
      {careErrorMessage(error, lang)}
    </CareNotice>
  );
}

function StatusBadge({ active }: { active: boolean }) {
  const { t } = useCareText();
  return <Pill tone={active ? "good" : "neutral"}>{active ? t("Active") : t("Inactive")}</Pill>;
}

function TeamCard({
  staff,
  roles,
  error,
  currentUserId,
  onRetry,
  onChanged,
}: {
  staff: CareStaffMember[] | null;
  roles: CareDashboardAccount[];
  error: string | null;
  currentUserId: string | null;
  onRetry: () => void;
  onChanged: (self: boolean) => Promise<void>;
}) {
  const { t, lang } = useCareText();
  const [editing, setEditing] = useState<{ member: CareStaffMember | null } | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const rows = useMemo(() => (staff ? careTeamRows(staff, roles) : []), [roles, staff]);
  const roleOf = useMemo(() => new Map(roles.map((role) => [role.user_id, role.role])), [roles]);

  async function toggle(row: CareTeamRow) {
    if (!row.member || toggling) return;
    setToggling(row.userId);
    try {
      await saveCareStaff({
        userId: row.userId,
        displayName: row.member.display_name,
        capabilities: row.member.capabilities,
        isActive: !row.member.is_active,
      });
      toast.success(row.member.is_active ? t("Deactivated.") : t("Activated."));
      await onChanged(row.userId === currentUserId);
    } catch (failure) {
      toast.error(careErrorMessage(errorCode(failure), lang));
    } finally {
      setToggling(null);
    }
  }

  const you = (userId: string) => (userId === currentUserId ? ` · ${t("You")}` : "");
  const dashboardRole = (userId: string) => {
    const role = roleOf.get(userId);
    return role ? t(CARE_DASHBOARD_ROLE_LABELS[role] ?? role) : "—";
  };

  return (
    <Card
      title={t("Care team")}
      action={
        <button
          type="button"
          onClick={() => setEditing({ member: null })}
          disabled={!staff}
          className="sc-btn is-primary"
        >
          <UserPlus aria-hidden="true" />
          {t("Add staff member")}
        </button>
      }
    >
      <p className="cr-info">
        <Info aria-hidden="true" />
        <span>
          {t(
            "Care staff must also be dashboard staff in this version. Dashboard administrators are Care administrators automatically.",
          )}
        </span>
      </p>
      {!staff ? (
        <LoadState error={error} lang={lang} onRetry={onRetry} />
      ) : (
        <div className="sc-box sc-table-box cr-list">
          <DashboardResponsiveTable>
            <table className="sc-table">
              <thead>
                <tr>
                  <th scope="col">{t("Name")}</th>
                  <th scope="col">{t("Dashboard role")}</th>
                  <th scope="col">{t("Care role")}</th>
                  <th scope="col">{t("Permissions")}</th>
                  <th scope="col">{t("Status")}</th>
                  <th scope="col">{t("Actions")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.userId}>
                    <td>
                      <div className="min-w-0">
                        <div className="sc-strong break-words">
                          {row.displayName ?? t("Dashboard administrator")}
                        </div>
                        <div className="sc-sub-line">
                          <span dir="ltr">{shortId(row.userId)}</span>
                          {you(row.userId)}
                        </div>
                      </div>
                    </td>
                    <td>{dashboardRole(row.userId)}</td>
                    <td>
                      {row.kind === "implicit_admin" ? (
                        <>
                          {t("Administrator")}
                          <span className="sc-sub-line">
                            {t("Automatic, from the dashboard role")}
                          </span>
                        </>
                      ) : (
                        t(CARE_PRESET_LABELS[presetForCapabilities(row.capabilities)])
                      )}
                    </td>
                    <td>
                      {row.kind === "implicit_admin" ? (
                        <span className="sc-ink2">{t("All Care permissions")}</span>
                      ) : (
                        <ul className="cr-tags">
                          {row.capabilities.map((capability) => (
                            <li key={capability}>{t(CARE_CAPABILITY_LABELS[capability])}</li>
                          ))}
                        </ul>
                      )}
                    </td>
                    <td>
                      <StatusBadge active={row.isActive} />
                    </td>
                    <td>
                      {row.member ? (
                        <div className="cr-row-actions">
                          <button
                            type="button"
                            onClick={() => setEditing({ member: row.member })}
                            className="sc-btn"
                          >
                            <Pencil aria-hidden="true" />
                            {t("Edit")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggle(row)}
                            disabled={toggling === row.userId}
                            className="sc-btn"
                          >
                            {toggling === row.userId ? (
                              <Loader2 className="animate-spin" aria-hidden="true" />
                            ) : (
                              <Power aria-hidden="true" />
                            )}
                            {row.isActive ? t("Deactivate") : t("Activate")}
                          </button>
                        </div>
                      ) : (
                        <span className="sc-sub-line">{t("Managed in dashboard roles")}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DashboardResponsiveTable>
        </div>
      )}
      {editing && staff ? (
        <StaffEditor
          member={editing.member}
          accounts={addableAccounts(roles, staff)}
          currentUserId={currentUserId}
          onClose={() => setEditing(null)}
          onSaved={async (userId) => {
            setEditing(null);
            await onChanged(userId === currentUserId);
          }}
        />
      ) : null}
    </Card>
  );
}

function StaffEditor({
  member,
  accounts,
  currentUserId,
  onClose,
  onSaved,
}: {
  member: CareStaffMember | null;
  accounts: CareDashboardAccount[];
  currentUserId: string | null;
  onClose: () => void;
  onSaved: (userId: string) => Promise<void>;
}) {
  const { t, lang } = useCareText();
  const formId = useId();
  const editing = member !== null;
  const [draft, setDraft] = useState<CareStaffDraft>(() => staffDraft(member));
  const [errors, setErrors] = useState<ReturnType<typeof validateStaffDraft>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fieldId = (key: string) => `${formId}-${key}`;
  const self = editing && member.user_id === currentUserId;

  function change(patch: Partial<CareStaffDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      if ("userId" in patch || "manualUserId" in patch) delete next.account;
      if ("displayName" in patch) delete next.displayName;
      if ("preset" in patch || "capabilities" in patch) delete next.capabilities;
      return next;
    });
    setServerError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const found = validateStaffDraft(draft, editing);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    const userId = staffAccountId(draft).toLowerCase();
    try {
      await saveCareStaff({
        userId,
        displayName: draft.displayName,
        capabilities: staffCapabilities(draft),
        isActive: draft.isActive,
      });
      toast.success(t("Saved."));
      await onSaved(userId);
    } catch (failure) {
      const code = errorCode(failure);
      if (code === "care_user_not_found") setErrors({ account: careErrorMessage(code, lang) });
      else setServerError(careErrorMessage(code, lang));
    } finally {
      setSaving(false);
    }
  }

  const describe = (id: string, hint: boolean, error: unknown) =>
    [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  const accountError = errors.account ? t(errors.account) : undefined;

  return (
    <CareDialog
      title={editing ? t("Edit staff member") : t("Add staff member")}
      subtitle={t("Care team")}
      onClose={onClose}
      busy={saving}
      size="lg"
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className="sc-btn is-tall">
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={saving}
            className="sc-btn is-tall is-primary"
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {t("Save")}
          </button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="cr-form">
        {editing ? (
          <div className="cr-wide">
            <div className="cr-label">{t("Account")}</div>
            <div dir="ltr" className="sc-muted break-all">
              {member.user_id}
            </div>
          </div>
        ) : (
          <>
            <CareFormField
              id={fieldId("account")}
              label={t("Dashboard account")}
              required
              error={draft.userId === CARE_MANUAL_ACCOUNT ? undefined : accountError}
              hint={t("Only dashboard staff can open Care in this version.")}
              wide
            >
              <select
                id={fieldId("account")}
                value={draft.userId}
                aria-required
                aria-invalid={
                  errors.account && draft.userId !== CARE_MANUAL_ACCOUNT ? true : undefined
                }
                aria-describedby={describe(
                  fieldId("account"),
                  true,
                  errors.account && draft.userId !== CARE_MANUAL_ACCOUNT,
                )}
                onChange={(event) => change({ userId: event.target.value })}
                className={careInputClass}
              >
                <option value="">{t("Select…")}</option>
                {accounts.map((account) => (
                  <option key={account.user_id} value={account.user_id}>
                    {`${t(CARE_DASHBOARD_ROLE_LABELS[account.role] ?? account.role)} · ${shortId(account.user_id)}${
                      account.user_id === currentUserId ? ` · ${t("You")}` : ""
                    }`}
                  </option>
                ))}
                <option value={CARE_MANUAL_ACCOUNT}>
                  {t("Another account (enter its user ID)")}
                </option>
              </select>
            </CareFormField>
            {draft.userId === CARE_MANUAL_ACCOUNT ? (
              <CareFormField
                id={fieldId("manual")}
                label={t("User ID")}
                required
                error={accountError}
                wide
              >
                <input
                  id={fieldId("manual")}
                  value={draft.manualUserId}
                  dir="ltr"
                  maxLength={36}
                  autoComplete="off"
                  spellCheck={false}
                  aria-required
                  aria-invalid={errors.account ? true : undefined}
                  aria-describedby={describe(fieldId("manual"), false, errors.account)}
                  onChange={(event) => change({ manualUserId: event.target.value })}
                  className={careInputClass}
                />
              </CareFormField>
            ) : null}
          </>
        )}

        <CareFormField
          id={fieldId("displayName")}
          label={t("Display name")}
          required
          error={errors.displayName ? t(errors.displayName) : undefined}
          hint={t("Shown on repairs and assignments.")}
        >
          <input
            id={fieldId("displayName")}
            value={draft.displayName}
            maxLength={120}
            autoComplete="off"
            aria-required
            aria-invalid={errors.displayName ? true : undefined}
            aria-describedby={describe(fieldId("displayName"), true, errors.displayName)}
            onChange={(event) => change({ displayName: event.target.value })}
            className={careInputClass}
          />
        </CareFormField>

        <CareFormField
          id={fieldId("preset")}
          label={t("Role")}
          hint={t(CARE_PRESET_HINTS[draft.preset])}
        >
          <select
            id={fieldId("preset")}
            value={draft.preset}
            aria-describedby={`${fieldId("preset")}-hint`}
            onChange={(event) => {
              const preset = event.target.value as CareStaffDraft["preset"];
              change(
                preset === "custom"
                  ? { preset, capabilities: staffCapabilities(draft) }
                  : { preset },
              );
            }}
            className={careInputClass}
          >
            {PRESET_CHOICES.map((preset) => (
              <option key={preset} value={preset}>
                {t(CARE_PRESET_LABELS[preset])}
              </option>
            ))}
          </select>
        </CareFormField>

        {draft.preset === "custom" ? (
          <fieldset
            className="cr-wide"
            aria-describedby={errors.capabilities ? `${fieldId("capabilities")}-error` : undefined}
          >
            <legend className="cr-label">{t("Permissions")}</legend>
            <div className="cr-choices">
              {CARE_CAPABILITIES.map((capability) => (
                <label key={capability} className="cr-check">
                  <input
                    type="checkbox"
                    checked={draft.capabilities.includes(capability)}
                    onChange={(event) =>
                      change({
                        capabilities: event.target.checked
                          ? [...draft.capabilities, capability]
                          : draft.capabilities.filter((item) => item !== capability),
                      })
                    }
                    className="sc-check"
                  />
                  {t(CARE_CAPABILITY_LABELS[capability])}
                </label>
              ))}
            </div>
            {errors.capabilities ? (
              <p id={`${fieldId("capabilities")}-error`} className="cr-error">
                {t(errors.capabilities)}
              </p>
            ) : null}
          </fieldset>
        ) : null}

        <label className="cr-check cr-wide">
          <input
            type="checkbox"
            checked={draft.isActive}
            onChange={(event) => change({ isActive: event.target.checked })}
            className="sc-check"
          />
          {t("Active")}
        </label>

        {self ? (
          <p className="sc-notice cr-wide">
            {t(
              "These are your own permissions. Without Administrator you will lose access to this page.",
            )}
          </p>
        ) : null}

        {serverError ? (
          <p role="alert" className="sc-notice cr-wide" data-tone="bad">
            {serverError}
          </p>
        ) : null}
      </form>
    </CareDialog>
  );
}

function OperationsCard({
  settings,
  notice,
  onSaved,
  onConflict,
}: {
  settings: CareSettings;
  notice: string | null;
  onSaved: (settings: CareSettings) => void;
  onConflict: () => Promise<void>;
}) {
  const { t, lang } = useCareText();
  const formId = useId();
  const [draft, setDraft] = useState<CareSettingsDraft>(() => settingsDraft(settings));
  const [errors, setErrors] = useState<ReturnType<typeof validateSettingsDraft>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const change = settingsChange(draft, settings);
  const dirty = Object.keys(change).length > 0;
  const markSaved = useDashboardUnsavedChanges(dirty);
  const prefixId = `${formId}-prefix`;
  const ttlId = `${formId}-ttl`;

  function update(patch: Partial<CareSettingsDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors((current) => {
      const next = { ...current };
      if ("referencePrefix" in patch) delete next.referencePrefix;
      if ("ttlDays" in patch) delete next.ttlDays;
      return next;
    });
    setServerError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !dirty) return;
    const found = validateSettingsDraft(draft);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const saved = await updateCareSettings(change, settings.version);
      markSaved();
      toast.success(t("Settings saved."));
      onSaved(saved);
    } catch (failure) {
      const code = errorCode(failure);
      if (code === "care_version_conflict") {
        markSaved();
        await onConflict();
      } else {
        setServerError(careErrorMessage(code, lang));
      }
    } finally {
      setSaving(false);
    }
  }

  const updated = new Date(settings.updated_at).toLocaleString(dashboardLocale(lang), {
    dateStyle: "medium",
    timeStyle: "short",
  });

  return (
    <Card title={t("Operations")}>
      <form id={formId} noValidate onSubmit={submit} className="cr-stack">
        {notice ? (
          <p role="status" className="sc-notice cr-wide">
            {notice}
          </p>
        ) : null}
        <CareSwitch
          checked={draft.careEnabled}
          onChange={(next) => update({ careEnabled: next })}
          title={t("Accept new repairs")}
          description={t(
            "When off, nobody can create a repair and every customer path stays closed. Staff can still open and progress existing repairs.",
          )}
          state={draft.careEnabled ? t("On") : t("Off")}
        />
        <div className="cr-form">
          <CareFormField
            id={prefixId}
            label={t("Reference prefix")}
            required
            error={errors.referencePrefix ? t(errors.referencePrefix) : undefined}
            hint={`${t("New references look like:")} ${draft.referencePrefix || "RC"}-7K2M-Q9XD`}
          >
            <input
              id={prefixId}
              value={draft.referencePrefix}
              dir="ltr"
              maxLength={4}
              autoComplete="off"
              spellCheck={false}
              aria-required
              aria-invalid={errors.referencePrefix ? true : undefined}
              aria-describedby={
                errors.referencePrefix ? `${prefixId}-hint ${prefixId}-error` : `${prefixId}-hint`
              }
              onChange={(event) =>
                update({ referencePrefix: event.target.value.toUpperCase().replace(/\s/g, "") })
              }
              className={`${careInputClass} uppercase`}
            />
          </CareFormField>
          <CareFormField
            id={ttlId}
            label={t("Tracking code lifetime (days)")}
            required
            error={errors.ttlDays ? t(errors.ttlDays) : undefined}
            hint={t("Applies to tracking codes issued from now on.")}
          >
            <input
              id={ttlId}
              type="number"
              min={1}
              max={3650}
              step={1}
              inputMode="numeric"
              value={draft.ttlDays}
              aria-required
              aria-invalid={errors.ttlDays ? true : undefined}
              aria-describedby={errors.ttlDays ? `${ttlId}-hint ${ttlId}-error` : `${ttlId}-hint`}
              onChange={(event) => update({ ttlDays: event.target.value })}
              className={careInputClass}
            />
          </CareFormField>
        </div>
        {serverError ? (
          <p role="alert" className="sc-notice cr-wide" data-tone="bad">
            {serverError}
          </p>
        ) : null}
        <div className="cr-bar">
          <span className="grow sc-sub-line">
            {t("Last changed")}: {updated}
          </span>
          {dirty ? (
            <button
              type="button"
              onClick={() => {
                setDraft(settingsDraft(settings));
                setErrors({});
                setServerError(null);
              }}
              className="sc-btn"
            >
              {t("Discard changes")}
            </button>
          ) : null}
          <button type="submit" disabled={!dirty || saving} className="sc-btn is-primary">
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {t("Save settings")}
          </button>
        </div>
      </form>
    </Card>
  );
}

function CustomerFeaturesCard({ settings }: { settings: CareSettings | null }) {
  const { t } = useCareText();
  const features: { title: string; on: boolean | undefined }[] = [
    { title: t("Public tracking"), on: settings?.public_tracking_enabled },
    { title: t("Guest repair requests"), on: settings?.guest_submissions_enabled },
    { title: t("Customer portal"), on: settings?.customer_portal_enabled },
    { title: t("Pickup and delivery"), on: settings?.pickup_enabled },
  ];
  return (
    <Card title={t("Customer features")}>
      <div className="cr-stack">
        <p className="cr-info">
          <Info aria-hidden="true" />
          <span>
            {t(
              "These open Care to customers. They are released in a later phase and cannot be changed here.",
            )}
          </span>
        </p>
        {features.map((feature) => (
          <CareSwitch
            key={feature.title}
            checked={Boolean(feature.on)}
            disabled
            title={feature.title}
            description={t("Available in a later phase.")}
            state={feature.on === undefined ? "–" : feature.on ? t("On") : t("Off")}
          />
        ))}
        <div className="cr-switch">
          <span className="grow cr-switch-title">{t("Terms version")}</span>
          <span dir="ltr" className="sc-sub-line">
            {settings?.terms_version ?? "–"}
          </span>
        </div>
      </div>
    </Card>
  );
}
