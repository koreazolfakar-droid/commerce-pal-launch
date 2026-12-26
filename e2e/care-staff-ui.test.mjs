// Space Call Care staff interface: pure rules, guards and regressions.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import {
  CARE_STATUSES,
  CARE_TABS,
  availableTransitions,
  canSeeCareHref,
  canUseCareArea,
  canUseInternalNotes,
  CARE_STAFF_PRESETS,
  parseCareAccess,
  presetForCapabilities,
  statusesForTab,
} from "../src/dashboard/care/domain.ts";
import {
  CARE_CATALOG_MESSAGES,
  careFieldKey,
  careSlug,
  catalogDraft,
  catalogPayload,
  categoryChoicesForParent,
  formatFieldOptions,
  parseFieldOptions,
  validateCatalogDraft,
} from "../src/dashboard/care/catalog.ts";
import { CARE_ALL_LABELS } from "../src/dashboard/care/labels.ts";
import {
  CARE_MANUAL_ACCOUNT,
  CARE_TEAM_MESSAGES,
  addableAccounts,
  careTeamRows,
  settingsChange,
  settingsDraft,
  staffAccountId,
  staffCapabilities,
  staffDraft,
  validateSettingsDraft,
  validateStaffDraft,
} from "../src/dashboard/care/team.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const repairsSql = read("supabase/migrations/20261219200100_care_phase1_repairs.sql");

function seededRules() {
  const block = repairsSql.match(
    /insert into public\.repair_status_transitions[^;]+values([\s\S]+?);/,
  );
  assert.ok(block, "transition seed not found");
  return [...block[1].matchAll(/\('(\w+)',\s*'(\w+)',\s*'([\w.]+)',\s*(true|false)\)/g)].map(
    ([, from, to, capability, reason]) => ({
      from_status: from,
      to_status: to,
      required_capability: capability,
      requires_reason: reason === "true",
      customer_visible: true,
      is_active: true,
    }),
  );
}

const targets = (list) => list.map((item) => item.to).sort();
const repair = (status, extra = {}) => ({
  status,
  hold_from_status: null,
  received_at: "2026-12-20T10:00:00Z",
  ...extra,
});

test("every status belongs to exactly one queue tab", () => {
  const grouped = CARE_TABS.filter((tab) => tab !== "all").flatMap((tab) => statusesForTab(tab));
  assert.equal(new Set(grouped).size, grouped.length, "a status is in two tabs");
  assert.deepEqual([...grouped].sort(), [...CARE_STATUSES].sort());
  assert.deepEqual(statusesForTab("new"), ["requested"]);
  assert.deepEqual(statusesForTab("closed"), ["delivered", "cancelled"]);
  assert.equal(statusesForTab("all"), null);
});

test("statuses match the database list", () => {
  const list = repairsSql.match(
    /create function private\.care_statuses\(\)[\s\S]+?array\[([\s\S]+?)\]/,
  );
  assert.ok(list);
  const database = [...list[1].matchAll(/'(\w+)'/g)].map((match) => match[1]);
  assert.deepEqual([...CARE_STATUSES], database);
});

test("area visibility follows capabilities", () => {
  const areas = ["queue", "detail", "intake", "setup", "settings"];
  const visible = (caps) => areas.filter((area) => canUseCareArea(caps, area));
  assert.deepEqual(visible([]), []);
  assert.deepEqual(visible(["care.technician"]), ["queue", "detail"]);
  assert.deepEqual(visible(["care.reception"]), ["queue", "detail", "intake"]);
  assert.deepEqual(visible(["care.manage"]), ["queue", "detail", "intake", "setup"]);
  assert.deepEqual(visible(["care.admin"]), areas);
  assert.deepEqual(visible(["care.finance", "care.reports"]), ["queue", "detail"]);
  assert.equal(canSeeCareHref("/dashboard/orders", []), true);
  assert.equal(canSeeCareHref("/dashboard/care", []), false);
  assert.equal(canSeeCareHref("/dashboard/care/new", ["care.technician"]), false);
  assert.equal(canSeeCareHref("/dashboard/care/settings", ["care.manage"]), false);
  assert.equal(canSeeCareHref("/dashboard/care/settings", ["care.admin"]), true);
});

test("internal notes are for the staff who work the repair, not finance or reports", () => {
  for (const caps of [["care.admin"], ["care.manage"], ["care.reception"], ["care.technician"]])
    assert.equal(canUseInternalNotes(caps), true, caps.join());
  for (const caps of [[], ["care.finance"], ["care.reports"], ["care.finance", "care.reports"]])
    assert.equal(canUseInternalNotes(caps), false, caps.join());
});

test("transitions follow the seeded rules", () => {
  const rules = seededRules();
  assert.equal(rules.length, 29);

  const reception = availableTransitions(
    rules,
    repair("requested", { received_at: null }),
    ["care.reception"],
    false,
  );
  assert.deepEqual(targets(reception), ["cancelled", "received"]);
  assert.equal(reception.find((item) => item.to === "cancelled").requiresReason, true);
  assert.equal(reception.find((item) => item.to === "received").requiresReason, false);

  assert.deepEqual(availableTransitions(rules, repair("received"), ["care.technician"], false), []);
  assert.deepEqual(
    targets(availableTransitions(rules, repair("received"), ["care.technician"], true)),
    ["inspection", "on_hold"],
  );
  assert.deepEqual(
    targets(availableTransitions(rules, repair("quality_control"), ["care.manage"], false)),
    ["in_repair", "ready_for_pickup"],
  );
  assert.deepEqual(
    targets(
      availableTransitions(
        rules,
        repair("on_hold", { hold_from_status: "in_repair" }),
        ["care.manage"],
        false,
      ),
    ),
    ["cancelled", "in_repair"],
  );
  assert.deepEqual(
    availableTransitions(rules, repair("cancelled", { received_at: null }), ["care.admin"], false),
    [],
  );
  const inactive = rules.map((rule) =>
    rule.from_status === "requested" && rule.to_status === "received"
      ? { ...rule, is_active: false }
      : rule,
  );
  assert.deepEqual(
    targets(
      availableTransitions(
        inactive,
        repair("requested", { received_at: null }),
        ["care.admin"],
        false,
      ),
    ),
    ["cancelled"],
  );
});

test("presets map to the blueprint bundles", () => {
  const preset = (id) => CARE_STAFF_PRESETS.find((item) => item.id === id).capabilities;
  assert.deepEqual(preset("admin"), ["care.admin"]);
  assert.deepEqual(preset("manager"), ["care.manage", "care.reception", "care.reports"]);
  assert.deepEqual(preset("reception"), ["care.reception"]);
  assert.deepEqual(preset("technician"), ["care.technician"]);
  assert.deepEqual(preset("accountant"), ["care.finance", "care.reports"]);
  assert.equal(presetForCapabilities(["care.reports", "care.manage", "care.reception"]), "manager");
  assert.equal(presetForCapabilities(["care.technician", "care.finance"]), "custom");
});

test("access parsing fails closed", () => {
  const closed = { status: "unavailable", capabilities: [] };
  for (const raw of [null, undefined, "x", 1, {}, [], { capabilities: "care.admin" }]) {
    assert.deepEqual(parseCareAccess(raw), closed, JSON.stringify(raw));
  }
  assert.deepEqual(parseCareAccess({ capabilities: ["care.admin", "root", 3] }), {
    status: "ready",
    capabilities: ["care.admin"],
  });
  assert.deepEqual(parseCareAccess({ capabilities: [] }), { status: "ready", capabilities: [] });
});

// --- Task 2: intake rules, error messages and Arabic text -------------------

const { emptyIntakeDraft, validateIntakeDraft, buildIntakePayload, missingRequiredFields } =
  await import("../src/dashboard/care/intake.ts");
const { careErrorMessage, isCareAuthError } = await import("../src/dashboard/care/messages.ts");
const { careArabic } = await import("../src/dashboard/care/i18n.ts");

const TODAY = "2026-12-20";
const codes = (problems) => problems.map((problem) => problem.code).sort();
const filledDraft = () => {
  const draft = emptyIntakeDraft();
  draft.contact.name = "Rami Haddad";
  draft.contact.phone = "+961 70 111 222";
  draft.device.categoryId = "11111111-1111-4111-8111-111111111111";
  draft.device.customName = "Office printer";
  draft.problem.description = "Paper jams on every page";
  return draft;
};

test("intake validation mirrors the server limits", () => {
  assert.deepEqual(codes(validateIntakeDraft(emptyIntakeDraft(), TODAY)), [
    "care_contact_name_required",
    "care_contact_required",
    "care_device_category_invalid",
    "care_device_name_required",
    "care_problem_description_required",
  ]);
  assert.deepEqual(validateIntakeDraft(filledDraft(), TODAY), []);
  const cases = [
    [(d) => (d.contact.name = "x".repeat(121)), "care_contact_name_invalid"],
    [(d) => (d.contact.phone = "1".repeat(33)), "care_contact_phone_invalid"],
    [(d) => (d.contact.phone = "call me"), "care_contact_phone_invalid"],
    [(d) => (d.contact.email = `${"a".repeat(195)}@x.com`), "care_contact_email_invalid"],
    [(d) => (d.contact.email = "not-an-email"), "care_contact_email_invalid"],
    [(d) => (d.problem.description = "x".repeat(4001)), "care_problem_description_invalid"],
    [(d) => (d.problem.category = "x".repeat(81)), "care_problem_category_invalid"],
    [(d) => (d.problem.symptoms = "x".repeat(2001)), "care_problem_symptoms_invalid"],
    [(d) => (d.problem.startedOn = "2026-12-21"), "care_problem_started_on_invalid"],
    [
      (d) => (d.accessories = Array.from({ length: 51 }, () => "Case")),
      "care_intake_accessories_invalid",
    ],
    [(d) => (d.accessories = ["x".repeat(121)]), "care_intake_accessories_invalid"],
    [(d) => (d.conditionNotes = "x".repeat(4001)), "care_intake_condition_invalid"],
    [(d) => (d.customerNote = "x".repeat(2001)), "care_customer_note_invalid"],
    [(d) => (d.device.customName = "x".repeat(161)), "care_device_name_invalid"],
    [(d) => (d.device.customName = ""), "care_device_name_required"],
    [(d) => (d.device.serialNumber = "x".repeat(121)), "care_device_serial_invalid"],
    [(d) => (d.device.description = "x".repeat(2001)), "care_device_description_invalid"],
    [(d) => (d.device.imei = "12345"), "care_device_imei_invalid"],
  ];
  for (const [change, code] of cases) {
    const draft = filledDraft();
    change(draft);
    assert.deepEqual(codes(validateIntakeDraft(draft, TODAY)), [code], code);
  }
  const linked = filledDraft();
  linked.contact.phone = "";
  linked.storeCustomerId = "22222222-2222-4222-8222-222222222222";
  assert.deepEqual(validateIntakeDraft(linked, TODAY), []);

  const typed = filledDraft();
  typed.device.deviceTypeId = "33333333-3333-4333-8333-333333333333";
  typed.device.customName = "";
  const policy = { imei_policy: "required", serial_policy: "hidden" };
  assert.deepEqual(codes(validateIntakeDraft(typed, TODAY, policy)), ["care_device_imei_required"]);
  typed.device.imei = "35-209900-176148-1";
  typed.device.serialNumber = "SN1";
  assert.deepEqual(codes(validateIntakeDraft(typed, TODAY, policy)), [
    "care_device_serial_not_applicable",
  ]);
  typed.device.serialNumber = "";
  assert.deepEqual(validateIntakeDraft(typed, TODAY, policy), []);
  assert.deepEqual(
    codes(validateIntakeDraft(typed, TODAY, { imei_policy: "hidden", serial_policy: "optional" })),
    ["care_device_imei_not_applicable"],
  );
});

test("required custom fields are reported by key", () => {
  const fields = [
    { key: "storage", data_type: "select", is_required: true, is_active: true },
    { key: "color", data_type: "text", is_required: false, is_active: true },
    { key: "warranty", data_type: "boolean", is_required: true, is_active: true },
    { key: "old", data_type: "text", is_required: true, is_active: false },
  ];
  assert.deepEqual(missingRequiredFields(fields, {}), ["storage", "warranty"]);
  assert.deepEqual(missingRequiredFields(fields, { storage: "128 GB", warranty: false }), []);
  assert.deepEqual(missingRequiredFields(fields, { storage: "  ", warranty: true }), ["storage"]);
});

test("intake payload uses the server's field names", () => {
  const draft = filledDraft();
  draft.contact.preferredChannel = "whatsapp";
  draft.device.deviceTypeId = "33333333-3333-4333-8333-333333333333";
  draft.device.attributes = { storage: "128 GB", blank: "" };
  draft.problem.startedOn = "2026-12-01";
  draft.problem.symptoms = "  ";
  draft.conditionNotes = "Scratched lid";
  draft.accessories = ["Charger", " "];
  draft.priority = "high";
  const payload = buildIntakePayload(draft);
  assert.deepEqual(Object.keys(payload).sort(), [
    "contact",
    "device",
    "intake",
    "priority",
    "problem",
    "service_mode",
  ]);
  assert.deepEqual(payload.contact, {
    name: "Rami Haddad",
    phone: "+961 70 111 222",
    preferred_channel: "whatsapp",
  });
  assert.deepEqual(payload.problem, {
    description: "Paper jams on every page",
    started_on: "2026-12-01",
  });
  assert.deepEqual(payload.intake, {
    condition: { notes: "Scratched lid" },
    accessories: ["Charger"],
  });
  assert.deepEqual(payload.device, {
    category_id: "11111111-1111-4111-8111-111111111111",
    device_type_id: "33333333-3333-4333-8333-333333333333",
    custom_name: "Office printer",
    attributes: { storage: "128 GB" },
  });
  assert.equal(payload.service_mode, "drop_off");
  assert.equal(payload.priority, "high");

  draft.storeCustomerId = "22222222-2222-4222-8222-222222222222";
  draft.customerNote = "Call before 5 pm";
  const linked = buildIntakePayload(draft);
  assert.equal(linked.store_customer_id, "22222222-2222-4222-8222-222222222222");
  assert.equal(linked.customer_note, "Call before 5 pm");
});

function migrationErrorCodes() {
  const sources = [
    "supabase/migrations/20261219200000_care_phase1_foundation.sql",
    "supabase/migrations/20261219200100_care_phase1_repairs.sql",
    "supabase/migrations/20261219200200_care_phase1_access_paths.sql",
  ].map(read);
  const names = new Set();
  for (const source of sources) {
    for (const [, name] of source.matchAll(/'(care_[a-z_]+)'/g)) names.add(name);
  }
  // Setting keys, not error codes.
  for (const key of ["care_enabled"]) names.delete(key);
  return [...names].sort();
}

test("every Care error code has English and Arabic text", () => {
  const all = migrationErrorCodes();
  assert.ok(all.length > 60, `only ${all.length} codes found`);
  const genericEn = careErrorMessage("care_unknown_code_for_test", "en");
  const genericAr = careErrorMessage("care_unknown_code_for_test", "ar");
  for (const code of all) {
    const en = careErrorMessage(code, "en");
    const ar = careErrorMessage(code, "ar");
    assert.notEqual(en, genericEn, `${code} has no English message`);
    assert.notEqual(ar, genericAr, `${code} has no Arabic message`);
    assert.notEqual(en, ar, code);
    assert.match(ar, /[\u0600-\u06FF]/, `${code} Arabic text`);
  }
});

test("auth failures hand over to sign-in", () => {
  assert.equal(isCareAuthError({ code: "PGRST301" }), true);
  assert.equal(isCareAuthError({ code: "PGRST303" }), true);
  assert.equal(isCareAuthError({ message: "care_authentication_required" }), true);
  assert.equal(isCareAuthError({ message: "JWT expired" }), true);
  assert.equal(isCareAuthError({ message: "care_permission_denied" }), false);
  assert.equal(isCareAuthError({}), false);
});

function careSources() {
  const files = [];
  for (const dir of ["src/dashboard/pages/care", "src/dashboard/components/care"]) {
    const url = new URL(`../${dir}/`, import.meta.url);
    if (!existsSync(url)) continue;
    for (const name of readdirSync(url)) if (name.endsWith(".tsx")) files.push(`${dir}/${name}`);
  }
  return files;
}

test("every Care interface string has Arabic", () => {
  const missing = new Set();
  for (const file of careSources()) {
    const source = read(file);
    for (const [, key] of source.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)+)"\s*,?\s*\)/g)) {
      if (!(key in careArabic)) missing.add(`${file}: ${key}`);
    }
  }
  for (const label of CARE_ALL_LABELS) {
    if (!(label in careArabic)) missing.add(`labels: ${label}`);
  }
  const routes = read("src/dashboard/config/routes.tsx");
  for (const block of routes.matchAll(/id: "care-[\s\S]+?\n  \}\),/g)) {
    for (const [, key] of block[0].matchAll(
      /(?:eyebrow|title|description|label|section): "([^"]+)"/g,
    )) {
      if (!(key in careArabic)) missing.add(`routes: ${key}`);
    }
  }
  assert.deepEqual([...missing], []);
  for (const [key, value] of Object.entries(careArabic)) {
    assert.match(value, /[\u0600-\u06FF]/, `"${key}" is not translated`);
  }
});

// --- Task 3: data layer guards ---------------------------------------------

const careMigrations = [
  "supabase/migrations/20261219200000_care_phase1_foundation.sql",
  "supabase/migrations/20261219200100_care_phase1_repairs.sql",
  "supabase/migrations/20261219200200_care_phase1_access_paths.sql",
  "supabase/migrations/20261220190000_care_phase3a_diagnostics_quality.sql",
  "supabase/migrations/20261220200000_care_phase3b_attachments.sql",
]
  .map(read)
  .join("\n");

function grantedTo(kind, role) {
  const names = new Set();
  const pattern = new RegExp(`grant ${kind} on (?:function|table)([\\s\\S]+?)\\bto ${role};`, "g");
  for (const [, list] of careMigrations.matchAll(pattern)) {
    for (const [, name] of list.matchAll(/public\.([a-z_]+)/g)) names.add(name);
  }
  return names;
}

test("the browser calls only Care functions granted to signed-in users", () => {
  const source = read("src/dashboard/data/care.ts");
  const allowed = grantedTo("execute", "authenticated");
  const called = [...source.matchAll(/careRpc(?:<[^>]+>)?\(\s*"([a-z_]+)"/g)].map(
    (match) => match[1],
  );
  assert.deepEqual([...new Set(called)].sort(), [
    "care_add_internal_note",
    "care_archive_attachment",
    "care_assign_technician",
    // care_confirm_attachment runs through the care-attachments Edge Function.
    "care_create_repair_request",
    "care_device_fields",
    "care_get_repair",
    "care_list_repairs",
    "care_my_access",
    "care_prepare_attachment",
    "care_record_quality_check",
    "care_revoke_tracking_credential",
    "care_rotate_tracking_credential",
    "care_save_catalog_entry",
    "care_save_diagnostic",
    "care_save_staff",
    "care_set_attachment_visibility",
    "care_transition_status",
    "care_update_settings",
  ]);
  for (const name of called) {
    assert.ok(allowed.has(name), `${name} is not granted to authenticated`);
    assert.doesNotMatch(name, /_internal$/);
  }
  assert.doesNotMatch(source, /\.rpc\(\s*"/, "Care RPCs go through careRpc only");
});

test("the browser reads only Care tables it may select", () => {
  const source = read("src/dashboard/data/care.ts");
  const allowed = grantedTo("select", "authenticated");
  allowed.add("user_roles");
  const tables = [...source.matchAll(/careTable\(\s*"([a-z_]+)"/g)].map((match) => match[1]);
  assert.ok(tables.length >= 5);
  for (const table of tables) assert.ok(allowed.has(table), `${table} is not readable`);
  assert.doesNotMatch(source, /\.from\(\s*"/, "Care tables go through careTable only");
  assert.doesNotMatch(
    source,
    /\.(insert|update|upsert|delete)\(/,
    "Care writes go through RPCs only",
  );
});

test("the tracking secret is never stored", () => {
  const files = [
    "src/dashboard/data/care.ts",
    ...readdirSync(new URL("../src/dashboard/care/", import.meta.url)).map(
      (name) => `src/dashboard/care/${name}`,
    ),
    ...careSources(),
  ];
  for (const file of files) {
    const source = read(file);
    assert.doesNotMatch(source, /localStorage|sessionStorage|writePreference|console\./, file);
  }
});

test("device labels prefer brand and model, then the custom name, then type and category", async () => {
  const { careDeviceLabel } = await import("../src/dashboard/care/domain.ts");
  const base = {
    category_en: "Phones",
    category_ar: "هواتف",
    type_en: "Smartphone",
    type_ar: "هاتف ذكي",
    brand: null,
    model: null,
    custom_name: null,
  };
  assert.equal(
    careDeviceLabel({ ...base, brand: "Apple", model: "iPhone 13" }, "en"),
    "Apple iPhone 13",
  );
  assert.equal(careDeviceLabel({ ...base, custom_name: "Office printer" }, "ar"), "Office printer");
  assert.equal(careDeviceLabel(base, "ar"), "هاتف ذكي");
  assert.equal(careDeviceLabel({ ...base, type_en: null, type_ar: null }, "en"), "Phones");
  assert.equal(careDeviceLabel(null, "en"), "—");
});

// ---------------------------------------------------------------------------
// Regressions: the Care module must leave the existing dashboard as it was.
// ---------------------------------------------------------------------------

const routesSource = read("src/dashboard/config/routes.tsx");

test("existing navigation groups are unchanged and Repairs comes last", () => {
  const block = routesSource.match(/const NAVIGATION_GROUPS[^=]*=\s*(\[[\s\S]+?\n\]);/);
  assert.ok(block, "NAVIGATION_GROUPS not found");
  const groups = Function(`"use strict"; return (${block[1]});`)();
  assert.deepEqual(groups.slice(0, 6), [
    { label: "Overview", items: ["Dashboard", "Analytics"] },
    {
      label: "Sales & customers",
      items: ["Point of sale", "Orders", "Invoices", "Customers", "Messages", "Sales"],
    },
    {
      label: "Stock & purchasing",
      items: ["Inventory", "Purchase Orders", "Receiving", "Suppliers", "Procurement"],
    },
    {
      label: "Catalog",
      items: ["Add New Product", "Products", "Brands", "Collections", "Categories"],
    },
    {
      label: "Storefront & marketing",
      items: [
        "Homepage",
        "Deals",
        "Hero banners",
        "Section banners",
        "Ad cards",
        "Navigation",
        "Media library",
        "Promotions",
        "Campaigns",
        "Coupons",
        "SEO",
        "Reviews",
      ],
    },
    {
      label: "Administration",
      items: ["Users", "Activity logs", "Security", "Billing settings", "Settings"],
    },
  ]);
  assert.deepEqual(groups[6], {
    label: "Repairs",
    items: ["Repairs", "New repair", "Repair setup", "Repair settings"],
  });
  assert.equal(groups.length, 7);
});

test("existing dashboard paths are unchanged", () => {
  const paths = [...routesSource.matchAll(/^\s+path: "([^"]+)"/gm)].map((match) => match[1]);
  assert.deepEqual(
    paths.filter((path) => !path.startsWith("/dashboard/care")),
    [
      "/dashboard",
      "/dashboard/analytics",
      "/dashboard/orders",
      "/dashboard/sales",
      "/dashboard/pos",
      "/dashboard/invoices",
      "/dashboard/billing-settings",
      "/dashboard/products/new",
      "/dashboard/products",
      "/dashboard/collections",
      "/dashboard/categories",
      "/dashboard/inventory",
      "/dashboard/procurement",
      "/dashboard/purchase-orders/new",
      "/dashboard/purchase-orders",
      "/dashboard/receiving",
      "/dashboard/receiving-scan",
      "/dashboard/suppliers",
      "/dashboard/customers",
      "/dashboard/homepage",
      "/dashboard/deals",
      "/dashboard/homepage/hero",
      "/dashboard/homepage/section-banners",
      "/dashboard/homepage/ad-cards",
      "/dashboard/brands",
      "/dashboard/navigation",
      "/dashboard/promotions",
      "/dashboard/marketing",
      "/dashboard/coupons",
      "/dashboard/seo",
      "/dashboard/messages",
      "/dashboard/reviews",
      "/dashboard/media",
      "/dashboard/users",
      "/dashboard/activity",
      "/dashboard/security",
      "/dashboard/settings",
    ],
  );
});

const TYPE_ID = "33333333-3333-4333-8333-333333333333";
const CATEGORY_ID = "44444444-4444-4444-8444-444444444444";
const BRAND_ID = "55555555-5555-4555-8555-555555555555";

test("catalog slugs and field keys follow the server patterns", () => {
  assert.equal(careSlug("  Smart Watches!! 2 "), "smart-watches-2");
  assert.equal(careSlug("Café Machines"), "cafe-machines");
  assert.equal(careSlug("هواتف"), "");
  const long = careSlug(`${"a".repeat(79)} b`);
  assert.ok(long.length <= 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(long), long);
  assert.equal(careFieldKey("Strap size"), "strap_size");
  assert.equal(careFieldKey("2nd SIM"), "f_2nd_sim");
  assert.equal(careFieldKey("لون"), "");
  assert.match(careFieldKey("x".repeat(60)), /^[a-z][a-z0-9_]{1,40}$/);
});

test("custom field options keep their labels", () => {
  const parsed = parseFieldOptions("64 GB\n 128 GB | 128 GB | ١٢٨ غيغابايت \n\n");
  assert.deepEqual(parsed, {
    options: ["64 GB", { value: "128 GB", label_en: "128 GB", label_ar: "١٢٨ غيغابايت" }],
    error: null,
  });
  assert.equal(formatFieldOptions(parsed.options), "64 GB\n128 GB | 128 GB | ١٢٨ غيغابايت");
  assert.equal(parseFieldOptions("S\nS").error, CARE_CATALOG_MESSAGES.optionsDuplicate);
  assert.equal(parseFieldOptions(" \n").error, CARE_CATALOG_MESSAGES.optionsRequired);
  const many = Array.from({ length: 201 }, (_, index) => `o${index}`).join("\n");
  assert.equal(parseFieldOptions(many).error, CARE_CATALOG_MESSAGES.optionsTooMany);
});

test("catalog drafts are checked before saving", () => {
  const keys = (errors) => Object.keys(errors).sort();
  assert.deepEqual(keys(validateCatalogDraft(catalogDraft("category", null), false)), [
    "nameAr",
    "nameEn",
    "slug",
  ]);
  assert.deepEqual(keys(validateCatalogDraft(catalogDraft("type", null), false)), [
    "categoryId",
    "nameAr",
    "nameEn",
    "slug",
  ]);
  assert.deepEqual(keys(validateCatalogDraft(catalogDraft("brand", null), false)), [
    "name",
    "slug",
  ]);
  assert.deepEqual(keys(validateCatalogDraft(catalogDraft("model", null), false)), [
    "brandId",
    "name",
  ]);
  assert.deepEqual(keys(validateCatalogDraft(catalogDraft("field", null), false)), [
    "key",
    "labelAr",
    "labelEn",
    "scope",
  ]);

  const category = { ...catalogDraft("category", null), nameEn: "Phones", nameAr: "هواتف" };
  for (const [slug, ok] of [
    ["phones", true],
    ["smart-phones-2", true],
    ["Phones", false],
    ["phones--2", false],
    ["-phones", false],
    ["a".repeat(81), false],
  ]) {
    const errors = validateCatalogDraft({ ...category, slug }, false);
    assert.equal(!errors.slug, ok, slug);
  }
  assert.equal(
    validateCatalogDraft({ ...category, slug: "phones", nameEn: "x".repeat(121) }, false).nameEn,
    CARE_CATALOG_MESSAGES.tooLong,
  );

  const field = {
    ...catalogDraft("field", null),
    scope: `type:${TYPE_ID}`,
    key: "strap_size",
    labelEn: "Strap size",
    labelAr: "مقاس السوار",
  };
  assert.deepEqual(validateCatalogDraft(field, false), {});
  assert.equal(
    validateCatalogDraft({ ...field, key: "Strap" }, false).key,
    CARE_CATALOG_MESSAGES.key,
  );
  assert.equal(
    validateCatalogDraft({ ...field, dataType: "select", options: "" }, false).options,
    CARE_CATALOG_MESSAGES.optionsRequired,
  );
  assert.equal(
    validateCatalogDraft({ ...field, dataType: "integer", minValue: "1.5" }, false).minValue,
    CARE_CATALOG_MESSAGES.integer,
  );
  assert.equal(
    validateCatalogDraft({ ...field, dataType: "number", minValue: "5", maxValue: "2" }, false)
      .maxValue,
    CARE_CATALOG_MESSAGES.range,
  );
  assert.equal(
    validateCatalogDraft({ ...field, dataType: "text", maxLength: "0" }, false).maxLength,
    CARE_CATALOG_MESSAGES.maxLength,
  );
  // A saved field's key and scope are fixed, so they are not checked again.
  assert.deepEqual(validateCatalogDraft({ ...field, key: "", scope: "" }, true), {});
});

test("catalog payloads use the server's names and keep a field's identity on edit", () => {
  const type = {
    ...catalogDraft("type", null),
    categoryId: CATEGORY_ID,
    nameEn: " Smartwatch ",
    nameAr: "ساعة ذكية",
    slug: "smartwatch",
    imeiPolicy: "required",
  };
  assert.deepEqual(catalogPayload(type, false), {
    category_id: CATEGORY_ID,
    name_en: "Smartwatch",
    name_ar: "ساعة ذكية",
    slug: "smartwatch",
    imei_policy: "required",
    serial_policy: "optional",
    sort_order: 0,
    is_active: true,
  });
  const record = {
    id: TYPE_ID,
    category_id: CATEGORY_ID,
    slug: "laptop",
    name_en: "Laptop",
    name_ar: "حاسوب محمول",
    imei_policy: "hidden",
    serial_policy: "required",
    is_active: false,
    sort_order: 3,
  };
  const { id: _id, ...saved } = record;
  assert.deepEqual(catalogPayload(catalogDraft("type", record), true), saved);

  assert.deepEqual(
    catalogPayload(
      { ...catalogDraft("category", null), nameEn: "Phones", nameAr: "هواتف", slug: "phones" },
      false,
    ),
    {
      parent_id: null,
      name_en: "Phones",
      name_ar: "هواتف",
      slug: "phones",
      description: null,
      sort_order: 0,
      is_active: true,
    },
  );
  assert.deepEqual(
    catalogPayload({ ...catalogDraft("model", null), brandId: BRAND_ID, name: "Fenix 7" }, false),
    { brand_id: BRAND_ID, device_type_id: null, name: "Fenix 7", is_active: true },
  );

  const field = {
    ...catalogDraft("field", null),
    scope: `type:${TYPE_ID}`,
    key: "strap_size",
    labelEn: "Strap size",
    labelAr: "مقاس السوار",
    dataType: "select",
    options: "S\nM",
    isRequired: true,
    minValue: "1",
  };
  assert.deepEqual(catalogPayload(field, false), {
    category_id: null,
    device_type_id: TYPE_ID,
    key: "strap_size",
    label_en: "Strap size",
    label_ar: "مقاس السوار",
    data_type: "select",
    options: ["S", "M"],
    is_required: true,
    min_value: null,
    max_value: null,
    max_length: null,
    sort_order: 0,
    is_active: true,
  });
  const edited = catalogPayload(field, true);
  for (const key of ["key", "data_type", "category_id", "device_type_id"]) {
    assert.ok(!(key in edited), key);
  }
  assert.deepEqual(
    catalogPayload(
      {
        ...field,
        scope: `category:${CATEGORY_ID}`,
        dataType: "integer",
        minValue: "1",
        maxValue: "",
      },
      false,
    ),
    {
      ...catalogPayload(field, false),
      category_id: CATEGORY_ID,
      device_type_id: null,
      data_type: "integer",
      options: [],
      min_value: 1,
    },
  );
});

test("a category cannot become its own ancestor", () => {
  const categories = [
    { id: "a", parent_id: null },
    { id: "b", parent_id: "a" },
    { id: "c", parent_id: "b" },
    { id: "d", parent_id: null },
  ];
  assert.deepEqual(
    categoryChoicesForParent(categories, "b").map((item) => item.id),
    ["a", "d"],
  );
  assert.deepEqual(
    categoryChoicesForParent(categories, null).map((item) => item.id),
    ["a", "b", "c", "d"],
  );
});

const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN_1 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const ADMIN_2 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const member = (user_id, display_name, capabilities, is_active = true) => ({
  user_id,
  display_name,
  capabilities,
  is_active,
  created_at: "2026-12-20T08:00:00Z",
  updated_at: "2026-12-20T08:00:00Z",
});

test("the team lists Care staff, then dashboard admins as implicit administrators", () => {
  const staff = [
    member(ADMIN_2, "Boss", ["care.manage"]),
    member(USER_A, "Tech", ["care.technician"], false),
  ];
  const roles = [
    { user_id: ADMIN_1, role: "admin", created_at: "2026-01-01T00:00:00Z" },
    { user_id: ADMIN_2, role: "admin", created_at: "2026-01-02T00:00:00Z" },
    { user_id: USER_A, role: "editor", created_at: "2026-01-03T00:00:00Z" },
    { user_id: USER_B, role: "editor", created_at: "2026-01-04T00:00:00Z" },
  ];
  assert.deepEqual(
    careTeamRows(staff, roles).map((row) => [row.userId, row.kind, row.dashboardAdmin]),
    [
      [ADMIN_2, "staff", true],
      [USER_A, "staff", false],
      [ADMIN_1, "implicit_admin", true],
    ],
  );
  // Admins already hold every capability; existing staff are edited instead.
  assert.deepEqual(
    addableAccounts(roles, staff).map((account) => account.user_id),
    [USER_B],
  );
});

test("staff drafts map presets to capabilities and check the account", () => {
  const keys = (errors) => Object.keys(errors).sort();
  const empty = staffDraft(null);
  assert.deepEqual(keys(validateStaffDraft(empty, false)), ["account", "displayName"]);

  const draft = { ...empty, userId: USER_B, displayName: " Hadi ", preset: "technician" };
  assert.deepEqual(validateStaffDraft(draft, false), {});
  assert.equal(staffAccountId(draft), USER_B);
  assert.deepEqual(staffCapabilities(draft), ["care.technician"]);
  assert.deepEqual(staffCapabilities({ ...draft, preset: "manager" }), [
    "care.manage",
    "care.reception",
    "care.reports",
  ]);

  const manual = { ...draft, userId: CARE_MANUAL_ACCOUNT, manualUserId: "not-a-uuid" };
  assert.equal(validateStaffDraft(manual, false).account, CARE_TEAM_MESSAGES.userId);
  assert.equal(staffAccountId({ ...manual, manualUserId: ` ${USER_A} ` }), USER_A);
  assert.deepEqual(
    validateStaffDraft({ ...manual, manualUserId: USER_A.toUpperCase() }, false),
    {},
  );

  const custom = { ...draft, preset: "custom", capabilities: [] };
  assert.equal(validateStaffDraft(custom, false).capabilities, CARE_TEAM_MESSAGES.capabilities);
  // Custom permissions come back in the canonical capability order.
  assert.deepEqual(
    staffCapabilities({ ...custom, capabilities: ["care.reports", "care.technician"] }),
    ["care.technician", "care.reports"],
  );
  assert.equal(
    validateStaffDraft({ ...draft, displayName: "x".repeat(121) }, false).displayName,
    CARE_TEAM_MESSAGES.tooLong,
  );
  // An existing member keeps its account; only name, permissions and state change.
  assert.deepEqual(validateStaffDraft({ ...draft, userId: "" }, true), {});

  assert.equal(
    staffDraft(member(USER_A, "M", ["care.reports", "care.manage", "care.reception"])).preset,
    "manager",
  );
  const mixed = staffDraft(member(USER_A, "Mixed", ["care.technician", "care.reports"], false));
  assert.deepEqual(
    [mixed.userId, mixed.displayName, mixed.preset, mixed.capabilities, mixed.isActive],
    [USER_A, "Mixed", "custom", ["care.technician", "care.reports"], false],
  );
});

test("settings send only the internal values that changed", () => {
  const settings = {
    care_enabled: true,
    public_tracking_enabled: false,
    guest_submissions_enabled: false,
    customer_portal_enabled: false,
    pickup_enabled: false,
    reference_prefix: "RC",
    tracking_secret_ttl_days: 730,
    terms_version: "2026-12",
    version: 4,
    updated_at: "2026-12-20T08:00:00Z",
  };
  const draft = settingsDraft(settings);
  assert.deepEqual(draft, { careEnabled: true, referencePrefix: "RC", ttlDays: "730" });
  assert.deepEqual(settingsChange(draft, settings), {});
  assert.deepEqual(
    settingsChange({ careEnabled: false, referencePrefix: "RCX", ttlDays: "365" }, settings),
    { care_enabled: false, reference_prefix: "RCX", tracking_secret_ttl_days: 365 },
  );
  for (const prefix of ["R", "RCXYZ", "rc", "R1", ""]) {
    assert.equal(
      validateSettingsDraft({ ...draft, referencePrefix: prefix }).referencePrefix,
      CARE_TEAM_MESSAGES.prefix,
      prefix,
    );
  }
  for (const days of ["0", "3651", "1.5", "", "abc"]) {
    assert.equal(
      validateSettingsDraft({ ...draft, ttlDays: days }).ttlDays,
      CARE_TEAM_MESSAGES.ttl,
      days,
    );
  }
  assert.deepEqual(
    validateSettingsDraft({ ...draft, referencePrefix: "SCRP", ttlDays: "3650" }),
    {},
  );
});

// Each Care page joins this list in the task that builds it.
const carePages = [
  { page: "CareQueuePage", path: "/dashboard/care" },
  { page: "CareIntakePage", path: "/dashboard/care/new" },
  { page: "CareSetupPage", path: "/dashboard/care/setup" },
  { page: "CareSettingsPage", path: "/dashboard/care/settings" },
  {
    page: "CareRepairPage",
    pattern: 'pattern(/^\\/dashboard\\/care\\/repairs\\/([^/]+)$/, ["id"])',
  },
];

test("Care routes are lazy and namespaced", () => {
  for (const { page, path, pattern } of carePages) {
    assert.match(
      routesSource,
      new RegExp(`lazyPage\\(\\(\\) => import\\("@/dashboard/pages/care/${page}"\\)\\)`),
    );
    if (path) {
      assert.ok(path.startsWith("/dashboard/care"));
      assert.ok(routesSource.includes(`path: "${path}"`), `${path} is not registered`);
    }
    if (pattern) assert.ok(routesSource.includes(pattern), `${page} pattern is not registered`);
  }
});

test("every navigation consumer filters Care by capability", () => {
  for (const file of [
    "src/dashboard/components/layout/DashboardSidebar.tsx",
    "src/dashboard/components/layout/DashboardCommandCenter.tsx",
    "src/dashboard/components/layout/DashboardSectionLinks.tsx",
  ]) {
    const source = read(file);
    assert.match(source, /useCareAccess\(\)/, `${file} does not read Care access`);
    assert.match(source, /canSeeCareHref\(/, `${file} does not filter Care links`);
  }
  const app = read("src/dashboard/App.tsx");
  assert.match(app, /<CareAccessProvider>\s*<DashboardLayout/);
});

test("Care Arabic is merged without replacing existing translations", () => {
  const i18n = read("src/dashboard/i18n.ts");
  assert.match(i18n, /\.\.\.careArabic,\s*\.\.\.dashboardUiArabic/);
});

test("Care pages translate with the Care dictionary first", () => {
  for (const file of careSources()) {
    const source = read(file);
    if (!/\bt\(/.test(source)) continue;
    assert.match(source, /useCareText\(\)/, `${file} must translate with useCareText`);
    assert.doesNotMatch(source, /useLanguage\(\)/, `${file} must not use the shared translator`);
  }
});
