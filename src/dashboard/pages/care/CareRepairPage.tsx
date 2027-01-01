import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { dashboardLocale } from "@/dashboard/lib/format";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { ExternalLink, KeyRound, Loader2, RefreshCw, SearchX } from "lucide-react";
import { ChevronDown } from "lucide-react";
import { CareNotice } from "@/dashboard/components/care/CareNotice";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { toast } from "@/dashboard/lib/toast";
import { Link } from "wouter";

import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { CarePriorityBadge, CareStatusBadge } from "@/dashboard/components/care/CareBadges";
import { CareGate, CareLoading } from "@/dashboard/components/care/CareGate";
import {
  CareReasonDialog,
  type CareReasonValues,
} from "@/dashboard/components/care/CareReasonDialog";
import { CareSecretDialog } from "@/dashboard/components/care/CareSecretDialog";
import { useCareAccess } from "@/dashboard/care/CareAccessContext";
import {
  CARE_HREFS,
  availableTransitions,
  canAssignTechnician,
  canManageTracking,
  canUseInternalNotes,
  careDeviceLabel,
  type CareTransitionOption,
  type CareTransitionRule,
} from "@/dashboard/care/domain";
import {
  CARE_ACTOR_LABELS,
  CARE_CHANNEL_LABELS,
  CARE_SOURCE_LABELS,
  CARE_STATUS_LABELS,
  careActionLabel,
} from "@/dashboard/care/labels";
import { careErrorMessage } from "@/dashboard/care/messages";
import { CARE_PORTAL_BUILD_ENABLED } from "@/lib/care/env";
import { useCareText } from "@/dashboard/care/useCareText";
import {
  CareError,
  addCareNote,
  assignCareTechnician,
  getCareDeviceFields,
  getCareRepair,
  getCareSettings,
  listCareStaff,
  listCareTransitionRules,
  revokeCareTracking,
  rotateCareTracking,
  transitionCareRepair,
  type CareFieldDefinition,
  type CareRepairDetail,
  type CareStaffMember,
} from "@/dashboard/data/care";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONFLICT = "care_version_conflict";

type Dialog =
  | { kind: "transition"; option: CareTransitionOption }
  | { kind: "rotate" }
  | { kind: "revoke" }
  | null;

const errorCode = (cause: unknown) => (cause instanceof CareError ? cause.code : "care_unexpected");

export default function CareRepairPage({ id }: { id: string }) {
  return (
    <CareGate area="detail">
      <CareRepair id={id} key={id} />
    </CareGate>
  );
}

function Card({
  title,
  children,
  region = false,
}: {
  title: string;
  children: ReactNode;
  region?: boolean;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={region ? headingId : undefined} className="sc-box cr-card">
      <h2 id={headingId} className="sc-side-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Facts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, value]) => value !== null && value !== undefined && value !== "");
  if (!shown.length) return null;
  return (
    <dl className="cr-facts">
      {shown.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{typeof value === "string" ? <bdi>{value}</bdi> : value}</dd>
        </div>
      ))}
    </dl>
  );
}

function NotFound() {
  const { t } = useCareText();
  return (
    <section className="sc-box sc-empty">
      <SearchX className="size-8" aria-hidden="true" />
      <div>
        <h1 className="sc-side-title">{t("Repair not found")}</h1>
        <p>{t("It may not exist, or it is not assigned to you.")}</p>
      </div>
      <Link href={CARE_HREFS.queue} className="sc-btn">
        {t("Back to repairs")}
      </Link>
    </section>
  );
}

function CareRepair({ id }: { id: string }) {
  const { t, lang } = useCareText();
  const locale = dashboardLocale(lang);
  const { capabilities, userId } = useCareAccess();
  const [detail, setDetail] = useState<CareRepairDetail | null>(null);
  useDashboardRecordLabel(detail?.repair.reference);
  const [notFound, setNotFound] = useState(!UUID.test(id));
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState("");
  const [rules, setRules] = useState<CareTransitionRule[]>([]);
  const [staff, setStaff] = useState<CareStaffMember[] | null>(null);
  const [fields, setFields] = useState<CareFieldDefinition[]>([]);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [secret, setSecret] = useState<{ reference: string; secret: string } | null>(null);
  const [trackingOn, setTrackingOn] = useState(false);
  const requestVersion = useRef(0);

  const load = useCallback(async () => {
    if (!UUID.test(id)) return;
    const version = ++requestVersion.current;
    setRefreshing(true);
    try {
      const next = await getCareRepair(id);
      if (version !== requestVersion.current) return;
      setDetail(next);
      setLoadError("");
    } catch (cause) {
      if (version !== requestVersion.current) return;
      const code = errorCode(cause);
      if (code === "care_repair_not_found" || code === "care_invalid_value") setNotFound(true);
      else setLoadError(careErrorMessage(code, lang));
    } finally {
      if (version === requestVersion.current) setRefreshing(false);
    }
  }, [id, lang]);

  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load]);

  useEffect(() => {
    let active = true;
    void listCareTransitionRules()
      .then((next) => active && setRules(next))
      .catch(() => undefined);
    // The tracking link is offered only while customers can open it.
    if (CARE_PORTAL_BUILD_ENABLED) {
      void getCareSettings()
        .then(
          (settings) =>
            active &&
            setTrackingOn(Boolean(settings?.care_enabled && settings.public_tracking_enabled)),
        )
        .catch(() => undefined);
    }
    // Only managers and administrators may read the whole team.
    void listCareStaff()
      .then((next) => active && setStaff(next))
      .catch(() => active && setStaff(null));
    return () => {
      active = false;
    };
  }, []);

  const categoryId = detail?.device.category_id;
  const typeId = detail?.device.device_type_id ?? null;
  useEffect(() => {
    if (!categoryId) return;
    let active = true;
    void getCareDeviceFields(categoryId, typeId)
      .then((next) => active && setFields(next ?? []))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [categoryId, typeId]);

  const staffName = useCallback(
    (user: string | null) => {
      if (!user) return t("Staff");
      const member = staff?.find((item) => item.user_id === user);
      if (member) return member.display_name;
      return user === userId ? t("You") : t("Staff");
    },
    [staff, t, userId],
  );

  const reloadAfterConflict = useCallback(async () => {
    const message = careErrorMessage(CONFLICT, lang);
    toast.error(message);
    setNotice(message);
    setDialog(null);
    await load();
  }, [lang, load]);

  const options = useMemo(() => {
    if (!detail) return [];
    const mine = Boolean(userId) && detail.repair.assigned_technician_id === userId;
    return availableTransitions(rules, detail.repair, capabilities, mine);
  }, [capabilities, detail, rules, userId]);

  if (notFound) return <NotFound />;
  if (!detail) {
    return loadError ? (
      <CareNotice
        tone="bad"
        action={
          <button type="button" className="sc-link" onClick={() => void load()}>
            {t("Retry")}
          </button>
        }
      >
        {loadError}
      </CareNotice>
    ) : (
      <CareLoading />
    );
  }

  const { repair, device, history, internal_notes: notes, tracking } = detail;
  const formatDate = (value: string | null) =>
    value
      ? new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
      : null;
  const formatDay = (value: string | null) =>
    value
      ? new Date(`${value}T00:00:00`).toLocaleDateString(locale, { dateStyle: "medium" })
      : null;
  const label = careDeviceLabel(device.label, lang);
  const conditionNotes =
    typeof repair.intake_condition?.notes === "string" ? repair.intake_condition.notes : null;

  const runTransition = async (option: CareTransitionOption, values: CareReasonValues) => {
    try {
      const next = await transitionCareRepair({
        repairId: repair.id,
        toStatus: option.to,
        expectedVersion: repair.version,
        reason: values.reason,
        customerMessage: values.customerMessage,
        internalNote: values.internalNote,
      });
      setDetail(next);
      setNotice("");
      setDialog(null);
      toast.success(t("Status updated."));
    } catch (cause) {
      if (errorCode(cause) === CONFLICT) return reloadAfterConflict();
      throw cause;
    }
  };

  const attributeLabel = (key: string) => {
    const definition = fields.find((item) => item.key === key);
    return definition ? (lang === "ar" ? definition.label_ar : definition.label_en) : key;
  };
  const attributeValue = (value: unknown) => {
    if (typeof value === "boolean") return value ? t("Yes") : t("No");
    if (Array.isArray(value)) return value.join(", ");
    return String(value);
  };

  // One main action: the first step forward that needs no explanation.
  const mainStep = options.find((option) => option.to !== "cancelled" && !option.requiresReason);

  return (
    <div className="sc-page">
      <PageHeader
        eyebrow="Care / Repair"
        title={repair.reference}
        description={label}
        badge={
          <span className="cr-badges">
            <CareStatusBadge status={repair.status} />
            <CarePriorityBadge priority={repair.priority} />
          </span>
        }
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={refreshing}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
          {t("Refresh")}
        </button>
      </PageHeader>

      {notice ? <CareNotice>{notice}</CareNotice> : null}

      <div className="cr-repair">
        <div className="cr-stack">
          <Card title={t("Next steps")} region>
            {options.length ? (
              <div className="cr-actions">
                {options.map((option) => (
                  <button
                    key={option.to}
                    type="button"
                    onClick={() => setDialog({ kind: "transition", option })}
                    className={`sc-btn is-tall ${option.to === "cancelled" ? "is-danger" : option === mainStep ? "is-primary" : ""}`}
                  >
                    {t(careActionLabel(repair.status, option.to))}
                  </button>
                ))}
              </div>
            ) : (
              <p className="sc-muted">{t("No status change is available to you at this stage.")}</p>
            )}
            {repair.status === "on_hold" && repair.hold_from_status ? (
              <p className="sc-muted">
                {t("Paused during:")} {t(CARE_STATUS_LABELS[repair.hold_from_status])}
              </p>
            ) : null}
          </Card>

          <Card title={t("Problem and intake")}>
            <p className="cr-text">{repair.problem_description}</p>
            <Facts
              items={[
                [t("Problem category"), repair.problem_category],
                [t("Symptoms"), repair.symptoms],
                [t("Started on"), formatDay(repair.issue_started_on)],
                [t("Condition at intake"), conditionNotes],
                [t("Customer note"), repair.customer_note],
                [t("Source"), t(CARE_SOURCE_LABELS[repair.source] ?? repair.source)],
              ]}
            />
            {repair.accessories?.length ? (
              <div>
                <div className="sc-sub-line">{t("Accessories received")}</div>
                <ul className="cr-tags">
                  {repair.accessories.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Card>

          <Card title={t("Device")}>
            <Facts
              items={[
                [t("Device"), label],
                [
                  t("Category"),
                  lang === "ar" ? device.label?.category_ar : device.label?.category_en,
                ],
                [t("Type"), lang === "ar" ? device.label?.type_ar : device.label?.type_en],
                [
                  t("Serial number"),
                  device.serial_number ? <span dir="ltr">{device.serial_number}</span> : null,
                ],
                ["IMEI", device.imei ? <span dir="ltr">{device.imei}</span> : null],
                [t("Description"), device.description],
                ...Object.entries(device.attributes ?? {}).map(
                  ([key, value]) =>
                    [attributeLabel(key), attributeValue(value)] as [string, ReactNode],
                ),
              ]}
            />
          </Card>

          <Card title={t("Timeline")}>
            <ol aria-label={t("Timeline")} className="cr-timeline">
              {history.map((entry) => (
                <li key={entry.id}>
                  <div className="cr-badges">
                    <CareStatusBadge status={entry.to_status} />
                    <span className="sc-sub-line">
                      {formatDate(entry.created_at)} ·{" "}
                      {t(CARE_ACTOR_LABELS[entry.actor_kind] ?? entry.actor_kind)}
                      {entry.actor_kind === "staff" ? (
                        <>
                          {" · "}
                          <bdi>{staffName(entry.actor_user_id)}</bdi>
                        </>
                      ) : null}
                    </span>
                    {!entry.customer_visible ? (
                      <span className="sc-pill" data-pill="neutral">
                        {t("Not shown to the customer")}
                      </span>
                    ) : null}
                  </div>
                  {entry.reason ? (
                    <p className="cr-text">
                      <span className="cr-quiet">{t("Reason:")} </span>
                      {entry.reason}
                    </p>
                  ) : null}
                  {entry.customer_message ? (
                    <p className="cr-text">
                      <span className="cr-quiet">{t("Told the customer:")} </span>
                      {entry.customer_message}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          </Card>

          {canUseInternalNotes(capabilities) ? (
            <NotesCard
              repairId={repair.id}
              notes={notes}
              staffName={staffName}
              formatDate={formatDate}
              onAdded={(note) =>
                setDetail(
                  (current) =>
                    current && { ...current, internal_notes: [...current.internal_notes, note] },
                )
              }
            />
          ) : null}
        </div>

        <div className="cr-stack">
          <Card title={t("Customer")}>
            <Facts
              items={[
                [t("Name"), repair.contact_name],
                [
                  t("Phone"),
                  repair.contact_phone ? (
                    <a href={`tel:${repair.contact_phone}`} dir="ltr" className="sc-link">
                      {repair.contact_phone}
                    </a>
                  ) : null,
                ],
                [
                  t("Email"),
                  repair.contact_email ? (
                    <a
                      href={`mailto:${repair.contact_email}`}
                      dir="ltr"
                      className="sc-link break-all"
                    >
                      {repair.contact_email}
                    </a>
                  ) : null,
                ],
                [
                  t("Preferred contact"),
                  t(
                    CARE_CHANNEL_LABELS[
                      repair.preferred_channel as keyof typeof CARE_CHANNEL_LABELS
                    ] ?? repair.preferred_channel,
                  ),
                ],
              ]}
            />
            {repair.store_customer_id ? (
              <Link
                href={`/dashboard/customers/${repair.store_customer_id}`}
                className="sc-btn cr-start"
              >
                <ExternalLink aria-hidden="true" />
                {t("Open store customer")}
              </Link>
            ) : null}
          </Card>

          <AssignmentCard
            detail={detail}
            staff={staff}
            staffName={staffName}
            canAssign={
              canAssignTechnician(capabilities) &&
              !["delivered", "cancelled"].includes(repair.status)
            }
            onAssigned={(next) => {
              setDetail(next);
              setNotice("");
            }}
            onConflict={reloadAfterConflict}
            formatDate={formatDate}
          />

          {canManageTracking(capabilities) ? (
            <Card title={t("Customer tracking")} region>
              <Facts
                items={[
                  [t("Tracking code"), tracking?.active ? t("Active") : t("None")],
                  [t("Issued"), formatDate(tracking?.issued_at ?? null)],
                  [t("Expires"), formatDate(tracking?.expires_at ?? null)],
                  [
                    t("Last used"),
                    tracking ? (formatDate(tracking.last_used_at) ?? t("Not used yet")) : null,
                  ],
                ]}
              />
              <div className="cr-actions">
                <button
                  type="button"
                  className="sc-btn"
                  onClick={() => setDialog({ kind: "rotate" })}
                >
                  <KeyRound aria-hidden="true" />
                  {t("Issue a new tracking code")}
                </button>
                {tracking?.active ? (
                  <button
                    type="button"
                    className="sc-btn is-danger"
                    onClick={() => setDialog({ kind: "revoke" })}
                  >
                    {t("Revoke tracking code")}
                  </button>
                ) : null}
              </div>
            </Card>
          ) : null}

          <Card title={t("Dates")}>
            <Facts
              items={[
                [t("Created"), formatDate(repair.created_at)],
                [t("Received"), formatDate(repair.received_at)],
                [t("Expected completion"), formatDate(repair.expected_completion_at)],
                [t("Completed"), formatDate(repair.completed_at)],
                [t("Handed over"), formatDate(repair.delivered_at)],
                [t("Closed"), formatDate(repair.closed_at)],
              ]}
            />
          </Card>
        </div>
      </div>

      {dialog?.kind === "transition" ? (
        <CareReasonDialog
          title={t(careActionLabel(repair.status, dialog.option.to))}
          description={`${t("New status:")} ${t(CARE_STATUS_LABELS[dialog.option.to])}`}
          requireReason={dialog.option.requiresReason}
          withCustomerFields
          destructive={dialog.option.to === "cancelled"}
          onSubmit={(values) => runTransition(dialog.option, values)}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "rotate" ? (
        <CareReasonDialog
          title={t("Issue a new tracking code")}
          description={t("Any earlier code stops working. The new code is shown once.")}
          requireReason={false}
          onSubmit={async (values) => {
            const issued = await rotateCareTracking(repair.id, values.reason);
            setDialog(null);
            setSecret({ reference: issued.reference, secret: issued.tracking_secret });
            void load();
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === "revoke" ? (
        <CareReasonDialog
          title={t("Revoke tracking code")}
          description={t("The customer can no longer follow this repair with the current code.")}
          requireReason={false}
          destructive
          onSubmit={async (values) => {
            await revokeCareTracking(repair.id, values.reason);
            setDialog(null);
            toast.success(t("Tracking code revoked."));
            void load();
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {secret ? (
        <CareSecretDialog
          reference={secret.reference}
          secret={secret.secret}
          contactPhone={detail?.repair.contact_phone ?? null}
          trackingOn={trackingOn}
          onClose={() => setSecret(null)}
        />
      ) : null}
    </div>
  );
}

function NotesCard({
  repairId,
  notes,
  staffName,
  formatDate,
  onAdded,
}: {
  repairId: string;
  notes: CareRepairDetail["internal_notes"];
  staffName: (user: string | null) => string;
  formatDate: (value: string | null) => string | null;
  onAdded: (note: CareRepairDetail["internal_notes"][number]) => void;
}) {
  const { t, lang } = useCareText();
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  // A note that is typed but not added asks before the page is left.
  useDashboardUnsavedChanges(Boolean(body.trim()));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current) return;
    if (!body.trim()) {
      setError(careErrorMessage("care_note_required", lang));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const note = await addCareNote(repairId, body);
      onAdded(note);
      setBody("");
    } catch (cause) {
      setError(careErrorMessage(errorCode(cause), lang));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <Card title={t("Internal notes")}>
      {notes.length ? (
        <ol aria-label={t("Internal notes")} className="cr-notes">
          {notes.map((note) => (
            <li key={note.id}>
              <div className="sc-sub-line">
                <bdi>{staffName(note.author_user_id)}</bdi> · {formatDate(note.created_at)}
              </div>
              <p className="cr-text">{note.body}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="sc-muted">{t("No internal notes yet. Customers never see them.")}</p>
      )}
      <form onSubmit={submit} className="cr-inner-form" noValidate>
        <label className="cr-label">
          {t("New internal note")}
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={4000}
            rows={3}
            className="cr-input"
          />
        </label>
        {error ? (
          <p role="alert" className="cr-error">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy} className="sc-btn cr-start">
          {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
          {t("Add note")}
        </button>
      </form>
    </Card>
  );
}

function AssignmentCard({
  detail,
  staff,
  staffName,
  canAssign,
  onAssigned,
  onConflict,
  formatDate,
}: {
  detail: CareRepairDetail;
  staff: CareStaffMember[] | null;
  staffName: (user: string | null) => string;
  canAssign: boolean;
  onAssigned: (next: CareRepairDetail) => void;
  onConflict: () => Promise<void>;
  formatDate: (value: string | null) => string | null;
}) {
  const { t, lang } = useCareText();
  const { repair, assignments } = detail;
  const current = assignments.find((item) => item.status === "active") ?? null;
  const [choice, setChoice] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const technicians = (staff ?? []).filter(
    (member) =>
      member.is_active &&
      member.capabilities.some((cap) => cap === "care.technician" || cap === "care.admin") &&
      member.user_id !== current?.assignee_user_id,
  );
  const past = assignments.filter((item) => item.status === "ended");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current) return;
    if (!choice) {
      setError(careErrorMessage("care_technician_invalid", lang));
      return;
    }
    if (current && !reason.trim()) {
      setError(careErrorMessage("care_reassignment_reason_required", lang));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await assignCareTechnician({
        repairId: repair.id,
        technicianUserId: choice,
        expectedVersion: repair.version,
        reason,
      });
      onAssigned(next);
      setChoice("");
      setReason("");
      toast.success(t("Technician assigned."));
    } catch (cause) {
      if (errorCode(cause) === CONFLICT) await onConflict();
      else setError(careErrorMessage(errorCode(cause), lang));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <Card title={t("Technician")} region>
      <p data-current-technician className="sc-strong">
        {current ? staffName(current.assignee_user_id) : t("Not assigned")}
      </p>
      {current ? (
        <p className="sc-sub-line">
          {t("Since")} {formatDate(current.assigned_at)}
        </p>
      ) : null}
      {past.length ? (
        <details className="sc-fold">
          <summary>
            {t("Earlier technicians")}
            <ChevronDown aria-hidden="true" />
          </summary>
          <ul className="cr-past">
            {past.map((item) => (
              <li key={item.id}>
                <bdi>{staffName(item.assignee_user_id)}</bdi> · {formatDate(item.assigned_at)}
                {item.end_reason ? ` · ${item.end_reason}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {canAssign ? (
        <form onSubmit={submit} className="cr-inner-form" noValidate>
          <label className="cr-label">
            {t("Choose a technician")}
            <select
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
              className="cr-input"
            >
              <option value="">{t("Select…")}</option>
              {technicians.map((member) => (
                <option key={member.user_id} value={member.user_id}>
                  {member.display_name}
                </option>
              ))}
            </select>
          </label>
          {current ? (
            <label className="cr-label">
              {t("Reason for reassignment")}
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={1000}
                className="cr-input"
              />
            </label>
          ) : null}
          {!technicians.length && staff ? (
            <p className="sc-muted">
              {t("No other active technicians. Add one in Repair settings.")}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="cr-error">
              {error}
            </p>
          ) : null}
          <button type="submit" disabled={busy} className="sc-btn cr-start">
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {current ? t("Reassign") : t("Assign")}
          </button>
        </form>
      ) : null}
    </Card>
  );
}
