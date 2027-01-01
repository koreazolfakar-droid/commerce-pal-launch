// Repairs: the queue and its filters, intake, one repair's steps, setup and
// settings, and the search window, on the sample data. What is sent to the
// server and what a refused save looks like.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const repairId = "00000000-0000-4000-8000-000000003171";
const calls = [];
const refuse = new Set();
let conflict = "";
const fixed = {
  care_add_internal_note: (args) => ({
    id: "note-new",
    author_user_id: null,
    body: args.p_body,
    created_at: new Date().toISOString(),
  }),
  care_save_staff: () => ({}),
  care_save_catalog_entry: () => ({ id: "entry" }),
  care_revoke_tracking_credential: () => null,
  care_update_settings: (args) => ({
    care_enabled: true,
    public_tracking_enabled: false,
    guest_submissions_enabled: false,
    customer_portal_enabled: false,
    pickup_enabled: false,
    reference_prefix: "SCR",
    tracking_secret_ttl_days: 180,
    terms_version: "2026-12",
    updated_at: new Date().toISOString(),
    ...args.p_settings,
    version: args.p_expected_version + 1,
  }),
};

function fixtures(url, request) {
  const rpc = url.pathname.match(/\/rpc\/(care_\w+)$/)?.[1];
  if (!rpc) return dashboardSampleData(url, request);
  const args = request.postDataJSON() ?? {};
  calls.push([rpc, args]);
  if (refuse.delete(rpc)) return { status: 400, json: { message: "care_unexpected" } };
  if (conflict === rpc) {
    conflict = "";
    return { status: 400, json: { message: "care_version_conflict" } };
  }
  if (rpc === "care_transition_status" || rpc === "care_assign_technician") {
    // The server answers with the whole repair again.
    return dashboardSampleData(new URL(url.href.replace(rpc, "care_get_repair")), request);
  }
  if (fixed[rpc]) return { json: fixed[rpc](args) };
  return dashboardSampleData(url, request);
}

const last = (name) => calls.filter(([rpc]) => rpc === name).at(-1)?.[1];
const count = (name) => calls.filter(([rpc]) => rpc === name).length;
const { browser, context } = await createDashboardBrowser({ fixtures });
context.setDefaultTimeout(10_000);
const errors = [];

async function fits(page, where) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  assert.ok(extra <= 0, `${where} scrolls sideways by ${extra}px`);
}

/** Refused first: the dialog stays with its error. Then the same press works. */
async function twice(name, scope, button) {
  refuse.add(name);
  await button.click();
  await scope.getByRole("alert").waitFor();
  const before = count(name);
  await button.click();
  await scope.getByRole("alert").waitFor({ state: "detached" });
  assert.equal(count(name), before + 1, `${name} was sent once`);
}

try {
  await context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });

  // --- The queue -----------------------------------------------------------
  await page.goto(`${origin}/dashboard/care`);
  const rows = page.locator(".sc-table tbody tr");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 4);
  const all = page.getByRole("tab", { name: /^All/ });
  await all.click();
  await page.waitForFunction(() => document.querySelectorAll(".sc-table tbody tr").length === 8);
  assert.equal(await all.getAttribute("aria-selected"), "true");
  assert.equal(await all.locator("[data-count]").innerText(), "8");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Priority").selectOption("urgent");
  await page.waitForFunction(() => document.querySelectorAll(".sc-table tbody tr").length === 1);
  await page.locator('input[type="date"]').first().fill("2026-12-01");
  await page.waitForURL(/priority=urgent.*from=2026-12-01|from=2026-12-01.*priority=urgent/);
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "Sort repairs" }).first().selectOption("priority");
  await page.waitForURL(/sort=priority/);
  await page.getByRole("searchbox", { name: "Search repairs" }).fill("nobody");
  await page.getByText("No repairs match these filters.").waitFor();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".sc-table tbody tr").length === 8);
  refuse.add("care_list_repairs");
  await page.getByRole("button", { name: "Refresh" }).click();
  await page.getByRole("alert").getByRole("button", { name: "Retry" }).click();
  await page.getByRole("alert").waitFor({ state: "detached" });
  await page.getByRole("link", { name: "SCR-2026-0040" }).click();
  await page.getByRole("heading", { level: 1, name: "SCR-2026-0040" }).waitFor();

  // --- One repair ----------------------------------------------------------
  await page.goto(`${origin}/dashboard/care/repairs/${repairId}`);
  await page.locator('header [data-status="in_repair"]').waitFor();
  const steps = page.getByRole("region", { name: "Next steps" });
  assert.equal(await steps.locator(".sc-btn.is-primary").count(), 1, "one main step");
  await steps.getByRole("button").first().click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Message to the customer (optional)").fill("Almost done");
  // A press outside keeps what was typed.
  await page.mouse.click(5, 5);
  assert.equal(
    await dialog.getByLabel("Message to the customer (optional)").inputValue(),
    "Almost done",
  );
  refuse.add("care_transition_status");
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await dialog.getByRole("alert").waitFor();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(last("care_transition_status").p_to_status, "quality_control");
  assert.equal(last("care_transition_status").p_customer_message, "Almost done");

  // A step that needs a reason is not sent without one.
  const before = count("care_transition_status");
  await steps.getByRole("button").last().click();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  await dialog.getByRole("alert").waitFor();
  assert.equal(count("care_transition_status"), before);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });

  const noteForm = page.locator("form").filter({ has: page.getByLabel("New internal note") });
  await noteForm.getByLabel("New internal note").fill("Glue needs an hour.");
  await twice(
    "care_add_internal_note",
    noteForm,
    noteForm.getByRole("button", { name: "Add note" }),
  );
  await page
    .getByRole("list", { name: "Internal notes" })
    .getByText("Glue needs an hour.")
    .waitFor();

  await page.getByRole("button", { name: "Issue a new tracking code" }).click();
  await dialog.getByRole("button", { name: "Confirm" }).click();
  dialog = page.getByRole("dialog", { name: "Tracking code" });
  await dialog.waitFor();
  assert.match(await dialog.locator("[data-secret]").innerText(), /^[A-Z0-9-]{10,}$/);
  await page.mouse.click(5, 5);
  assert.equal(await dialog.count(), 1, "the code is shown once: a press outside keeps it");
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Revoke tracking code" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.equal(last("care_revoke_tracking_credential").p_repair_id, repairId);

  // An unassigned repair, changed elsewhere first: the page says so and reloads.
  await page.goto(`${origin}/dashboard/care/repairs/${repairId.replace(/1$/, "0")}`);
  const technician = page.getByRole("region", { name: "Technician" });
  await technician.getByLabel("Choose a technician").selectOption({ label: "Karim Nassar" });
  conflict = "care_assign_technician";
  const loads = count("care_get_repair");
  await technician.getByRole("button", { name: "Assign" }).click();
  await page.locator(".sc-notice").waitFor();
  assert.ok(count("care_get_repair") > loads, "the latest version is loaded");
  await technician.getByLabel("Choose a technician").selectOption({ label: "Karim Nassar" });
  await technician.getByRole("button", { name: "Assign" }).click();
  await page.locator(".sc-notice").waitFor({ state: "detached" });
  assert.equal(last("care_assign_technician").p_expected_version, 3);

  // --- Intake --------------------------------------------------------------
  await page.goto(`${origin}/dashboard/care/new`);
  await page.getByRole("button", { name: "Receive device" }).click();
  await page.locator(".cr-save").getByRole("alert").waitFor();
  assert.equal(count("care_create_repair_request"), 0);
  assert.equal(await page.getByLabel("Customer name").getAttribute("aria-invalid"), "true");
  await page.getByLabel("Customer name").fill("Rami Haddad");
  await page.getByLabel("Phone", { exact: true }).fill("+961 70 000 101");
  await page.getByLabel("Device category").selectOption({ label: "Phones" });
  await page.getByLabel("Device name").fill("Old phone");
  await page.getByLabel("Storage").selectOption("128 GB");
  await page.getByRole("checkbox", { name: "Screen" }).check();
  await page.getByLabel("Problem description").fill("No sound");
  await page.getByRole("textbox", { name: "Accessories" }).fill("Case");
  await page.getByRole("textbox", { name: "Accessories" }).press("Enter");
  await page.getByRole("textbox", { name: "Accessories" }).fill("Charger");
  await page.getByRole("button", { name: "Add accessory" }).click();
  await page.getByRole("button", { name: "Remove Case" }).click();
  refuse.add("care_create_repair_request");
  await page.getByRole("button", { name: "Receive device" }).click();
  await page.locator(".cr-save").getByRole("alert").waitFor();
  await page.getByRole("button", { name: "Receive device" }).click();
  await page.getByRole("dialog", { name: "Tracking code" }).waitFor();
  const payload = last("care_create_repair_request").p_payload;
  assert.deepEqual(payload.intake.accessories, ["Charger"]);
  assert.deepEqual(payload.device.attributes, { storage: "128 GB", damage: ["Screen"] });
  await page.getByRole("button", { name: "Done" }).click();
  await page.waitForURL(/\/dashboard\/care\/repairs\//);

  // --- Setup ---------------------------------------------------------------
  await page.goto(`${origin}/dashboard/care/setup`);
  await rows.first().waitFor();
  await page.getByRole("tab").first().focus();
  await page.keyboard.press("ArrowRight");
  await page
    .getByRole("columnheader", { name: "IMEI" })
    .or(page.getByText("Smartphone"))
    .first()
    .waitFor();
  await page.getByRole("tab", { name: /^Categories/ }).click();
  await page.getByRole("button", { name: "Add category" }).click();
  dialog = page.getByRole("dialog", { name: "New category" });
  await dialog.getByRole("button", { name: "Save" }).click();
  assert.equal(count("care_save_catalog_entry"), 0);
  await dialog.getByLabel("Name in English").fill("Game consoles");
  await dialog.getByLabel("Name in Arabic").fill("أجهزة ألعاب");
  assert.equal(await dialog.getByLabel("Slug").inputValue(), "game-consoles");
  refuse.add("care_save_catalog_entry");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.getByRole("alert").waitFor();
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(last("care_save_catalog_entry").p_payload.slug, "game-consoles");
  const toggles = count("care_save_catalog_entry");
  await page.getByRole("button", { name: "Deactivate" }).first().click();
  await page.waitForFunction(() => !document.querySelector(".cr-row-actions .animate-spin"));
  assert.equal(count("care_save_catalog_entry"), toggles + 1);

  // --- Settings ------------------------------------------------------------
  await page.goto(`${origin}/dashboard/care/settings`);
  const operations = page.getByRole("region", { name: "Operations" });
  const save = operations.getByRole("button", { name: "Save settings" });
  await save.waitFor();
  assert.ok(await save.isDisabled(), "nothing changed, nothing to save");
  await operations.getByLabel("Tracking code lifetime (days)").fill("90");
  await twice("care_update_settings", operations, save);
  assert.deepEqual(last("care_update_settings").p_settings, { tracking_secret_ttl_days: 90 });
  const team = page.getByRole("region", { name: "Care team" });
  await team.getByRole("button", { name: "Edit" }).first().click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Role").selectOption("manager");
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.ok(last("care_save_staff").p_capabilities.includes("care.manage"));

  // --- Arabic on a phone ---------------------------------------------------
  const phone = await context.newPage();
  phone.on("pageerror", (error) => errors.push(error.message));
  await phone.setViewportSize({ width: 320, height: 720 });
  await phone.addInitScript(() => localStorage.setItem("spacecall-language", "ar"));
  for (const path of ["", "/new", "/setup", "/settings", `/repairs/${repairId}`]) {
    await phone.goto(`${origin}/dashboard/care${path}`);
    await phone.locator(".sc-box").first().waitFor();
    await phone.waitForLoadState("networkidle").catch(() => {});
    await fits(phone, `/dashboard/care${path}`);
  }

  // --- The search window ---------------------------------------------------
  await page.keyboard.press("Control+k");
  const find = page.getByRole("dialog", { name: "Workspace command center" });
  await find.waitFor();
  const box = await find.boundingBox();
  const input = await find.getByRole("combobox").boundingBox();
  assert.ok(input.width > box.width * 0.7, "the search field uses the window's width");
  await page.keyboard.type("anal");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/dashboard\/analytics/);
  await page.keyboard.press("Control+k");
  await find.waitFor();
  await page.keyboard.press("Escape");
  await find.waitFor({ state: "detached" });

  assert.deepEqual(errors, []);
  console.log(
    "Repairs: queue, one repair, intake, setup, settings, phone widths and search passed.",
  );
} finally {
  await browser.close();
}
