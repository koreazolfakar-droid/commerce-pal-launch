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
import { BASE_URL, customerPage, routeCareFunctions, snap, startCareUi } from "./ui-harness.mjs";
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

async function staffRepair() {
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
      contact,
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
