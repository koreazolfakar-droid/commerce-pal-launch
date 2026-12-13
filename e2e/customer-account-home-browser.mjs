// Browser acceptance for the customer account home (profile sheet).
// Runs against a local dev server with every Supabase call mocked, so it needs
// no credentials and never touches production data.
//
//   BASE_URL=http://127.0.0.1:5173 node e2e/customer-account-home-browser.mjs [screenshot-dir]

import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:5173";
const SHOT_DIR = process.argv[2] || "";
const SUPABASE_REF = "rtwyankpxtffqqrasyzw";
const USER_ID = "00000000-0000-4000-8000-0000000000a1";
const now = Date.now();
const iso = (offsetDays) => new Date(now - offsetDays * 86_400_000).toISOString();

function fakeJwt() {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const exp = Math.floor(now / 1000) + 3600 * 24;
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: USER_ID, role: "authenticated", exp })}.c2lnbmF0dXJl`;
}

const user = {
  id: USER_ID,
  aud: "authenticated",
  role: "authenticated",
  email: "lina.khoury@example.com",
  phone: "",
  created_at: "2026-03-04T10:00:00.000Z",
  app_metadata: { provider: "email" },
  user_metadata: { full_name: "Lina Khoury" },
};

const session = {
  access_token: fakeJwt(),
  refresh_token: "refresh-token",
  token_type: "bearer",
  expires_in: 86_400,
  expires_at: Math.floor(now / 1000) + 86_400,
  user,
};

const address = {
  id: "addr-1",
  user_id: USER_ID,
  nickname: "Home",
  address_type: "apartment",
  formatted_address: "Hamra Street, Beirut",
  area_street: "Hamra Street",
  building_name: "Sahmarani Bldg",
  building_number: "14",
  floor: "3",
  unit: "",
  door_details: "",
  phone: "+961 70 123 456",
  delivery_instructions: "",
  latitude: 33.896,
  longitude: 35.482,
  place_id: "",
  photo_paths: [],
  voice_note_path: "",
  is_default: true,
  is_draft: false,
  draft_step: 3,
};

const previewItem = (n) => ({
  item_id: `item-${n}`,
  product_id: `product-${n}`,
  title: `Product ${n}`,
  quantity: 1,
  image_url: "",
});

const orders = [
  {
    order_id: "order-3",
    order_number: 1043,
    public_order_number: "SC-1043",
    status: "out_for_delivery",
    created_at: iso(0.2),
    total: 412,
    currency: "USD",
    preview_items: [previewItem(1), previewItem(2)],
    item_count: 2,
    status_history: [],
  },
  {
    order_id: "order-2",
    order_number: 1021,
    public_order_number: "SC-1021",
    status: "delivered",
    created_at: iso(18),
    total: 89,
    currency: "USD",
    preview_items: [previewItem(3)],
    item_count: 1,
    status_history: [],
  },
  {
    order_id: "order-1",
    order_number: 1008,
    public_order_number: "SC-1008",
    status: "delivered",
    created_at: iso(40),
    total: 25,
    currency: "USD",
    preview_items: [previewItem(4)],
    item_count: 1,
    status_history: [],
  },
];

const json = (body, status = 200) => ({
  status,
  contentType: "application/json",
  headers: { "access-control-allow-origin": "*" },
  body: JSON.stringify(body),
});

async function mockSupabase(context, { phone = "", unread = 0 } = {}) {
  await context.route(`https://${SUPABASE_REF}.supabase.co/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "OPTIONS") {
      return route.fulfill({
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
        },
      });
    }
    if (url.pathname === "/auth/v1/user") return route.fulfill(json(user));
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204 });
    if (url.pathname === "/functions/v1/customer-pii") {
      const op = request.postDataJSON()?.op;
      if (op === "profile.ensure" || op === "profile.update") {
        return route.fulfill(
          json({
            ok: true,
            profile: { full_name: "Lina Khoury", email: user.email, phone },
          }),
        );
      }
      if (op === "addresses.list") return route.fulfill(json({ ok: true, addresses: [address] }));
      if (op === "addresses.draft") return route.fulfill(json({ ok: true, address: null }));
      return route.fulfill(json({ ok: true }));
    }
    if (url.pathname === "/functions/v1/customer-orders") {
      if (request.postDataJSON()?.action === "items") {
        return route.fulfill(json({ ok: true, items: [] }));
      }
      return route.fulfill(json({ ok: true, orders }));
    }
    if (url.pathname === "/rest/v1/rpc/support_customer_unread") return route.fulfill(json(unread));
    if (url.pathname.startsWith("/rest/v1/")) return route.fulfill(json([]));
    return route.fulfill(json({}));
  });
}

async function seedSession(page, language, { signedIn = true } = {}) {
  await page.addInitScript(
    ({ key, value, language: lang, signedIn: withSession }) => {
      if (withSession) window.localStorage.setItem(key, value);
      window.localStorage.setItem(
        "space-cell-wishlist",
        JSON.stringify({ state: { handles: ["a", "b", "c"] }, version: 0 }),
      );
      window.localStorage.setItem("space-cell-language", lang);
    },
    {
      key: `sb-${SUPABASE_REF}-auth-token`,
      value: JSON.stringify(session),
      language,
      signedIn,
    },
  );
}

async function openAccount(page, language, { sheet = true } = {}) {
  await page.addInitScript(
    ({ key, value, language: lang }) => {
      window.localStorage.setItem(key, value);
      window.localStorage.setItem(
        "space-cell-wishlist",
        JSON.stringify({ state: { handles: ["a", "b", "c"] }, version: 0 }),
      );
      window.localStorage.setItem("space-cell-language", lang);
    },
    {
      key: `sb-${SUPABASE_REF}-auth-token`,
      value: JSON.stringify(session),
      language,
    },
  );
  if (!sheet) {
    // On phones the account is a bottom-bar tab; the header slot is the inbox.
    await page.goto(`${BASE_URL}/account`, { waitUntil: "domcontentloaded" });
    const home = page.getByTestId("customer-account-home");
    await home.waitFor({ timeout: 60_000 });
    return home;
  }
  await page.goto(`${BASE_URL}/help`, { waitUntil: "domcontentloaded" });
  const trigger = page.locator(
    '[data-testid="mobile-customer-account"]:visible, [data-testid="desktop-customer-account"]:visible',
  );
  await trigger.first().waitFor({ timeout: 60_000 });
  // The button switches from "sign in" to the account once the session hydrates.
  await page.waitForTimeout(1500);
  await trigger.first().click();
  const home = page.getByTestId("customer-account-home");
  await home.waitFor({ timeout: 60_000 });
  return home;
}

async function run() {
  if (SHOT_DIR) mkdirSync(SHOT_DIR, { recursive: true });
  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  );
  const scenarios = [
    { name: "mobile-en", language: "en", viewport: { width: 390, height: 844 }, theme: "light" },
    { name: "mobile-ar", language: "ar", viewport: { width: 390, height: 844 }, theme: "light" },
    {
      name: "mobile-ar-dark",
      language: "ar",
      viewport: { width: 390, height: 844 },
      theme: "dark",
    },
    {
      name: "narrow-320-ar",
      language: "ar",
      viewport: { width: 320, height: 720 },
      theme: "light",
    },
    { name: "desktop-en", language: "en", viewport: { width: 1440, height: 1000 }, theme: "light" },
  ];

  for (const scenario of scenarios) {
    const context = await browser.newContext({
      viewport: scenario.viewport,
      deviceScaleFactor: SHOT_DIR ? 2 : 1,
      colorScheme: scenario.theme,
    });
    await mockSupabase(context);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));

    const sheet = scenario.viewport.width >= 1024;
    const home = await openAccount(page, scenario.language, { sheet });
    const ar = scenario.language === "ar";

    // Real counts: three orders, three saved products, one address.
    await assert.doesNotReject(
      home.getByTestId("account-orders-shortcut").getByText("3", { exact: true }).waitFor(),
    );
    await home.getByTestId("account-wishlist-shortcut").getByText("3", { exact: true }).waitFor();
    // The order in progress is surfaced with its public number and a stage bar.
    const current = home.getByTestId("account-current-order");
    await current.getByText("#SC-1043").waitFor();
    assert.equal(await current.getByRole("progressbar").getAttribute("aria-valuenow"), "4");
    // Missing phone produces a concrete nudge rather than an empty field.
    await home
      .getByTestId("account-personal-info")
      .getByText(ar ? "أضف رقم هاتفك" : "Add a phone number", { exact: false })
      .waitFor();
    // Old duplicated entry points are gone.
    assert.equal(await home.getByText("Edit profile", { exact: true }).count(), 0);
    // Preferences are radio groups that show the current value.
    const languageGroup = home.getByRole("radiogroup", { name: ar ? "اللغة" : "Language" });
    assert.equal(
      await languageGroup.getByRole("radio", { checked: true }).textContent(),
      ar ? "العربية" : "English",
    );
    // Keyboard: the theme group is one tab stop; Home/End move and select.
    const themeGroup = home.getByRole("radiogroup", { name: ar ? "المظهر" : "Appearance" });
    const themeRadios = themeGroup.getByRole("radio");
    assert.deepEqual(
      await themeRadios.evaluateAll((nodes) => nodes.map((node) => node.tabIndex)),
      [-1, -1, 0],
    );
    await themeGroup.getByRole("radio", { checked: true }).focus();
    await page.keyboard.press("Home");
    assert.equal(await themeRadios.nth(0).getAttribute("aria-checked"), "true");
    assert.ok(await themeRadios.nth(0).evaluate((node) => node === document.activeElement));
    await page.keyboard.press("End");
    assert.equal(await themeRadios.nth(2).getAttribute("aria-checked"), "true");
    // Help sits right under the orders: one chat button and a WhatsApp icon, no raw number.
    const help = home.getByTestId("account-help");
    await help.getByRole("heading", { name: ar ? "تحتاج مساعدة؟" : "Need help?" }).waitFor();
    assert.equal(await help.getByText(/\+?961\d{6,}/).count(), 0);
    // The current order can be asked about without leaving the account.
    await current.getByTestId("account-current-order-help").waitFor();
    if (sheet) {
      // Accessible dialog name comes from the customer's name.
      await page.getByRole("dialog", { name: "Lina Khoury" }).waitFor();
    }
    // No horizontal overflow.
    const overflow = sheet
      ? await home.evaluate((node) => node.scrollWidth - node.clientWidth)
      : await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
    assert.ok(overflow <= 1, `${scenario.name}: account overflows by ${overflow}px`);

    if (SHOT_DIR) {
      await page.waitForTimeout(400);
      if (sheet) {
        const dialog = page.getByRole("dialog");
        await dialog.screenshot({ path: path.join(SHOT_DIR, `${scenario.name}.png`) });
        await home.evaluate((node) => node.scrollTo(0, node.scrollHeight));
        await page.waitForTimeout(200);
        await dialog.screenshot({ path: path.join(SHOT_DIR, `${scenario.name}-bottom.png`) });
      } else {
        await page.screenshot({ path: path.join(SHOT_DIR, `${scenario.name}.png`) });
        await page.screenshot({
          path: path.join(SHOT_DIR, `${scenario.name}-full.png`),
          fullPage: true,
        });
      }
    }

    // WhatsApp opens the store's number in a new tab.
    const whatsapp = home.getByTestId("account-whatsapp");
    assert.match((await whatsapp.getAttribute("href")) ?? "", /^https:\/\/wa\.me\/\d+\?text=/);
    assert.equal(await whatsapp.getAttribute("target"), "_blank");

    // Choosing a theme in the account updates every other theme control on the page.
    await themeGroup.getByRole("radio", { name: ar ? "داكن" : "Dark" }).click();
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains("dark")));
    const headerToggle = page.locator("header button[aria-pressed]").first();
    if (await headerToggle.count()) {
      assert.equal(await headerToggle.getAttribute("aria-pressed"), "true");
    }
    await themeGroup.getByRole("radio", { name: ar ? "تلقائي" : "Auto" }).click();

    // Personal information: labelled fields, autofill hints, and validation before saving.
    await home.getByTestId("account-personal-info").click();
    const save = page.getByRole("button", { name: ar ? "حفظ الملف الشخصي" : "Save profile" });
    await save.waitFor();
    const email = page.getByLabel(ar ? "البريد الإلكتروني" : "Email", { exact: true });
    assert.equal(await email.getAttribute("autocomplete"), "email");
    await email.fill("lina@");
    let profileWrites = 0;
    page.on("request", (request) => {
      if (request.url().includes("/functions/v1/customer-pii")) {
        if (request.postDataJSON()?.op === "profile.update") profileWrites += 1;
      }
    });
    await save.click();
    assert.equal(await email.getAttribute("aria-invalid"), "true");
    await page.getByText(ar ? "تأكد من البريد الإلكتروني" : "Check the email address").waitFor();
    assert.equal(profileWrites, 0, "invalid email must not be sent");
    await email.fill("lina@example.com");
    await save.click();
    await page.getByText(ar ? "تم حفظ الملف الشخصي." : "Profile saved.").waitFor();
    assert.equal(profileWrites, 1);

    assert.deepEqual(errors, [], `${scenario.name}: page errors`);
    await context.close();
    console.log(`ok ${scenario.name}`);
  }

  // /account as a real page: two columns on desktop, sign-in card for guests.
  for (const pageScenario of [
    { name: "account-page-desktop-ar", language: "ar", viewport: { width: 1440, height: 1000 } },
    { name: "account-page-mobile-en", language: "en", viewport: { width: 390, height: 844 } },
  ]) {
    const context = await browser.newContext({
      viewport: pageScenario.viewport,
      deviceScaleFactor: SHOT_DIR ? 2 : 1,
    });
    await mockSupabase(context);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await seedSession(page, pageScenario.language);
    await page.goto(`${BASE_URL}/account`, { waitUntil: "domcontentloaded" });
    const home = page.getByTestId("customer-account-home");
    await home.waitFor({ timeout: 60_000 });
    assert.equal(await home.getAttribute("data-variant"), "page");
    await page.getByRole("heading", { level: 1, name: "Lina Khoury" }).waitFor();
    await home.getByTestId("account-orders-shortcut").getByText("3", { exact: true }).waitFor();
    const columns = await home.evaluate((node) => getComputedStyle(node).gridTemplateColumns);
    const desktop = pageScenario.viewport.width >= 1024;
    assert.equal(columns.split(" ").length, desktop ? 2 : 1, `${pageScenario.name}: ${columns}`);
    if (SHOT_DIR) {
      await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(SHOT_DIR, `${pageScenario.name}.png`) });
    }
    // "Personal information" opens the edit form straight away; back closes it.
    await home.getByTestId("account-personal-info").click();
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel(pageScenario.language === "ar" ? "الاسم الكامل" : "Full name")
      .waitFor();
    await dialog
      .getByRole("button", { name: pageScenario.language === "ar" ? "السابق" : "Previous" })
      .click();
    await dialog.waitFor({ state: "detached" });
    assert.deepEqual(errors, [], `${pageScenario.name}: page errors`);
    await context.close();
    console.log(`ok ${pageScenario.name}`);
  }

  // Chat has no slot in the mobile bottom bar: from any page the customer taps
  // Account, then "Chat with us".
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await mockSupabase(context);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await seedSession(page, "en");
    await page.goto(`${BASE_URL}/cart`, { waitUntil: "domcontentloaded" });
    const nav = page.getByTestId("bottom-nav");
    await nav.waitFor({ timeout: 60_000 });
    assert.equal(await nav.locator('[data-nav-id="chat"]').count(), 0);
    await nav.locator('[data-nav-id="account"]').click();
    await page.waitForURL(/\/account$/);
    await page.getByTestId("account-support-chat").click({ timeout: 30_000 });
    await page.locator("#store-support-chat[open]").waitFor({ timeout: 15_000 });
    assert.equal(await nav.locator('[data-nav-id="account"]').getAttribute("aria-current"), "page");
    assert.deepEqual(errors, [], "mobile chat from account: page errors");
    await context.close();
    console.log("ok mobile-chat-from-account");
  }

  // A reply waiting from the store shows on the header inbox, the Account tab and the
  // account help card; the header inbox opens the conversation from any page.
  {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await mockSupabase(context, { unread: 2 });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await seedSession(page, "ar");
    await page.goto(`${BASE_URL}/cart`, { waitUntil: "domcontentloaded" });
    const inbox = page.getByTestId("header-support-inbox");
    await inbox.waitFor({ timeout: 60_000 });
    await page.getByTestId("header-support-unread").getByText("2", { exact: true }).waitFor();
    assert.equal(await inbox.getAttribute("aria-label"), "الرسائل، 2 جديدة");
    const accountTab = page.locator('[data-testid="bottom-nav"] [data-nav-id="account"]');
    await accountTab.getByTestId("bottom-nav-account-dot").waitFor();
    assert.match((await accountTab.getAttribute("aria-label")) ?? "", /رسالتان جديدتان/);
    // No duplicate avatar in the header next to the Account tab.
    assert.equal(await page.locator('[data-testid="mobile-customer-account"]:visible').count(), 0);
    await inbox.click();
    const dialog = page.locator("#store-support-chat[open]");
    await dialog.waitFor({ timeout: 15_000 });
    // The newest order in progress is offered as a one-tap topic.
    await dialog.getByTestId("support-welcome-order").getByText("SC-1043").waitFor();
    await dialog.getByTestId("support-welcome-order").click();
    await dialog
      .getByTestId("support-order-draft")
      .getByText("SC-1043", { exact: false })
      .waitFor();
    if (SHOT_DIR) {
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOT_DIR, "chat-order-draft-ar.png") });
    }
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await accountTab.click();
    await page.waitForURL(/\/account$/);
    await page.getByTestId("account-support-unread").getByText("ردّان جديدان").waitFor();
    assert.deepEqual(errors, [], "unread and inbox: page errors");
    await context.close();
    console.log("ok header-inbox-and-unread");
  }

  // Every order screen opens chat with that order attached.
  for (const entry of [
    { name: "account", url: "/account", button: "account-current-order-help" },
    { name: "order-details", url: "/my-orders/order-3", button: "order-help-chat" },
    { name: "my-orders", url: "/my-orders", button: "order-card-help" },
  ]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await mockSupabase(context);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await seedSession(page, "en");
    await page.goto(`${BASE_URL}${entry.url}`, { waitUntil: "domcontentloaded" });
    await page.getByTestId(entry.button).first().waitFor({ timeout: 60_000 });
    if (SHOT_DIR) {
      await page.waitForTimeout(400);
      await page.screenshot({
        path: path.join(SHOT_DIR, `ask-about-order-${entry.name}.png`),
        fullPage: true,
      });
    }
    await page.getByTestId(entry.button).first().click();
    const dialog = page.locator("#store-support-chat[open]");
    await dialog.waitFor({ timeout: 15_000 });
    const draft = dialog.getByTestId("support-order-draft");
    await draft.getByText("SC-1043", { exact: false }).waitFor();
    // Quick questions fill the composer; nothing is sent until the customer taps send.
    await draft.getByRole("button", { name: "Where is my order?" }).click();
    assert.equal(
      await dialog.getByTestId("support-message-input").inputValue(),
      "Where is my order?",
    );
    if (entry.name === "order-details") {
      const whatsapp = page.getByTestId("order-help-whatsapp");
      assert.match(
        decodeURIComponent((await whatsapp.getAttribute("href")) ?? ""),
        /order #SC-1043/,
      );
    }
    assert.deepEqual(errors, [], `${entry.name}: page errors`);
    await context.close();
    console.log(`ok ask-about-order-${entry.name}`);
  }

  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await mockSupabase(context);
    const page = await context.newPage();
    await seedSession(page, "en", { signedIn: false });
    await page.goto(`${BASE_URL}/account`, { waitUntil: "domcontentloaded" });
    const card = page.getByTestId("account-signed-out");
    await card.waitFor({ timeout: 60_000 });
    await card.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("dialog").waitFor();
    await context.close();
    console.log("ok account-page-signed-out");
  }

  await browser.close();
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
