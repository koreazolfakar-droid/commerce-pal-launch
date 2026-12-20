// Space Call Care Phase 1: authorization, RLS/IDOR, universal devices,
// lifecycle, tracking credentials, customer isolation and guest submissions.
// Run against the LOCAL stack only:
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/care/care-phase1.stack.mjs
import assert from "node:assert/strict";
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
import { malformedGuestPayloads, validGuestPayload } from "./malformed-payloads.mjs";

const actors = {};
const ids = {};
const repairs = {};
let userRolesBefore;

const slug = (name) => `${prefix}-${name}`.toLowerCase();

async function staffRepair(client, device, extra = {}) {
  return rpc(client, "care_create_repair_request", {
    p_payload: {
      device,
      contact: { name: "Walk-in Customer", phone: "+961 70 000 000" },
      problem: { description: "Does not power on" },
      ...extra,
    },
    p_idempotency_key: idem(),
  });
}

async function repairVersion(id) {
  const [row] = await sql`select version, status from public.repair_requests where id = ${id}`;
  return row;
}

async function transition(client, id, to, extra = {}) {
  const { version } = await repairVersion(id);
  return rpc(client, "care_transition_status", {
    p_repair_id: id,
    p_to_status: to,
    p_expected_version: version,
    ...extra,
  });
}

async function transitionFails(client, id, to, pattern, extra = {}) {
  const { version } = await repairVersion(id);
  await rejects(
    client,
    "care_transition_status",
    { p_repair_id: id, p_to_status: to, p_expected_version: version, ...extra },
    pattern,
  );
}

before(async () => {
  [userRolesBefore] = await sql`select count(*)::int as n from public.user_roles`;
  await setSettings({
    care_enabled: true,
    public_tracking_enabled: true,
    guest_submissions_enabled: true,
    customer_portal_enabled: true,
  });

  for (const name of [
    "admin",
    "editor",
    "manager",
    "reception",
    "techA",
    "techB",
    "techNoMfa",
    "finance",
    "reports",
    "customerA",
    "customerB",
  ]) {
    actors[name] = await signedInUser(name);
  }
  await dashboardRole(actors.admin.user.id, "admin");
  await dashboardRole(actors.editor.user.id, "editor");
  for (const name of [
    "admin",
    "editor",
    "manager",
    "reception",
    "techA",
    "techB",
    "finance",
    "reports",
  ]) {
    await elevateToAal2(actors[name].client);
  }
  const grant = (name, capabilities) =>
    rpc(actors.admin.client, "care_save_staff", {
      p_user_id: actors[name].user.id,
      p_display_name: name,
      p_capabilities: capabilities,
      p_is_active: true,
    });
  await grant("manager", ["care.manage"]);
  await grant("reception", ["care.reception"]);
  await grant("techA", ["care.technician"]);
  await grant("techB", ["care.technician"]);
  await grant("techNoMfa", ["care.technician"]);
  await grant("finance", ["care.finance"]);
  await grant("reports", ["care.reports"]);
});

after(async () => {
  await sql.end({ timeout: 5 });
});

describe("authorization and capabilities", () => {
  test("dashboard admins are implicit care.admin; editors get nothing", async () => {
    const admin = await rpc(actors.admin.client, "care_my_access");
    assert.ok(admin.capabilities.includes("care.admin"));
    const editor = await rpc(actors.editor.client, "care_my_access");
    assert.deepEqual(editor.capabilities, []);
    assert.equal(editor.is_care_staff, false);
  });

  test("Care capabilities require AAL2 like the dashboard", async () => {
    const noMfa = await rpc(actors.techNoMfa.client, "care_my_access");
    assert.deepEqual(noMfa.capabilities, []);
    await rejects(actors.techNoMfa.client, "care_list_repairs", {}, /care_permission_denied/);
    const customer = await rpc(actors.customerA.client, "care_my_access");
    assert.deepEqual(customer.capabilities, []);
  });

  test("anon cannot execute any Care RPC", async () => {
    await rejects(anon, "care_my_access", {}, /permission denied/);
    await rejects(anon, "care_list_repairs", {}, /permission denied/);
    await rejects(
      anon,
      "care_public_track_internal",
      { p_reference: "x", p_secret: "y" },
      /permission denied/,
    );
  });

  test("signed-in users cannot call service-role-only functions", async () => {
    for (const [name, args] of [
      ["care_public_track_internal", { p_reference: "RC-0000-0000", p_secret: "x" }],
      ["care_public_submit_internal", { p_payload: {}, p_idempotency_key: idem() }],
      ["care_customer_repairs_internal", { p_user_id: actors.customerB.user.id }],
      [
        "care_claim_repair_internal",
        { p_user_id: actors.customerA.user.id, p_reference: "x", p_secret: "y" },
      ],
    ]) {
      await rejects(actors.customerA.client, name, args, /permission denied/);
      await rejects(actors.admin.client, name, args, /permission denied/);
    }
  });

  test("only care.admin manages staff; user_roles is never touched", async () => {
    await rejects(
      actors.manager.client,
      "care_save_staff",
      {
        p_user_id: actors.editor.user.id,
        p_display_name: "x",
        p_capabilities: ["care.admin"],
        p_is_active: true,
      },
      /care_permission_denied/,
    );
    await rejects(
      actors.reception.client,
      "care_save_staff",
      {
        p_user_id: actors.reception.user.id,
        p_display_name: "x",
        p_capabilities: ["care.admin"],
        p_is_active: true,
      },
      /care_permission_denied/,
    );
    await rejects(
      actors.admin.client,
      "care_save_staff",
      {
        p_user_id: actors.techA.user.id,
        p_display_name: "x",
        p_capabilities: ["care.superuser"],
        p_is_active: true,
      },
      /check constraint|violates/,
    );
    const [rolesNow] = await sql`select count(*)::int as n from public.user_roles`;
    assert.equal(
      rolesNow.n,
      userRolesBefore.n + 2,
      "only the two test dashboard roles were added by the test itself",
    );
    const [techRoles] =
      await sql`select count(*)::int as n from public.user_roles where user_id = ${actors.techA.user.id}`;
    assert.equal(techRoles.n, 0, "Care staff do not get user_roles rows");
  });

  test("existing dashboard gate is unchanged", async () => {
    assert.equal(await rpc(actors.admin.client, "dashboard_staff_access_ready"), true);
    assert.equal(await rpc(actors.editor.client, "dashboard_staff_access_ready"), true);
    assert.equal(await rpc(actors.techA.client, "dashboard_staff_access_ready"), false);
  });

  test("nobody writes Care tables directly, not even admins", async () => {
    const insert = await actors.admin.client
      .from("repair_device_categories")
      .insert({ slug: slug("direct"), name_en: "x", name_ar: "x" });
    assert.match(insert.error?.message ?? "", /permission denied/);
    const update = await actors.admin.client
      .from("repair_settings")
      .update({ care_enabled: false })
      .eq("id", true);
    assert.match(update.error?.message ?? "", /permission denied/);
    const anonRead = await anon.from("repair_requests").select("id");
    assert.match(anonRead.error?.message ?? "", /permission denied/);
  });

  test("catalog configuration needs care.manage or care.admin", async () => {
    for (const name of ["reception", "techA", "editor", "customerA"]) {
      await rejects(
        actors[name].client,
        "care_save_catalog_entry",
        {
          p_kind: "category",
          p_id: null,
          p_payload: { slug: slug(`no-${name}`), name_en: "x", name_ar: "x" },
        },
        /care_permission_denied/,
      );
    }
  });
});

describe("universal device catalog and dynamic attributes", () => {
  const save = (kind, payload, id = null) =>
    rpc(actors.manager.client, "care_save_catalog_entry", {
      p_kind: kind,
      p_id: id,
      p_payload: payload,
    });

  test("managers build an arbitrary taxonomy", async () => {
    ids.phones = (
      await save("category", { slug: slug("phones"), name_en: "Phones", name_ar: "هواتف" })
    ).id;
    ids.computers = (
      await save("category", { slug: slug("computers"), name_en: "Computers", name_ar: "كمبيوتر" })
    ).id;
    ids.appliances = (
      await save("category", {
        slug: slug("appliances"),
        name_en: "Home appliances",
        name_ar: "أجهزة منزلية",
      })
    ).id;
    ids.kitchen = (
      await save("category", {
        slug: slug("kitchen"),
        name_en: "Kitchen",
        name_ar: "مطبخ",
        parent_id: ids.appliances,
      })
    ).id;
    ids.office = (
      await save("category", {
        slug: slug("office"),
        name_en: "Office equipment",
        name_ar: "معدات مكتبية",
      })
    ).id;
    ids.other = (
      await save("category", {
        slug: slug("other"),
        name_en: "Other equipment",
        name_ar: "معدات أخرى",
      })
    ).id;

    ids.smartphone = (
      await save("type", {
        category_id: ids.phones,
        slug: slug("smartphone"),
        name_en: "Smartphone",
        name_ar: "هاتف ذكي",
        imei_policy: "optional",
      })
    ).id;
    ids.laptop = (
      await save("type", {
        category_id: ids.computers,
        slug: slug("laptop"),
        name_en: "Laptop",
        name_ar: "لابتوب",
      })
    ).id;
    ids.washer = (
      await save("type", {
        category_id: ids.appliances,
        slug: slug("washer"),
        name_en: "Washing machine",
        name_ar: "غسالة",
        serial_policy: "required",
      })
    ).id;
    ids.oven = (
      await save("type", {
        category_id: ids.kitchen,
        slug: slug("oven"),
        name_en: "Oven",
        name_ar: "فرن",
      })
    ).id;
    ids.printer = (
      await save("type", {
        category_id: ids.office,
        slug: slug("printer"),
        name_en: "Printer",
        name_ar: "طابعة",
      })
    ).id;
    ids.brand = (await save("brand", { slug: slug("acme"), name: "Acme" })).id;
    ids.model = (
      await save("model", { brand_id: ids.brand, device_type_id: ids.laptop, name: "Acme Book 14" })
    ).id;

    await save("field", {
      device_type_id: ids.laptop,
      key: "storage_gb",
      label_en: "Storage (GB)",
      label_ar: "التخزين",
      data_type: "integer",
      min_value: 1,
      max_value: 65536,
    });
    await save("field", {
      category_id: ids.appliances,
      key: "voltage",
      label_en: "Voltage",
      label_ar: "الجهد",
      data_type: "select",
      options: [{ value: "110" }, { value: "220" }],
    });
    await save("field", {
      category_id: ids.appliances,
      key: "manufacturing_year",
      label_en: "Year",
      label_ar: "السنة",
      data_type: "integer",
      min_value: 1950,
      max_value: 2100,
    });
    ids.printerKind = (
      await save("field", {
        device_type_id: ids.printer,
        key: "printer_kind",
        label_en: "Kind",
        label_ar: "النوع",
        data_type: "select",
        is_required: true,
        options: [{ value: "laser" }, { value: "inkjet" }],
      })
    ).id;
  });

  test("effective fields inherit from parent categories", async () => {
    const fields = await rpc(actors.reception.client, "care_device_fields", {
      p_category_id: ids.kitchen,
      p_device_type_id: ids.oven,
    });
    assert.deepEqual(fields.map((f) => f.key).sort(), ["manufacturing_year", "voltage"]);
  });

  test("register a smartphone, laptop, appliance, office equipment and an unknown device", async () => {
    repairs.phone = await staffRepair(actors.reception.client, {
      device_type_id: ids.smartphone,
      imei: "35-209900-176148-1",
    });
    repairs.laptop = await staffRepair(actors.reception.client, {
      model_id: ids.model,
      device_type_id: ids.laptop,
      serial_number: "LAP-1",
      attributes: { storage_gb: 512 },
    });
    repairs.washer = await staffRepair(actors.reception.client, {
      device_type_id: ids.washer,
      serial_number: "WM-77",
      attributes: { voltage: "220", manufacturing_year: 2019 },
    });
    repairs.printer = await staffRepair(actors.reception.client, {
      device_type_id: ids.printer,
      attributes: { printer_kind: "laser" },
    });
    repairs.custom = await staffRepair(actors.reception.client, {
      category_id: ids.other,
      custom_name: "Industrial sewing machine",
    });
    repairs.guestRace = await staffRepair(actors.reception.client, {
      category_id: ids.other,
      custom_name: "Drone",
    });
    for (const r of Object.values(repairs)) {
      assert.equal(r.status, "received");
      assert.match(r.reference, /^RC-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      assert.match(r.tracking_secret, /^([0-9A-Z]{6}-){3}[0-9A-Z]{6}$/);
    }
    const [phoneDevice] =
      await sql`select d.imei from public.repair_devices d join public.repair_requests r on r.device_id = d.id where r.id = ${repairs.phone.id}`;
    assert.equal(phoneDevice.imei, "352099001761481");
  });

  test("identifier rules are per type: no IMEI demanded from non-phones", async () => {
    await rejects(
      actors.reception.client,
      "care_create_repair_request",
      {
        p_payload: {
          device: { device_type_id: ids.laptop, imei: "352099001761481" },
          contact: { name: "x", phone: "70000000" },
          problem: { description: "x" },
        },
        p_idempotency_key: idem(),
      },
      /care_device_imei_not_applicable/,
    );
    await rejects(
      actors.reception.client,
      "care_create_repair_request",
      {
        p_payload: {
          device: { device_type_id: ids.washer },
          contact: { name: "x", phone: "70000000" },
          problem: { description: "x" },
        },
        p_idempotency_key: idem(),
      },
      /care_device_serial_required/,
    );
    await rejects(
      actors.reception.client,
      "care_create_repair_request",
      {
        p_payload: {
          device: { device_type_id: ids.smartphone, imei: "12AB" },
          contact: { name: "x", phone: "70000000" },
          problem: { description: "x" },
        },
        p_idempotency_key: idem(),
      },
      /care_device_imei_invalid/,
    );
  });

  test("attributes are validated on the server", async () => {
    const attempt = (device, pattern) =>
      rejects(
        actors.reception.client,
        "care_create_repair_request",
        {
          p_payload: {
            device,
            contact: { name: "x", phone: "70000000" },
            problem: { description: "x" },
          },
          p_idempotency_key: idem(),
        },
        pattern,
      );
    await attempt(
      { device_type_id: ids.laptop, attributes: { color: "red" } },
      /care_attribute_unknown/,
    );
    await attempt(
      { device_type_id: ids.laptop, attributes: { storage_gb: 0 } },
      /care_attribute_out_of_range/,
    );
    await attempt(
      { device_type_id: ids.laptop, attributes: { storage_gb: 1.5 } },
      /care_attribute_invalid/,
    );
    await attempt(
      { device_type_id: ids.washer, serial_number: "s", attributes: { voltage: "380" } },
      /care_attribute_invalid/,
    );
    await attempt({ device_type_id: ids.printer, attributes: {} }, /care_attribute_required/);
    await attempt(
      { device_type_id: ids.laptop, attributes: ["x"] },
      /care_attributes_must_be_object/,
    );
    await attempt(
      { category_id: ids.phones, device_type_id: ids.laptop },
      /care_device_type_category_mismatch/,
    );
    await attempt({ category_id: ids.other }, /care_device_name_required/);
  });

  test("deactivated categories and types cannot receive new devices", async () => {
    const temp = await save("category", { slug: slug("temp"), name_en: "Temp", name_ar: "مؤقت" });
    await save("category", { is_active: false }, temp.id);
    await rejects(
      actors.reception.client,
      "care_create_repair_request",
      {
        p_payload: {
          device: { category_id: temp.id, custom_name: "x" },
          contact: { name: "x", phone: "70000000" },
          problem: { description: "x" },
        },
        p_idempotency_key: idem(),
      },
      /care_device_category_invalid/,
    );
  });

  test("field identity is immutable and categories cannot form cycles", async () => {
    await rejects(
      actors.manager.client,
      "care_save_catalog_entry",
      { p_kind: "field", p_id: ids.printerKind, p_payload: { key: "renamed" } },
      /care_field_identity_immutable/,
    );
    await rejects(
      actors.manager.client,
      "care_save_catalog_entry",
      { p_kind: "category", p_id: ids.appliances, p_payload: { parent_id: ids.kitchen } },
      /care_category_cycle/,
    );
  });
});

describe("lifecycle engine and technician scoping", () => {
  test("mandatory stages cannot be skipped", async () => {
    await transitionFails(
      actors.manager.client,
      repairs.laptop.id,
      "in_repair",
      /care_transition_invalid/,
    );
    await transitionFails(
      actors.manager.client,
      repairs.laptop.id,
      "delivered",
      /care_transition_invalid/,
    );
  });

  test("technicians see nothing until assigned", async () => {
    await rejects(
      actors.techA.client,
      "care_get_repair",
      { p_repair_id: repairs.laptop.id },
      /care_repair_not_found/,
    );
    const list = await rpc(actors.techA.client, "care_list_repairs", {});
    assert.equal(list.total, 0);
    const direct = await actors.techA.client.from("repair_requests").select("id");
    assert.deepEqual(direct.data, []);
    await transitionFails(
      actors.techA.client,
      repairs.laptop.id,
      "inspection",
      /care_repair_not_found/,
    );
  });

  test("assignment scopes a technician to one repair", async () => {
    const { version } = await repairVersion(repairs.laptop.id);
    await rejects(
      actors.reception.client,
      "care_assign_technician",
      {
        p_repair_id: repairs.laptop.id,
        p_technician_user_id: actors.techA.user.id,
        p_expected_version: version,
      },
      /care_permission_denied/,
    );
    await rpc(actors.manager.client, "care_assign_technician", {
      p_repair_id: repairs.laptop.id,
      p_technician_user_id: actors.techA.user.id,
      p_expected_version: version,
    });
    const list = await rpc(actors.techA.client, "care_list_repairs", {});
    assert.deepEqual(
      list.rows.map((r) => r.id),
      [repairs.laptop.id],
    );
    const directA = await actors.techA.client.from("repair_requests").select("id");
    assert.deepEqual(
      directA.data.map((r) => r.id),
      [repairs.laptop.id],
    );
    await rejects(
      actors.techB.client,
      "care_get_repair",
      { p_repair_id: repairs.laptop.id },
      /care_repair_not_found/,
    );
    await rejects(
      actors.techA.client,
      "care_get_repair",
      { p_repair_id: repairs.phone.id },
      /care_repair_not_found/,
    );
    await rejects(
      actors.techA.client,
      "care_add_internal_note",
      { p_repair_id: repairs.phone.id, p_body: "x" },
      /care_repair_not_found/,
    );
  });

  test("reception cannot perform technician transitions", async () => {
    await transitionFails(
      actors.reception.client,
      repairs.laptop.id,
      "inspection",
      /care_transition_not_permitted/,
    );
  });

  test("optimistic concurrency rejects stale versions", async () => {
    const { version } = await repairVersion(repairs.laptop.id);
    await rejects(
      actors.techA.client,
      "care_transition_status",
      {
        p_repair_id: repairs.laptop.id,
        p_to_status: "inspection",
        p_expected_version: version - 1,
      },
      /care_version_conflict/,
    );
  });

  test("a null expected version is a conflict, never a bypass", async () => {
    const probe = await staffRepair(actors.reception.client, {
      category_id: ids.other,
      custom_name: "Version probe",
    });
    const repairBefore = await repairVersion(probe.id);
    const [settingsBefore] = await sql`select version from public.repair_settings where id`;
    await rejects(
      actors.admin.client,
      "care_transition_status",
      { p_repair_id: probe.id, p_to_status: "inspection", p_expected_version: null },
      /care_version_conflict/,
    );
    await rejects(
      actors.manager.client,
      "care_assign_technician",
      {
        p_repair_id: probe.id,
        p_technician_user_id: actors.techA.user.id,
        p_expected_version: null,
      },
      /care_version_conflict/,
    );
    await rejects(
      actors.admin.client,
      "care_update_settings",
      { p_settings: { care_enabled: true }, p_expected_version: null },
      /care_version_conflict/,
    );
    assert.deepEqual(await repairVersion(probe.id), repairBefore);
    const [settingsAfter] = await sql`select version from public.repair_settings where id`;
    assert.equal(settingsAfter.version, settingsBefore.version);
    const assignments =
      await sql`select count(*)::int as n from public.repair_assignments where repair_request_id = ${probe.id}`;
    assert.equal(assignments[0].n, 0);
  });

  test("full happy path with hold, QC failure and delivery", async () => {
    const id = repairs.laptop.id;
    await transition(actors.techA.client, id, "inspection", {
      p_internal_note: "Board corrosion near charging IC",
    });
    await transitionFails(actors.techA.client, id, "on_hold", /care_transition_reason_required/);
    await transition(actors.techA.client, id, "on_hold", { p_reason: "Customer unreachable" });
    await transitionFails(actors.techA.client, id, "waiting_parts", /care_transition_invalid/);
    await transition(actors.techA.client, id, "inspection");
    await transition(actors.techA.client, id, "awaiting_approval", {
      p_customer_message: "Quotation ready",
    });
    await transitionFails(actors.techA.client, id, "in_repair", /care_transition_not_permitted/);
    await transition(actors.reception.client, id, "in_repair", {
      p_reason: "Customer approved by phone",
    });
    await transition(actors.techA.client, id, "quality_control");
    await transitionFails(
      actors.techA.client,
      id,
      "ready_for_pickup",
      /care_transition_not_permitted/,
    );
    // Phase 3A: leaving quality control for pickup needs a passed check.
    await rpc(actors.manager.client, "care_record_quality_check", {
      p_repair_id: id,
      p_payload: { passed: false, notes: "Battery not charging" },
    });
    await transition(actors.manager.client, id, "in_repair", {
      p_reason: "QC failed: battery not charging",
    });
    await transition(actors.techA.client, id, "quality_control");
    await transitionFails(
      actors.manager.client,
      id,
      "ready_for_pickup",
      /care_quality_check_required/,
    );
    await rpc(actors.manager.client, "care_record_quality_check", {
      p_repair_id: id,
      p_payload: { passed: true },
    });
    await transition(actors.manager.client, id, "ready_for_pickup", {
      p_customer_message: "Ready",
    });
    await transition(actors.reception.client, id, "delivered");
    await transitionFails(actors.manager.client, id, "ready_for_pickup", /care_transition_invalid/);
    const [row] =
      await sql`select completed_at, delivered_at, closed_at, hold_from_status from public.repair_requests where id = ${id}`;
    assert.ok(row.completed_at && row.delivered_at && row.closed_at);
    assert.equal(row.hold_from_status, null);
    const history =
      await sql`select from_status, to_status from public.repair_status_history where repair_request_id = ${id} order by created_at, id`;
    assert.equal(history.length, 11, "creation row + 10 transitions");
    assert.deepEqual(history.at(-1), { from_status: "ready_for_pickup", to_status: "delivered" });
  });

  test("unrepairable, rejected and cancelled devices are still handed back", async () => {
    const washer = repairs.washer.id;
    await transition(actors.manager.client, washer, "inspection");
    await transitionFails(
      actors.manager.client,
      washer,
      "unrepairable",
      /care_transition_reason_required/,
    );
    await transition(actors.manager.client, washer, "unrepairable", { p_reason: "Drum cracked" });
    await transition(actors.reception.client, washer, "ready_for_pickup");

    const printer = repairs.printer.id;
    await transition(actors.manager.client, printer, "inspection");
    await transition(actors.manager.client, printer, "awaiting_approval");
    await transition(actors.reception.client, printer, "rejected", {
      p_reason: "Customer declined quote",
    });
    await transition(actors.reception.client, printer, "ready_for_pickup");

    const custom = repairs.custom.id;
    await transition(actors.reception.client, custom, "cancelled", {
      p_reason: "Customer cancelled at counter",
    });
    await transition(actors.reception.client, custom, "ready_for_pickup");
  });

  test("reassignment needs a reason, keeps history and moves access", async () => {
    const id = repairs.phone.id;
    let { version } = await repairVersion(id);
    await rpc(actors.manager.client, "care_assign_technician", {
      p_repair_id: id,
      p_technician_user_id: actors.techA.user.id,
      p_expected_version: version,
    });
    ({ version } = await repairVersion(id));
    await rejects(
      actors.manager.client,
      "care_assign_technician",
      { p_repair_id: id, p_technician_user_id: actors.techB.user.id, p_expected_version: version },
      /care_reassignment_reason_required/,
    );
    await rpc(actors.manager.client, "care_assign_technician", {
      p_repair_id: id,
      p_technician_user_id: actors.techB.user.id,
      p_expected_version: version,
      p_reason: "Shift change",
    });
    const rows =
      await sql`select assignee_user_id, status from public.repair_assignments where repair_request_id = ${id} order by assigned_at`;
    assert.deepEqual(
      rows.map((r) => r.status),
      ["ended", "active"],
    );
    await rejects(
      actors.techA.client,
      "care_get_repair",
      { p_repair_id: id },
      /care_repair_not_found/,
    );
    const detail = await rpc(actors.techB.client, "care_get_repair", { p_repair_id: id });
    assert.equal(detail.repair.id, id);
    await rejects(
      actors.manager.client,
      "care_assign_technician",
      {
        p_repair_id: id,
        p_technician_user_id: actors.reception.user.id,
        p_expected_version: (await repairVersion(id)).version,
        p_reason: "x",
      },
      /care_technician_invalid/,
    );
  });

  test("history and internal notes are append-only, even for the database owner", async () => {
    await assert.rejects(
      sql`update public.repair_status_history set reason = 'tampered' where repair_request_id = ${repairs.laptop.id}`,
      /care_append_only/,
    );
    await assert.rejects(
      sql`delete from public.repair_status_history where repair_request_id = ${repairs.laptop.id}`,
      /care_append_only/,
    );
    await assert.rejects(
      sql`delete from private.repair_internal_notes where repair_request_id = ${repairs.laptop.id}`,
      /care_append_only/,
    );
    const direct = await actors.admin.client
      .from("repair_status_history")
      .delete()
      .eq("repair_request_id", repairs.laptop.id);
    assert.match(direct.error?.message ?? "", /permission denied/);
  });

  test("technician IDOR: related tables only expose the assigned repair", async () => {
    const [phoneDevice] =
      await sql`select device_id from public.repair_requests where id = ${repairs.washer.id}`;
    for (const [table, column, value] of [
      ["repair_status_history", "repair_request_id", repairs.washer.id],
      ["repair_assignments", "repair_request_id", repairs.phone.id],
      ["repair_devices", "id", phoneDevice.device_id],
      ["repair_requests", "id", repairs.printer.id],
    ]) {
      const result = await actors.techA.client.from(table).select("*").eq(column, value);
      assert.deepEqual(result.data, [], `${table} leaked to an unassigned technician`);
    }
    const own = await actors.techA.client
      .from("repair_status_history")
      .select("id")
      .eq("repair_request_id", repairs.laptop.id);
    assert.ok(own.data.length > 0, "assigned technician reads their own history");
    const notes = await actors.techA.client
      .schema("private")
      .from("repair_internal_notes")
      .select("*");
    assert.ok(notes.error, "private schema is not reachable over the Data API");
  });

  test("concurrent transitions on the same version: exactly one wins", async () => {
    const { version } = await repairVersion(repairs.guestRace.id);
    const results = await Promise.all(
      ["inspection", "cancelled"].map((to) =>
        actors.manager.client.rpc("care_transition_status", {
          p_repair_id: repairs.guestRace.id,
          p_to_status: to,
          p_expected_version: version,
          p_reason: "race",
        }),
      ),
    );
    assert.equal(results.filter((r) => !r.error).length, 1);
    assert.match(results.find((r) => r.error).error.message, /care_version_conflict/);
    const [history] =
      await sql`select count(*)::int as n from public.repair_status_history where repair_request_id = ${repairs.guestRace.id}`;
    assert.equal(history.n, 2, "creation row + one transition");
  });

  test("deactivated Care staff lose every capability immediately", async () => {
    await rpc(actors.admin.client, "care_save_staff", {
      p_user_id: actors.techB.user.id,
      p_display_name: "techB",
      p_capabilities: ["care.technician"],
      p_is_active: false,
    });
    const access = await rpc(actors.techB.client, "care_my_access");
    assert.deepEqual(access.capabilities, []);
    await rejects(
      actors.techB.client,
      "care_get_repair",
      { p_repair_id: repairs.phone.id },
      /care_permission_denied/,
    );
    const direct = await actors.techB.client.from("repair_requests").select("id");
    assert.deepEqual(direct.data, []);
    await rpc(actors.admin.client, "care_save_staff", {
      p_user_id: actors.techB.user.id,
      p_display_name: "techB",
      p_capabilities: ["care.technician"],
      p_is_active: true,
    });
  });

  test("customers cannot use staff RPCs", async () => {
    await rejects(
      actors.customerA.client,
      "care_get_repair",
      { p_repair_id: repairs.phone.id },
      /care_permission_denied/,
    );
    await rejects(actors.customerA.client, "care_list_repairs", {}, /care_permission_denied/);
    await rejects(
      actors.customerA.client,
      "care_create_repair_request",
      { p_payload: {}, p_idempotency_key: idem() },
      /care_permission_denied/,
    );
    await rejects(
      actors.customerA.client,
      "care_rotate_tracking_credential",
      { p_repair_id: repairs.phone.id },
      /care_permission_denied/,
    );
    await rejects(
      actors.customerA.client,
      "care_update_settings",
      { p_settings: { care_enabled: false }, p_expected_version: 1 },
      /care_permission_denied/,
    );
  });
});

describe("tracking credentials", () => {
  const track = (reference, secret) =>
    rpc(service, "care_public_track_internal", { p_reference: reference, p_secret: secret });

  test("valid reference + secret returns an allowlisted response only", async () => {
    const result = await track(repairs.laptop.reference, repairs.laptop.tracking_secret);
    assert.deepEqual(Object.keys(result).sort(), [
      "completed_at",
      "created_at",
      "delivered_at",
      "device",
      "expected_completion_at",
      "received_at",
      "reference",
      "service_mode",
      "status",
      "timeline",
    ]);
    assert.equal(result.status, "delivered");
    for (const item of result.timeline)
      assert.deepEqual(Object.keys(item).sort(), ["at", "message", "status"]);
    const text = JSON.stringify(result);
    for (const secret of [
      "Walk-in Customer",
      // The contact phone (+961 70 000 000); bare "961" can occur in a timestamp.
      "+961",
      "70 000 000",
      "Board corrosion",
      "QC failed",
      "LAP-1",
      "Customer approved",
      actors.techA.user.id,
    ]) {
      assert.ok(!text.includes(secret), `public tracking leaked ${secret}`);
    }
  });

  test("tokens are normalised (case, spaces, dashes)", async () => {
    const loose = repairs.laptop.tracking_secret.toLowerCase().replace(/-/g, " ");
    assert.ok(await track(repairs.laptop.reference.toLowerCase().replace(/-/g, ""), loose));
  });

  test("wrong, unknown and malformed inputs all return the same null", async () => {
    assert.equal(await track(repairs.printer.reference, repairs.laptop.tracking_secret), null);
    assert.equal(await track("RC-ZZZZ-ZZZZ", repairs.laptop.tracking_secret), null);
    assert.equal(await track("'; drop table x; --", "x"), null);
    assert.equal(await track(repairs.printer.reference, ""), null);
  });

  test("only a SHA-256 hash is stored", async () => {
    const rows =
      await sql`select secret_hash, to_jsonb(c)::text as row_text from private.repair_tracking_credentials c`;
    assert.ok(rows.length > 0);
    const raw = repairs.washer.tracking_secret.replace(/-/g, "");
    for (const row of rows) {
      assert.equal(row.secret_hash.length, 32);
      assert.ok(!row.row_text.includes(raw));
    }
    const [requestsText] =
      await sql`select string_agg(to_jsonb(r)::text, '') as t from public.repair_requests r`;
    assert.ok(!requestsText.t.includes(raw));
  });

  test("rotation revokes the previous secret; revocation and expiry deny access", async () => {
    const rotated = await rpc(actors.reception.client, "care_rotate_tracking_credential", {
      p_repair_id: repairs.washer.id,
    });
    assert.equal(await track(repairs.washer.reference, repairs.washer.tracking_secret), null);
    assert.ok(await track(repairs.washer.reference, rotated.tracking_secret));
    await rejects(
      actors.techA.client,
      "care_rotate_tracking_credential",
      { p_repair_id: repairs.washer.id },
      /care_permission_denied/,
    );
    await rpc(actors.reception.client, "care_revoke_tracking_credential", {
      p_repair_id: repairs.washer.id,
      p_reason: "lost receipt",
    });
    assert.equal(await track(repairs.washer.reference, rotated.tracking_secret), null);

    await sql`update private.repair_tracking_credentials set issued_at = now() - interval '2 days', expires_at = now() - interval '1 day' where repair_request_id = ${repairs.custom.id} and revoked_at is null`;
    assert.equal(await track(repairs.custom.reference, repairs.custom.tracking_secret), null);
  });

  test("repeated failures lock the reference even for the right secret", async () => {
    for (let i = 0; i < 10; i++) {
      assert.equal(await track(repairs.printer.reference, "AAAAAA-AAAAAA-AAAAAA-AAAAAA"), null);
    }
    assert.equal(await track(repairs.printer.reference, repairs.printer.tracking_secret), null);
    await sql`delete from public.edge_rate_limits where key like 'care-track-ref:%'`;
    assert.ok(await track(repairs.printer.reference, repairs.printer.tracking_secret));
  });

  test("tracking is off when the setting is off", async () => {
    await setSettings({ public_tracking_enabled: false });
    assert.equal(await track(repairs.printer.reference, repairs.printer.tracking_secret), null);
    await setSettings({ public_tracking_enabled: true });
  });
});

describe("customers, guests and account linking", () => {
  const guestPayload = (overrides = {}) => ({
    device: { category_id: ids.other, custom_name: "Espresso machine" },
    contact: { name: "Guest Person", phone: "+961 71 123 456" },
    problem: { description: "Leaks water" },
    terms_accepted: true,
    ...overrides,
  });

  test("a registered customer submits and sees only their own repairs", async () => {
    repairs.customerA = await rpc(service, "care_customer_submit_internal", {
      p_user_id: actors.customerA.user.id,
      p_payload: {
        device: { device_type_id: ids.smartphone },
        contact: { name: "A", phone: "70111222" },
        problem: { description: "Cracked screen" },
        terms_accepted: true,
      },
      p_idempotency_key: idem(),
    });
    assert.equal(repairs.customerA.status, "requested");
    const listA = await rpc(service, "care_customer_repairs_internal", {
      p_user_id: actors.customerA.user.id,
    });
    assert.deepEqual(
      listA.rows.map((r) => r.reference),
      [repairs.customerA.reference],
    );
    assert.equal(listA.summary.total, 1);
    const listB = await rpc(service, "care_customer_repairs_internal", {
      p_user_id: actors.customerB.user.id,
    });
    assert.equal(listB.summary.total, 0);
    assert.equal(
      await rpc(service, "care_customer_repair_internal", {
        p_user_id: actors.customerB.user.id,
        p_reference: repairs.customerA.reference,
      }),
      null,
    );
    const own = await rpc(service, "care_customer_repair_internal", {
      p_user_id: actors.customerA.user.id,
      p_reference: repairs.customerA.reference,
    });
    assert.equal(own.problem_description, "Cracked screen");
    assert.ok(!("internal_notes" in own) && !("assigned_technician_id" in own));
  });

  test("customers cannot set staff fields or reuse someone else's device", async () => {
    await rejects(
      service,
      "care_customer_submit_internal",
      {
        p_user_id: actors.customerB.user.id,
        p_payload: { ...guestPayload(), priority: "urgent" },
        p_idempotency_key: idem(),
      },
      /care_field_not_allowed/,
    );
    const [device] =
      await sql`select device_id from public.repair_requests where id = ${repairs.customerA.id}`;
    await rejects(
      service,
      "care_customer_submit_internal",
      {
        p_user_id: actors.customerB.user.id,
        p_payload: { ...guestPayload(), device: { device_id: device.device_id } },
        p_idempotency_key: idem(),
      },
      /care_device_not_found/,
    );
    await rejects(
      service,
      "care_customer_submit_internal",
      {
        p_user_id: "00000000-0000-0000-0000-000000000000",
        p_payload: guestPayload(),
        p_idempotency_key: idem(),
      },
      /care_authentication_required/,
    );
  });

  test("banned and deleted accounts cannot use any customer path", async () => {
    const { user } = await signedInUser("customerGone");
    const paths = [
      ["care_customer_submit_internal", { p_payload: guestPayload(), p_idempotency_key: idem() }],
      ["care_customer_repairs_internal", {}],
      ["care_customer_repair_internal", { p_reference: "RC-AAAA-BBBB" }],
      [
        "care_claim_repair_internal",
        { p_reference: "RC-AAAA-BBBB", p_secret: "AAAAAA-AAAAAA-AAAAAA-AAAAAA" },
      ],
    ];
    const refusesAll = async (state) => {
      for (const [fn, args] of paths) {
        const { error } = await service.rpc(fn, { p_user_id: user.id, ...args });
        assert.equal(error?.message, "care_authentication_required", `${state}: ${fn}`);
      }
    };
    await sql`update auth.users set banned_until = now() + interval '1 day' where id = ${user.id}`;
    await refusesAll("banned");
    await sql`update auth.users set banned_until = null, deleted_at = now() where id = ${user.id}`;
    await refusesAll("deleted");
  });

  test("guest submission: validation, idempotent replay rotates the secret", async () => {
    await rejects(
      service,
      "care_public_submit_internal",
      { p_payload: guestPayload({ terms_accepted: false }), p_idempotency_key: idem() },
      /care_terms_required/,
    );
    await rejects(
      service,
      "care_public_submit_internal",
      { p_payload: guestPayload({ contact: { name: "x" } }), p_idempotency_key: idem() },
      /care_contact_phone_required/,
    );
    await rejects(
      service,
      "care_public_submit_internal",
      {
        p_payload: guestPayload({ device: { device_id: repairs.customerA.id } }),
        p_idempotency_key: idem(),
      },
      /care_device_not_allowed/,
    );
    await rejects(
      service,
      "care_public_submit_internal",
      { p_payload: guestPayload({ service_mode: "pickup" }), p_idempotency_key: idem() },
      /care_service_mode_unavailable/,
    );
    await rejects(
      service,
      "care_public_submit_internal",
      { p_payload: guestPayload(), p_idempotency_key: "short" },
      /care_idempotency_key_required/,
    );
    const key = idem();
    const first = await rpc(service, "care_public_submit_internal", {
      p_payload: guestPayload(),
      p_idempotency_key: key,
    });
    const replay = await rpc(service, "care_public_submit_internal", {
      p_payload: guestPayload(),
      p_idempotency_key: key,
    });
    assert.equal(replay.reference, first.reference);
    assert.equal(replay.replayed, true);
    assert.notEqual(replay.tracking_secret, first.tracking_secret);
    assert.equal(
      await rpc(service, "care_public_track_internal", {
        p_reference: first.reference,
        p_secret: first.tracking_secret,
      }),
      null,
    );
    assert.ok(
      await rpc(service, "care_public_track_internal", {
        p_reference: first.reference,
        p_secret: replay.tracking_secret,
      }),
    );
    repairs.guest = replay;
  });

  test("guest submissions stop when the setting is off", async () => {
    await setSettings({ guest_submissions_enabled: false });
    await rejects(
      service,
      "care_public_submit_internal",
      { p_payload: guestPayload(), p_idempotency_key: idem() },
      /care_disabled/,
    );
    await setSettings({ guest_submissions_enabled: true });
  });

  test("account linking needs the secret, never a phone match, and cannot steal", async () => {
    // Same phone as the guest request: still not visible to customer B.
    const before = await rpc(service, "care_customer_repairs_internal", {
      p_user_id: actors.customerB.user.id,
    });
    assert.equal(before.summary.total, 0);
    assert.equal(
      await rpc(service, "care_claim_repair_internal", {
        p_user_id: actors.customerB.user.id,
        p_reference: repairs.guest.reference,
        p_secret: "AAAAAA-AAAAAA-AAAAAA-AAAAAA",
      }),
      null,
    );
    const claimed = await rpc(service, "care_claim_repair_internal", {
      p_user_id: actors.customerB.user.id,
      p_reference: repairs.guest.reference,
      p_secret: repairs.guest.tracking_secret,
    });
    assert.equal(claimed.claimed, true);
    const again = await rpc(service, "care_claim_repair_internal", {
      p_user_id: actors.customerB.user.id,
      p_reference: repairs.guest.reference,
      p_secret: repairs.guest.tracking_secret,
    });
    assert.equal(again.already_owned, true);
    assert.equal(
      await rpc(service, "care_claim_repair_internal", {
        p_user_id: actors.customerA.user.id,
        p_reference: repairs.guest.reference,
        p_secret: repairs.guest.tracking_secret,
      }),
      null,
    );
    const afterB = await rpc(service, "care_customer_repairs_internal", {
      p_user_id: actors.customerB.user.id,
    });
    assert.deepEqual(
      afterB.rows.map((r) => r.reference),
      [repairs.guest.reference],
    );
    const afterA = await rpc(service, "care_customer_repairs_internal", {
      p_user_id: actors.customerA.user.id,
    });
    assert.equal(afterA.summary.total, 1);
    const [history] =
      await sql`select actor_kind, customer_visible, reason from public.repair_status_history where repair_request_id = ${repairs.guest.id} order by created_at desc limit 1`;
    assert.deepEqual(history, {
      actor_kind: "customer",
      customer_visible: false,
      reason: "account_linked",
    });
  });

  test("account linking is throttled per user", async () => {
    const victim = await rpc(service, "care_public_submit_internal", {
      p_payload: guestPayload(),
      p_idempotency_key: idem(),
    });
    for (let i = 0; i < 10; i++) {
      assert.equal(
        await rpc(service, "care_claim_repair_internal", {
          p_user_id: actors.customerA.user.id,
          p_reference: victim.reference,
          p_secret: `BAD${i}`,
        }),
        null,
      );
    }
    assert.equal(
      await rpc(service, "care_claim_repair_internal", {
        p_user_id: actors.customerA.user.id,
        p_reference: victim.reference,
        p_secret: victim.tracking_secret,
      }),
      null,
      "the correct secret is refused while the user is locked",
    );
    await sql`delete from public.edge_rate_limits where key like 'care-claim-user:%'`;
    const claimed = await rpc(service, "care_claim_repair_internal", {
      p_user_id: actors.customerA.user.id,
      p_reference: victim.reference,
      p_secret: victim.tracking_secret,
    });
    assert.equal(claimed.claimed, true);
  });

  test("requested repairs are received by reception, then cancellable only by staff", async () => {
    await transition(actors.reception.client, repairs.guest.id, "received");
    const [row] =
      await sql`select received_at from public.repair_requests where id = ${repairs.guest.id}`;
    assert.ok(row.received_at);
    await transition(actors.reception.client, repairs.customerA.id, "cancelled", {
      p_reason: "Customer withdrew",
    });
    await transitionFails(
      actors.reception.client,
      repairs.customerA.id,
      "ready_for_pickup",
      /care_transition_invalid/,
    );
  });

  test("customers and anon cannot read Care tables directly", async () => {
    for (const table of [
      "repair_requests",
      "repair_devices",
      "repair_status_history",
      "repair_staff",
      "repair_settings",
      "repair_device_categories",
    ]) {
      const result = await actors.customerA.client.from(table).select("*");
      assert.deepEqual(result.data, [], `${table} must be empty for customers`);
    }
  });

  test("the portal catalog lists only active entries", async () => {
    const catalog = await rpc(service, "care_public_catalog_internal");
    assert.ok(catalog.categories.some((c) => c.id === ids.other));
    assert.ok(!catalog.categories.some((c) => c.slug === slug("temp")));
  });
});

describe("malformed input gets a stable care_* code, never a raw database error", () => {
  const exactly = (code) => new RegExp(`^${code}$`);
  const repairCount = async () =>
    (await sql`select count(*)::int as n from public.repair_requests`)[0].n;

  before(async () => {
    await setSettings({ care_enabled: true, guest_submissions_enabled: true });
  });

  test("guest payloads: every field is validated before anything is written", async () => {
    const before = await repairCount();
    for (const { name, payload, code } of malformedGuestPayloads(ids.other)) {
      const { error } = await service.rpc("care_public_submit_internal", {
        p_payload: payload,
        p_idempotency_key: idem(),
      });
      assert.ok(error, `${name}: should fail with ${code}`);
      assert.equal(error.message, code, `${name}`);
    }
    assert.equal(await repairCount(), before);
  });

  test("customer payloads use the same validation; foreign device ids are not found", async () => {
    for (const device_id of ["not-a-uuid", 7]) {
      const { error } = await service.rpc("care_customer_submit_internal", {
        p_user_id: actors.customerA.user.id,
        p_payload: { ...validGuestPayload(ids.other), device: { device_id } },
        p_idempotency_key: idem(),
      });
      assert.equal(error?.message, "care_device_not_found");
    }
    const { error } = await service.rpc("care_customer_submit_internal", {
      p_user_id: actors.customerA.user.id,
      p_payload: { ...validGuestPayload(ids.other), contact: { phone: "+961 70 111 222" } },
      p_idempotency_key: idem(),
    });
    assert.equal(error?.message, "care_contact_name_required");
  });

  test("staff intake: priority, store customer and a reachable contact are checked", async () => {
    const base = validGuestPayload(ids.other);
    const cases = [
      [{ priority: "asap" }, "care_priority_invalid"],
      [{ priority: 1 }, "care_priority_invalid"],
      [{ store_customer_id: "x" }, "care_store_customer_not_found"],
      [{ contact: { name: "Walk-in" } }, "care_contact_required"],
      [{ problem: { description: "   " } }, "care_problem_description_required"],
    ];
    for (const [extra, code] of cases) {
      await rejects(
        actors.reception.client,
        "care_create_repair_request",
        { p_payload: { ...base, ...extra }, p_idempotency_key: idem() },
        exactly(code),
      );
    }
  });

  test("internal notes need a body of at most 4000 characters", async () => {
    for (const [body, code] of [
      ["", "care_note_required"],
      ["   ", "care_note_required"],
      [null, "care_note_required"],
      ["x".repeat(4001), "care_text_too_long"],
    ]) {
      await rejects(
        actors.manager.client,
        "care_add_internal_note",
        { p_repair_id: repairs.washer.id, p_body: body },
        exactly(code),
      );
    }
  });

  test("list filters are type-checked", async () => {
    for (const filters of [
      { technician_id: "x" },
      { store_customer_id: 5 },
      { category_id: "x" },
      { from: "yesterday" },
      { to: "2026-13-01" },
      { priority: "asap" },
      { statuses: "received" },
      { statuses: [1] },
      { search: {} },
    ]) {
      await rejects(
        actors.manager.client,
        "care_list_repairs",
        { p_filters: filters },
        exactly("care_filter_invalid"),
      );
    }
    const ok = await rpc(actors.manager.client, "care_list_repairs", {
      p_filters: {
        from: "2026-01-01",
        to: "2999-01-01T00:00:00Z",
        priority: "normal",
        statuses: ["received"],
        category_id: ids.other,
      },
    });
    assert.ok(ok.total >= 1);
  });

  test("settings values are type-checked and the row is left unchanged", async () => {
    const [{ version }] = await sql`select version from public.repair_settings where id`;
    for (const settings of [
      { care_enabled: "yes" },
      { pickup_enabled: 1 },
      { tracking_secret_ttl_days: "30" },
      { tracking_secret_ttl_days: 0 },
      { tracking_secret_ttl_days: 1.5 },
      { reference_prefix: "rc" },
      { reference_prefix: 7 },
      { terms_version: "" },
      { terms_version: "x".repeat(41) },
    ]) {
      await rejects(
        actors.admin.client,
        "care_update_settings",
        { p_settings: settings, p_expected_version: version },
        exactly("care_setting_invalid"),
      );
    }
    const [after] = await sql`select version from public.repair_settings where id`;
    assert.equal(after.version, version);
  });

  test("catalog values are type-checked", async () => {
    const cases = [
      ["category", null, { parent_id: "x", slug: slug("bad-parent"), name_en: "A", name_ar: "ا" }],
      ["category", ids.other, { is_active: "yes" }],
      ["category", ids.other, { sort_order: 1.5 }],
      ["type", null, { category_id: "x", slug: slug("bad-type"), name_en: "A", name_ar: "ا" }],
      ["brand", null, { slug: slug("bad-brand"), name: "B", cms_brand_id: 3 }],
      ["model", null, { brand_id: "x", name: "M" }],
      [
        "field",
        null,
        {
          category_id: ids.other,
          key: "bad_range",
          label_en: "L",
          label_ar: "ل",
          data_type: "number",
          min_value: "low",
        },
      ],
    ];
    for (const [kind, id, payload] of cases) {
      await rejects(
        actors.manager.client,
        "care_save_catalog_entry",
        { p_kind: kind, p_id: id, p_payload: payload },
        exactly("care_catalog_value_invalid"),
      );
    }
  });
});

describe("staff search", () => {
  test("phones match by digits, but a reference or name never matches by its digits", async () => {
    const digits = String(Date.now()).slice(-7);
    const repair = await staffRepair(
      actors.reception.client,
      { category_id: ids.other, custom_name: "Search probe" },
      { contact: { name: `Search Probe ${prefix}`, phone: `+961 ${digits}` } },
    );
    const search = async (text) => {
      const list = await rpc(actors.manager.client, "care_list_repairs", {
        p_filters: { search: text },
        p_page_size: 100,
      });
      return list.rows.map((row) => row.id);
    };

    assert.ok((await search(digits)).includes(repair.id), "plain digits");
    const spaced = `${digits.slice(0, 2)} ${digits.slice(2, 5)}-${digits.slice(5)}`;
    assert.ok((await search(spaced)).includes(repair.id), "formatted phone");
    assert.deepEqual(await search(repair.reference), [repair.id], "reference");
    // A reference such as RC-7A3K-9QX2 used to search phones for "739" too.
    assert.ok(!(await search(`RC-${digits}`)).includes(repair.id), "letters and digits");
    assert.ok(!(await search(`Probe ${digits}`)).includes(repair.id), "name and digits");
  });
});

describe("finance and reports are read-only and never see internal notes", () => {
  test("they read repairs, but every write is refused and changes nothing", async () => {
    const repair = await staffRepair(actors.reception.client, {
      category_id: ids.other,
      custom_name: "Read-only probe",
    });
    await rpc(actors.reception.client, "care_add_internal_note", {
      p_repair_id: repair.id,
      p_body: "Customer said the screen was already cracked",
    });
    const before = await repairVersion(repair.id);
    const [notesBefore] =
      await sql`select count(*)::int as n from private.repair_internal_notes where repair_request_id = ${repair.id}`;

    for (const name of ["finance", "reports"]) {
      const { client } = actors[name];
      const view = await rpc(client, "care_get_repair", { p_repair_id: repair.id });
      assert.equal(view.repair.id, repair.id, `${name} reads the repair`);
      assert.deepEqual(view.internal_notes, [], `${name} sees no internal notes`);
      const list = await rpc(client, "care_list_repairs", { p_page_size: 100 });
      assert.ok(
        list.rows.some((row) => row.id === repair.id),
        `${name} lists repairs`,
      );

      await rejects(
        client,
        "care_add_internal_note",
        { p_repair_id: repair.id, p_body: "x" },
        /care_permission_denied/,
      );
      assert.equal(before.status, "received");
      for (const to of ["inspection", "cancelled"]) {
        await transitionFails(client, repair.id, to, /care_transition_not_permitted/, {
          p_reason: "probe",
          p_internal_note: "should not be written",
        });
      }
      await rejects(
        client,
        "care_assign_technician",
        {
          p_repair_id: repair.id,
          p_technician_user_id: actors.techA.user.id,
          p_expected_version: before.version,
        },
        /care_permission_denied/,
      );
      await rejects(
        client,
        "care_rotate_tracking_credential",
        { p_repair_id: repair.id },
        /care_permission_denied/,
      );
      await rejects(
        client,
        "care_revoke_tracking_credential",
        { p_repair_id: repair.id },
        /care_permission_denied/,
      );
      await rejects(
        client,
        "care_create_repair_request",
        {
          p_payload: {
            device: { category_id: ids.other, custom_name: "x" },
            contact: { name: "x", phone: "+961 70 000 000" },
            problem: { description: "x" },
          },
          p_idempotency_key: idem(),
        },
        /care_permission_denied/,
      );
      await rejects(
        client,
        "care_save_catalog_entry",
        {
          p_kind: "category",
          p_id: null,
          p_payload: { slug: slug(`no-${name}`), name_en: "x", name_ar: "x" },
        },
        /care_permission_denied/,
      );
      await rejects(
        client,
        "care_update_settings",
        { p_settings: { care_enabled: false }, p_expected_version: 1 },
        /care_permission_denied/,
      );
      await rejects(
        client,
        "care_save_staff",
        {
          p_user_id: actors[name].user.id,
          p_display_name: name,
          p_capabilities: ["care.admin"],
          p_is_active: true,
        },
        /care_permission_denied/,
      );
      const direct = await client
        .from("repair_requests")
        .update({ status: "received" })
        .eq("id", repair.id);
      assert.ok(direct.error, `${name} cannot update the table directly`);
    }

    assert.deepEqual(await repairVersion(repair.id), before);
    const [notesAfter] =
      await sql`select count(*)::int as n from private.repair_internal_notes where repair_request_id = ${repair.id}`;
    assert.equal(notesAfter.n, notesBefore.n);
    const [tracking] =
      await sql`select count(*)::int as n from private.repair_tracking_credentials where repair_request_id = ${repair.id} and revoked_at is null`;
    assert.equal(tracking.n, 1, "the tracking credential was neither rotated nor revoked");
    const staff = await rpc(actors.admin.client, "care_my_access");
    assert.ok(staff.capabilities.includes("care.admin"));
    const [financeRow] =
      await sql`select capabilities from public.repair_staff where user_id = ${actors.finance.user.id}`;
    assert.deepEqual(financeRow.capabilities, ["care.finance"]);
  });

  test("staff who work the repair still read and write notes", async () => {
    const repair = await staffRepair(actors.reception.client, {
      category_id: ids.other,
      custom_name: "Notes probe",
    });
    for (const name of ["reception", "manager", "admin"]) {
      await rpc(actors[name].client, "care_add_internal_note", {
        p_repair_id: repair.id,
        p_body: `note from ${name}`,
      });
    }
    const view = await rpc(actors.manager.client, "care_get_repair", { p_repair_id: repair.id });
    assert.equal(view.internal_notes.length, 3);
  });
});

describe("database hygiene for Care objects", () => {
  test("every Care table has RLS and no anon privileges", async () => {
    const rows = await sql`
      select n.nspname || '.' || c.relname as name, c.relrowsecurity as rls,
             has_table_privilege('anon', c.oid, 'select') as anon_select
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and c.relname like 'repair\\_%' and n.nspname in ('public', 'private')`;
    assert.ok(rows.length >= 14);
    for (const row of rows) {
      assert.equal(row.rls, true, `${row.name} RLS`);
      assert.equal(row.anon_select, false, `${row.name} anon select`);
    }
  });

  test("every Care function pins search_path and no definer is callable by anon/authenticated in public", async () => {
    const rows = await sql`
      select n.nspname || '.' || p.proname as name, p.prosecdef,
             coalesce(array_to_string(p.proconfig, ','), '') as config,
             has_function_privilege('anon', p.oid, 'execute') as anon_exec,
             has_function_privilege('authenticated', p.oid, 'execute') as auth_exec
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public', 'private') and (p.proname like 'care\\_%' or p.proname = 'can_access_repair' or p.proname = 'has_care_capability')`;
    assert.ok(rows.length >= 50);
    for (const row of rows) {
      assert.match(row.config, /search_path=""/, `${row.name} search_path`);
      assert.equal(row.anon_exec, false, `${row.name} anon execute`);
      if (row.name.startsWith("public.") && row.prosecdef) {
        assert.equal(row.auth_exec, false, `${row.name} definer exposed to authenticated`);
      }
    }
  });
});
