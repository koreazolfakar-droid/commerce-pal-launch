// Space Call Care Phase 3A interface: who sees the diagnostics and quality
// check controls, how a draft becomes a payload, the quality gate hint, and
// the owner's findings. The server decides; these rules only shape the UI.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  CARE_CHECKLIST_RESULT_LABELS,
  CARE_DIAGNOSTIC_FIELD_MESSAGES,
  CARE_DIAGNOSTIC_KIND_LABELS,
  CARE_DIAGNOSTIC_KINDS,
  canRecordQualityCheck,
  canWriteDiagnostics,
  diagnosticPayload,
  diagnosticsOpenFor,
  draftFromDiagnostic,
  emptyDiagnosticDraft,
  qualityCheckPayload,
  qualityGateMet,
  templateChecklist,
  templatesOfKind,
  validateDiagnosticDraft,
  validateQualityCheck,
} from "../src/dashboard/care/diagnostics.ts";

const { careArabic } = await import("../src/dashboard/care/i18n.ts");
const { careErrorMessage } = await import("../src/dashboard/care/messages.ts");
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("diagnostics: managers anywhere, technicians on their own repair only", () => {
  assert.equal(canWriteDiagnostics(["care.manage"], false), true);
  assert.equal(canWriteDiagnostics(["care.admin"], false), true);
  assert.equal(canWriteDiagnostics(["care.technician"], true), true);
  assert.equal(canWriteDiagnostics(["care.technician"], false), false);
  for (const caps of [["care.reception"], ["care.finance"], ["care.reports"], []]) {
    assert.equal(canWriteDiagnostics(caps, true), false, caps.join());
  }
});

test("quality checks: managers and admins, never on their own repair", () => {
  assert.equal(canRecordQualityCheck(["care.manage"], false), true);
  assert.equal(canRecordQualityCheck(["care.admin"], false), true);
  assert.equal(canRecordQualityCheck(["care.manage", "care.technician"], true), false);
  for (const caps of [
    ["care.technician"],
    ["care.reception"],
    ["care.finance"],
    ["care.reports"],
  ]) {
    assert.equal(canRecordQualityCheck(caps, false), false, caps.join());
  }
});

test("diagnostics are open only while the repair is being worked on", () => {
  for (const status of [
    "received",
    "inspection",
    "awaiting_approval",
    "waiting_parts",
    "in_repair",
    "quality_control",
    "on_hold",
  ]) {
    assert.equal(diagnosticsOpenFor(status), true, status);
  }
  for (const status of [
    "requested",
    "ready_for_pickup",
    "delivered",
    "rejected",
    "unrepairable",
    "cancelled",
  ]) {
    assert.equal(diagnosticsOpenFor(status), false, status);
  }
  assert.deepEqual(CARE_DIAGNOSTIC_KINDS, ["initial", "additional", "final_verification"]);
});

test("a draft becomes the server payload, trimmed, with nulls for blanks", () => {
  const draft = {
    ...emptyDiagnosticDraft(),
    findings: "  Swollen battery ",
    rootCause: " ",
    laborMinutes: "45",
    customerSummary: " Needs a new battery ",
    customerVisible: true,
    checklist: [{ key: "battery", label: "Battery", result: "fail", note: " 62% " }],
  };
  assert.deepEqual(validateDiagnosticDraft(draft), null);
  assert.deepEqual(diagnosticPayload(draft), {
    kind: "initial",
    template_id: null,
    findings: "Swollen battery",
    root_cause: null,
    recommended_action: null,
    labor_estimate_minutes: 45,
    customer_summary: "Needs a new battery",
    customer_visible: true,
    checklist: [{ key: "battery", label: "Battery", result: "fail", note: "62%" }],
  });
  assert.equal(diagnosticPayload({ ...draft, laborMinutes: "" }).labor_estimate_minutes, null);
});

test("draft validation names the field the server would refuse", () => {
  const base = { ...emptyDiagnosticDraft(), findings: "Found it" };
  assert.equal(validateDiagnosticDraft(base), null);
  assert.equal(validateDiagnosticDraft({ ...base, findings: "  " }), "findings");
  assert.equal(validateDiagnosticDraft({ ...base, findings: "x".repeat(4001) }), "findings");
  for (const minutes of ["-1", "10001", "1.5", "abc"]) {
    assert.equal(
      validateDiagnosticDraft({ ...base, laborMinutes: minutes }),
      "labor_estimate_minutes",
      minutes,
    );
  }
  assert.equal(
    validateDiagnosticDraft({ ...base, customerVisible: true, customerSummary: " " }),
    "customer_summary",
  );
  assert.equal(validateDiagnosticDraft({ ...base, rootCause: "x".repeat(2001) }), "root_cause");
  for (const label of [
    ...Object.values(CARE_DIAGNOSTIC_KIND_LABELS),
    ...Object.values(CARE_CHECKLIST_RESULT_LABELS),
  ]) {
    assert.ok(label in careArabic, `${label} has no Arabic`);
  }
  for (const field of Object.keys(CARE_DIAGNOSTIC_FIELD_MESSAGES)) {
    const message = CARE_DIAGNOSTIC_FIELD_MESSAGES[field];
    assert.ok(message in careArabic, `${field} message has no Arabic`);
  }
});

test("an existing draft loads back into the editor", () => {
  const draft = draftFromDiagnostic({
    id: "d1",
    kind: "additional",
    template_id: null,
    template_version: null,
    checklist: [],
    findings: "Port",
    root_cause: null,
    recommended_action: "Clean",
    labor_estimate_minutes: 10,
    customer_summary: null,
    customer_visible: false,
    version: 2,
  });
  assert.equal(draft.kind, "additional");
  assert.equal(draft.laborMinutes, "10");
  assert.equal(draft.recommendedAction, "Clean");
  assert.equal(draft.rootCause, "");
});

test("templates give a checklist in the staff member's language", () => {
  const template = {
    id: "t1",
    kind: "diagnostic",
    name_en: "Phone",
    name_ar: "هاتف",
    version: 2,
    items: [
      { key: "battery", label_en: "Battery", label_ar: "البطارية" },
      { key: "screen", label: "Screen" },
      { label_en: "No key" },
      "not an item",
    ],
  };
  assert.deepEqual(templateChecklist(template, "ar"), [
    { key: "battery", label: "البطارية", result: "not_applicable", note: "" },
    { key: "screen", label: "Screen", result: "not_applicable", note: "" },
  ]);
  assert.equal(templateChecklist(template, "en")[0].label, "Battery");
  const qc = { ...template, id: "t2", kind: "quality_control" };
  assert.deepEqual(
    templatesOfKind([template, qc], "quality_control").map((t) => t.id),
    ["t2"],
  );
});

test("a pass with a failed item is refused before sending", () => {
  assert.equal(validateQualityCheck({ passed: null, notes: "", checklist: [] }), "passed");
  assert.equal(
    validateQualityCheck({
      passed: true,
      notes: "",
      checklist: [{ key: "a", label: "A", result: "fail", note: "" }],
    }),
    "passed",
  );
  assert.equal(
    validateQualityCheck({ passed: false, notes: "x".repeat(2001), checklist: [] }),
    "notes",
  );
  assert.equal(validateQualityCheck({ passed: false, notes: "", checklist: [] }), null);
  assert.deepEqual(
    qualityCheckPayload({ passed: true, notes: " ok ", checklist: [], templateId: "t2" }),
    { passed: true, notes: "ok", checklist: [], template_id: "t2" },
  );
});

test("the gate hint matches the server: latest check since entering QC must pass", () => {
  const history = [
    { to_status: "in_repair", created_at: "2026-12-20T10:00:00Z" },
    { to_status: "quality_control", created_at: "2026-12-20T11:00:00Z" },
  ];
  assert.equal(qualityGateMet(history, []), false);
  assert.equal(
    qualityGateMet(history, [{ passed: true, created_at: "2026-12-20T10:30:00Z" }]),
    false,
    "a pass from before this round does not count",
  );
  assert.equal(
    qualityGateMet(history, [
      { passed: true, created_at: "2026-12-20T11:10:00Z" },
      { passed: false, created_at: "2026-12-20T11:20:00Z" },
    ]),
    false,
  );
  assert.equal(
    qualityGateMet(history, [
      { passed: false, created_at: "2026-12-20T11:10:00Z" },
      { passed: true, created_at: "2026-12-20T11:20:00Z" },
    ]),
    true,
  );
});

test("every 3A error code reads well in both languages", () => {
  const migration = read("supabase/migrations/20261220190000_care_phase3a_diagnostics_quality.sql");
  const codes = new Set([...migration.matchAll(/'(care_[a-z_]+)'/g)].map(([, code]) => code));
  assert.ok(codes.size >= 8, [...codes].join(", "));
  const generic = careErrorMessage("care_unknown_code_for_test", "en");
  for (const code of codes) {
    assert.notEqual(careErrorMessage(code, "en"), generic, `${code} has no English text`);
    assert.match(careErrorMessage(code, "ar"), /[\u0600-\u06FF]/, `${code} has no Arabic text`);
  }
});

test("the staff data layer reaches the two new functions and nothing else new", () => {
  const source = read("src/dashboard/data/care.ts");
  assert.match(source, /careRpc<[^>]+>\(\s*"care_save_diagnostic"/);
  assert.match(source, /careRpc<[^>]+>\(\s*"care_record_quality_check"/);
  assert.doesNotMatch(source, /repair_diagnostics|repair_quality_checks/, "no direct table access");
});

test("the owner portal shows findings; public tracking does not", () => {
  const types = read("src/lib/care/types.ts");
  assert.match(types, /findings\??: CareOwnerFinding\[\]/);
  const publicType = types.match(/export type CarePublicRepair = \{[\s\S]*?\n\};/)[0];
  assert.doesNotMatch(publicType, /findings/);
  const track = read("src/routes/repairs.track.tsx");
  assert.doesNotMatch(track, /findings/);
});
