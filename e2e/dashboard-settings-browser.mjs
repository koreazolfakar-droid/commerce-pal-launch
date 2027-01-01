// Settings and what its list of sections leads to: one draft for the store's own
// sections, the phone's list with a way back, security, team, activity, billing.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const calls = [];
let refuse = "";
const refused = (message) => ({ status: 400, json: { message, msg: message, code: "refused" } });

function fixtures(url, request) {
  const method = request.method();
  const path = url.pathname;
  const note = (name) =>
    calls.push({ name, method, path, search: url.search, body: body(request) });
  if (path.endsWith("/rest/v1/cms_site_settings") && method === "POST") {
    note("settings");
    return refuse === "settings" ? refused("the store did not answer") : { json: [] };
  }
  if (path.endsWith("/rpc/update_billing_settings")) {
    note("billing");
    if (refuse === "billing") return refused("the store did not answer");
    const now = dashboardSampleData(new URL("/rest/v1/rpc/get_billing_settings", url), {
      ...request,
      method: () => "POST",
      postDataJSON: () => ({}),
    });
    const answer = JSON.parse(now.body ?? JSON.stringify(now.json));
    return { json: { ...answer, exchangeRate: body(request).p_settings?.exchangeRate } };
  }
  if (path.includes("/auth/v1/passkeys") && method !== "GET") {
    note("passkey");
    return { json: {} };
  }
  if (path.endsWith("/auth/v1/logout")) {
    note("logout");
    return { status: 204, body: "" };
  }
  if (/\/factors\/[^/]+\/challenge$/.test(path)) {
    note("challenge");
    return { json: { id: "challenge-id", type: "totp", expires_at: Date.now() / 1000 + 300 } };
  }
  if (/\/factors\/[^/]+\/verify$/.test(path)) {
    note("verify");
    return refused("Invalid TOTP code entered");
  }
  return dashboardSampleData(url, request);
}
function body(request) {
  try {
    return request.postDataJSON();
  } catch {
    return null;
  }
}
const made = (name) => calls.filter((call) => call.name === name);

const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
context.setDefaultTimeout(10_000);
const errors = [];
const passed = (name) => console.log(JSON.stringify({ case: name, pass: true }));
const toast = (page, text) => page.locator("[data-sonner-toast]").filter({ hasText: text }).first();
async function open(path, { width = 1440, height = 900, lang = "en" } = {}) {
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width, height });
  await page.addInitScript((value) => {
    if (!sessionStorage.getItem("lang-set")) localStorage.setItem("spacecall-language", value);
    sessionStorage.setItem("lang-set", "1");
  }, lang);
  await page.goto(`${origin}/dashboard/${path}`);
  return page;
}

try {
  // One draft across the sections, Undo, a refused save, then a save.
  {
    const page = await open("settings");
    const name = page.getByRole("textbox", { name: "Store name", exact: true });
    const nav = page.getByRole("navigation", { name: "Settings sections" });
    const save = page.getByRole("button", { name: "Save changes", exact: true });
    await name.waitFor();
    assert.equal(await nav.getByRole("link").count(), 8);
    await save.click();
    await toast(page, "There is nothing to save yet.").waitFor();
    assert.equal(made("settings").length, 0);

    await name.fill("Space Call Test");
    await nav.getByRole("link", { name: "Contact & channels" }).click();
    await page.waitForURL(/section=contact/);
    await page.getByRole("textbox", { name: "City" }).fill("Tripoli");
    await page.getByText("Unsaved changes", { exact: true }).waitFor();
    await page.goBack();
    assert.equal(await name.inputValue(), "Space Call Test", "a section keeps what was typed");

    page.once("dialog", (dialog) => dialog.dismiss());
    await nav.getByRole("link", { name: "Security & sign-in" }).click();
    assert.match(page.url(), /\/dashboard\/settings/, "leaving asks before edits are lost");

    refuse = "settings";
    await save.click();
    await toast(page, "the store did not answer").waitFor();
    assert.equal(await name.inputValue(), "Space Call Test", "a refused save keeps the text");
    refuse = "";
    await save.click();
    await toast(page, "Store settings saved.").waitFor();
    const rows = made("settings").at(-1).body;
    assert.equal(rows.length, 18, "one save covers every section");
    assert.equal(rows.find((row) => row.key === "site_name").value_text, "Space Call Test");
    assert.equal(rows.find((row) => row.key === "city").value_text, "Tripoli");

    await page.getByRole("button", { name: "Red", exact: true }).click();
    assert.equal(await page.getByRole("textbox", { name: "HEX" }).inputValue(), "#dc2626");
    await page.getByRole("textbox", { name: "HEX" }).fill("#12");
    await page.getByRole("alert").getByText("Enter a six-digit HEX color.").waitFor();
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    assert.equal(await page.getByRole("textbox", { name: "HEX" }).inputValue(), "#2563eb");
    await page.getByText("No changes", { exact: true }).waitFor();
    await page.close();
    passed("one draft, undo, refused and accepted save");
  }

  // Phones: the list first, a section as its own page, back, and unsaved edits in view.
  {
    const page = await open("settings", { width: 390, height: 844 });
    const link = page.getByRole("link", { name: "Delivery", exact: true });
    await link.waitFor();
    assert.equal(await page.getByRole("textbox", { name: "Store name" }).isVisible(), false);
    await link.click();
    await page.getByRole("spinbutton", { name: "Fee per order (USD)" }).fill("0");
    await page.getByText("Free Delivery", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Back to settings" }).click();
    await link.waitFor();
    const bar = await page.locator(".sc-set-savebar").boundingBox();
    const menu = await page.locator(".dashboard-mobile-nav").boundingBox();
    assert.ok(bar && bar.y + bar.height <= menu.y + 5, "the save bar stands above the menu");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    const dark = page.getByRole("switch", { name: "Dark mode" });
    await dark.click();
    assert.equal(await dark.getAttribute("aria-checked"), "true");
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains("dark")));
    await dark.click();
    await page.getByRole("button", { name: /^Language/ }).click();
    await page.getByRole("link", { name: "هوية المتجر" }).click();
    await page.getByRole("button", { name: "رفع شعار" }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.goBack();
    await page.getByRole("link", { name: "سجل النشاط" }).waitFor();
    await page.close();
    passed("phone list, section pages, dark mode and language");
  }

  // Security: names, the code asked for before a passkey changes, and sessions.
  {
    const page = await open("security");
    await page.getByRole("button", { name: "Rename passkey" }).first().click();
    await page.getByRole("textbox", { name: "Rename passkey" }).fill("Shop computer");
    await page.keyboard.press("Enter");
    await toast(page, "Passkey renamed.").waitFor();
    assert.equal(made("passkey").at(-1).method, "PATCH");

    await page.getByRole("button", { name: "Add passkey" }).click();
    const dialog = page.getByRole("dialog", { name: "Verify before adding a passkey" });
    const code = dialog.getByRole("textbox", { name: "Authenticator code" });
    const go = dialog.getByRole("button", { name: "Verify & continue" });
    assert.ok(await go.isDisabled());
    await code.fill("12a34 56");
    assert.equal(await code.inputValue(), "123456");
    await go.click();
    await dialog.getByRole("alert").waitFor();
    assert.equal(await code.inputValue(), "", "a refused code is cleared");
    assert.equal(made("verify").length, 1);
    assert.equal(made("passkey").length, 1, "nothing changes without a fresh code");
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });

    page.once("dialog", (question) => question.accept());
    await page.getByRole("button", { name: "Remove passkey" }).first().click();
    const removal = page.getByRole("dialog", { name: "Verify before removing this passkey" });
    await removal.getByRole("button", { name: "Cancel" }).click();
    assert.equal(made("passkey").length, 1);

    page.once("dialog", (question) => question.dismiss());
    await page.getByRole("button", { name: "Sign out all other sessions" }).click();
    assert.equal(made("logout").length, 0, "a refused question signs nobody out");
    page.once("dialog", (question) => question.accept());
    await page.getByRole("button", { name: "Sign out all other sessions" }).click();
    await toast(page, "All other sessions were revoked.").waitFor();
    assert.match(made("logout").at(-1).search, /scope=others/);
    await page.close();
    passed("passkeys and sessions");
  }

  // The team is read only; the log has two sources.
  {
    const page = await open("users");
    const staff = page.getByRole("list", { name: "Staff accounts" });
    await staff.waitFor();
    assert.equal(await staff.getByRole("listitem").count(), 3);
    await page.getByRole("link", { name: "Activity logs", exact: true }).last().click();
    const events = page.getByRole("list", { name: "Events" });
    await events.getByRole("link", { name: "Updated product" }).first().waitFor();
    await page.getByRole("combobox", { name: "Activity source" }).selectOption("cms");
    await events.getByText(/^Published/).waitFor();
    await page.close();
    passed("team and activity");
  }

  // Billing: undo, the question before leaving, a refused save, then a save.
  {
    const page = await open("billing-settings");
    const rate = page.getByRole("textbox", { name: "Exchange rate (1 USD =)" });
    await rate.waitFor();
    const before = await rate.inputValue();
    await rate.fill("90000");
    page.once("dialog", (question) => question.dismiss());
    await page
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("link", { name: "Store identity" })
      .click();
    assert.match(page.url(), /billing-settings/);
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    assert.equal(await rate.inputValue(), before);
    await rate.fill("0");
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await toast(page, "Check the exchange rate and tax rate.").waitFor();
    assert.equal(made("billing").length, 0);
    await rate.fill("90000");
    refuse = "billing";
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll("[data-sonner-toast]").length > 1);
    assert.equal(await rate.inputValue(), "90000", "a refused save keeps the number");
    refuse = "";
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await toast(page, "Billing settings saved.").waitFor();
    await page.getByText("No changes", { exact: true }).waitFor();
    await page.close();
    passed("billing settings");
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
