// The store's Care entry points with the build switch on, against the real
// care-public and care-customer handlers on the LOCAL stack.
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/care/care-portal-ui.stack.mjs
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createClient } from "@supabase/supabase-js";

import {
  careCustomerSource,
  carePublicSource,
  loadHandler,
  turnstileStub,
} from "./edge-harness.mjs";
import {
  BASE_URL,
  customerPage,
  routeCareFunctions,
  routeCareStorage,
  snap,
  staffPage,
  startCareUi,
  withEmulatedStorage,
} from "./ui-harness.mjs";
import { CARE_COPY } from "../../src/lib/care/copy.ts";
import { buildCareTrackingLink } from "../../src/lib/care/trackingLink.ts";
import {
  dashboardRole,
  elevateToAal2,
  idem,
  prefix,
  rpc,
  service,
  setSettings,
  signedInUser,
  sql,
  status,
} from "./stack.mjs";

const env = {
  SUPABASE_URL: status.API_URL,
  SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  CARE_TURNSTILE_SECRET_KEY: "local-test-secret",
};
export const handlers = {
  public: loadHandler(carePublicSource, { createClient, env, fetch: turnstileStub("pass").fetch }),
  customer: loadHandler(careCustomerSource, { createClient, env }),
};

const ui = {};
let customer;
const flags = (tracking, guest, portal) =>
  setSettings({
    care_enabled: tracking || guest || portal,
    public_tracking_enabled: tracking,
    guest_submissions_enabled: guest,
    customer_portal_enabled: portal,
  });

before(async () => {
  await sql`delete from public.edge_rate_limits where key like 'care-%'`;
  await flags(false, false, false);
  Object.assign(
    ui,
    await startCareUi({
      env: {
        VITE_CARE_PORTAL_ENABLED: "true",
        VITE_CARE_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
      },
    }),
  );
  customer = await signedInUser("portal-ui");
});

after(async () => {
  await ui.close?.();
  await flags(false, false, false);
  await sql.end({ timeout: 5 });
});

async function openStore({
  signedIn = false,
  mobile = false,
  lang = "en",
  routes = handlers,
} = {}) {
  const page = await customerPage(ui.browser, signedIn ? customer.client : null, { mobile, lang });
  const requests = await routeCareFunctions(page, routes);
  const errors = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  return { page, requests, errors };
}

async function entries(page, { mobile = false } = {}) {
  await page.goto(`${BASE_URL}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  const found = new Set();
  if (!mobile) {
    if (await page.getByTestId("care-entry-header").count()) found.add("header");
    if (await page.getByTestId("care-entry-footer").count()) found.add("footer");
  } else {
    await page.getByRole("button", { name: /menu/i }).first().click();
    await page.waitForTimeout(300);
    if (await page.getByTestId("care-entry-menu").count()) found.add("menu");
    await page.keyboard.press("Escape");
  }
  await page.goto(`${BASE_URL}/account`, { waitUntil: "networkidle" });
  await page.waitForTimeout(600);
  if (await page.getByTestId("care-entry-account").count()) found.add("account");
  await page.goto(`${BASE_URL}/repairs`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  for (const card of ["track", "request", "mine"]) {
    if (await page.getByTestId(`care-hub-${card}`).count()) found.add(`hub-${card}`);
  }
  if (await page.getByTestId("care-unavailable").count()) found.add("unavailable");
  return [...found].sort();
}

test("server flags off hide every entry and direct URLs show the unavailable page", async () => {
  await flags(false, false, false);
  const { page } = await openStore({ signedIn: true });
  assert.deepEqual(await entries(page), ["unavailable"]);
  assert.equal(await page.locator("form").count(), 0);
  await page.context().close();
});

test("each flag shows only its entries", async () => {
  await flags(true, false, false);
  let { page } = await openStore({ signedIn: true });
  assert.deepEqual(await entries(page), ["footer", "header", "hub-track"]);
  await snap(page, "hub-tracking-only-en-1440");
  await page.context().close();

  await flags(false, true, false);
  ({ page } = await openStore());
  assert.deepEqual(await entries(page), ["footer", "header", "hub-request"]);
  await page.context().close();

  await flags(false, false, true);
  ({ page } = await openStore({ signedIn: true }));
  assert.deepEqual(await entries(page), ["account", "footer", "header", "hub-mine", "hub-request"]);
  await page.context().close();
  ({ page } = await openStore({ signedIn: false }));
  assert.deepEqual(
    await entries(page),
    ["footer", "header", "hub-request"],
    "My repairs needs sign-in",
  );
  await page.context().close();

  await flags(true, true, true);
  ({ page } = await openStore({ signedIn: true, mobile: true }));
  assert.deepEqual(await entries(page, { mobile: true }), [
    "account",
    "hub-mine",
    "hub-request",
    "hub-track",
    "menu",
  ]);
  await snap(page, "hub-all-en-390");
  await page.context().close();
});

test("header, menu, footer and account render as today when features fail", async () => {
  await flags(true, true, true);
  const failing = {
    ...handlers,
    public: async (request) =>
      new URL(request.url).pathname.endsWith("/features")
        ? new Response(JSON.stringify({ error: "temporarily_unavailable" }), { status: 503 })
        : handlers.public(request),
  };
  const { page, errors } = await openStore({ signedIn: true, routes: failing });
  assert.deepEqual(await entries(page), ["unavailable"]);
  await page.goto(`${BASE_URL}/account`, { waitUntil: "networkidle" });
  await page.getByTestId("account-orders-shortcut").waitFor();
  assert.deepEqual(
    errors.filter((text) => /care|repair/i.test(text) && !/Failed to load resource/.test(text)),
    [],
  );
  await page.context().close();
});

test("features are fetched once per tab", async () => {
  await flags(true, true, true);
  const { page, requests } = await openStore({ signedIn: true });
  for (const path of ["/", "/shop", "/account"]) {
    await page.goto(`${BASE_URL}${path}`, { waitUntil: "networkidle" });
  }
  const featureCalls = requests.filter((r) => r.url.endsWith("/care-public/features"));
  assert.equal(featureCalls.length, 1, JSON.stringify(requests.map((r) => r.url)));
  await page.context().close();
});

// ---------------------------------------------------------------------------
// Tracking page (Task 9)
// ---------------------------------------------------------------------------

let admin;
let categoryId;
const contact = {
  name: "Rania Haddad",
  phone: "+961 71 234 567",
  email: "rania.haddad@example.test",
};
const imei = "356938035643809";

async function staffRepair(overrides = {}) {
  if (!admin) {
    admin = await signedInUser("care-admin");
    await dashboardRole(admin.user.id, "admin");
    await elevateToAal2(admin.client);
    [{ id: categoryId }] = await sql`
      insert into public.repair_device_categories (slug, name_en, name_ar)
      values (${`${prefix}-ui-phones`}, 'Phones', 'هواتف') returning id`;
  }
  const created = await rpc(admin.client, "care_create_repair_request", {
    p_payload: {
      device: { category_id: categoryId, custom_name: "Galaxy S22", imei },
      contact: { ...contact, ...overrides },
      problem: { description: "Screen flickers" },
    },
    p_idempotency_key: idem(),
  });
  return { id: created.id, reference: created.reference, code: created.tracking_secret };
}

async function moveTo(id, toStatus, extra = {}) {
  const current = await rpc(admin.client, "care_get_repair", { p_repair_id: id });
  await rpc(admin.client, "care_transition_status", {
    p_repair_id: id,
    p_to_status: toStatus,
    p_expected_version: current.repair.version,
    ...extra,
  });
}

const trackStorage = (page) => page.evaluate(() => sessionStorage.getItem("space-call:care-track"));

test("tracking by link never leaves the code in a URL", async () => {
  await flags(true, false, true);
  const repair = await staffRepair();
  const { page, requests } = await openStore({ signedIn: true });
  const consoleText = [];
  page.on("console", (message) => consoleText.push(message.text()));
  const urls = [];
  page.on("request", (request) => urls.push(request.url()));
  await page.goto(buildCareTrackingLink(BASE_URL, repair.reference, repair.code));
  await page.getByTestId("care-track-result").waitFor();
  const location = await page.evaluate(() => ({
    hash: window.location.hash,
    href: window.location.href,
    returnPath: window.location.pathname + window.location.search + window.location.hash,
    state: JSON.stringify(window.history.state),
  }));
  assert.equal(location.hash, "");
  for (const value of [location.href, location.returnPath, location.state]) {
    assert.equal(value.includes(repair.code), false, value);
  }
  assert.equal(
    urls.some((url) => url.includes(repair.code)),
    false,
    "no request URL has the code",
  );
  assert.equal(
    consoleText.some((text) => text.includes(repair.code)),
    false,
    "no log has it",
  );
  assert.equal(requests.filter((r) => r.body.includes(repair.code)).length, 1);
  await snap(page, "track-result-en-1440");
  await page.context().close();
});

test("the tracking page shows no personal data", async () => {
  await flags(true, false, false);
  const repair = await staffRepair();
  const { page } = await openStore();
  await page.goto(buildCareTrackingLink(BASE_URL, repair.reference, repair.code));
  await page.getByTestId("care-track-result").waitFor();
  const text = await page.locator("main, body").first().innerText();
  for (const secret of [contact.name, "234 567", "234567", contact.email, imei]) {
    assert.equal(text.includes(secret), false, `${secret} must not be shown`);
  }
  await page.context().close();
});

test("manual tracking: forgiving input works, any miss shows one message", async () => {
  await flags(true, false, false);
  const repair = await staffRepair();
  const arabicDigits = (value) => value.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]);
  const { page } = await openStore({ mobile: true });
  await page.goto(`${BASE_URL}/repairs/track`, { waitUntil: "networkidle" });
  const form = page.getByTestId("care-track-form");
  await form.getByLabel("Reference").fill(arabicDigits(repair.reference.toLowerCase()));
  await form
    .getByLabel("Tracking code")
    .fill(arabicDigits(repair.code.toLowerCase()).replace(/-/g, " "));
  await form.getByRole("button", { name: "Track" }).click();
  await page.getByTestId("care-track-result").waitFor();
  await snap(page, "track-result-en-390");
  await page.getByRole("button", { name: CARE_COPY.en["track.another"] }).click();
  assert.equal(await trackStorage(page), null);
  const wrong = repair.code.slice(0, -1) + (repair.code.endsWith("A") ? "B" : "A");
  await form.getByLabel("Reference").fill(repair.reference);
  await form.getByLabel("Tracking code").fill(wrong);
  await form.getByRole("button", { name: "Track" }).click();
  await page.getByText(CARE_COPY.en["track.notFound"]).waitFor();
  assert.equal(await trackStorage(page), null);
  await page.context().close();
});

test("an unrepaired device is not shown as fixed", async () => {
  await flags(true, false, false);
  const repair = await staffRepair();
  await moveTo(repair.id, "inspection");
  await moveTo(repair.id, "unrepairable", {
    p_reason: "Board damage",
    p_customer_message: "The main board cannot be repaired.",
  });
  await moveTo(repair.id, "ready_for_pickup");
  for (const lang of ["en", "ar"]) {
    const { page } = await openStore({ lang });
    await page.goto(buildCareTrackingLink(BASE_URL, repair.reference, repair.code));
    await page.getByTestId("care-track-result").waitFor();
    await page.getByText(CARE_COPY[lang]["status.unrepaired_ready"]).first().waitFor();
    assert.equal(await page.getByTestId("care-stage-bar").count(), 0);
    await snap(page, `track-unrepaired-${lang}-1440`);
    await page.context().close();
  }
});

test("signed-in customers can add a tracked repair to their account", async () => {
  const repair = await staffRepair();
  await flags(true, false, false);
  let { page } = await openStore({ signedIn: true });
  await page.goto(buildCareTrackingLink(BASE_URL, repair.reference, repair.code));
  await page.getByTestId("care-track-result").waitFor();
  assert.equal(
    await page.getByRole("button", { name: CARE_COPY.en["track.addToAccount"] }).count(),
    0,
    "no button without the portal",
  );
  await page.context().close();

  await flags(true, false, true);
  ({ page } = await openStore({ signedIn: true }));
  await page.goto(buildCareTrackingLink(BASE_URL, repair.reference, repair.code));
  await page.getByTestId("care-track-result").waitFor();
  await page.getByRole("button", { name: CARE_COPY.en["track.addToAccount"] }).click();
  await page.getByText(CARE_COPY.en["track.added"]).waitFor();
  assert.equal(await trackStorage(page), null);
  const [row] = await sql`
    select customer_user_id from public.repair_requests where id = ${repair.id}`;
  assert.equal(row.customer_user_id, customer.user.id);
  await page.context().close();
});

// ---------------------------------------------------------------------------
// Request wizard (Task 10)
// ---------------------------------------------------------------------------

const wizard = {};

async function seedWizardCatalog() {
  if (wizard.typeId) return;
  const insert = async (table, row) =>
    (await sql`insert into ${sql(table)} ${sql(row)} returning id`)[0].id;
  wizard.root = await insert("repair_device_categories", {
    slug: `${prefix}-home-appliances`,
    name_en: `Home appliances ${prefix}`,
    name_ar: `أجهزة منزلية ${prefix}`,
  });
  wizard.child = await insert("repair_device_categories", {
    slug: `${prefix}-coffee`,
    name_en: "Coffee machines",
    name_ar: "ماكينات القهوة",
    parent_id: wizard.root,
  });
  wizard.typeId = await insert("repair_device_types", {
    category_id: wizard.child,
    slug: `${prefix}-espresso`,
    name_en: "Espresso machine",
    name_ar: "ماكينة إسبريسو",
    imei_policy: "hidden",
    serial_policy: "optional",
  });
  const field = (row) =>
    insert("repair_field_definitions", { label_ar: row.label_en, sort_order: 0, ...row });
  await field({
    category_id: wizard.root,
    key: "power",
    label_en: "Power supply",
    data_type: "select",
    options: sql.json(["220V", "110V"]),
    is_required: true,
    sort_order: 1,
  });
  await field({
    category_id: wizard.child,
    key: "pressure",
    label_en: "Pump pressure (bar)",
    data_type: "number",
    min_value: 1,
    max_value: 20,
    sort_order: 2,
  });
  await field({
    device_type_id: wizard.typeId,
    key: "grinder",
    label_en: "Built-in grinder",
    data_type: "boolean",
    sort_order: 3,
  });
  await field({
    device_type_id: wizard.typeId,
    key: "extras",
    label_en: "Extras",
    data_type: "multiselect",
    options: sql.json(["Milk frother", "Water filter"]),
    sort_order: 4,
  });
}

const draftOf = (page) =>
  page.evaluate(() => {
    const key = Object.keys(sessionStorage).find((k) => k.startsWith("space-call:care-request:"));
    return key ? { key, value: JSON.parse(sessionStorage.getItem(key)) } : null;
  });

async function fillDevice(page) {
  await page
    .getByLabel("Category", { exact: true })
    .selectOption({ label: `Home appliances ${prefix}` });
  await page.getByLabel("Sub-category").selectOption({ label: "Coffee machines" });
  await page.getByLabel("Device type").selectOption({ label: "Espresso machine" });
  await page.getByLabel("Power supply").selectOption("220V");
  await page.getByLabel("Pump pressure (bar)").fill("15");
  await page.getByLabel("Built-in grinder").selectOption("true");
  await page.getByRole("checkbox", { name: "Water filter" }).check();
  await page.getByRole("button", { name: "Next" }).click();
}

async function fillProblemAndContact(page, { name = "Karim Saad" } = {}) {
  await page.getByLabel("What's wrong?").fill("Leaks water from the group head");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Phone number").fill("+961 70 111 222");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel("I agree to the repair terms").check();
}

const submitCalls = (requests) => requests.filter((r) => /"action":"submit"/.test(r.body));

async function startWizard({ signedIn = true, routes = handlers, mobile = false, client } = {}) {
  await seedWizardCatalog();
  const page = await customerPage(ui.browser, signedIn ? (client ?? customer.client) : null, {
    mobile,
  });
  await page.addInitScript(() => {
    window.turnstile = {
      render: (_el, options) => {
        setTimeout(() => options.callback("stub-token"), 50);
        return "stub-widget";
      },
      reset() {},
      remove() {},
    };
    window.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text) => window.__copied.push(text) },
      configurable: true,
    });
  });
  const requests = await routeCareFunctions(page, routes);
  await page.goto(`${BASE_URL}/repairs/new`, { waitUntil: "networkidle" });
  return { page, requests };
}

test("a signed-in customer requests a repair for a non-phone device with nested custom fields", async () => {
  await flags(true, true, true);
  const karim = await signedInUser("wizard-karim");
  const { page, requests } = await startWizard({ client: karim.client });
  await fillDevice(page);
  await fillProblemAndContact(page);
  await snap(page, "wizard-review-en-1440");
  await page.getByRole("button", { name: "Send request" }).click();
  await page.getByTestId("care-request-done").waitFor();
  const done = await page.getByTestId("care-request-done").innerText();
  const reference = done.match(/[A-Z]{2,4}-[0-9A-Z]{4}-[0-9A-Z]{4}/)?.[0];
  assert.ok(reference, done);
  assert.equal(await page.getByTestId("care-request-code").count(), 0, "no code for an account");
  await snap(page, "wizard-done-signed-in-en-1440");
  const [row] = await sql`
    select r.status, r.customer_user_id, d.attributes, d.category_id, d.device_type_id
    from public.repair_requests r join public.repair_devices d on d.id = r.device_id
    where r.reference = ${reference}`;
  assert.equal(row.status, "requested");
  assert.equal(row.customer_user_id, karim.user.id);
  assert.equal(row.device_type_id, wizard.typeId);
  assert.deepEqual(row.attributes, {
    power: "220V",
    pressure: 15,
    grinder: true,
    extras: ["Water filter"],
  });
  assert.equal(submitCalls(requests).length, 1);
  assert.equal(await draftOf(page), null, "the draft is removed after sending");
  await page.context().close();
});

test("a guest request with Turnstile shows the code once and its link tracks it", async () => {
  await flags(true, true, false);
  const { page, requests } = await startWizard({ signedIn: false, mobile: true });
  await fillDevice(page);
  await fillProblemAndContact(page);
  await page.getByRole("button", { name: "Send request" }).click();
  await page.getByTestId("care-request-code").waitFor();
  await snap(page, "wizard-done-guest-en-390");
  const submit = submitCalls(requests)[0];
  assert.match(submit.body, /"turnstile_token":"stub-token"/);
  await page.getByRole("button", { name: "Copy tracking link" }).click();
  const [link] = await page.evaluate(() => window.__copied);
  const url = new URL(link);
  assert.equal(url.pathname, "/repairs/track");
  assert.match(url.hash, /^#ref=.+&code=.+$/);
  const local = `${BASE_URL}${url.pathname}${url.hash}`;
  const fresh = await customerPage(ui.browser, null);
  await routeCareFunctions(fresh, handlers);
  await fresh.goto(local);
  await fresh.getByTestId("care-track-result").waitFor();
  await fresh.context().close();
  await page.context().close();
});

test("a server field error returns to its step and field", async () => {
  await flags(true, true, true);
  const failing = {
    ...handlers,
    customer: async (request) => {
      const body = await request.clone().json();
      if (body.action !== "submit") return handlers.customer(request);
      return new Response(JSON.stringify({ error: "care_attribute_required", field: "grinder" }), {
        status: 422,
        headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
      });
    },
  };
  const { page } = await startWizard({ routes: failing });
  await fillDevice(page);
  await fillProblemAndContact(page);
  await page.getByRole("button", { name: "Send request" }).click();
  const grinder = page.getByLabel("Built-in grinder");
  await grinder.waitFor();
  assert.equal(await grinder.getAttribute("aria-invalid"), "true");
  assert.equal(await grinder.evaluate((el) => el === document.activeElement), true);
  await page.context().close();
});

test("an expired session keeps the draft", async () => {
  await flags(true, true, true);
  let first = true;
  const expiring = {
    ...handlers,
    customer: async (request) => {
      const body = await request.clone().json();
      if (body.action === "submit" && first) {
        first = false;
        return new Response(JSON.stringify({ error: "invalid_session" }), {
          status: 401,
          headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
        });
      }
      return handlers.customer(request);
    },
  };
  const { page } = await startWizard({ routes: expiring });
  await fillDevice(page);
  await fillProblemAndContact(page, { name: "Maya Saliba" });
  await page.getByRole("button", { name: "Send request" }).click();
  await page.getByText(CARE_COPY.en["error.sessionExpired"]).waitFor();
  await page.getByRole("button", { name: CARE_COPY.en["request.signIn"] }).waitFor();
  // Signing in again brings the customer back to the same tab and identity.
  await page.reload({ waitUntil: "networkidle" });
  const draft = await draftOf(page);
  assert.equal(draft.value.draft.contact.name, "Maya Saliba");
  assert.equal(draft.value.draft.device.attributes.power, "220V");
  await page.getByText("Maya Saliba").first().waitFor();
  await page.context().close();
});

test("a 409 offers a new request", async () => {
  await flags(true, true, true);
  const conflicting = {
    ...handlers,
    customer: async (request) => {
      const body = await request.clone().json();
      if (body.action !== "submit") return handlers.customer(request);
      return new Response(JSON.stringify({ error: "idempotency_conflict" }), {
        status: 409,
        headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
      });
    },
  };
  const { page, requests } = await startWizard({ routes: conflicting });
  await fillDevice(page);
  await fillProblemAndContact(page);
  await page.getByRole("button", { name: "Send request" }).click();
  await page.getByText(CARE_COPY.en["request.conflict"]).waitFor();
  const before = (await draftOf(page)).value.idempotencyKey;
  await page.getByRole("button", { name: CARE_COPY.en["request.startOver"] }).click();
  const after = await draftOf(page);
  assert.notEqual(after.value.idempotencyKey, before, "a new key");
  assert.equal(after.value.draft.problem.description, "Leaks water from the group head");
  assert.equal(submitCalls(requests).length, 1);
  await page.context().close();
});

test("signing out clears the draft", async () => {
  await flags(true, true, true);
  const leila = await signedInUser("wizard-leila");
  const { page } = await startWizard({ client: leila.client });
  await fillDevice(page);
  assert.ok(await draftOf(page));
  await page.goto(`${BASE_URL}/account`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Sign out" }).last().click();
  await page.waitForTimeout(800);
  const left = await page.evaluate(
    (id) => sessionStorage.getItem(`space-call:care-request:${id}`),
    leila.user.id,
  );
  assert.equal(left, null);
  await page.context().close();
});

test("signing out forgets a tracking link opened in this tab", async () => {
  // On a shared phone the next person signs in in the same tab; they must not
  // find the previous visitor's reference and code waiting to be linked.
  await flags(true, true, true);
  const rana = await signedInUser("track-rana");
  const page = await customerPage(ui.browser, rana.client);
  await page.goto(`${BASE_URL}/account`, { waitUntil: "networkidle" });
  await page.evaluate(() =>
    sessionStorage.setItem(
      "space-call:care-track",
      JSON.stringify({ reference: "RC-7A3K-9QX2", code: "ABCDEF-GHJKMN-PQRSTV-WXYZ23" }),
    ),
  );
  await page.getByRole("button", { name: "Sign out" }).last().click();
  await page.waitForTimeout(800);
  assert.equal(await trackStorage(page), null);
  await page.context().close();
});

test("a double tap sends one request", async () => {
  await flags(true, true, true);
  const omar = await signedInUser("wizard-omar");
  const { page, requests } = await startWizard({ client: omar.client });
  await fillDevice(page);
  await fillProblemAndContact(page);
  await page.getByRole("button", { name: "Send request" }).dblclick();
  await page.getByTestId("care-request-done").waitFor();
  await page.waitForTimeout(500);
  assert.equal(submitCalls(requests).length, 1);
  await page.context().close();
});

test("refresh after success neither resends nor shows the code", async () => {
  await flags(true, true, false);
  const { page, requests } = await startWizard({ signedIn: false });
  await fillDevice(page);
  await fillProblemAndContact(page);
  await page.getByRole("button", { name: "Send request" }).click();
  const code = (await page.getByTestId("care-request-code").innerText()).trim();
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  assert.equal((await page.locator("body").innerText()).includes(code), false);
  assert.equal(submitCalls(requests).length, 1);
  await page.context().close();
});

test("a deactivated category sends the customer back to step 1 with answers kept", async () => {
  await flags(true, true, true);
  const sami = await signedInUser("wizard-sami");
  const extra = (
    await sql`insert into public.repair_device_categories (slug, name_en, name_ar)
      values (${`${prefix}-fans`}, ${`Fans ${prefix}`}, 'مراوح') returning id`
  )[0].id;
  const { page } = await startWizard({ client: sami.client });
  await page.getByLabel("Category", { exact: true }).selectOption({ label: `Fans ${prefix}` });
  await page.getByLabel("Device name").fill("Ceiling fan");
  await page.getByRole("button", { name: "Next" }).click();
  await fillProblemAndContact(page);
  await sql`update public.repair_device_categories set is_active = false where id = ${extra}`;
  await page.getByRole("button", { name: "Send request" }).click();
  await page.getByLabel("Category", { exact: true }).waitFor();
  await page.getByRole("alert").first().waitFor();
  const draft = await draftOf(page);
  assert.equal(draft.value.step, 1);
  assert.equal(draft.value.draft.problem.description, "Leaks water from the group head");
  assert.equal(draft.value.draft.contact.name, "Karim Saad");
  await page.context().close();
});

// ---------------------------------------------------------------------------
// My repairs (Task 11)
// ---------------------------------------------------------------------------

async function openMine(client, path = "/my-repairs", routes = handlers) {
  const page = await customerPage(ui.browser, client);
  const requests = await routeCareFunctions(page, routes);
  await page.goto(`${BASE_URL}${path}`, { waitUntil: "networkidle" });
  return { page, requests };
}

test("linking a counter repair adds it to My repairs; another customer cannot see or link it", async () => {
  await flags(true, false, true);
  const repair = await staffRepair();
  const nadia = await signedInUser("mine-nadia");
  const { page } = await openMine(nadia.client);
  await page.getByText(CARE_COPY.en["mine.empty"]).waitFor();
  const form = page.getByTestId("care-link-form");
  await form.getByLabel("Reference").fill(repair.reference);
  await form.getByLabel("Tracking code").fill(repair.code);
  await form.getByRole("button", { name: CARE_COPY.en["link.submit"] }).click();
  await page.getByText(CARE_COPY.en["link.done"]).waitFor();
  await page.getByTestId("care-repair-card").filter({ hasText: repair.reference }).waitFor();
  await snap(page, "mine-list-en-1440");
  await page.context().close();

  const other = await signedInUser("mine-other");
  const second = await openMine(other.client, `/my-repairs/${repair.reference}`);
  await second.page.getByText(CARE_COPY.en["mine.notFound"]).waitFor();
  await second.page.goto(`${BASE_URL}/my-repairs`, { waitUntil: "networkidle" });
  const otherForm = second.page.getByTestId("care-link-form");
  await otherForm.getByLabel("Reference").fill(repair.reference);
  await otherForm.getByLabel("Tracking code").fill(repair.code);
  await otherForm.getByRole("button", { name: CARE_COPY.en["link.submit"] }).click();
  await second.page.getByText(CARE_COPY.en["link.notFound"]).waitFor();
  assert.equal(await second.page.getByTestId("care-repair-card").count(), 0);
  await second.page.context().close();
});

test("the detail page shows the contact and identifiers only partly", async () => {
  await flags(true, false, true);
  const repair = await staffRepair();
  const hadi = await signedInUser("mine-hadi");
  await rpc(service, "care_claim_repair_internal", {
    p_user_id: hadi.user.id,
    p_reference: repair.reference,
    p_secret: repair.code,
  });
  for (const mobile of [false, true]) {
    const page = await customerPage(ui.browser, hadi.client, { mobile });
    await routeCareFunctions(page, handlers);
    await page.goto(`${BASE_URL}/my-repairs/${repair.reference}`, { waitUntil: "networkidle" });
    await page.getByTestId("care-owner-details").waitFor();
    const text = await page.locator("body").innerText();
    assert.ok(text.includes("•••567"), "phone ends");
    assert.ok(text.includes("•••3809"), "IMEI ends");
    for (const full of ["234 567", "234567", imei, contact.email]) {
      assert.equal(text.includes(full), false, `${full} must not be shown`);
    }
    await snap(page, `mine-detail-en-${mobile ? 390 : 1440}`);
    await page.context().close();
  }
});

test("the owner sees only the findings the technician shared; tracking shows none", async () => {
  await flags(true, false, true);
  const repair = await staffRepair();
  const owner = await signedInUser("mine-findings");
  await rpc(service, "care_claim_repair_internal", {
    p_user_id: owner.user.id,
    p_reference: repair.reference,
    p_secret: repair.code,
  });
  const shared = "The screen connector was loose; we reseated it.";
  await rpc(admin.client, "care_save_diagnostic", {
    p_repair_id: repair.id,
    p_payload: {
      findings: "Backlight connector loose",
      customer_summary: shared,
      customer_visible: true,
    },
    p_submit: true,
  });
  await rpc(admin.client, "care_save_diagnostic", {
    p_repair_id: repair.id,
    p_payload: {
      kind: "additional",
      findings: "Internal only finding",
      customer_summary: "Hidden summary",
      customer_visible: false,
    },
    p_submit: true,
  });
  const hidden = ["Backlight connector loose", "Internal only finding", "Hidden summary"];
  for (const lang of ["en", "ar"]) {
    const page = await customerPage(ui.browser, owner.client, { lang });
    await routeCareFunctions(page, handlers);
    await page.goto(`${BASE_URL}/my-repairs/${repair.reference}`, { waitUntil: "networkidle" });
    const section = page.getByTestId("care-owner-findings");
    await section.getByRole("heading", { name: CARE_COPY[lang]["mine.findings"] }).waitFor();
    await section.getByText(shared).waitFor();
    await section.getByText(CARE_COPY[lang]["mine.finding.initial"]).waitFor();
    assert.equal(await section.locator("li").count(), 1);
    const text = await page.locator("body").innerText();
    for (const value of hidden) assert.equal(text.includes(value), false, `${value} leaked`);
    await snap(page, `mine-findings-${lang}-1440`);
    await page.context().close();
  }

  const { page } = await openStore({});
  await page.goto(buildCareTrackingLink(BASE_URL, repair.reference, repair.code));
  await page.getByTestId("care-track-result").waitFor();
  const tracked = await page.locator("body").innerText();
  for (const value of [shared, ...hidden]) assert.equal(tracked.includes(value), false, value);
  await page.context().close();
});

test("the owner opens only the files the shop shared; tracking shows none", async () => {
  await flags(true, false, true);
  const repair = await staffRepair();
  const owner = await signedInUser("mine-files");
  await rpc(service, "care_claim_repair_internal", {
    p_user_id: owner.user.id,
    p_reference: repair.reference,
    p_secret: repair.code,
  });
  // Staff attach two photos; the Storage API's insert is done as postgres here.
  // The byte check and a clean virus scan are recorded as the service role
  // would; a file is shared only after both.
  const attach = async (caption, visibility) => {
    const prepared = await rpc(admin.client, "care_prepare_attachment", {
      p_repair_id: repair.id,
      p_payload: {
        kind: "damage",
        mime_type: "image/png",
        size_bytes: 2048,
        file_name: `${visibility}-secret-name.png`,
        caption,
      },
    });
    await sql`insert into storage.objects (bucket_id, name, owner_id, metadata)
      values ('repair-private', ${prepared.storage_path}, ${admin.user.id},
        ${sql.json({ size: 2048, mimetype: "image/png" })})`;
    await rpc(service, "care_record_attachment_verification", {
      p_attachment_id: prepared.id,
      p_size_bytes: 2048,
      p_sha256: "e".repeat(64),
    });
    const confirmed = await rpc(admin.client, "care_confirm_attachment", {
      p_attachment_id: prepared.id,
    });
    if (visibility !== "customer") return confirmed;
    const clean = await rpc(service, "care_record_attachment_scan", {
      p_attachment_id: prepared.id,
      p_result: "clean",
      p_engine: "test-scanner",
    });
    return rpc(admin.client, "care_set_attachment_visibility", {
      p_attachment_id: prepared.id,
      p_visibility: "customer",
      p_expected_version: clean.version,
    });
  };
  const shared = await attach("Your screen before the repair", "customer");
  const internal = await attach("Internal: serial sticker", "internal");
  const routes = {
    ...handlers,
    customer: loadHandler(careCustomerSource, {
      createClient: withEmulatedStorage(createClient),
      env,
    }),
  };

  for (const lang of ["en", "ar"]) {
    const page = await customerPage(ui.browser, owner.client, { lang });
    const requests = await routeCareFunctions(page, routes);
    await routeCareStorage(page);
    await page.goto(`${BASE_URL}/my-repairs/${repair.reference}`, { waitUntil: "networkidle" });
    const section = page.getByTestId("care-owner-files");
    await section.getByRole("heading", { name: CARE_COPY[lang]["mine.files"] }).waitFor();
    assert.equal(await section.getByTestId("care-owner-file").count(), 1);
    await section.getByText("Your screen before the repair").waitFor();
    await section.getByRole("button", { name: CARE_COPY[lang]["mine.file.show"] }).click();
    const image = section.getByRole("img", { name: "Your screen before the repair" });
    await image.waitFor();
    assert.equal(await image.getAttribute("referrerpolicy"), "no-referrer");
    assert.ok((await image.getAttribute("src")).includes("/object/sign/repair-private/"));
    const asked = requests.filter((r) => r.body.includes('"attachment"'));
    assert.equal(asked.length, 1);
    assert.deepEqual(JSON.parse(asked[0].body), {
      action: "attachment",
      reference: repair.reference,
      attachment_id: shared.id,
    });
    const text = await page.locator("body").innerText();
    for (const secret of [
      "Internal: serial sticker",
      "secret-name",
      shared.storage_path,
      internal.id,
    ]) {
      assert.equal(text.includes(secret), false, `${secret} leaked`);
    }
    await snap(page, `mine-files-${lang}-1440`);
    await page.context().close();
  }

  // Asking for the internal file by id answers like a missing one.
  const page = await customerPage(ui.browser, owner.client);
  await routeCareFunctions(page, routes);
  await page.goto(`${BASE_URL}/my-repairs/${repair.reference}`, { waitUntil: "networkidle" });
  const status = await page.evaluate(
    async ([reference, id]) => {
      const session = JSON.parse(sessionStorage.getItem("sb-localhost-auth-token"));
      const response = await fetch("/__test-supabase/functions/v1/care-customer", {
        method: "POST",
        headers: {
          authorization: `Bearer ${session.access_token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "attachment", reference, attachment_id: id }),
      });
      return response.status;
    },
    [repair.reference, internal.id],
  );
  assert.equal(status, 404);
  await page.context().close();

  const { page: tracking } = await openStore({});
  await tracking.goto(buildCareTrackingLink(BASE_URL, repair.reference, repair.code));
  await tracking.getByTestId("care-track-result").waitFor();
  assert.equal(await tracking.getByTestId("care-owner-files").count(), 0);
  const tracked = await tracking.locator("body").innerText();
  assert.equal(tracked.includes("Your screen before the repair"), false);
  await tracking.context().close();
});

test("filters count from the database and load more pages of 20", async () => {
  await flags(true, true, true);
  const many = await signedInUser("mine-many");
  await seedWizardCatalog();
  for (let i = 0; i < 25; i++) {
    await rpc(service, "care_customer_submit_internal", {
      p_user_id: many.user.id,
      p_idempotency_key: idem(),
      p_payload: {
        device: {
          category_id: wizard.child,
          custom_name: `Machine ${i}`,
          attributes: { power: "220V" },
        },
        contact: { name: "Many", phone: "+961 70 000 000" },
        problem: { description: "Broken" },
        terms_accepted: true,
      },
    });
  }
  const { page } = await openMine(many.client);
  await page.getByTestId("care-repair-card").first().waitFor();
  assert.equal(await page.getByTestId("care-repair-card").count(), 20);
  await page.getByRole("button", { name: /All\s*25/ }).waitFor();
  await page.getByRole("button", { name: CARE_COPY.en["mine.loadMore"] }).click();
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="care-repair-card"]').length === 25,
  );
  assert.equal(await page.getByRole("button", { name: CARE_COPY.en["mine.loadMore"] }).count(), 0);
  await page.getByRole("button", { name: /Completed\s*0/ }).click();
  await page.getByText(CARE_COPY.en["mine.empty"]).waitFor();
  await page.context().close();
});

test("the account renders as today when the repairs list fails", async () => {
  await flags(true, true, true);
  const failingList = {
    ...handlers,
    customer: async (request) => {
      const body = await request.clone().json();
      if (body.action === "list") {
        return new Response(JSON.stringify({ error: "temporarily_unavailable" }), {
          status: 503,
          headers: { "content-type": "application/json", "access-control-allow-origin": "*" },
        });
      }
      return handlers.customer(request);
    },
  };
  const { page } = await openMine(customer.client, "/account", failingList);
  await page.getByTestId("account-orders-shortcut").waitFor();
  await page.getByTestId("account-wishlist-shortcut").waitFor();
  await page.waitForTimeout(800);
  assert.equal(await page.getByTestId("care-entry-account").count(), 0);
  await page.context().close();
});

// ---------------------------------------------------------------------------
// Staff tracking-code dialog (Task 12)
// ---------------------------------------------------------------------------

async function staffSecretDialog(repair) {
  const page = await staffPage(ui.browser, admin.client);
  await page.addInitScript(() => {
    window.__opened = [];
    window.open = (...args) => {
      window.__opened.push(args);
      return null;
    };
    window.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text) => window.__copied.push(text) },
      configurable: true,
    });
    // Every frame, the print slip's included.
    window.print = () => window.top.__printed?.push(document.documentElement.outerHTML);
    if (window === window.top) window.__printed = [];
  });
  await page.goto(`${BASE_URL}/dashboard/care/repairs/${repair.id}`);
  await page.locator("#dashboard-main").waitFor({ timeout: 90_000 });
  const tracking = page.getByRole("region", { name: "Customer tracking" });
  await tracking.getByRole("button", { name: "Issue a new tracking code" }).click();
  await page
    .getByRole("dialog", { name: "Issue a new tracking code" })
    .getByRole("button", { name: "Confirm" })
    .click();
  const dialog = page.getByRole("dialog", { name: "Tracking code" });
  const code = (await dialog.locator("[data-secret]").innerText()).trim();
  return { page, dialog, code };
}

test("staff Copy link and WhatsApp give the link and the chat, never the code in a URL", async () => {
  await flags(true, false, false);
  const repair = await staffRepair({ phone: "+961 70 123 456" });
  const { page, dialog, code } = await staffSecretDialog(repair);
  const link = buildCareTrackingLink("https://spacecallapp.store", repair.reference, code);
  await dialog.getByRole("button", { name: "Copy link" }).click();
  assert.deepEqual(await page.evaluate(() => window.__copied), [link]);

  await dialog.getByRole("button", { name: /WhatsApp/ }).click();
  const state = await page.evaluate(() => ({ copied: window.__copied, opened: window.__opened }));
  assert.deepEqual(state.copied, [link, link]);
  assert.equal(state.opened.length, 1);
  assert.equal(state.opened[0][0], "https://wa.me/96170123456");
  assert.match(state.opened[0][2], /noopener/);
  assert.match(state.opened[0][2], /noreferrer/);
  for (const [url] of state.opened) assert.equal(url.includes(code), false);

  const message = await dialog.getByTestId("care-suggested-message").innerText();
  assert.ok(message.includes(repair.reference) && message.includes(link), message);
  await dialog.getByRole("button", { name: "Copy message" }).click();
  assert.equal((await page.evaluate(() => window.__copied)).at(-1), message.trim());

  await dialog.getByRole("button", { name: "Print" }).click();
  await page.waitForFunction(() => window.__printed.length > 0);
  const slip = await page.evaluate(() => window.__printed[0]);
  assert.match(slip, /spacecallapp\.store\/repairs\/track/);
  await snap(page, "staff-secret-tracking-on-en-1440");
  await page.context().close();
});

test("WhatsApp with an unreadable number only copies the link", async () => {
  await flags(true, false, false);
  const repair = await staffRepair({ phone: "12345" });
  const { page, dialog } = await staffSecretDialog(repair);
  await dialog.getByRole("button", { name: /WhatsApp/ }).click();
  await dialog.getByText("Open the customer's chat in WhatsApp and paste it.").waitFor();
  assert.deepEqual(await page.evaluate(() => window.__opened), []);
  assert.equal((await page.evaluate(() => window.__copied)).length, 1);
  await page.context().close();
});

test("the dialog says online tracking is off", async () => {
  await flags(false, false, true);
  await setSettings({ care_enabled: true });
  const repair = await staffRepair();
  const { page, dialog } = await staffSecretDialog(repair);
  await dialog.getByText("Online tracking is off.").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Copy link" }).count(), 0);
  assert.equal(await dialog.getByRole("button", { name: /WhatsApp/ }).count(), 0);
  await dialog.getByRole("button", { name: "Print" }).click();
  await page.waitForFunction(() => window.__printed.length > 0);
  assert.doesNotMatch(await page.evaluate(() => window.__printed[0]), /repairs\/track/);
  await page.context().close();
});

// ---------------------------------------------------------------------------
// Quality (Task 13)
// ---------------------------------------------------------------------------

test("Care pages work in both languages on phones and desktops", async () => {
  await flags(true, true, true);
  await seedWizardCatalog();
  const longName = `${"مكيّف هواء بغرفة الجلوس 🌀❄️ ".repeat(6)}`.slice(0, 160);
  const owner = await signedInUser("quality");
  const created = await rpc(service, "care_customer_submit_internal", {
    p_user_id: owner.user.id,
    p_idempotency_key: idem(),
    p_payload: {
      device: { category_id: wizard.child, custom_name: longName, attributes: { power: "220V" } },
      contact: { name: "Quality", phone: "+961 70 999 888" },
      problem: { description: `${"وصف طويل للمشكلة مع رموز 🔧 ".repeat(20)}` },
      terms_accepted: true,
    },
  });
  const tracked = await staffRepair();

  const unlabelled = (page) =>
    page.evaluate(() =>
      [...document.querySelectorAll("main input, main select, main textarea")]
        .filter((el) => el.type !== "hidden" && el.offsetParent !== null)
        .filter((el) => {
          const labelled =
            el.getAttribute("aria-label") ||
            el.getAttribute("aria-labelledby") ||
            el.closest("label") ||
            (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
          return !labelled;
        })
        .map((el) => el.outerHTML.slice(0, 120)),
    );
  const overflow = (page) =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  for (const lang of ["en", "ar"]) {
    for (const mobile of [true, false]) {
      const size = mobile ? 390 : 1440;
      const page = await customerPage(ui.browser, owner.client, { lang, mobile });
      await routeCareFunctions(page, handlers);
      const hydration = [];
      page.on("console", (message) => {
        if (/hydrat/i.test(message.text())) hydration.push(message.text());
      });
      const visit = async (path, ready, name) => {
        await page.goto(`${BASE_URL}${path}`, { waitUntil: "networkidle" });
        await ready();
        await page.waitForTimeout(300);
        assert.ok((await overflow(page)) <= 0, `${name} ${lang} ${size} overflows`);
        assert.deepEqual(await unlabelled(page), [], `${name} ${lang} ${size} labels`);
        await snap(page, `quality-${name}-${lang}-${size}`);
      };
      await visit("/repairs", () => page.getByTestId("care-hub-track").waitFor(), "hub");
      await visit(
        `/my-repairs/${created.reference}`,
        () => page.getByTestId("care-owner-details").waitFor(),
        "detail",
      );
      await visit(
        "/my-repairs",
        () => page.getByTestId("care-repair-card").first().waitFor(),
        "mine",
      );
      await page.goto(`${BASE_URL}/repairs/track`, { waitUntil: "networkidle" });
      await page.evaluate(
        (pair) => sessionStorage.setItem("space-call:care-track", JSON.stringify(pair)),
        { reference: tracked.reference, code: tracked.code },
      );
      await visit("/repairs/track", () => page.getByTestId("care-track-result").waitFor(), "track");

      await visit("/repairs/new", () => page.locator("form select").first().waitFor(), "wizard-1");
      // Keyboard: from the first field, Tab reaches Next.
      await page.locator("form select").first().focus();
      let reached = false;
      for (let i = 0; i < 25 && !reached; i++) {
        await page.keyboard.press("Tab");
        reached = await page.evaluate(
          () => document.activeElement?.getAttribute("type") === "submit",
        );
      }
      assert.ok(reached, `Tab reaches Next (${lang} ${size})`);
      await page.getByLabel(lang === "ar" ? "الفئة" : "Category", { exact: true }).selectOption({
        label: lang === "ar" ? `أجهزة منزلية ${prefix}` : `Home appliances ${prefix}`,
      });
      await page
        .getByLabel(lang === "ar" ? "الفئة الفرعية" : "Sub-category")
        .selectOption({ label: lang === "ar" ? "ماكينات القهوة" : "Coffee machines" });
      await page.getByLabel(lang === "ar" ? "اسم الجهاز" : "Device name").fill(longName);
      await page.waitForTimeout(200);
      assert.ok((await overflow(page)) <= 0, `wizard long name ${lang} ${size}`);
      await snap(page, `quality-wizard-1-long-${lang}-${size}`);
      assert.deepEqual(hydration, [], `hydration ${lang} ${size}`);
      await page.context().close();
    }
  }
});
