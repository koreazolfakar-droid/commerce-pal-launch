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
import { setSettings, signedInUser, sql, status } from "./stack.mjs";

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
