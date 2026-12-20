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
import { BASE_URL, snap, staffPage, startCareUi } from "./ui-harness.mjs";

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
  [savedSettings] =
    await sql`select care_enabled, guest_submissions_enabled from public.repair_settings where id`;
  await setSettings({ care_enabled: true, guest_submissions_enabled: true });
  const slug = `ui-${tag.toLowerCase()}`;
  [{ id: ids.category }] =
    await sql`insert into public.repair_device_categories (slug, name_en, name_ar)
    values (${slug}, 'Phones', 'هواتف') returning id`;
  [{ id: ids.type }] = await sql`insert into public.repair_device_types
      (category_id, slug, name_en, name_ar, imei_policy)
    values (${ids.category}, ${`${slug}-smartphone`}, 'Smartphone', 'هاتف ذكي', 'optional') returning id`;

  actors.admin = await staff("ui-admin", { role: "admin" });
  actors.editor = await staff("ui-editor", { role: "editor" });
  // Technicians are dashboard editors given Care capabilities by an admin.
  actors.techOne = await staff("ui-tech-one", { role: "editor" });
  actors.techTwo = await staff("ui-tech-two", { role: "editor" });
  for (const [user, name] of [
    [actors.techOne, `Tech One ${tag}`],
    [actors.techTwo, `Tech Two ${tag}`],
  ]) {
    await rpc(actors.admin.client, "care_save_staff", {
      p_user_id: user.user.id,
      p_display_name: name,
      p_capabilities: ["care.technician"],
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

async function assertTabCount(tab, count) {
  await tab
    .locator("[data-count]")
    .filter({ hasText: String(count) })
    .waitFor({ timeout: 20_000 });
}
