// Space Call Care staff interface in a real browser against the LOCAL stack.
// Run with the stack up: bun run test:care
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, describe, test } from "node:test";

import {
  dashboardRole,
  elevateToAal2,
  idem,
  rpc,
  service,
  setSettings,
  signedInUser,
  sql,
} from "./stack.mjs";
import {
  BASE_URL,
  routeCareStorage,
  snap,
  solidPng,
  staffPage,
  startCareUi,
} from "./ui-harness.mjs";

// A tag in every contact name keeps this file's repairs apart from others.
const tag = `UI${randomBytes(3).toString("hex").toUpperCase()}`;
const ui = {};
const actors = {};
const ids = {};
let savedSettings;

async function staff(name, { role = null, care = null } = {}) {
  const user = await signedInUser(name);
  if (role) await dashboardRole(user.user.id, role);
  if (care) {
    await sql`insert into public.repair_staff (user_id, display_name, capabilities)
      values (${user.user.id}, ${name}, ${care})`;
  }
  await elevateToAal2(user.client);
  return user;
}

async function openDashboard(user, path, options) {
  const page = await staffPage(ui.browser, user.client, options);
  await page.goto(`${BASE_URL}${path}`);
  await page.locator("#dashboard-main").waitFor({ timeout: 90_000 });
  return page;
}

const sidebar = (page) => page.locator("nav.dashboard-sidebar-scroll");

async function receivedRepair(name, description) {
  return rpc(actors.admin.client, "care_create_repair_request", {
    p_payload: {
      device: { category_id: ids.category, device_type_id: ids.type, custom_name: "Galaxy S22" },
      contact: { name: `${name} ${tag}`, phone: "+961 76 555 666" },
      problem: { description },
    },
    p_idempotency_key: idem(),
  });
}

async function openRepair(user, repair, options) {
  const page = await openDashboard(user, `/dashboard/care/repairs/${repair.id}`, options);
  await page.getByRole("heading", { level: 1, name: repair.reference }).waitFor();
  return page;
}

const statusBadge = (page) => page.locator("header [data-status]");
const action = (page, name) =>
  page.getByRole("region", { name: "Next steps" }).getByRole("button", { name, exact: true });

before(async () => {
  // Set every flag the tests read, so they do not depend on what another file left.
  [savedSettings] =
    await sql`select care_enabled, guest_submissions_enabled, public_tracking_enabled
    from public.repair_settings where id`;
  await setSettings({
    care_enabled: true,
    guest_submissions_enabled: true,
    public_tracking_enabled: false,
  });
  const slug = `ui-${tag.toLowerCase()}`;
  [{ id: ids.category }] =
    await sql`insert into public.repair_device_categories (slug, name_en, name_ar)
    values (${slug}, 'Phones', 'هواتف') returning id`;
  [{ id: ids.type }] = await sql`insert into public.repair_device_types
      (category_id, slug, name_en, name_ar, imei_policy)
    values (${ids.category}, ${`${slug}-smartphone`}, 'Smartphone', 'هاتف ذكي', 'optional') returning id`;

  actors.admin = await staff("ui-admin", { role: "admin" });
  actors.editor = await staff("ui-editor", { role: "editor" });
  // Intake types: a tablet with an optional IMEI and a required custom field,
  // and a laptop that has no IMEI.
  [{ id: ids.tablet }] = await sql`insert into public.repair_device_types
      (category_id, slug, name_en, name_ar, imei_policy)
    values (${ids.category}, ${`${slug}-tablet`}, 'Tablet', 'جهاز لوحي', 'optional') returning id`;
  [{ id: ids.laptop }] = await sql`insert into public.repair_device_types
      (category_id, slug, name_en, name_ar, imei_policy)
    values (${ids.category}, ${`${slug}-laptop`}, 'Laptop', 'حاسوب محمول', 'hidden') returning id`;
  await sql`insert into public.repair_field_definitions
      (device_type_id, key, label_en, label_ar, data_type, options, is_required)
    values (${ids.tablet}, 'storage', 'Storage', 'السعة', 'select', ${sql.json(["64 GB", "128 GB"])}, true)`;

  // Technicians are dashboard editors given Care capabilities by an admin.
  actors.techOne = await staff("ui-tech-one", { role: "editor" });
  actors.techTwo = await staff("ui-tech-two", { role: "editor" });
  actors.reception = await staff("ui-reception", { role: "editor" });
  actors.manager = await staff("ui-manager", { role: "editor" });
  for (const [user, name, capabilities] of [
    [actors.techOne, `Tech One ${tag}`, ["care.technician"]],
    [actors.techTwo, `Tech Two ${tag}`, ["care.technician"]],
    [actors.reception, `Front Desk ${tag}`, ["care.reception"]],
    [actors.manager, `Repair Manager ${tag}`, ["care.manage"]],
  ]) {
    await rpc(actors.admin.client, "care_save_staff", {
      p_user_id: user.user.id,
      p_display_name: name,
      p_capabilities: capabilities,
      p_is_active: true,
    });
  }

  // One customer request (requested) and one staff intake (received).
  ids.requested = await rpc(service, "care_public_submit_internal", {
    p_payload: {
      device: { category_id: ids.category, device_type_id: ids.type },
      contact: { name: `Lina Saad ${tag}`, phone: "+961 71 333 444" },
      problem: { description: "Battery drains within two hours" },
      terms_accepted: true,
    },
    p_idempotency_key: idem(),
  });
  ids.received = await rpc(actors.admin.client, "care_create_repair_request", {
    p_payload: {
      device: { category_id: ids.category, device_type_id: ids.type, custom_name: "iPhone 13" },
      contact: { name: `Rami Haddad ${tag}`, phone: "+961 70 111 222" },
      problem: { description: "Screen cracked after a drop" },
      priority: "high",
    },
    p_idempotency_key: idem(),
  });

  Object.assign(ui, await startCareUi());
});

after(async () => {
  await ui.close?.();
  if (savedSettings) await setSettings(savedSettings);
  await sql.end({ timeout: 5 });
});

describe("Care staff interface", () => {
  test("staff without Care see no Care entry and existing pages still load", async () => {
    const page = await openDashboard(actors.editor, "/dashboard");
    await sidebar(page).getByRole("button", { name: "Orders", exact: true }).waitFor();
    assert.equal(await sidebar(page).getByText("Repairs", { exact: true }).count(), 0);
    await snap(page, "editor-desktop-en-sidebar");

    await page.goto(`${BASE_URL}/dashboard/orders`);
    await page.getByRole("heading", { level: 1, name: "Orders" }).waitFor();

    await page.goto(`${BASE_URL}/dashboard/care`);
    await page.getByRole("heading", { name: "Repairs are not available to you" }).waitFor();
    assert.equal(await page.getByRole("table").count(), 0);
    await page.context().close();
  });

  test("before the Care migrations exist, even administrators see no Care entry", async () => {
    // Production until the Care migrations are applied: care_my_access is missing.
    const page = await staffPage(ui.browser, actors.admin.client);
    await page.route("**/rpc/care_my_access", (route) =>
      route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          code: "PGRST202",
          message: "Could not find the function public.care_my_access without parameters",
        }),
      }),
    );
    await page.goto(`${BASE_URL}/dashboard/care`);
    await page.locator("#dashboard-main").waitFor({ timeout: 90_000 });
    // The panel appears only once access has resolved, so the sidebar check below is real.
    await page.getByRole("heading", { name: "Repairs are not available to you" }).waitFor();
    assert.equal(await page.getByRole("table").count(), 0);
    assert.equal(await sidebar(page).getByText("Repairs", { exact: true }).count(), 0);

    await page.goto(`${BASE_URL}/dashboard/orders`);
    await page.getByRole("heading", { level: 1, name: "Orders" }).waitFor();
    await page.context().close();
  });

  test("the queue lists repairs by tab with counts", async () => {
    const page = await openDashboard(actors.admin, "/dashboard/care");
    await sidebar(page).locator(`button[title="Repairs"]`).waitFor();
    await page.getByRole("heading", { level: 1, name: "Repairs queue" }).waitFor();

    await page.getByRole("searchbox", { name: "Search repairs" }).fill(tag);
    const newTab = page.getByRole("tab", { name: /^New/ });
    await assertTabCount(newTab, 1);
    await assertTabCount(page.getByRole("tab", { name: /^In progress/ }), 1);
    await assertTabCount(page.getByRole("tab", { name: /^All/ }), 2);

    await newTab.click();
    await page.getByRole("link", { name: ids.requested.reference }).waitFor();
    await page.getByRole("tab", { name: /^In progress/ }).click();
    const row = page.getByRole("link", { name: ids.received.reference });
    await row.waitFor();
    await snap(page, "admin-desktop-en-queue");

    await page.getByRole("searchbox", { name: "Search repairs" }).fill(ids.received.reference);
    await page.getByRole("tab", { name: /^All/ }).click();
    await assertTabCount(page.getByRole("tab", { name: /^All/ }), 1);
    await page.getByRole("link", { name: ids.received.reference }).click();
    await page.waitForURL(`${BASE_URL}/dashboard/care/repairs/${ids.received.id}`);
    await page.context().close();
  });
});

describe("repair detail", () => {
  test("staff move a repair through its lifecycle", async () => {
    const repair = await receivedRepair("Maya Nasser", "Does not charge");
    const page = await openRepair(actors.admin, repair);
    await statusBadge(page).and(page.locator('[data-status="received"]')).waitFor();
    await action(page, "Start inspection").waitFor();
    assert.equal(await action(page, "Hand over to customer").count(), 0);

    await action(page, "Cancel repair").click();
    const dialog = page.getByRole("dialog", { name: "Cancel repair" });
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await dialog.getByText("Give a reason for this change.").waitFor();
    await dialog.getByRole("button", { name: "Close" }).click();
    await dialog.waitFor({ state: "detached" });

    await action(page, "Start inspection").click();
    const confirm = page.getByRole("dialog", { name: "Start inspection" });
    await confirm
      .getByLabel("Message to the customer (optional)")
      .fill("We are checking the charging port.");
    await confirm.getByRole("button", { name: "Confirm" }).click();
    await page.locator('header [data-status="inspection"]').waitFor();
    const timeline = page.getByRole("list", { name: "Timeline" });
    await timeline.getByText("We are checking the charging port.").waitFor();
    assert.equal(await timeline.locator("li").count(), 2);
    await snap(page, "admin-desktop-en-repair");
    await page.context().close();
  });

  test("notes, assignment and tracking", async () => {
    const repair = await receivedRepair("Karim Aoun", "Fan noise");
    const page = await openRepair(actors.admin, repair);

    await page.getByLabel("New internal note").fill("Customer will call before noon.");
    await page.getByRole("button", { name: "Add note" }).click();
    await page
      .getByRole("list", { name: "Internal notes" })
      .getByText("Customer will call before noon.")
      .waitFor();

    const assignment = page.getByRole("region", { name: "Technician" });
    await assignment.getByLabel("Choose a technician").selectOption({ label: `Tech One ${tag}` });
    await assignment.getByRole("button", { name: "Assign" }).click();
    await assignment.getByText(`Tech One ${tag}`, { exact: true }).first().waitFor();
    await assignment.getByLabel("Choose a technician").selectOption({ label: `Tech Two ${tag}` });
    await assignment.getByRole("button", { name: "Reassign" }).click();
    await assignment.getByText("Give a reason for the reassignment.").waitFor();
    await assignment.getByLabel("Reason for reassignment").fill("Tech One is on leave");
    await assignment.getByRole("button", { name: "Reassign" }).click();
    await assignment
      .locator("[data-current-technician]")
      .filter({ hasText: `Tech Two ${tag}` })
      .waitFor();

    const tracking = page.getByRole("region", { name: "Customer tracking" });
    await tracking.getByRole("button", { name: "Issue a new tracking code" }).click();
    const confirm = page.getByRole("dialog", { name: "Issue a new tracking code" });
    await confirm.getByRole("button", { name: "Confirm" }).click();
    const secretDialog = page.getByRole("dialog", { name: "Tracking code" });
    const secret = (await secretDialog.locator("[data-secret]").innerText()).trim();
    assert.match(secret, /^[A-Z0-9-]{10,}$/);
    await snap(page, "admin-desktop-en-secret");
    // With the build switch off (this file's default) the dialog offers no link.
    assert.equal(await secretDialog.getByRole("button", { name: "Copy link" }).count(), 0);
    assert.equal(await secretDialog.getByRole("button", { name: /WhatsApp/ }).count(), 0);
    assert.equal(await secretDialog.getByText("Online tracking is off.").count(), 0);
    await secretDialog.getByRole("button", { name: "Done" }).click();
    await secretDialog.waitFor({ state: "detached" });
    assert.equal((await page.content()).includes(secret), false, "the secret stays in the page");
    await page.context().close();
  });

  test("a stale version shows the conflict message", async () => {
    const repair = await receivedRepair("Nour Fares", "Cracked back glass");
    const page = await openRepair(actors.admin, repair);
    await action(page, "Start inspection").waitFor();
    // Someone else moves the repair while this page still shows the old version.
    const current = await rpc(actors.admin.client, "care_get_repair", { p_repair_id: repair.id });
    await rpc(actors.admin.client, "care_transition_status", {
      p_repair_id: repair.id,
      p_to_status: "inspection",
      p_expected_version: current.repair.version,
    });
    await action(page, "Start inspection").click();
    await page
      .getByRole("dialog", { name: "Start inspection" })
      .getByRole("button", { name: "Confirm" })
      .click();
    await page
      .getByText("Someone else changed this just now. The latest version has been loaded.")
      .first()
      .waitFor();
    await page.locator('header [data-status="inspection"]').waitFor();
    await action(page, "Send for customer approval").waitFor();
    await page.context().close();
  });

  test("a repair that does not exist shows not found", async () => {
    const page = await openDashboard(
      actors.admin,
      "/dashboard/care/repairs/00000000-0000-4000-8000-000000000000",
    );
    await page.getByRole("heading", { name: "Repair not found" }).waitFor();
    await page.context().close();
  });
});

describe("intake", () => {
  async function fillWalkIn(page, name) {
    await page.getByLabel("Customer name").fill(name);
    await page.getByLabel("Phone", { exact: true }).fill("+961 3 123 456");
    await page.getByLabel("Device category").selectOption(ids.category);
    await page.getByLabel("Problem description").fill("Screen flickers");
  }

  test("reception receives a device", async () => {
    const page = await openDashboard(actors.reception, "/dashboard/care/new");
    await page.getByRole("heading", { level: 1, name: "Receive a device" }).waitFor();
    await fillWalkIn(page, `Hadi Saleh ${tag}`);

    await page.getByLabel("Device type").selectOption(ids.laptop);
    await page
      .getByLabel("Storage")
      .waitFor({ state: "detached" })
      .catch(() => undefined);
    assert.equal(await page.getByLabel("IMEI").count(), 0, "a laptop has no IMEI");
    await page.getByLabel("Device type").selectOption(ids.tablet);
    await page.getByLabel("IMEI").waitFor();
    await page.getByLabel("Storage").waitFor();
    await page.getByLabel("Accessories").fill("Charger");
    await page.getByRole("button", { name: "Add accessory" }).click();
    await page.getByRole("list", { name: "Accessories received" }).getByText("Charger").waitFor();

    await page.getByRole("button", { name: "Receive device" }).click();
    await page.getByText("Fill in the required device details.").first().waitFor();
    const [{ count: none }] =
      await sql`select count(*)::int as count from public.repair_requests where contact_name = ${`Hadi Saleh ${tag}`}`;
    assert.equal(none, 0);

    await page.getByLabel("Storage").selectOption("128 GB");
    await page.getByRole("button", { name: "Receive device" }).click();
    const dialog = page.getByRole("dialog", { name: "Tracking code" });
    const reference = (await dialog.locator("dd").first().innerText()).trim();
    assert.match(reference, /^RC-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    assert.match((await dialog.locator("[data-secret]").innerText()).trim(), /^[A-Z0-9-]{10,}$/);
    await snap(page, "reception-desktop-en-intake-secret");
    await dialog.getByRole("button", { name: "Done" }).click();
    await page.getByRole("heading", { level: 1, name: reference }).waitFor();
    await page.locator('header [data-status="received"]').waitFor();
    const [repair] = await sql`select r.accessories, d.attributes from public.repair_requests r
        join public.repair_devices d on d.id = r.device_id where r.reference = ${reference}`;
    assert.deepEqual(repair.accessories, ["Charger"]);
    assert.deepEqual(repair.attributes, { storage: "128 GB" });
    await page.context().close();
  });

  test("a double submit creates one repair", async () => {
    const page = await openDashboard(actors.reception, "/dashboard/care/new");
    const name = `Double Click ${tag}`;
    await fillWalkIn(page, name);
    await page.getByLabel("Device name").fill("Kitchen radio");
    await page.getByRole("button", { name: "Receive device" }).dblclick();
    await page.getByRole("dialog", { name: "Tracking code" }).waitFor();
    const [{ count }] =
      await sql`select count(*)::int as count from public.repair_requests where contact_name = ${name}`;
    assert.equal(count, 1);
    await page.context().close();
  });

  test("a technician cannot open intake", async () => {
    const page = await openDashboard(actors.techOne, "/dashboard/care/new");
    await page.getByRole("heading", { name: "Repairs are not available to you" }).waitFor();
    assert.equal(await sidebar(page).locator(`button[title="New repair"]`).count(), 0);
    await sidebar(page).locator(`button[title="Repairs"]`).waitFor();
    await page.context().close();
  });
});

describe("catalog setup", () => {
  const lower = tag.toLowerCase();
  const panel = (page) => page.getByRole("tabpanel");
  const row = (page, text) => panel(page).getByRole("row").filter({ hasText: text });
  const openSection = (page, name) => page.getByRole("tab", { name }).click();
  async function save(dialog) {
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached" });
  }

  test("managers build the device catalog", async () => {
    const page = await openDashboard(actors.manager, "/dashboard/care/setup");
    await page.getByRole("heading", { level: 1, name: "Repair setup" }).waitFor();

    // Category, with the slug suggested from the English name.
    await page.getByRole("button", { name: "Add category" }).click();
    let dialog = page.getByRole("dialog", { name: "New category" });
    await dialog.getByLabel("Name in English").fill(`Watches ${tag}`);
    await dialog.getByLabel("Name in Arabic").fill("ساعات");
    assert.equal(await dialog.getByLabel("Slug").inputValue(), `watches-${lower}`);
    await save(dialog);
    await row(page, `Watches ${tag}`).waitFor();
    const [category] =
      await sql`select id, name_ar from public.repair_device_categories where slug = ${`watches-${lower}`}`;
    assert.equal(category.name_ar, "ساعات");

    // The same slug again is refused with a readable message.
    await page.getByRole("button", { name: "Add category" }).click();
    dialog = page.getByRole("dialog", { name: "New category" });
    await dialog.getByLabel("Name in English").fill(`Watches ${tag}`);
    await dialog.getByLabel("Name in Arabic").fill("ساعات");
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByText("This value is already used.").first().waitFor();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // Device type that requires an IMEI.
    await openSection(page, "Device types");
    await page.getByRole("button", { name: "Add device type" }).click();
    dialog = page.getByRole("dialog", { name: "New device type" });
    await dialog.getByLabel("Device category").selectOption(category.id);
    await dialog.getByLabel("Name in English").fill(`Smartwatch ${tag}`);
    await dialog.getByLabel("Name in Arabic").fill("ساعة ذكية");
    await dialog.getByLabel("IMEI").selectOption("required");
    await save(dialog);
    await row(page, `Smartwatch ${tag}`).waitFor();
    const [type] =
      await sql`select id, imei_policy, slug from public.repair_device_types where slug = ${`smartwatch-${lower}`}`;
    assert.equal(type.imei_policy, "required");

    // Brand and model.
    await openSection(page, "Brands");
    await page.getByRole("button", { name: "Add brand" }).click();
    dialog = page.getByRole("dialog", { name: "New brand" });
    await dialog.getByLabel("Name").fill(`Garmin ${tag}`);
    await save(dialog);
    await row(page, `Garmin ${tag}`).waitFor();

    await openSection(page, "Models");
    await page.getByRole("button", { name: "Add model" }).click();
    dialog = page.getByRole("dialog", { name: "New model" });
    await dialog.getByLabel("Brand").selectOption({ label: `Garmin ${tag}` });
    await dialog.getByLabel("Device type").selectOption(type.id);
    await dialog.getByLabel("Name").fill(`Fenix 7 ${tag}`);
    await save(dialog);
    await row(page, `Fenix 7 ${tag}`).waitFor();

    // A required choice field on the new type.
    await openSection(page, "Custom fields");
    await page.getByRole("button", { name: "Add field" }).click();
    dialog = page.getByRole("dialog", { name: "New field" });
    await dialog.getByLabel("Applies to").selectOption(`type:${type.id}`);
    await dialog.getByLabel("Label in English").fill("Strap size");
    await dialog.getByLabel("Label in Arabic").fill("مقاس السوار");
    assert.equal(await dialog.getByLabel("Key").inputValue(), "strap_size");
    await dialog.getByLabel("Answer type").selectOption("select");
    await dialog.getByLabel("Options").fill("S\nM");
    await dialog.getByLabel("Required at intake").check();
    await save(dialog);
    await row(page, "strap_size")
      .filter({ hasText: `Smartwatch ${tag}` })
      .waitFor();
    const [field] = await sql`select options, is_required from public.repair_field_definitions
        where device_type_id = ${type.id} and key = 'strap_size'`;
    assert.deepEqual(field, { options: ["S", "M"], is_required: true });
    await snap(page, "manager-desktop-en-setup-fields");

    // Deactivating the type keeps it but hides it from intake.
    await openSection(page, "Device types");
    await row(page, `Smartwatch ${tag}`).getByRole("button", { name: "Deactivate" }).click();
    await row(page, `Smartwatch ${tag}`).getByText("Inactive").waitFor();
    const [{ is_active }] =
      await sql`select is_active from public.repair_device_types where id = ${type.id}`;
    assert.equal(is_active, false);
    await page.context().close();

    const intake = await openDashboard(actors.manager, "/dashboard/care/new");
    await intake.getByLabel("Device category").selectOption(category.id);
    await intake.getByLabel("Device type").locator("option").first().waitFor({ state: "attached" });
    assert.equal(
      await intake.getByLabel("Device type").locator(`option[value="${type.id}"]`).count(),
      0,
    );
    await intake.context().close();
  });

  test("reception cannot open setup", async () => {
    const page = await openDashboard(actors.reception, "/dashboard/care/setup");
    await page.getByRole("heading", { name: "Repairs are not available to you" }).waitFor();
    assert.equal(await sidebar(page).locator(`button[title="Repair setup"]`).count(), 0);
    await page.context().close();
  });
});

describe("team and settings", () => {
  const switchFor = (scope, name) => scope.getByRole("switch", { name });

  test("admins manage Care staff with presets", async () => {
    const recruit = await staff("ui-recruit", { role: "editor" });
    const page = await openDashboard(actors.admin, "/dashboard/care/settings");
    await page.getByRole("heading", { level: 1, name: "Repair settings" }).waitFor();
    const team = page.getByRole("region", { name: "Care team" });
    await team.getByRole("row").filter({ hasText: "Dashboard administrator" }).first().waitFor();

    await team.getByRole("button", { name: "Add staff member" }).click();
    const dialog = page.getByRole("dialog", { name: "Add staff member" });
    await dialog.getByLabel("Dashboard account").selectOption(recruit.user.id);
    await dialog.getByLabel("Display name").fill(`Recruit ${tag}`);
    await dialog.getByLabel("Role").selectOption("technician");
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached" });
    const row = team.getByRole("row").filter({ hasText: `Recruit ${tag}` });
    await row.getByText("Technician").first().waitFor();
    const [saved] =
      await sql`select capabilities, is_active from public.repair_staff where user_id = ${recruit.user.id}`;
    assert.deepEqual(saved, { capabilities: ["care.technician"], is_active: true });

    const before = await openDashboard(recruit, "/dashboard/care");
    await sidebar(before).locator(`button[title="Repairs"]`).waitFor();
    await before.context().close();

    await row.getByRole("button", { name: "Deactivate" }).click();
    await row.getByText("Inactive").waitFor();
    const afterwards = await openDashboard(recruit, "/dashboard/care");
    await afterwards.getByRole("heading", { name: "Repairs are not available to you" }).waitFor();
    assert.equal(await sidebar(afterwards).locator(`button[title="Repairs"]`).count(), 0);
    await afterwards.context().close();
    await page.context().close();
  });

  test("only the staff switch and internal settings are editable", async () => {
    const [{ tracking_secret_ttl_days: ttl }] =
      await sql`select tracking_secret_ttl_days from public.repair_settings where id`;
    const page = await openDashboard(actors.admin, "/dashboard/care/settings");
    const operations = page.getByRole("region", { name: "Operations" });
    const customer = page.getByRole("region", { name: "Customer features" });
    const intakeSwitch = switchFor(operations, "Accept new repairs");
    await intakeSwitch.waitFor();
    assert.equal(await intakeSwitch.getAttribute("aria-checked"), "true");
    for (const name of [
      "Public tracking",
      "Guest repair requests",
      "Customer portal",
      "Pickup and delivery",
    ]) {
      assert.equal(await switchFor(customer, name).isDisabled(), true, name);
    }
    assert.equal(
      await switchFor(customer, "Public tracking").getAttribute("aria-checked"),
      "false",
    );

    await intakeSwitch.click();
    await operations.getByRole("button", { name: "Save settings" }).click();
    await page.getByText("Settings saved.").first().waitFor();
    let [settings] = await sql`select care_enabled from public.repair_settings where id`;
    assert.equal(settings.care_enabled, false);
    const queue = await openDashboard(actors.admin, "/dashboard/care");
    await queue.getByText("Repair intake is switched off.", { exact: false }).waitFor();
    await queue.context().close();

    // Someone else saves first: this page must not overwrite their change.
    await setSettings({ tracking_secret_ttl_days: ttl + 1 });
    await intakeSwitch.click();
    await operations.getByRole("button", { name: "Save settings" }).click();
    await page.getByText("Someone else changed these settings", { exact: false }).first().waitFor();
    await operations
      .getByLabel("Tracking code lifetime (days)")
      .and(page.locator(`[value="${ttl + 1}"]`))
      .waitFor();
    assert.equal(await intakeSwitch.getAttribute("aria-checked"), "false");
    [settings] = await sql`select care_enabled from public.repair_settings where id`;
    assert.equal(settings.care_enabled, false);

    // The first save's toast can still be showing (CI runs this test in under
    // 4 seconds). Wait for it to go, so the next one belongs to this save.
    await waitForToastToClear(page, "Settings saved.");
    await intakeSwitch.click();
    await operations.getByRole("button", { name: "Save settings" }).click();
    await page.getByText("Settings saved.").first().waitFor();
    [settings] = await sql`select care_enabled from public.repair_settings where id`;
    assert.equal(settings.care_enabled, true);
    await setSettings({ tracking_secret_ttl_days: ttl });
    await page.context().close();
  });

  test("editors with Care roles cannot open settings", async () => {
    const page = await openDashboard(actors.manager, "/dashboard/care/settings");
    await page.getByRole("heading", { name: "Repairs are not available to you" }).waitFor();
    assert.equal(await sidebar(page).locator(`button[title="Repair settings"]`).count(), 0);
    await page.context().close();
  });
});

describe("diagnostics and quality checks", () => {
  const assignTo = async (repair, actor) => {
    const { repair: row } = await rpc(actors.admin.client, "care_get_repair", {
      p_repair_id: repair.id,
    });
    await rpc(actors.admin.client, "care_assign_technician", {
      p_repair_id: repair.id,
      p_technician_user_id: actor.user.id,
      p_expected_version: row.version,
    });
  };
  const moveTo = async (repair, toStatus, extra = {}) => {
    const { repair: row } = await rpc(actors.admin.client, "care_get_repair", {
      p_repair_id: repair.id,
    });
    await rpc(actors.admin.client, "care_transition_status", {
      p_repair_id: repair.id,
      p_to_status: toStatus,
      p_expected_version: row.version,
      ...extra,
    });
  };

  test("the technician drafts, edits and submits a diagnosis; finance sees none", async () => {
    const repair = await receivedRepair("Diag Owner", "Battery swells");
    await assignTo(repair, actors.techOne);
    const page = await openRepair(actors.techOne, repair);
    const card = page.getByTestId("care-diagnostics");
    await card.getByText("No diagnosis recorded yet.").waitFor();
    assert.equal(await page.getByTestId("care-quality-checks").count(), 0);

    await card.getByRole("button", { name: "Save draft" }).click();
    await card.getByText("Describe what you found (up to 4,000 characters).").waitFor();
    await card.getByLabel("Findings").fill("Battery swollen, pushing the screen up");
    await card.getByLabel("Show this summary to the customer once submitted").check();
    await card.getByRole("button", { name: "Save draft" }).click();
    await card
      .getByText("Write a short summary (up to 1,000 characters) to show the customer.")
      .waitFor();
    await card
      .getByLabel("Summary for the customer (optional)")
      .fill("The battery needs replacing.");
    await card.getByLabel("Labor estimate in minutes (optional)").fill("40");
    await card.getByRole("button", { name: "Save draft" }).click();
    const list = card.getByRole("list", { name: "Diagnoses" });
    await list.getByText("Draft", { exact: true }).waitFor();

    await list.getByRole("button", { name: "Edit draft" }).click();
    await card.getByLabel("Findings").fill("Battery swollen; frame intact");
    await card.getByRole("button", { name: "Submit diagnosis" }).click();
    await list.getByText("Battery swollen; frame intact").waitFor();
    await list.getByText(/^Submitted · /).waitFor();
    assert.equal(await list.getByRole("button", { name: "Edit draft" }).count(), 0);
    await list.getByText("40 min").waitFor();
    await snap(page, "tech-desktop-en-diagnosis");
    await page.context().close();

    const finance = await staff("ui-finance", { role: "editor" });
    await rpc(actors.admin.client, "care_save_staff", {
      p_user_id: finance.user.id,
      p_display_name: `Finance ${tag}`,
      p_capabilities: ["care.finance"],
      p_is_active: true,
    });
    const financePage = await openRepair(finance, repair);
    assert.equal(await financePage.getByTestId("care-diagnostics").count(), 0);
    assert.equal(
      (await financePage.locator("body").innerText()).includes("Battery swollen"),
      false,
    );
    await financePage.context().close();
  });

  test("a manager records quality checks and ready for pickup waits for a pass", async () => {
    const repair = await receivedRepair("QC Owner", "Speaker crackles");
    await assignTo(repair, actors.techOne);
    await moveTo(repair, "inspection");
    await moveTo(repair, "awaiting_approval");
    await moveTo(repair, "in_repair", { p_reason: "Approved at the counter" });
    await moveTo(repair, "quality_control");

    const techPage = await openRepair(actors.techOne, repair);
    const techCard = techPage.getByTestId("care-quality-checks");
    await techCard
      .getByText("Another manager checks your work before it goes back to the customer.")
      .waitFor();
    assert.equal(await techCard.getByRole("button", { name: "Record check" }).count(), 0);
    await techPage.context().close();

    const page = await openRepair(actors.manager, repair);
    const card = page.getByTestId("care-quality-checks");
    await card.getByText("Ready for pickup needs a passed quality check in this round.").waitFor();
    await page
      .getByText("Record a passed quality check before marking the device ready for pickup.")
      .first()
      .waitFor();

    await card.getByRole("button", { name: "Record check" }).click();
    await card.getByText("Choose pass or fail. A pass cannot include a failed item.").waitFor();
    await card.getByLabel("Failed").check();
    await card.getByLabel("Notes (optional)").fill("Left speaker still crackles");
    await card.getByRole("button", { name: "Record check" }).click();
    const checks = card.getByRole("list", { name: "Quality checks" });
    await checks.getByText("Left speaker still crackles").waitFor();

    await action(page, "Mark ready for pickup").click();
    const dialog = page.getByRole("dialog", { name: "Mark ready for pickup" });
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await dialog
      .getByText("Record a passed quality check before marking the device ready for pickup.")
      .waitFor();
    await dialog.getByRole("button", { name: "Close" }).click();
    await dialog.waitFor({ state: "detached" });

    await card.getByLabel("Passed").check();
    await card.getByRole("button", { name: "Record check" }).click();
    await card
      .getByText("The latest check passed. The device can be marked ready for pickup.")
      .waitFor();
    await snap(page, "manager-desktop-en-quality");
    await action(page, "Mark ready for pickup").click();
    await page
      .getByRole("dialog", { name: "Mark ready for pickup" })
      .getByRole("button", { name: "Confirm" })
      .click();
    await page.locator('header [data-status="ready_for_pickup"]').waitFor();
    assert.equal(await card.getByRole("button", { name: "Record check" }).count(), 0);
    await page.context().close();

    const arabic = await openDashboard(actors.manager, `/dashboard/care/repairs/${repair.id}`, {
      lang: "ar",
      mobile: true,
    });
    await arabic.getByTestId("care-quality-checks").getByText("فحوصات الجودة").waitFor();
    const overflow = await arabic.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(overflow <= 0, `the repair page scrolls sideways by ${overflow}px`);
    await snap(arabic, "manager-mobile-ar-quality");
    await arabic.context().close();
  });
});

describe("attachments", () => {
  const assignTo = async (repair, actor) => {
    const { repair: row } = await rpc(actors.admin.client, "care_get_repair", {
      p_repair_id: repair.id,
    });
    await rpc(actors.admin.client, "care_assign_technician", {
      p_repair_id: repair.id,
      p_technician_user_id: actor.user.id,
      p_expected_version: row.version,
      p_reason: "Shift change",
    });
  };
  const files = (repair) =>
    sql`select id, storage_path, visibility, confirmed_at, archived_at, archive_reason, mime_type
      from private.repair_attachments where repair_request_id = ${repair.id} order by created_at`;

  test("a technician attaches and shares a photo; a manager archives it; finance sees none", async () => {
    const repair = await receivedRepair("Files Owner", "Back glass shattered");
    await assignTo(repair, actors.techOne);
    const page = await openRepair(actors.techOne, repair);
    const storage = await routeCareStorage(page);
    const card = page.getByTestId("care-attachments");
    await card.getByText("No files yet.").waitFor();
    assert.equal(await card.getByRole("button", { name: "Archive" }).count(), 0);

    await card.getByRole("button", { name: "Attach file" }).click();
    await card.getByText("Choose a file to attach.").waitFor();

    // A type the bucket refuses never reaches the server.
    await card.getByLabel("File", { exact: true }).setInputFiles({
      name: "notes.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not a photo"),
    });
    await card.getByLabel("What it shows").selectOption({ label: "Damage" });
    await card.getByRole("button", { name: "Attach file" }).click();
    await card
      .getByText("Use a photo (JPEG, PNG, WebP, HEIC), a video (MP4, WebM, MOV) or a PDF.")
      .waitFor();
    assert.equal((await files(repair)).length, 0);

    await card.getByLabel("File", { exact: true }).setInputFiles({
      name: "cracked-back.png",
      mimeType: "image/png",
      buffer: solidPng(),
    });
    await card.getByLabel("Caption (optional)").fill("Back glass cracked in two places");
    await card.getByRole("button", { name: "Attach file" }).click();
    const row = card.getByTestId("care-attachment");
    await row.getByText("Back glass cracked in two places").waitFor();
    await row.getByText("Staff only").waitFor();
    let [saved] = await files(repair);
    assert.ok(saved.confirmed_at, "the upload was confirmed");
    assert.equal(saved.mime_type, "image/png");
    assert.equal(saved.storage_path, `repairs/${repair.id}/${saved.id}.png`);
    const upload = storage.find((r) => r.method === "POST" && !r.path.startsWith("/object/sign"));
    assert.equal(upload.path, `/object/repair-private/${saved.storage_path}`);
    assert.equal(upload.upsert, "false");

    await row.getByRole("button", { name: "View" }).click();
    const preview = row.getByRole("img", { name: "Back glass cracked in two places" });
    await preview.waitFor();
    assert.equal(await preview.getAttribute("referrerpolicy"), "no-referrer");
    // Quarantine: no sharing until a virus scan marks the file clean.
    await row.getByText("Waiting for a virus scan").waitFor();
    await row
      .getByText("Customers can't see this file until a virus scan marks it clean.")
      .waitFor();
    assert.equal(
      await row.getByRole("button", { name: "Share with the customer" }).isDisabled(),
      true,
    );
    await rpc(service, "care_record_attachment_scan", {
      p_attachment_id: saved.id,
      p_result: "clean",
      p_engine: "test-scanner",
    });
    await page.reload();
    await row.getByText("Virus scan: clean").waitFor();
    await row.getByRole("button", { name: "Share with the customer" }).click();
    await row.getByText("Shared with the customer").waitFor();
    [saved] = await files(repair);
    assert.equal(saved.visibility, "customer");
    await snap(page, "tech-desktop-en-attachments");
    await page.context().close();

    const managerPage = await openRepair(actors.manager, repair);
    await routeCareStorage(managerPage);
    const managerCard = managerPage.getByTestId("care-attachments");
    await managerCard.getByRole("button", { name: "Archive" }).click();
    await managerCard.getByRole("button", { name: "Archive file" }).click();
    await managerCard.getByText("Give a reason of up to 500 characters.").waitFor();
    await managerCard.getByLabel("Why archive this file?").fill("Shows the customer's face");
    await managerCard.getByRole("button", { name: "Archive file" }).click();
    await managerCard.getByText("No files yet.").waitFor();
    [saved] = await files(repair);
    assert.ok(saved.archived_at);
    assert.equal(saved.archive_reason, "Shows the customer's face");
    await managerPage.context().close();

    const finance = await staff("ui-finance-files", { role: "editor" });
    await rpc(actors.admin.client, "care_save_staff", {
      p_user_id: finance.user.id,
      p_display_name: `Finance Files ${tag}`,
      p_capabilities: ["care.finance"],
      p_is_active: true,
    });
    const financePage = await openRepair(finance, repair);
    assert.equal(await financePage.getByTestId("care-attachments").count(), 0);
    await financePage.context().close();
  });

  test("a file whose bytes are not its type is refused and removed", async () => {
    const repair = await receivedRepair("Files Spoof", "Camera blurry");
    await assignTo(repair, actors.techOne);
    const page = await openRepair(actors.techOne, repair);
    await routeCareStorage(page);
    const card = page.getByTestId("care-attachments");
    await card.getByText("No files yet.").waitFor();
    await card.getByLabel("File", { exact: true }).setInputFiles({
      name: "photo.png",
      mimeType: "image/png",
      buffer: Buffer.from("<html><script>alert(1)</script></html>"),
    });
    await card.getByLabel("What it shows").selectOption({ label: "Damage" });
    await card.getByRole("button", { name: "Attach file" }).click();
    await card
      .getByText(
        "The file was refused: its contents are not the type it claims to be. Nothing was kept.",
      )
      .waitFor();
    const [row] = await files(repair);
    assert.equal(row.confirmed_at, null);
    assert.ok(row.archived_at);
    assert.equal(row.archive_reason, "Upload refused: signature_mismatch");
    const [{ n }] =
      await sql`select count(*)::int as n from storage.objects where name = ${row.storage_path}`;
    assert.equal(n, 0, "the stored bytes were removed");
    await card.getByText("No files yet.").waitFor();
    await page.context().close();
  });

  test("another technician's file cannot be opened, and Arabic labels read right", async () => {
    const repair = await receivedRepair("Files Scope", "Charging port loose");
    await assignTo(repair, actors.techOne);
    const prepared = await rpc(actors.techOne.client, "care_prepare_attachment", {
      p_repair_id: repair.id,
      p_payload: {
        kind: "intake",
        mime_type: "image/png",
        size_bytes: 1024,
        file_name: "intake.png",
        caption: "صورة الاستلام",
      },
    });
    // Uploaded by the technician through the emulator's rules: as them.
    const page = await openRepair(actors.techOne, repair, { lang: "ar", mobile: true });
    await routeCareStorage(page);
    await page.evaluate(async (path) => {
      const session = JSON.parse(sessionStorage.getItem("sb-localhost-auth-token"));
      const form = new FormData();
      form.append("", new Blob([new Uint8Array(1024)], { type: "image/png" }), "intake.png");
      const response = await fetch(`/__test-supabase/storage/v1/object/repair-private/${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${session.access_token}`, "x-upsert": "false" },
        body: form,
      });
      if (!response.ok) throw new Error(await response.text());
    }, prepared.storage_path);
    // Recorded as the byte check would (this test is about scope and Arabic).
    await rpc(service, "care_record_attachment_verification", {
      p_attachment_id: prepared.id,
      p_size_bytes: 1024,
      p_sha256: "d".repeat(64),
    });
    await rpc(actors.techOne.client, "care_confirm_attachment", { p_attachment_id: prepared.id });
    await page.reload();
    const card = page.getByTestId("care-attachments");
    await card.getByRole("heading", { name: "المرفقات" }).waitFor();
    const arabicRow = card.getByTestId("care-attachment");
    await arabicRow.getByText("صورة الاستلام").waitFor();
    await arabicRow.getByText("حالة الاستلام").waitFor();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    assert.ok(overflow <= 1, `sideways scroll of ${overflow}px`);
    await snap(page, "tech-phone-ar-attachments");
    await page.context().close();

    // Reassigned away: the storage policy refuses the link.
    await assignTo(repair, actors.techTwo);
    const otherPage = await openRepair(actors.techTwo, repair);
    await routeCareStorage(otherPage);
    const otherCard = otherPage.getByTestId("care-attachments");
    await otherCard.getByRole("button", { name: "View" }).click();
    await otherCard.getByRole("img").waitFor();
    await otherPage.context().close();

    const formerPage = await staffPage(ui.browser, actors.techOne.client);
    await routeCareStorage(formerPage);
    await formerPage.goto(`${BASE_URL}/dashboard/care/repairs/${repair.id}`);
    await formerPage.locator("#dashboard-main").waitFor({ timeout: 90_000 });
    assert.equal(
      (await formerPage.locator("body").innerText()).includes("صورة الاستلام"),
      false,
      "the former technician no longer sees the file",
    );
    const denied = await formerPage.evaluate(async (path) => {
      const session = JSON.parse(sessionStorage.getItem("sb-localhost-auth-token"));
      const response = await fetch(
        `/__test-supabase/storage/v1/object/sign/repair-private/${path}`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${session.access_token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ expiresIn: 60 }),
        },
      );
      return response.status;
    }, prepared.storage_path);
    assert.equal(denied, 400, "no link for a repair they no longer work on");
    await formerPage.context().close();
  });
});

describe("technician scope and Arabic phones", () => {
  test("technicians see only their repairs and actions", async () => {
    const mine = await receivedRepair("Scoped Owner", "Hinge creaks");
    const other = await receivedRepair("Hidden Owner", "Fan is loud");
    const { repair } = await rpc(actors.admin.client, "care_get_repair", { p_repair_id: mine.id });
    await rpc(actors.admin.client, "care_assign_technician", {
      p_repair_id: mine.id,
      p_technician_user_id: actors.techOne.user.id,
      p_expected_version: repair.version,
    });

    const page = await openDashboard(actors.techOne, `/dashboard/care?tab=all&search=${tag}`);
    const rows = page.getByRole("table").getByRole("row");
    await rows.filter({ hasText: mine.reference }).waitFor();
    assert.equal(await rows.filter({ hasText: other.reference }).count(), 0);
    assert.equal(await rows.filter({ hasText: "Hidden Owner" }).count(), 0);
    assert.equal(await page.getByRole("link", { name: "Receive a device" }).count(), 0);
    await page.context().close();

    const hidden = await openDashboard(actors.techOne, `/dashboard/care/repairs/${other.id}`);
    await hidden.getByRole("heading", { level: 1, name: "Repair not found" }).waitFor();
    await hidden.context().close();

    const detail = await openRepair(actors.techOne, mine);
    await action(detail, "Start inspection").waitFor();
    assert.equal(await action(detail, "Cancel repair").count(), 0);
    assert.equal(await detail.getByLabel("Choose a technician").count(), 0);
    assert.equal(await detail.getByRole("region", { name: "Customer tracking" }).count(), 0);
    assert.equal(
      await detail.getByRole("button", { name: "Issue a new tracking code" }).count(),
      0,
    );
    await detail.context().close();
  });

  test("Arabic phone layout has no sideways scrolling", async () => {
    const paths = [
      "/dashboard/care",
      `/dashboard/care/repairs/${ids.received.id}`,
      "/dashboard/care/new",
      "/dashboard/care/setup",
      "/dashboard/care/settings",
    ];
    for (const path of paths) {
      const page = await openDashboard(actors.admin, path, { lang: "ar", mobile: true });
      await page.getByRole("heading", { level: 1 }).first().waitFor();
      await page.waitForLoadState("networkidle").catch(() => undefined);
      const layout = await page.evaluate(() => ({
        dir: document.documentElement.dir,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      }));
      assert.equal(layout.dir, "rtl", path);
      assert.ok(layout.overflow <= 0, `${path} scrolls sideways by ${layout.overflow}px`);
      // Table rows become cards on a phone. A cell squeezed into half a card
      // breaks words such as "iPhone" in the middle, so every cell spans the card.
      if (path === "/dashboard/care" || path.endsWith("/setup") || path.endsWith("/settings")) {
        await page.locator("#dashboard-main tbody tr").first().waitFor();
      }
      const narrowest = await page.evaluate(() =>
        Math.min(
          1,
          ...[...document.querySelectorAll("#dashboard-main tbody tr")].flatMap((row) => {
            const width = row.getBoundingClientRect().width;
            return [...row.querySelectorAll("td")].map(
              (cell) => cell.getBoundingClientRect().width / width,
            );
          }),
        ),
      );
      assert.ok(narrowest > 0.8, `${path} squeezes a card cell to ${Math.round(narrowest * 100)}%`);
      if (path === "/dashboard/care") {
        await page.getByRole("button", { name: "فتح قائمة لوحة التحكم" }).click();
        await sidebar(page).getByText("الصيانة", { exact: true }).first().waitFor();
        await snap(page, "admin-mobile-ar-sidebar-care");
      }
      await page.context().close();
    }
  });
});

async function waitForToastToClear(page, text) {
  const toasts = page.getByText(text, { exact: true });
  for (let waited = 0; waited < 10_000 && (await toasts.count()) > 0; waited += 100) {
    await page.waitForTimeout(100);
  }
  assert.equal(await toasts.count(), 0, `the "${text}" toast did not clear`);
}

async function assertTabCount(tab, count) {
  await tab
    .locator("[data-count]")
    .filter({ hasText: String(count) })
    .waitFor({ timeout: 20_000 });
}
