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
  qualityCheckPayload,
  templateChecklist,
  templatesOfKind,
  validateQualityCheck,
  type CareChecklistRow,
  type CareChecklistTemplate,
  type CareQualityCheck,
} from "@/dashboard/care/diagnostics";
import { careErrorMessage } from "@/dashboard/care/messages";
import { useCareText } from "@/dashboard/care/useCareText";
import { CareError, recordCareQualityCheck } from "@/dashboard/data/care";

export function CareQualityCheckCard({
  repairId,
  status,
  checks,
  templates,
  canRecord,
  assignedToMe,
  gateMet,
  staffName,
  formatDate,
  onRecorded,
}: {
  repairId: string;
  status: string;
  checks: readonly CareQualityCheck[];
  templates: readonly CareChecklistTemplate[];
  canRecord: boolean;
  assignedToMe: boolean;
  gateMet: boolean;
  staffName: (user: string | null) => string;
  formatDate: (value: string | null) => string | null;
  onRecorded: (check: CareQualityCheck) => void;
}) {
  const { t, lang } = useCareText();
  const [passed, setPassed] = useState<boolean | null>(null);
  const [notes, setNotes] = useState("");
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<CareChecklistRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const inQualityControl = status === "quality_control";
  const choices = templatesOfKind(templates, "quality_control");
  const ordered = [...checks].reverse();

  const chooseTemplate = (id: string) => {
    const template = choices.find((item) => item.id === id) ?? null;
    setTemplateId(template?.id ?? null);
    setChecklist(template ? templateChecklist(template, lang) : []);
  };
  const fieldMessage = (field: string | null) =>
    t(CARE_DIAGNOSTIC_FIELD_MESSAGES[field ?? ""] ?? CARE_DIAGNOSTIC_FIELD_MESSAGES.payload);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current) return;
    const draft = { passed, notes, checklist, templateId };
    const invalid = validateQualityCheck(draft);
    if (invalid) {
      setError(fieldMessage(invalid));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const check = await recordCareQualityCheck(repairId, qualityCheckPayload(draft));
      onRecorded(check);
      setPassed(null);
      setNotes("");
      setTemplateId(null);
      setChecklist([]);
      toast.success(t("Quality check recorded."));
    } catch (cause) {
      const code = cause instanceof CareError ? cause.code : "care_unexpected";
      setError(
        code === "care_quality_check_invalid" && cause instanceof CareError
          ? fieldMessage(cause.detail)
          : careErrorMessage(code, lang),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return (
    <CareCard title={t("Quality checks")} testId="care-quality-checks">
      {inQualityControl ? (
        <p
          role="status"
          className={`mb-3 rounded-xl px-3 py-2 text-[12px] font-semibold ${gateMet ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" : "bg-amber-50 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"}`}
        >
          {gateMet
            ? t("The latest check passed. The device can be marked ready for pickup.")
            : t("Ready for pickup needs a passed quality check in this round.")}
        </p>
      ) : null}
      {ordered.length ? (
        <ol aria-label={t("Quality checks")} className="space-y-3">
          {ordered.map((check) => (
            <li key={check.id} className="rounded-xl bg-muted/50 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${check.passed ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" : "bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200"}`}
                >
                  {check.passed ? t("Passed") : t("Failed")}
                </span>
                <span>
                  {staffName(check.checked_by)} · {formatDate(check.created_at)}
                </span>
              </div>
              {check.notes ? (
                <p className="mt-1 whitespace-pre-wrap break-words text-[13px] text-foreground">
                  {check.notes}
                </p>
              ) : null}
              <CareChecklistView items={check.checklist} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[13px] text-muted-foreground">{t("No quality check recorded yet.")}</p>
      )}

      {inQualityControl && canRecord ? (
        <form onSubmit={submit} className="mt-4 space-y-3" noValidate>
          <h3 className="text-[12px] font-bold">{t("Record a quality check")}</h3>
          {choices.length ? (
            <label className="block text-[12px] font-semibold sm:w-1/2">
              {t("Checklist template")}
              <select
                value={templateId ?? ""}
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
          <CareChecklistEditor rows={checklist} onChange={setChecklist} />
          <fieldset className="flex flex-wrap gap-4">
            <legend className="mb-1 text-[12px] font-semibold">{t("Result")}</legend>
            {[
              [true, t("Passed")],
              [false, t("Failed")],
            ].map(([value, text]) => (
              <label key={String(value)} className="flex items-center gap-2 text-[13px]">
                <input
                  type="radio"
                  name={`qc-result-${repairId}`}
                  checked={passed === value}
                  onChange={() => setPassed(value as boolean)}
                  className="size-4"
                />
                {text}
              </label>
            ))}
          </fieldset>
          <label className="block text-[12px] font-semibold">
            {t("Notes (optional)")}
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={2000}
              rows={2}
              className={careInputClass}
            />
          </label>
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
            {t("Record check")}
          </button>
        </form>
      ) : null}
      {inQualityControl && !canRecord && assignedToMe ? (
        <p className="mt-3 text-[12px] text-muted-foreground">
          {t("Another manager checks your work before it goes back to the customer.")}
        </p>
      ) : null}
    </CareCard>
  );
}
