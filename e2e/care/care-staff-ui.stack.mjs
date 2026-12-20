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

async function assertTabCount(tab, count) {
  await tab
    .locator("[data-count]")
    .filter({ hasText: String(count) })
    .waitFor({ timeout: 20_000 });
}
