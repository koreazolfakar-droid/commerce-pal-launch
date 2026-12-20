import { ExternalLink, KeyRound, Loader2, RefreshCw, SearchX } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { Link } from "wouter";

import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { CarePriorityBadge, CareStatusBadge } from "@/dashboard/components/care/CareBadges";
import { CareCard as Card } from "@/dashboard/components/care/CareCard";
import { CareGate } from "@/dashboard/components/care/CareGate";
import {
  CareReasonDialog,
  type CareReasonValues,
} from "@/dashboard/components/care/CareReasonDialog";
import { CareAttachmentsCard } from "@/dashboard/components/care/CareAttachmentsCard";
import { CareDiagnosticsCard } from "@/dashboard/components/care/CareDiagnosticsCard";
import { CareQualityCheckCard } from "@/dashboard/components/care/CareQualityCheckCard";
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
import {
  canRecordQualityCheck,
  canWriteDiagnostics,
  qualityGateMet,
} from "@/dashboard/care/diagnostics";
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

function Facts({ items }: { items: [string, ReactNode][] }) {
  const shown = items.filter(([, value]) => value !== null && value !== undefined && value !== "");
  if (!shown.length) return null;
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {shown.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-[11px] text-muted-foreground">{label}</dt>
          <dd className="mt-0.5 break-words text-[13px] font-semibold text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function NotFound() {
  const { t } = useCareText();
  return (
    <section className="dashboard-catalog-panel grid min-h-[320px] place-items-center rounded-2xl border border-border bg-card px-6 py-14 text-center">
      <div className="max-w-md">
        <SearchX className="mx-auto size-8 text-slate-300" aria-hidden="true" />
        <h1 className="mt-3 text-base font-bold text-foreground">{t("Repair not found")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {t("It may not exist, or it is not assigned to you.")}
        </p>
        <Link href={CARE_HREFS.queue} className="dashboard-button mt-5 inline-flex">
          {t("Back to repairs")}
        </Link>
      </div>
    </section>
  );
}

function CareRepair({ id }: { id: string }) {
  const { t, lang } = useCareText();
  const locale = lang === "ar" ? "ar" : "en-US";
  const { capabilities, userId } = useCareAccess();
  const [detail, setDetail] = useState<CareRepairDetail | null>(null);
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
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-amber-50 px-5 py-4 text-sm text-amber-800 dark:bg-amber-950/30 dark:text-amber-200"
      >
        <span>{loadError}</span>
        <button type="button" className="dashboard-button" onClick={() => void load()}>
          {t("Retry")}
        </button>
      </div>
    ) : (
      <div
        role="status"
        className="grid min-h-[320px] place-items-center rounded-2xl border border-border bg-card"
      >
        <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
        <span className="sr-only">{t("Loading…")}</span>
      </div>
    );
  }

  const { repair, device, history, assignments, internal_notes: notes, tracking } = detail;
  const formatDate = (value: string | null) =>
    value
      ? new Date(value).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
      : null;
  const formatDay = (value: string | null) =>
    value
      ? new Date(`${value}T00:00:00`).toLocaleDateString(locale, { dateStyle: "medium" })
      : null;
  const label = careDeviceLabel(device.label, lang);
  const assignedToMe = Boolean(userId) && repair.assigned_technician_id === userId;
  const gateMet = qualityGateMet(history, detail.quality_checks ?? []);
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

  return (
    <div>
      <PageHeader
        eyebrow="Care / Repair"
        title={repair.reference}
        description={label}
        badge={
          <span className="flex flex-wrap items-center gap-2">
            <CareStatusBadge status={repair.status} />
            <CarePriorityBadge priority={repair.priority} />
          </span>
        }
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={refreshing}
          className="dashboard-button"
        >
          <RefreshCw
            className={`size-3.5 ${refreshing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          {t("Refresh")}
        </button>
      </PageHeader>

      {notice ? (
        <div
          role="status"
          className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
        >
          {notice}
        </div>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="grid min-w-0 content-start gap-4">
          <Card title={t("Next steps")} region>
            {options.length ? (
              <div className="flex flex-wrap gap-2">
                {options.map((option) => (
                  <button
                    key={option.to}
                    type="button"
                    onClick={() => setDialog({ kind: "transition", option })}
                    className={`dashboard-button ${option.to === "cancelled" ? "text-rose-700 dark:text-rose-300" : option.requiresReason ? "" : "dashboard-button-primary"}`}
                  >
                    {t(careActionLabel(repair.status, option.to))}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[13px] text-muted-foreground">
                {t("No status change is available to you at this stage.")}
              </p>
            )}
            {repair.status === "quality_control" &&
            !gateMet &&
            options.some((option) => option.to === "ready_for_pickup") ? (
              <p className="mt-3 text-[12px] text-muted-foreground">
                {t("Record a passed quality check before marking the device ready for pickup.")}
              </p>
            ) : null}
            {repair.status === "on_hold" && repair.hold_from_status ? (
              <p className="mt-3 text-[12px] text-muted-foreground">
                {t("Paused during:")} {t(CARE_STATUS_LABELS[repair.hold_from_status])}
              </p>
            ) : null}
          </Card>

          <Card title={t("Problem and intake")}>
            <p className="whitespace-pre-wrap break-words text-[13px] text-foreground">
              {repair.problem_description}
            </p>
            <div className="mt-4">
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
            </div>
            {repair.accessories?.length ? (
              <div className="mt-4">
                <div className="text-[11px] text-muted-foreground">{t("Accessories received")}</div>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {repair.accessories.map((item) => (
                    <li
                      key={item}
                      className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold"
                    >
                      {item}
                    </li>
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
            <ol
              aria-label={t("Timeline")}
              className="relative space-y-4 border-s border-border ps-5"
            >
              {history.map((entry) => (
                <li key={entry.id} className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -start-[25px] top-1.5 size-2.5 rounded-full bg-primary"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <CareStatusBadge status={entry.to_status} />
                    <span className="text-[11px] text-muted-foreground">
                      {formatDate(entry.created_at)} ·{" "}
                      {t(CARE_ACTOR_LABELS[entry.actor_kind] ?? entry.actor_kind)}
                      {entry.actor_kind === "staff" ? ` · ${staffName(entry.actor_user_id)}` : ""}
                    </span>
                    {!entry.customer_visible ? (
                      <span className="text-[10px] font-semibold text-muted-foreground">
                        {t("Not shown to the customer")}
                      </span>
                    ) : null}
                  </div>
                  {entry.reason ? (
                    <p className="mt-1 whitespace-pre-wrap break-words text-[12px] text-foreground">
                      <span className="text-muted-foreground">{t("Reason:")} </span>
                      {entry.reason}
                    </p>
                  ) : null}
                  {entry.customer_message ? (
                    <p className="mt-1 whitespace-pre-wrap break-words text-[12px] text-foreground">
                      <span className="text-muted-foreground">{t("Told the customer:")} </span>
                      {entry.customer_message}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          </Card>

          {canUseInternalNotes(capabilities) ? (
            <CareDiagnosticsCard
              repairId={repair.id}
              status={repair.status}
              diagnostics={detail.diagnostics ?? []}
              templates={detail.templates ?? []}
              canWrite={canWriteDiagnostics(capabilities, assignedToMe)}
              isManager={canAssignTechnician(capabilities)}
              userId={userId}
              staffName={staffName}
              formatDate={formatDate}
              onConflict={reloadAfterConflict}
              onSaved={(saved) =>
                setDetail((current) => {
                  if (!current) return current;
                  const list = current.diagnostics ?? [];
                  const exists = list.some((item) => item.id === saved.id);
                  return {
                    ...current,
                    diagnostics: exists
                      ? list.map((item) => (item.id === saved.id ? saved : item))
                      : [...list, saved],
                  };
                })
              }
            />
          ) : null}

          {canUseInternalNotes(capabilities) &&
          (repair.status === "quality_control" || (detail.quality_checks ?? []).length > 0) ? (
            <CareQualityCheckCard
              repairId={repair.id}
              status={repair.status}
              checks={detail.quality_checks ?? []}
              templates={detail.templates ?? []}
              canRecord={canRecordQualityCheck(capabilities, assignedToMe)}
              assignedToMe={assignedToMe}
              gateMet={gateMet}
              staffName={staffName}
              formatDate={formatDate}
              onRecorded={(check) =>
                setDetail(
                  (current) =>
                    current && {
                      ...current,
                      quality_checks: [...(current.quality_checks ?? []), check],
                    },
                )
              }
            />
          ) : null}

          {canUseInternalNotes(capabilities) ? (
            <CareAttachmentsCard
              repairId={repair.id}
              status={repair.status}
              attachments={detail.attachments ?? []}
              capabilities={capabilities}
              assignedToMe={assignedToMe}
              userId={userId}
              staffName={staffName}
              formatDate={formatDate}
              onConflict={reloadAfterConflict}
              onChanged={(changed) =>
                setDetail((current) => {
                  if (!current) return current;
                  const others = (current.attachments ?? []).filter(
                    (item) => item.id !== changed.id,
                  );
                  if (changed.archived_at) return { ...current, attachments: others };
                  const exists = others.length !== (current.attachments ?? []).length;
                  return {
                    ...current,
                    attachments: exists
                      ? (current.attachments ?? []).map((item) =>
                          item.id === changed.id ? changed : item,
                        )
                      : [...others, changed],
                  };
                })
              }
            />
          ) : null}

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

        <div className="grid min-w-0 content-start gap-4">
          <Card title={t("Customer")}>
            <Facts
              items={[
                [t("Name"), repair.contact_name],
                [
                  t("Phone"),
                  repair.contact_phone ? (
                    <a
                      href={`tel:${repair.contact_phone}`}
                      dir="ltr"
                      className="underline-offset-4 hover:underline"
                    >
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
                      className="break-all underline-offset-4 hover:underline"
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
                className="dashboard-button mt-4 inline-flex"
              >
                <ExternalLink className="size-3.5" aria-hidden="true" />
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
              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="dashboard-button"
                  onClick={() => setDialog({ kind: "rotate" })}
                >
                  <KeyRound className="size-3.5" aria-hidden="true" />
                  {t("Issue a new tracking code")}
                </button>
                {tracking?.active ? (
                  <button
                    type="button"
                    className="dashboard-button text-rose-700 dark:text-rose-300"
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
        <ol aria-label={t("Internal notes")} className="space-y-3">
          {notes.map((note) => (
            <li key={note.id} className="rounded-xl bg-muted/50 px-3 py-2">
              <div className="text-[11px] text-muted-foreground">
                {staffName(note.author_user_id)} · {formatDate(note.created_at)}
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-[13px] text-foreground">
                {note.body}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          {t("No internal notes yet. Customers never see them.")}
        </p>
      )}
      <form onSubmit={submit} className="mt-4 space-y-2" noValidate>
        <label className="block text-[12px] font-semibold">
          {t("New internal note")}
          <textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            maxLength={4000}
            rows={3}
            className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-[13px] outline-none focus:border-indigo-400"
          />
        </label>
        {error ? (
          <p role="alert" className="text-[12px] font-semibold text-rose-700 dark:text-rose-300">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={busy} className="dashboard-button">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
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
      <p data-current-technician className="text-[13px] font-semibold text-foreground">
        {current ? staffName(current.assignee_user_id) : t("Not assigned")}
      </p>
      {current ? (
        <p className="mt-0.5 text-[11px] text-muted-foreground">
          {t("Since")} {formatDate(current.assigned_at)}
        </p>
      ) : null}
      {past.length ? (
        <details className="mt-3 text-[12px]">
          <summary className="cursor-pointer text-muted-foreground">
            {t("Earlier technicians")}
          </summary>
          <ul className="mt-2 space-y-1">
            {past.map((item) => (
              <li key={item.id} className="text-muted-foreground">
                {staffName(item.assignee_user_id)} · {formatDate(item.assigned_at)}
                {item.end_reason ? ` · ${item.end_reason}` : ""}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {canAssign ? (
        <form onSubmit={submit} className="mt-4 space-y-3 border-t border-border pt-4" noValidate>
          <label className="block text-[12px] font-semibold">
            {t("Choose a technician")}
            <select
              value={choice}
              onChange={(event) => setChoice(event.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-border bg-background px-3 text-[13px]"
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
            <label className="block text-[12px] font-semibold">
              {t("Reason for reassignment")}
              <input
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={1000}
                className="mt-1 h-10 w-full rounded-xl border border-border bg-background px-3 text-[13px]"
              />
            </label>
          ) : null}
          {!technicians.length && staff ? (
            <p className="text-[12px] text-muted-foreground">
              {t("No other active technicians. Add one in Repair settings.")}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="text-[12px] font-semibold text-rose-700 dark:text-rose-300">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy}
            className="dashboard-button dashboard-button-primary"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {current ? t("Reassign") : t("Assign")}
          </button>
        </form>
      ) : null}
    </Card>
  );
}
