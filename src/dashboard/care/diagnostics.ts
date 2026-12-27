// Diagnostics and quality-check rules for the staff repair page (Phase 3A).
// They mirror care_save_diagnostic, care_record_quality_check and the quality
// gate so the page shows the right controls and explains a refusal before it
// happens. The database decides every case; its error is the final word.

export type CareChecklistResult = "pass" | "fail" | "not_applicable";

export type CareChecklistItem = {
  key: string;
  label: string;
  result: CareChecklistResult;
  note: string | null;
};

/** An editable checklist row (notes are plain text while editing). */
export type CareChecklistRow = Omit<CareChecklistItem, "note"> & { note: string };

export type CareDiagnosticKind = "initial" | "additional" | "final_verification";

export type CareDiagnostic = {
  id: string;
  repair_request_id?: string;
  kind: CareDiagnosticKind;
  template_id: string | null;
  template_version: number | null;
  checklist: CareChecklistItem[];
  findings: string;
  root_cause: string | null;
  recommended_action: string | null;
  labor_estimate_minutes: number | null;
  customer_summary: string | null;
  customer_visible: boolean;
  technician_user_id?: string | null;
  created_at?: string;
  updated_at?: string;
  submitted_at?: string | null;
  version: number;
};

export type CareQualityCheck = {
  id: string;
  repair_request_id: string;
  template_id: string | null;
  template_version: number | null;
  checklist: CareChecklistItem[];
  passed: boolean;
  notes: string | null;
  checked_by: string | null;
  created_at: string;
};

export type CareChecklistTemplate = {
  id: string;
  kind: "diagnostic" | "quality_control";
  name_en: string;
  name_ar: string;
  items: unknown;
  version: number;
};

export const CARE_DIAGNOSTIC_KINDS = ["initial", "additional", "final_verification"] as const;

export const CARE_DIAGNOSTIC_KIND_LABELS: Record<CareDiagnosticKind, string> = {
  initial: "Initial diagnosis",
  additional: "Additional finding",
  final_verification: "Final verification",
};

export const CARE_CHECKLIST_RESULT_LABELS: Record<CareChecklistResult, string> = {
  pass: "Pass",
  fail: "Fail",
  not_applicable: "Not applicable",
};

/** English keys, translated with t(); the server names the same fields. */
export const CARE_DIAGNOSTIC_FIELD_MESSAGES: Record<string, string> = {
  findings: "Describe what you found (up to 4,000 characters).",
  kind: "Choose the type of diagnosis.",
  root_cause: "The cause is too long (up to 2,000 characters).",
  recommended_action: "The recommended action is too long (up to 2,000 characters).",
  labor_estimate_minutes: "Labor must be whole minutes from 0 to 10,000.",
  customer_summary: "Write a short summary (up to 1,000 characters) to show the customer.",
  customer_visible: "Choose whether the customer sees the summary.",
  checklist: "Check the checklist: each item needs a result.",
  template_id: "This checklist template cannot be used for this device.",
  payload: "The form could not be read.",
  passed: "Choose pass or fail. A pass cannot include a failed item.",
  notes: "The notes are too long (up to 2,000 characters).",
};

const DIAGNOSTIC_STATUSES = new Set([
  "received",
  "inspection",
  "awaiting_approval",
  "waiting_parts",
  "in_repair",
  "quality_control",
  "on_hold",
]);

const isManager = (caps: readonly string[]) =>
  caps.includes("care.admin") || caps.includes("care.manage");

/** Mirrors care_save_diagnostic: managers anywhere, the assigned technician on theirs. */
export function canWriteDiagnostics(caps: readonly string[], assignedToMe: boolean) {
  return isManager(caps) || (caps.includes("care.technician") && assignedToMe);
}

/** Mirrors care_record_quality_check: managers and admins, never on their own repair. */
export function canRecordQualityCheck(caps: readonly string[], assignedToMe: boolean) {
  return isManager(caps) && !assignedToMe;
}

export function diagnosticsOpenFor(status: string) {
  return DIAGNOSTIC_STATUSES.has(status);
}

export type CareDiagnosticDraft = {
  kind: CareDiagnosticKind;
  templateId: string | null;
  findings: string;
  rootCause: string;
  recommendedAction: string;
  laborMinutes: string;
  customerSummary: string;
  customerVisible: boolean;
  checklist: CareChecklistRow[];
};

export function emptyDiagnosticDraft(): CareDiagnosticDraft {
  return {
    kind: "initial",
    templateId: null,
    findings: "",
    rootCause: "",
    recommendedAction: "",
    laborMinutes: "",
    customerSummary: "",
    customerVisible: false,
    checklist: [],
  };
}

export function draftFromDiagnostic(diagnostic: CareDiagnostic): CareDiagnosticDraft {
  return {
    kind: diagnostic.kind,
    templateId: diagnostic.template_id,
    findings: diagnostic.findings,
    rootCause: diagnostic.root_cause ?? "",
    recommendedAction: diagnostic.recommended_action ?? "",
    laborMinutes:
      diagnostic.labor_estimate_minutes === null ? "" : String(diagnostic.labor_estimate_minutes),
    customerSummary: diagnostic.customer_summary ?? "",
    customerVisible: diagnostic.customer_visible,
    checklist: diagnostic.checklist.map((item) => ({ ...item, note: item.note ?? "" })),
  };
}

const blankToNull = (value: string) => value.trim() || null;
const tooLong = (value: string, max: number) => value.trim().length > max;

function checklistPayload(rows: readonly CareChecklistRow[]): CareChecklistItem[] {
  return rows.map((row) => ({
    key: row.key,
    label: row.label,
    result: row.result,
    note: blankToNull(row.note),
  }));
}

function checklistInvalid(rows: readonly CareChecklistRow[]) {
  return rows.length > 200 || rows.some((row) => tooLong(row.note, 1000));
}

/** The first field the server would refuse, or null. */
export function validateDiagnosticDraft(draft: CareDiagnosticDraft): string | null {
  if (!draft.findings.trim() || tooLong(draft.findings, 4000)) return "findings";
  if (tooLong(draft.rootCause, 2000)) return "root_cause";
  if (tooLong(draft.recommendedAction, 2000)) return "recommended_action";
  const minutes = draft.laborMinutes.trim();
  if (minutes && !(/^\d+$/.test(minutes) && Number(minutes) <= 10000)) {
    return "labor_estimate_minutes";
  }
  if (tooLong(draft.customerSummary, 1000)) return "customer_summary";
  if (draft.customerVisible && !draft.customerSummary.trim()) return "customer_summary";
  if (checklistInvalid(draft.checklist)) return "checklist";
  return null;
}

export function diagnosticPayload(draft: CareDiagnosticDraft) {
  const minutes = draft.laborMinutes.trim();
  return {
    kind: draft.kind,
    template_id: draft.templateId,
    findings: draft.findings.trim(),
    root_cause: blankToNull(draft.rootCause),
    recommended_action: blankToNull(draft.recommendedAction),
    labor_estimate_minutes: minutes ? Number(minutes) : null,
    customer_summary: blankToNull(draft.customerSummary),
    customer_visible: draft.customerVisible,
    checklist: checklistPayload(draft.checklist),
  };
}

export type CareQualityCheckDraft = {
  passed: boolean | null;
  notes: string;
  checklist: CareChecklistRow[];
  templateId?: string | null;
};

export function validateQualityCheck(draft: CareQualityCheckDraft): string | null {
  if (draft.passed === null) return "passed";
  if (draft.passed && draft.checklist.some((row) => row.result === "fail")) return "passed";
  if (tooLong(draft.notes, 2000)) return "notes";
  if (checklistInvalid(draft.checklist)) return "checklist";
  return null;
}

export function qualityCheckPayload(draft: CareQualityCheckDraft) {
  return {
    passed: draft.passed,
    notes: blankToNull(draft.notes),
    checklist: checklistPayload(draft.checklist),
    template_id: draft.templateId ?? null,
  };
}

export function templatesOfKind(
  templates: readonly CareChecklistTemplate[],
  kind: CareChecklistTemplate["kind"],
) {
  return templates.filter((template) => template.kind === kind);
}

/** Checklist rows from a template's items; malformed items are skipped. */
export function templateChecklist(
  template: CareChecklistTemplate,
  lang: "en" | "ar",
): CareChecklistRow[] {
  if (!Array.isArray(template.items)) return [];
  const rows: CareChecklistRow[] = [];
  const seen = new Set<string>();
  for (const item of template.items as unknown[]) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const key = typeof record.key === "string" ? record.key.trim() : "";
    const label = [lang === "ar" ? record.label_ar : record.label_en, record.label, record.label_en]
      .find((value) => typeof value === "string" && value.trim())
      ?.toString()
      .trim();
    if (!key || !label || seen.has(key)) continue;
    seen.add(key);
    rows.push({ key, label, result: "not_applicable", note: "" });
  }
  return rows;
}

/** Mirrors the server's quality gate: the latest check since entering QC passed. */
export function qualityGateMet(
  history: readonly { to_status: string; created_at: string }[],
  checks: readonly { passed: boolean; created_at: string }[],
) {
  const entered = history
    .filter((entry) => entry.to_status === "quality_control")
    .map((entry) => Date.parse(entry.created_at))
    .reduce((latest, at) => Math.max(latest, at), Number.NEGATIVE_INFINITY);
  if (!Number.isFinite(entered)) return false;
  const latest = checks
    .filter((check) => Date.parse(check.created_at) >= entered)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  return Boolean(latest?.passed);
}
