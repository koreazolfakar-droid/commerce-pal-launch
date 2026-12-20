// Space Call Care Phase 3A: diagnostics and quality checks. Who may write
// them, who may read them, what the customer sees, and the quality gate on
// quality_control -> ready_for_pickup.
// Run against the LOCAL stack only:
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/care/care-phase3a.stack.mjs
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, describe, test } from "node:test";
import {
  anon,
  dashboardRole,
  elevateToAal2,
  idem,
  prefix,
  rejects,
  rpc,
  service,
  setSettings,
  signedInUser,
  sql,
} from "./stack.mjs";

const actors = {};
const ids = {};
const slug = (name) => `${prefix}-${name}`.toLowerCase();

async function staffRepair() {
  return rpc(actors.reception.client, "care_create_repair_request", {
    p_payload: {
      device: { device_type_id: ids.tablet },
      contact: { name: "Walk-in Customer", phone: "+961 70 000 000" },
      problem: { description: "Battery drains overnight" },
    },
    p_idempotency_key: idem(),
  });
}

async function version(id) {
  const [row] = await sql`select version from public.repair_requests where id = ${id}`;
  return row.version;
}

async function transition(client, id, to, extra = {}) {
  return rpc(client, "care_transition_status", {
    p_repair_id: id,
    p_to_status: to,
    p_expected_version: await version(id),
    ...extra,
  });
}

async function transitionFails(client, id, to, pattern, extra = {}) {
  await rejects(
    client,
    "care_transition_status",
    { p_repair_id: id, p_to_status: to, p_expected_version: await version(id), ...extra },
    pattern,
  );
}

async function assign(id, actor) {
  await rpc(actors.manager.client, "care_assign_technician", {
    p_repair_id: id,
    p_technician_user_id: actors[actor].user.id,
    p_expected_version: await version(id),
    p_reason: "Phase 3A test",
  });
}

/** received -> inspection -> awaiting_approval -> in_repair -> quality_control */
async function toQualityControl(id, technician = "techA") {
  await transition(actors[technician].client, id, "inspection");
  await transition(actors[technician].client, id, "awaiting_approval");
  await transition(actors.reception.client, id, "in_repair", { p_reason: "Approved by phone" });
  await transition(actors[technician].client, id, "quality_control");
}

const findings = {
  kind: "initial",
  findings: "Battery swollen; charging IC within spec",
  root_cause: "Battery wear",
  recommended_action: "Replace the battery",
  labor_estimate_minutes: 45,
  customer_summary: "The battery is worn out and needs replacing.",
  customer_visible: true,
  checklist: [
    { key: "battery", label: "Battery health", result: "fail", note: "62%" },
    { key: "port", label: "Charging port", result: "pass" },
  ],
};

const saveDiagnostic = (actor, repairId, payload, extra = {}) =>
  rpc(actors[actor].client, "care_save_diagnostic", {
    p_repair_id: repairId,
    p_payload: payload,
    ...extra,
  });

const recordCheck = (actor, repairId, payload) =>
  rpc(actors[actor].client, "care_record_quality_check", {
    p_repair_id: repairId,
    p_payload: payload,
  });

/** Asserts the RPC fails with exactly this code and, when given, this detail. */
async function failsWith(client, name, args, code, detail) {
  const { error } = await client.rpc(name, args);
  assert.ok(error, `${name} should fail with ${code}`);
  assert.equal(error.message, code, `${name}: ${error.message} (${error.details})`);
  if (detail !== undefined) assert.equal(error.details, detail, `${name} detail`);
}

const diagnosticCount = async (repairId) =>
  (
    await sql`select count(*)::int as n from private.repair_diagnostics where repair_request_id = ${repairId}`
  )[0].n;
const checkCount = async (repairId) =>
  (
    await sql`select count(*)::int as n from private.repair_quality_checks where repair_request_id = ${repairId}`
  )[0].n;

async function template(kind, scope = {}, extra = {}) {
  const [row] = await sql`
    insert into public.repair_checklist_templates
      (kind, name_en, name_ar, items, device_type_id, category_id, is_active, version)
    values (
      ${kind}, ${`${kind} ${prefix}`}, ${"قائمة"},
      ${sql.json([
        { key: "battery", label_en: "Battery health", label_ar: "صحة البطارية" },
        { key: "port", label_en: "Charging port", label_ar: "منفذ الشحن" },
      ])},
      ${scope.device_type_id ?? null}, ${scope.category_id ?? null},
      ${extra.is_active ?? true}, ${extra.version ?? 1}
    )
    returning id`;
  return row.id;
}

before(async () => {
  await setSettings({
    care_enabled: true,
    public_tracking_enabled: true,
    guest_submissions_enabled: true,
    customer_portal_enabled: true,
  });
  for (const name of [
    "admin",
    "manager",
    "lead",
    "reception",
    "techA",
    "techB",
    "finance",
    "reports",
    "customerA",
    "customerB",
  ]) {
    actors[name] = await signedInUser(`3a-${name}`);
  }
  await dashboardRole(actors.admin.user.id, "admin");
  for (const name of [
    "admin",
    "manager",
    "lead",
    "reception",
    "techA",
    "techB",
    "finance",
    "reports",
  ]) {
    await elevateToAal2(actors[name].client);
  }
  for (const [name, capabilities] of [
    ["manager", ["care.manage"]],
    // A workshop lead both manages and repairs.
    ["lead", ["care.manage", "care.technician"]],
    ["reception", ["care.reception"]],
    ["techA", ["care.technician"]],
    ["techB", ["care.technician"]],
    ["finance", ["care.finance"]],
    ["reports", ["care.reports"]],
  ]) {
    await rpc(actors.admin.client, "care_save_staff", {
      p_user_id: actors[name].user.id,
      p_display_name: name,
      p_capabilities: capabilities,
      p_is_active: true,
    });
  }
  const save = (kind, payload) =>
    rpc(actors.manager.client, "care_save_catalog_entry", {
      p_kind: kind,
      p_id: null,
      p_payload: payload,
    });
  ids.category = (
    await save("category", { slug: slug("tablets"), name_en: "Tablets", name_ar: "أجهزة لوحية" })
  ).id;
  ids.otherCategory = (
    await save("category", { slug: slug("audio"), name_en: "Audio", name_ar: "صوتيات" })
  ).id;
  ids.tablet = (
    await save("type", {
      category_id: ids.category,
      slug: slug("tablet"),
      name_en: "Tablet",
      name_ar: "جهاز لوحي",
    })
  ).id;
  ids.speaker = (
    await save("type", {
      category_id: ids.otherCategory,
      slug: slug("speaker"),
      name_en: "Speaker",
      name_ar: "مكبر صوت",
    })
  ).id;
});

after(async () => {
  await sql.end({ timeout: 5 });
});

describe("diagnostics: drafts, submission and immutability", () => {
  let repair;
  let draft;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
  });

  test("the assigned technician saves a draft, edits it and submits it", async () => {
    draft = await saveDiagnostic("techA", repair.id, findings);
    assert.equal(draft.repair_request_id, repair.id);
    assert.equal(draft.technician_user_id, actors.techA.user.id);
    assert.equal(draft.submitted_at, null);
    assert.equal(draft.version, 1);
    assert.equal(draft.labor_estimate_minutes, 45);
    assert.deepEqual(draft.checklist, [
      { key: "battery", label: "Battery health", result: "fail", note: "62%" },
      { key: "port", label: "Charging port", result: "pass", note: null },
    ]);

    const edited = await saveDiagnostic(
      "techA",
      repair.id,
      { ...findings, findings: "Battery swollen; port cleaned" },
      { p_diagnostic_id: draft.id, p_expected_version: 1 },
    );
    assert.equal(edited.id, draft.id);
    assert.equal(edited.version, 2);
    assert.equal(edited.findings, "Battery swollen; port cleaned");

    const submitted = await saveDiagnostic(
      "techA",
      repair.id,
      { ...findings, findings: "Battery swollen; port cleaned" },
      { p_diagnostic_id: draft.id, p_expected_version: 2, p_submit: true },
    );
    assert.ok(submitted.submitted_at);
    assert.equal(submitted.version, 3);
    draft = submitted;
  });

  test("a submitted diagnostic cannot change, even directly in the database", async () => {
    await failsWith(
      actors.techA.client,
      "care_save_diagnostic",
      {
        p_repair_id: repair.id,
        p_diagnostic_id: draft.id,
        p_payload: findings,
        p_expected_version: draft.version,
      },
      "care_diagnostic_locked",
    );
    await failsWith(
      actors.manager.client,
      "care_save_diagnostic",
      {
        p_repair_id: repair.id,
        p_diagnostic_id: draft.id,
        p_payload: findings,
        p_expected_version: draft.version,
      },
      "care_diagnostic_locked",
    );
    await assert.rejects(
      sql`update private.repair_diagnostics set findings = 'rewritten' where id = ${draft.id}`,
      /care_diagnostic_locked/,
    );
    await assert.rejects(
      sql`delete from private.repair_diagnostics where id = ${draft.id}`,
      /care_append_only/,
    );
    const [row] = await sql`select findings from private.repair_diagnostics where id = ${draft.id}`;
    assert.equal(row.findings, "Battery swollen; port cleaned");
  });

  test("a stale or missing version is a conflict and changes nothing", async () => {
    const second = await saveDiagnostic("techA", repair.id, { ...findings, kind: "additional" });
    for (const stale of [null, 7]) {
      await failsWith(
        actors.techA.client,
        "care_save_diagnostic",
        {
          p_repair_id: repair.id,
          p_diagnostic_id: second.id,
          p_payload: { ...findings, findings: "changed" },
          p_expected_version: stale,
        },
        "care_version_conflict",
      );
    }
    const [row] =
      await sql`select findings, version from private.repair_diagnostics where id = ${second.id}`;
    assert.deepEqual(row, { findings: findings.findings, version: 1 });
  });

  test("a draft is edited only by its author or a manager", async () => {
    const other = await staffRepair();
    await assign(other.id, "techA");
    const techDraft = await saveDiagnostic("techA", other.id, findings);
    await rpc(actors.manager.client, "care_assign_technician", {
      p_repair_id: other.id,
      p_technician_user_id: actors.techB.user.id,
      p_expected_version: await version(other.id),
      p_reason: "Rebalanced workload",
    });
    await failsWith(
      actors.techB.client,
      "care_save_diagnostic",
      {
        p_repair_id: other.id,
        p_diagnostic_id: techDraft.id,
        p_payload: findings,
        p_expected_version: 1,
      },
      "care_permission_denied",
    );
    // techA lost the assignment, so the repair no longer exists for them.
    await failsWith(
      actors.techA.client,
      "care_save_diagnostic",
      {
        p_repair_id: other.id,
        p_diagnostic_id: techDraft.id,
        p_payload: findings,
        p_expected_version: 1,
      },
      "care_repair_not_found",
    );
    const managed = await saveDiagnostic(
      "manager",
      other.id,
      { ...findings, findings: "Reviewed by the manager" },
      { p_diagnostic_id: techDraft.id, p_expected_version: 1 },
    );
    assert.equal(managed.version, 2);
    assert.equal(managed.technician_user_id, actors.techA.user.id, "authorship is kept");
  });

  test("a diagnostic id from another repair is not found", async () => {
    const other = await staffRepair();
    for (const diagnosticId of [draft.id, "00000000-0000-4000-8000-000000000000"]) {
      await failsWith(
        actors.manager.client,
        "care_save_diagnostic",
        {
          p_repair_id: other.id,
          p_diagnostic_id: diagnosticId,
          p_payload: findings,
          p_expected_version: 1,
        },
        "care_diagnostic_not_found",
      );
    }
  });
});

describe("diagnostics: who may write", () => {
  let repair;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
  });

  test("managers and admins write on any repair", async () => {
    const byManager = await saveDiagnostic("manager", repair.id, findings);
    assert.equal(byManager.technician_user_id, actors.manager.user.id);
    const unassigned = await staffRepair();
    const byAdmin = await saveDiagnostic("admin", unassigned.id, findings);
    assert.equal(byAdmin.repair_request_id, unassigned.id);
  });

  test("reception, finance, reports and customers cannot write diagnostics", async () => {
    const before = await diagnosticCount(repair.id);
    for (const actor of ["reception", "finance", "reports", "customerA"]) {
      await failsWith(
        actors[actor].client,
        "care_save_diagnostic",
        { p_repair_id: repair.id, p_payload: findings },
        "care_permission_denied",
      );
    }
    assert.equal(await diagnosticCount(repair.id), before);
  });

  test("an unassigned technician cannot tell the repair exists", async () => {
    await failsWith(
      actors.techB.client,
      "care_save_diagnostic",
      { p_repair_id: repair.id, p_payload: findings },
      "care_repair_not_found",
    );
    await failsWith(
      actors.techB.client,
      "care_save_diagnostic",
      { p_repair_id: "00000000-0000-4000-8000-000000000000", p_payload: findings },
      "care_repair_not_found",
    );
  });

  test("anonymous callers and signed-in clients cannot reach the tables", async () => {
    await rejects(
      anon,
      "care_save_diagnostic",
      { p_repair_id: repair.id, p_payload: findings },
      /permission denied/,
    );
    await rejects(
      anon,
      "care_record_quality_check",
      { p_repair_id: repair.id, p_payload: { passed: true } },
      /permission denied/,
    );
    for (const table of ["repair_diagnostics", "repair_quality_checks"]) {
      for (const client of [anon, actors.manager.client, actors.techA.client]) {
        const { data, error } = await client.from(table).select("*").limit(1);
        assert.ok(error || (Array.isArray(data) && data.length === 0), table);
      }
      const [{ granted }] = await sql`
        select coalesce(bool_or(has_table_privilege(r, ${`private.${table}`}, p)), false) as granted
        from unnest(array['anon', 'authenticated', 'service_role']) as r,
             unnest(array['select', 'insert', 'update', 'delete']) as p`;
      assert.equal(granted, false, `${table} is not granted to client roles`);
    }
  });
});

describe("diagnostics: validation", () => {
  let repair;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
    ids.diagnosticTemplate = await template("diagnostic", { device_type_id: ids.tablet });
    ids.globalDiagnosticTemplate = await template("diagnostic", {}, { version: 3 });
    ids.inactiveTemplate = await template(
      "diagnostic",
      { device_type_id: ids.tablet },
      { is_active: false },
    );
    ids.otherTypeTemplate = await template("diagnostic", { device_type_id: ids.speaker });
    ids.otherCategoryTemplate = await template("diagnostic", { category_id: ids.otherCategory });
    ids.qcTemplate = await template("quality_control", { category_id: ids.category });
  });

  const cases = () => [
    ["findings missing", { ...findings, findings: undefined }, "findings"],
    ["findings blank", { ...findings, findings: "   " }, "findings"],
    ["findings too long", { ...findings, findings: "x".repeat(4001) }, "findings"],
    ["findings not text", { ...findings, findings: 42 }, "findings"],
    ["unknown kind", { ...findings, kind: "guess" }, "kind"],
    ["root cause too long", { ...findings, root_cause: "x".repeat(2001) }, "root_cause"],
    [
      "recommended action too long",
      { ...findings, recommended_action: "x".repeat(2001) },
      "recommended_action",
    ],
    ["negative labor", { ...findings, labor_estimate_minutes: -1 }, "labor_estimate_minutes"],
    ["labor too high", { ...findings, labor_estimate_minutes: 10001 }, "labor_estimate_minutes"],
    ["fractional labor", { ...findings, labor_estimate_minutes: 1.5 }, "labor_estimate_minutes"],
    ["labor as text", { ...findings, labor_estimate_minutes: "45" }, "labor_estimate_minutes"],
    ["summary too long", { ...findings, customer_summary: "x".repeat(1001) }, "customer_summary"],
    [
      "visible without a summary",
      { ...findings, customer_summary: null, customer_visible: true },
      "customer_summary",
    ],
    ["visible as text", { ...findings, customer_visible: "yes" }, "customer_visible"],
    ["checklist not a list", { ...findings, checklist: { battery: "fail" } }, "checklist"],
    [
      "unknown result",
      { ...findings, checklist: [{ key: "a", label: "A", result: "maybe" }] },
      "checklist",
    ],
    ["item without key", { ...findings, checklist: [{ label: "A", result: "pass" }] }, "checklist"],
    ["item without label", { ...findings, checklist: [{ key: "a", result: "pass" }] }, "checklist"],
    [
      "duplicate keys",
      {
        ...findings,
        checklist: [
          { key: "a", label: "A", result: "pass" },
          { key: "a", label: "A again", result: "fail" },
        ],
      },
      "checklist",
    ],
    [
      "item note too long",
      {
        ...findings,
        checklist: [{ key: "a", label: "A", result: "pass", note: "x".repeat(1001) }],
      },
      "checklist",
    ],
    [
      "too many items",
      {
        ...findings,
        checklist: Array.from({ length: 201 }, (_, i) => ({
          key: `k${i}`,
          label: `K${i}`,
          result: "pass",
        })),
      },
      "checklist",
    ],
    [
      "unknown template",
      { ...findings, template_id: "00000000-0000-4000-8000-000000000000" },
      "template_id",
    ],
    ["inactive template", { ...findings, template_id: ids.inactiveTemplate }, "template_id"],
    [
      "template for another type",
      { ...findings, template_id: ids.otherTypeTemplate },
      "template_id",
    ],
    [
      "template for another category",
      { ...findings, template_id: ids.otherCategoryTemplate },
      "template_id",
    ],
    ["quality-control template", { ...findings, template_id: ids.qcTemplate }, "template_id"],
    ["template id not a uuid", { ...findings, template_id: "battery" }, "template_id"],
    ["payload not an object", [], "payload"],
  ];

  test("each malformed field is refused with its name and nothing is written", async () => {
    const before = await diagnosticCount(repair.id);
    for (const [label, payload, detail] of cases()) {
      const { error } = await actors.techA.client.rpc("care_save_diagnostic", {
        p_repair_id: repair.id,
        p_payload: payload,
      });
      assert.ok(error, `${label} should fail`);
      assert.equal(error.message, "care_diagnostic_invalid", `${label}: ${error.message}`);
      assert.equal(error.details, detail, label);
    }
    assert.equal(await diagnosticCount(repair.id), before);
  });

  test("an applicable template records its version", async () => {
    const typed = await saveDiagnostic("techA", repair.id, {
      ...findings,
      template_id: ids.diagnosticTemplate,
    });
    assert.equal(typed.template_id, ids.diagnosticTemplate);
    assert.equal(typed.template_version, 1);
    const global = await saveDiagnostic("techA", repair.id, {
      ...findings,
      template_id: ids.globalDiagnosticTemplate,
    });
    assert.equal(global.template_version, 3);
  });

  test("defaults: initial kind, not visible to the customer", async () => {
    const minimal = await saveDiagnostic("techA", repair.id, { findings: "Screen flickers" });
    assert.equal(minimal.kind, "initial");
    assert.equal(minimal.customer_visible, false);
    assert.deepEqual(minimal.checklist, []);
  });
});

describe("diagnostics and checks follow the repair's status", () => {
  test("diagnostics are refused before intake and after the repair is finished", async () => {
    const repair = await staffRepair();
    await assign(repair.id, "techA");
    await toQualityControl(repair.id);
    await recordCheck("manager", repair.id, { passed: true });
    await saveDiagnostic("techA", repair.id, { ...findings, kind: "final_verification" });
    await transition(actors.manager.client, repair.id, "ready_for_pickup");
    await failsWith(
      actors.manager.client,
      "care_save_diagnostic",
      { p_repair_id: repair.id, p_payload: findings },
      "care_diagnostic_status_invalid",
    );
    await transition(actors.reception.client, repair.id, "delivered");
    await failsWith(
      actors.manager.client,
      "care_save_diagnostic",
      { p_repair_id: repair.id, p_payload: findings },
      "care_diagnostic_status_invalid",
    );

    const requested = await rpc(service, "care_customer_submit_internal", {
      p_user_id: actors.customerB.user.id,
      p_payload: {
        device: { device_type_id: ids.tablet },
        contact: { name: "B", phone: "70111333" },
        problem: { description: "No sound" },
        terms_accepted: true,
      },
      p_idempotency_key: idem(),
    });
    const [{ id: requestedId }] =
      await sql`select id from public.repair_requests where reference = ${requested.reference}`;
    await failsWith(
      actors.manager.client,
      "care_save_diagnostic",
      { p_repair_id: requestedId, p_payload: findings },
      "care_diagnostic_status_invalid",
    );
  });

  test("quality checks are recorded only in quality control", async () => {
    const repair = await staffRepair();
    await failsWith(
      actors.manager.client,
      "care_record_quality_check",
      { p_repair_id: repair.id, p_payload: { passed: true } },
      "care_quality_check_status_invalid",
    );
    assert.equal(await checkCount(repair.id), 0);
  });
});

describe("quality checks", () => {
  let repair;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
    await toQualityControl(repair.id);
  });

  test("a manager records a check with a checklist", async () => {
    const check = await recordCheck("manager", repair.id, {
      passed: false,
      notes: "Port loose",
      checklist: [{ key: "port", label: "Charging port", result: "fail" }],
    });
    assert.equal(check.passed, false);
    assert.equal(check.checked_by, actors.manager.user.id);
    assert.equal(check.notes, "Port loose");
    assert.deepEqual(check.checklist, [
      { key: "port", label: "Charging port", result: "fail", note: null },
    ]);
  });

  test("technicians, reception, finance, reports and customers cannot record checks", async () => {
    const before = await checkCount(repair.id);
    for (const actor of ["techA", "reception", "finance", "reports", "customerA"]) {
      await failsWith(
        actors[actor].client,
        "care_record_quality_check",
        { p_repair_id: repair.id, p_payload: { passed: true } },
        "care_permission_denied",
      );
    }
    assert.equal(await checkCount(repair.id), before);
  });

  test("the repair's own technician cannot pass their own work", async () => {
    const own = await staffRepair();
    await assign(own.id, "techA");
    await toQualityControl(own.id);
    await rpc(actors.manager.client, "care_assign_technician", {
      p_repair_id: own.id,
      p_technician_user_id: actors.lead.user.id,
      p_expected_version: await version(own.id),
      p_reason: "The lead finishes the job",
    });
    await failsWith(
      actors.lead.client,
      "care_record_quality_check",
      { p_repair_id: own.id, p_payload: { passed: true } },
      "care_quality_check_self_review",
    );
    assert.equal(await checkCount(own.id), 0);
    await recordCheck("manager", own.id, { passed: true });
  });

  test("malformed checks are refused with the field name", async () => {
    const before = await checkCount(repair.id);
    for (const [label, payload, detail] of [
      ["passed missing", { notes: "ok" }, "passed"],
      ["passed as text", { passed: "yes" }, "passed"],
      ["notes too long", { passed: false, notes: "x".repeat(2001) }, "notes"],
      [
        "passed with a failed item",
        { passed: true, checklist: [{ key: "a", label: "A", result: "fail" }] },
        "passed",
      ],
      [
        "bad checklist",
        { passed: true, checklist: [{ key: "a", label: "A", result: "ok" }] },
        "checklist",
      ],
      ["diagnostic template", { passed: true, template_id: ids.diagnosticTemplate }, "template_id"],
      ["payload not an object", "passed", "payload"],
    ]) {
      const { error } = await actors.manager.client.rpc("care_record_quality_check", {
        p_repair_id: repair.id,
        p_payload: payload,
      });
      assert.ok(error, `${label} should fail`);
      assert.equal(error.message, "care_quality_check_invalid", `${label}: ${error.message}`);
      assert.equal(error.details, detail, label);
    }
    assert.equal(await checkCount(repair.id), before);
  });

  test("an applicable quality-control template records its version", async () => {
    const check = await recordCheck("manager", repair.id, {
      passed: false,
      template_id: ids.qcTemplate,
      checklist: [{ key: "battery", label: "Battery health", result: "fail" }],
    });
    assert.equal(check.template_id, ids.qcTemplate);
    assert.equal(check.template_version, 1);
  });

  test("checks are append-only", async () => {
    const [row] =
      await sql`select id from private.repair_quality_checks where repair_request_id = ${repair.id} limit 1`;
    await assert.rejects(
      sql`update private.repair_quality_checks set passed = true where id = ${row.id}`,
      /care_append_only/,
    );
    await assert.rejects(
      sql`delete from private.repair_quality_checks where id = ${row.id}`,
      /care_append_only/,
    );
  });
});

describe("the quality gate on ready for pickup", () => {
  test("no check, or a failed latest check, keeps the repair in quality control", async () => {
    const repair = await staffRepair();
    await assign(repair.id, "techA");
    await toQualityControl(repair.id);
    await transitionFails(
      actors.manager.client,
      repair.id,
      "ready_for_pickup",
      /care_quality_check_required/,
    );
    await recordCheck("manager", repair.id, { passed: true });
    await recordCheck("manager", repair.id, { passed: false, notes: "Rechecked: port loose" });
    await transitionFails(
      actors.manager.client,
      repair.id,
      "ready_for_pickup",
      /care_quality_check_required/,
    );
    await recordCheck("manager", repair.id, { passed: true, notes: "Port replaced" });
    const ready = await transition(actors.manager.client, repair.id, "ready_for_pickup");
    assert.equal(ready.repair.status, "ready_for_pickup");
  });

  test("a pass from an earlier round of quality control does not count", async () => {
    const repair = await staffRepair();
    await assign(repair.id, "techA");
    await toQualityControl(repair.id);
    await recordCheck("manager", repair.id, { passed: true });
    await transition(actors.manager.client, repair.id, "in_repair", {
      p_reason: "Customer reported a new fault",
    });
    await transition(actors.techA.client, repair.id, "quality_control");
    await transitionFails(
      actors.manager.client,
      repair.id,
      "ready_for_pickup",
      /care_quality_check_required/,
    );
    await recordCheck("manager", repair.id, { passed: true });
    await transition(actors.manager.client, repair.id, "ready_for_pickup");
  });

  test("the gate also holds for a direct status update", async () => {
    const repair = await staffRepair();
    await assign(repair.id, "techA");
    await toQualityControl(repair.id);
    await assert.rejects(
      sql`update public.repair_requests set status = 'ready_for_pickup' where id = ${repair.id}`,
      /care_quality_check_required/,
    );
  });

  test("devices handed back unrepaired skip the gate", async () => {
    const repair = await staffRepair();
    await assign(repair.id, "techA");
    await transition(actors.techA.client, repair.id, "inspection");
    await transition(actors.techA.client, repair.id, "unrepairable", {
      p_reason: "Board damaged beyond repair",
    });
    const back = await transition(actors.reception.client, repair.id, "ready_for_pickup");
    assert.equal(back.repair.status, "ready_for_pickup");
  });
});

describe("who reads diagnostics and checks", () => {
  let repair;
  let customerRepair;

  before(async () => {
    repair = await staffRepair();
    await assign(repair.id, "techA");
    await saveDiagnostic("techA", repair.id, findings, { p_submit: true });
    await saveDiagnostic("techA", repair.id, { ...findings, kind: "additional" });
    await toQualityControl(repair.id);
    await recordCheck("manager", repair.id, { passed: true });
  });

  test("admin, manager, reception and the assigned technician see everything", async () => {
    for (const actor of ["admin", "manager", "reception", "techA"]) {
      const view = await rpc(actors[actor].client, "care_get_repair", { p_repair_id: repair.id });
      assert.equal(view.diagnostics.length, 2, actor);
      assert.equal(view.quality_checks.length, 1, actor);
      assert.ok(
        view.diagnostics.some((d) => d.submitted_at === null),
        `${actor} sees the draft`,
      );
      assert.ok(Array.isArray(view.templates), actor);
    }
  });

  test("finance and reports keep the repair but see no findings or checks", async () => {
    for (const actor of ["finance", "reports"]) {
      const view = await rpc(actors[actor].client, "care_get_repair", { p_repair_id: repair.id });
      assert.equal(view.repair.id, repair.id);
      assert.deepEqual(view.diagnostics, [], actor);
      assert.deepEqual(view.quality_checks, [], actor);
      assert.deepEqual(view.templates, [], actor);
      assert.ok(!JSON.stringify(view).includes(findings.findings), actor);
    }
  });

  test("templates offered are the active ones for this device", async () => {
    const view = await rpc(actors.techA.client, "care_get_repair", { p_repair_id: repair.id });
    const offered = view.templates.map((t) => t.id);
    assert.ok(offered.includes(ids.diagnosticTemplate));
    assert.ok(offered.includes(ids.globalDiagnosticTemplate));
    assert.ok(offered.includes(ids.qcTemplate));
    for (const hidden of [ids.inactiveTemplate, ids.otherTypeTemplate, ids.otherCategoryTemplate]) {
      assert.ok(!offered.includes(hidden), hidden);
    }
  });

  test("the owner sees only submitted summaries marked for them", async () => {
    customerRepair = await rpc(service, "care_customer_submit_internal", {
      p_user_id: actors.customerA.user.id,
      p_payload: {
        device: { device_type_id: ids.tablet },
        contact: { name: "A", phone: "70111222" },
        problem: { description: "Cracked screen" },
        terms_accepted: true,
      },
      p_idempotency_key: idem(),
    });
    const [{ id }] =
      await sql`select id from public.repair_requests where reference = ${customerRepair.reference}`;
    customerRepair.id = id;
    await transition(actors.reception.client, id, "received");
    await assign(id, "techA");
    await saveDiagnostic(
      "techA",
      id,
      { ...findings, customer_summary: "Visible and submitted" },
      { p_submit: true },
    );
    await saveDiagnostic("techA", id, {
      ...findings,
      kind: "additional",
      customer_summary: "Visible draft",
    });
    await saveDiagnostic(
      "techA",
      id,
      {
        ...findings,
        kind: "additional",
        customer_summary: "Hidden but submitted",
        customer_visible: false,
      },
      { p_submit: true },
    );

    const own = await rpc(service, "care_customer_repair_internal", {
      p_user_id: actors.customerA.user.id,
      p_reference: customerRepair.reference,
    });
    assert.equal(own.findings.length, 1);
    assert.deepEqual(Object.keys(own.findings[0]).sort(), ["kind", "submitted_at", "summary"]);
    assert.equal(own.findings[0].summary, "Visible and submitted");
    assert.equal(own.findings[0].kind, "initial");
    const text = JSON.stringify(own);
    for (const secret of [
      findings.findings,
      findings.root_cause,
      "Visible draft",
      "Hidden but submitted",
    ]) {
      assert.ok(!text.includes(secret), `owner view leaked ${secret}`);
    }
    assert.ok(!text.includes(actors.techA.user.id), "owner view leaked the technician");

    assert.equal(
      await rpc(service, "care_customer_repair_internal", {
        p_user_id: actors.customerB.user.id,
        p_reference: customerRepair.reference,
      }),
      null,
    );
  });

  test("public tracking shows no diagnostics", async () => {
    const tracked = await rpc(service, "care_public_track_internal", {
      p_reference: customerRepair.reference,
      p_secret: customerRepair.tracking_secret,
    });
    assert.ok(tracked, "the tracking code still works");
    assert.ok(!("findings" in tracked));
    assert.ok(!JSON.stringify(tracked).includes("Visible and submitted"));
  });
});

describe("rollback", () => {
  const rollbackFile = (name) =>
    readFile(new URL(`../../supabase/rollbacks/${name}`, import.meta.url), "utf8");
  const ABORT = new Error("abort: keep the stack intact");

  async function inAbortedTransaction(work) {
    await assert.rejects(
      sql.begin(async (tx) => {
        await work(tx);
        throw ABORT;
      }),
      (error) => error === ABORT,
    );
  }

  test("3A rolls back cleanly, then all of Care does, and nothing else changes", async () => {
    const [repair] = await sql`select id from public.repair_requests limit 1`;
    await inAbortedTransaction(async (tx) => {
      // Later phases roll back first (3B keeps a foreign key to repairs).
      await tx.unsafe(await rollbackFile("20261220200000_care_phase3b.down.sql"));
      await tx.unsafe(await rollbackFile("20261220190000_care_phase3a.down.sql"));
      const [left] = await tx`
        select
          to_regclass('private.repair_diagnostics') as diagnostics,
          to_regclass('private.repair_quality_checks') as checks,
          to_regprocedure('public.care_save_diagnostic(uuid, jsonb, uuid, integer, boolean)') as save,
          to_regprocedure('private.care_quality_gate()') as gate,
          (select count(*)::int from pg_trigger where tgname = 'repair_requests_quality_gate') as triggers`;
      assert.deepEqual(left, {
        diagnostics: null,
        checks: null,
        save: null,
        gate: null,
        triggers: 0,
      });
      const [{ view }] = await tx`select private.care_staff_repair_json(${repair.id}) as view`;
      assert.ok(view.repair && !("diagnostics" in view) && !("quality_checks" in view));
      // Running it twice is safe.
      await tx.unsafe(await rollbackFile("20261220190000_care_phase3a.down.sql"));

      await tx.unsafe(await rollbackFile("20261219200000_care_phase1.down.sql"));
      const [{ care }] = await tx`
        select count(*)::int as care from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where c.relkind = 'r' and n.nspname in ('public', 'private') and c.relname like 'repair\\_%'`;
      assert.equal(care, 0, "no Care table is left");
    });
    const [still] = await sql`select to_regclass('private.repair_diagnostics') as t`;
    assert.ok(still.t, "the stack keeps 3A after the aborted rollback");
  });
});
