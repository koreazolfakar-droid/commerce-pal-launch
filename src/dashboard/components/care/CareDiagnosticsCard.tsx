import { Loader2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { CareCard } from "@/dashboard/components/care/CareCard";
import {
  CareChecklistEditor,
  CareChecklistView,
  careInputClass,
} from "@/dashboard/components/care/CareChecklist";
import {
  CARE_DIAGNOSTIC_FIELD_MESSAGES,
  CARE_DIAGNOSTIC_KINDS,
  CARE_DIAGNOSTIC_KIND_LABELS,
  diagnosticPayload,
  diagnosticsOpenFor,
  draftFromDiagnostic,
  emptyDiagnosticDraft,
  templateChecklist,
  templatesOfKind,
  validateDiagnosticDraft,
  type CareChecklistTemplate,
  type CareDiagnostic,
  type CareDiagnosticDraft,
  type CareDiagnosticKind,
} from "@/dashboard/care/diagnostics";
import { careErrorMessage } from "@/dashboard/care/messages";
import { useCareText } from "@/dashboard/care/useCareText";
import { CareError, saveCareDiagnostic } from "@/dashboard/data/care";

const CONFLICT = "care_version_conflict";

export function CareDiagnosticsCard({
  repairId,
  status,
  diagnostics,
  templates,
  canWrite,
  isManager,
  userId,
  staffName,
  formatDate,
  onSaved,
  onConflict,
}: {
  repairId: string;
  status: string;
  diagnostics: readonly CareDiagnostic[];
  templates: readonly CareChecklistTemplate[];
  canWrite: boolean;
  isManager: boolean;
  userId: string | null;
  staffName: (user: string | null) => string;
  formatDate: (value: string | null) => string | null;
  onSaved: (diagnostic: CareDiagnostic) => void;
  onConflict: () => Promise<void>;
}) {
  const { t, lang } = useCareText();
  const [draft, setDraft] = useState<CareDiagnosticDraft>(emptyDiagnosticDraft);
  const [editing, setEditing] = useState<CareDiagnostic | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const open = canWrite && diagnosticsOpenFor(status);
  const choices = templatesOfKind(templates, "diagnostic");
  const ordered = [...diagnostics].reverse();

  const set = (change: Partial<CareDiagnosticDraft>) => setDraft((d) => ({ ...d, ...change }));
  const reset = () => {
    setDraft(emptyDiagnosticDraft());
    setEditing(null);
    setError("");
  };
  const chooseTemplate = (id: string) => {
    const template = choices.find((item) => item.id === id) ?? null;
    set({
      templateId: template?.id ?? null,
      checklist: template ? templateChecklist(template, lang) : [],
    });
  };
  const fieldMessage = (field: string | null) =>
    t(CARE_DIAGNOSTIC_FIELD_MESSAGES[field ?? ""] ?? CARE_DIAGNOSTIC_FIELD_MESSAGES.payload);

  const save = async (submit: boolean) => {
    if (lock.current) return;
    const invalid = validateDiagnosticDraft(draft);
    if (invalid) {
      setError(fieldMessage(invalid));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = await saveCareDiagnostic({
        repairId,
        diagnosticId: editing?.id ?? null,
        expectedVersion: editing?.version ?? null,
        payload: diagnosticPayload(draft),
        submit,
      });
      onSaved(saved);
      reset();
      toast.success(submit ? t("Diagnosis submitted.") : t("Draft saved."));
    } catch (cause) {
      const code = cause instanceof CareError ? cause.code : "care_unexpected";
      if (code === CONFLICT) {
        reset();
        await onConflict();
      } else if (code === "care_diagnostic_invalid" && cause instanceof CareError) {
        setError(fieldMessage(cause.detail));
      } else {
        setError(careErrorMessage(code, lang));
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void save(false);
  };

  return (
    <CareCard title={t("Diagnosis")} testId="care-diagnostics">
      {ordered.length ? (
        <ol aria-label={t("Diagnoses")} className="space-y-3">
          {ordered.map((item) => {
            const editable =
              open && !item.submitted_at && (isManager || item.technician_user_id === userId);
            return (
              <li key={item.id} className="rounded-xl bg-muted/50 px-3 py-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="font-bold text-foreground">
                    {t(CARE_DIAGNOSTIC_KIND_LABELS[item.kind])}
                  </span>
                  <span>
                    {item.submitted_at
                      ? `${t("Submitted")} · ${formatDate(item.submitted_at)}`
                      : t("Draft")}
                  </span>
                  <span>· {staffName(item.technician_user_id ?? null)}</span>
                  {editable && editing?.id !== item.id ? (
                    <button
                      type="button"
                      className="ms-auto text-[11px] font-semibold text-primary underline-offset-4 hover:underline"
                      onClick={() => {
                        setEditing(item);
                        setDraft(draftFromDiagnostic(item));
                        setError("");
                      }}
                    >
                      {t("Edit draft")}
                    </button>
                  ) : null}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-[13px] text-foreground">
                  {item.findings}
                </p>
                {item.root_cause ? (
                  <p className="mt-1 whitespace-pre-wrap break-words text-[12px]">
                    <span className="text-muted-foreground">{t("Cause:")} </span>
                    {item.root_cause}
                  </p>
                ) : null}
                {item.recommended_action ? (
                  <p className="mt-1 whitespace-pre-wrap break-words text-[12px]">
                    <span className="text-muted-foreground">{t("Recommended:")} </span>
                    {item.recommended_action}
                  </p>
                ) : null}
                {item.labor_estimate_minutes !== null ? (
                  <p className="mt-1 text-[12px]">
                    <span className="text-muted-foreground">{t("Labor estimate:")} </span>
                    {item.labor_estimate_minutes} {t("min")}
                  </p>
                ) : null}
                <CareChecklistView items={item.checklist} />
                {item.customer_summary ? (
                  <p className="mt-2 whitespace-pre-wrap break-words rounded-lg border border-border px-2 py-1 text-[12px]">
                    <span className="text-muted-foreground">
                      {item.customer_visible
                        ? t("Shown to the customer:")
                        : t("Summary (not shown to the customer):")}{" "}
                    </span>
                    {item.customer_summary}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-[13px] text-muted-foreground">{t("No diagnosis recorded yet.")}</p>
      )}

      {canWrite && !diagnosticsOpenFor(status) ? (
        <p className="mt-3 text-[12px] text-muted-foreground">
          {t("Diagnoses can be added while the device is being worked on.")}
        </p>
      ) : null}

      {open ? (
        <form onSubmit={onSubmit} className="mt-4 space-y-3" noValidate>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[12px] font-bold">
              {editing ? t("Edit draft") : t("New diagnosis")}
            </h3>
            {editing ? (
              <button
                type="button"
                className="text-[11px] font-semibold text-muted-foreground underline-offset-4 hover:underline"
                onClick={reset}
              >
                {t("Cancel editing")}
              </button>
            ) : null}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold">
              {t("Type")}
              <select
                value={draft.kind}
                onChange={(event) => set({ kind: event.target.value as CareDiagnosticKind })}
                className={careInputClass}
              >
                {CARE_DIAGNOSTIC_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(CARE_DIAGNOSTIC_KIND_LABELS[kind])}
                  </option>
                ))}
              </select>
            </label>
            {choices.length ? (
              <label className="block text-[12px] font-semibold">
                {t("Checklist template")}
                <select
                  value={draft.templateId ?? ""}
                  onChange={(event) => chooseTemplate(event.target.value)}
                  className={careInputClass}
                >
                  <option value="">{t("No checklist")}</option>
                  {choices.map((template) => (
                    <option key={template.id} value={template.id}>
                      {lang === "ar" ? template.name_ar : template.name_en}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
          <CareChecklistEditor
            rows={draft.checklist}
            onChange={(checklist) => set({ checklist })}
          />
          <label className="block text-[12px] font-semibold">
            {t("Findings")}
            <textarea
              value={draft.findings}
              onChange={(event) => set({ findings: event.target.value })}
              maxLength={4000}
              rows={3}
              required
              className={careInputClass}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-[12px] font-semibold">
              {t("Cause (optional)")}
              <textarea
                value={draft.rootCause}
                onChange={(event) => set({ rootCause: event.target.value })}
                maxLength={2000}
                rows={2}
                className={careInputClass}
              />
            </label>
            <label className="block text-[12px] font-semibold">
              {t("Recommended action (optional)")}
              <textarea
                value={draft.recommendedAction}
                onChange={(event) => set({ recommendedAction: event.target.value })}
                maxLength={2000}
                rows={2}
                className={careInputClass}
              />
            </label>
          </div>
          <label className="block text-[12px] font-semibold sm:w-1/2">
            {t("Labor estimate in minutes (optional)")}
            <input
              value={draft.laborMinutes}
              onChange={(event) => set({ laborMinutes: event.target.value })}
              inputMode="numeric"
              dir="ltr"
              className={careInputClass}
            />
          </label>
          <label className="block text-[12px] font-semibold">
            {t("Summary for the customer (optional)")}
            <textarea
              value={draft.customerSummary}
              onChange={(event) => set({ customerSummary: event.target.value })}
              maxLength={1000}
              rows={2}
              className={careInputClass}
            />
          </label>
          <label className="flex items-center gap-2 text-[12px] font-semibold">
            <input
              type="checkbox"
              checked={draft.customerVisible}
              onChange={(event) => set({ customerVisible: event.target.checked })}
              className="size-4"
            />
            {t("Show this summary to the customer once submitted")}
          </label>
          {error ? (
            <p role="alert" className="text-[12px] font-semibold text-rose-700 dark:text-rose-300">
              {error}
            </p>
          ) : null}
          <p className="text-[11px] text-muted-foreground">
            {t("A submitted diagnosis cannot be changed; add a new one to correct it.")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="dashboard-button">
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {t("Save draft")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void save(true)}
              className="dashboard-button dashboard-button-primary"
            >
              {t("Submit diagnosis")}
            </button>
          </div>
        </form>
      ) : null}
    </CareCard>
  );
}
