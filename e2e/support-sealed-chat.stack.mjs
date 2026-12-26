// Sealed chats end to end in real browsers against the LOCAL stack: the owner's setup, moving old
// messages, a conversation, search, notes, the access record, and the Worker being unreachable.
//   node e2e/helpers/prepare-commerce-stack.mjs && node --test e2e/support-sealed-chat.stack.mjs
import assert from "node:assert/strict";
import { devices } from "@playwright/test";
import { after, before, test } from "node:test";

import { BASE_URL, customerPage, snap, staffPage, startCareUi } from "./care/ui-harness.mjs";
import { dashboardRole, elevateToAal2, prefix, rpc, signedInUser, sql } from "./care/stack.mjs";
import { newMasterKey } from "../src/lib/supportSeal.ts";

const wait = 25_000;
let ui, admin, buyer, second, masterKey;
const say = (user, sender, body, customer = user) =>
  rpc(user.client, "send_store_support_message", {
    p_customer_id: customer.user.id,
    p_sender: sender,
    p_body: body,
  });
const inbox = (page) => page.goto(`${BASE_URL}/dashboard/messages?customer=${buyer.user.id}`);
const text = (page, value) => page.getByRole("log").getByText(value, { exact: true });
const seal = (page) => page.getByTestId("support-seal-open");
const unsealed = async () =>
  (
    await sql`select count(*)::int as n from public.store_support_messages where get_byte(body_ciphertext,0) <> 1`
  )[0].n;

/** The site's server, as it runs in production: with the service key and maybe a master key. */
const start = (master = "", previous = "") =>
  startCareUi({
    env: {
      SUPPORT_CHAT_MASTER_KEY: master,
      SUPPORT_CHAT_MASTER_KEY_PREVIOUS: previous,
    },
  });
const restart = async (...keys) => {
  await ui.close();
  ui = await start(...keys);
};
const sealing = async () =>
  (await sql`select enabled from private.support_sealed_settings`)[0].enabled;
const moved = (page) =>
  page.waitForFunction(
    () => {
      const [done, all] = document
        .querySelector('[data-testid="support-seal-count"]')
        .textContent.split("/");
      return Number(all) > 0 && Number(done) === Number(all);
    },
    null,
    // Two failed tries, 15 seconds apart, come first in one test.
    { timeout: 60_000 },
  );

/** Everything a page exchanged with the database, and how often it called the Worker. */
function watch(page) {
  const seen = { database: [], requests: [], worker: 0, errors: [], failed: [] };
  page.on("pageerror", (error) => seen.errors.push(error.message));
  page.on("request", (request) => {
    if (request.url().includes("/api/support-chat")) seen.worker++;
    else if (request.url().includes("/__test-supabase/rest/")) {
      seen.database.push(request.postData() ?? "");
      seen.requests.push(request.postData() ?? "");
    }
  });
  page.on("response", async (response) => {
    // Attachments are not installed on the local stack: the page asks and gets a 404.
    const chat = /support(?!_media)/.test(response.url());
    if (chat && response.status() >= 400)
      seen.failed.push(`${response.status()} ${response.url()}`);
    if (response.url().includes("/__test-supabase/rest/"))
      seen.database.push(await response.text().catch(() => ""));
  });
  return seen;
}

before(async () => {
  await sql`update private.support_thread_settings set enabled = true`;
  admin = await signedInUser("seal-admin");
  await dashboardRole(admin.user.id, "admin");
  await elevateToAal2(admin.client);
  buyer = await signedInUser("seal-buyer");
  second = await signedInUser("seal-second");
  for (const [user, name] of [
    [buyer, "زبون تجريبي"],
    [second, "زبون آخر"],
  ])
    await sql`insert into public.store_customer_profiles(user_id,full_name,phone) values(${user.user.id},${name},'+961 70 000 001')
      on conflict (user_id) do update set full_name = excluded.full_name`;
  await say(second, "customer", "شكراً، وصل الطلب");
  await say(buyer, "customer", "مرحبا، بدي أسأل عن آيفون");
  await say(admin, "support", "أهلاً، تفضل كيف منساعدك؟", buyer);
});
after(async () => {
  await ui?.close();
  // Other tests of this stack send to the database directly, which protection refuses.
  await sql`update private.support_sealed_settings set enabled = false`;
  await sql.end();
});

test("without a key at the Worker nothing changes, and the owner can create one", async () => {
  ui = await start();
  const page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(page);
  await text(page, "مرحبا، بدي أسأل عن آيفون").waitFor({ timeout: 90_000 });
  // Protection is off: a message goes through the site's server all the same.
  const seen = watch(page);
  const plain = `قبل الحماية ${prefix}`;
  await page.getByTestId("support-message-input").fill(plain);
  await page.getByTestId("support-message-send").click();
  await text(page, plain).waitFor({ timeout: wait });
  await page.waitForTimeout(1500);
  assert.ok(seen.worker >= 1);
  assert.ok(!seen.requests.join("\n").includes(plain), "the page sent text to the database");
  assert.deepEqual([seen.failed, seen.errors], [[], []]);
  await seal(page).click();
  await snap(page, "seal-1-start");
  await page.getByRole("button", { name: "إنشاء مفتاح" }).click();
  masterKey = await page.getByTestId("support-seal-key").textContent();
  assert.match(masterKey, /^[A-Za-z0-9+/]{43}=$/);
  await page.getByRole("button", { name: "حطيته، تأكد" }).click();
  await page.getByTestId("support-seal-key").waitFor();
  assert.equal(await page.getByTestId("support-seal-backup").count(), 0);
  assert.equal(await sealing(), false);
  await ui.close();
});

test("the backup is checked before sealing starts, then older messages are moved", async () => {
  ui = await start(masterKey);
  const page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(page);
  await seal(page).click({ timeout: 90_000 });
  const backup = page.getByTestId("support-seal-backup");
  // Moving older messages fails at first, and must continue without anyone touching the page.
  let failures = 0;
  await page.route("**/api/support-chat", (route) =>
    route.request().postDataJSON().action === "upkeep" && failures++ < 2
      ? route.fulfill({ status: 503, json: { code: "SEAL_DATABASE", message: "down" } })
      : route.fallback(),
  );
  await backup.fill(Buffer.alloc(32, 7).toString("base64"));
  await page.getByTestId("support-seal-enable").click();
  await page.getByText("ما تغيّر شي", { exact: false }).waitFor({ timeout: wait });
  await snap(page, "seal-2-backup");
  assert.equal(await sealing(), false);
  await backup.fill(masterKey);
  await page.getByTestId("support-seal-enable").click();
  await page.getByTestId("support-seal-enabled").waitFor({ timeout: wait });
  await moved(page);
  await snap(page, "seal-3-enabled");
  assert.equal(await unsealed(), 0);
  assert.ok(failures > 2, "the first tries failed");
  await page.keyboard.press("Escape");
  await text(page, "مرحبا، بدي أسأل عن آيفون").waitFor({ timeout: wait });
  await page.context().close();
});

test("a conversation works as before and the database never carries its text", async () => {
  const customer = await customerPage(ui.browser, buyer.client, { lang: "ar", mobile: true });
  const staff = await staffPage(ui.browser, admin.client, { lang: "ar" });
  const [customerSeen, staffSeen] = [watch(customer), watch(staff)];
  await customer.goto(`${BASE_URL}/contact`);
  await customer.getByTestId("contact-support-chat").click({ timeout: 90_000 });
  await text(customer, "أهلاً، تفضل كيف منساعدك؟").waitFor({ timeout: wait });
  await inbox(staff);
  await text(staff, "مرحبا، بدي أسأل عن آيفون").waitFor({ timeout: wait });

  const question = `كم سعر البطارية؟ ${prefix}`;
  const answer = `السعر عشرين دولار ${prefix}`;
  await customer.getByTestId("support-message-input").fill(question);
  await customer.getByTestId("support-message-send").click();
  await text(staff, question).waitFor({ timeout: wait });
  await staff.getByTestId("support-message-input").fill(answer);
  await staff.getByTestId("support-message-send").click();
  await text(customer, answer).waitFor({ timeout: wait });
  await customer.waitForTimeout(1500);
  await snap(customer, "seal-4-customer");
  await snap(staff, "seal-4-staff");

  // The inbox shows both chats with their opened last messages.
  for (const [user, last] of [
    [buyer, answer],
    [second, "شكراً، وصل الطلب"],
  ])
    await staff
      .locator(`[data-support-row="${user.user.id}"]`)
      .getByText(last)
      .waitFor({ timeout: 15_000 });
  assert.deepEqual([...customerSeen.failed, ...staffSeen.failed], []);

  assert.equal(await unsealed(), 0);
  for (const seen of [customerSeen, staffSeen]) {
    const traffic = seen.database.join("\n");
    assert.ok(traffic.length > 1000);
    for (const value of [question, answer, "مرحبا، بدي أسأل عن آيفون"])
      assert.ok(!traffic.includes(value), "readable text travelled to or from the database");
    assert.deepEqual(seen.errors, []);
  }

  // Open chats poll the database every few seconds; the Worker must not be asked again.
  const calls = [customerSeen.worker, staffSeen.worker];
  await customer.waitForTimeout(12_000);
  assert.deepEqual([customerSeen.worker, staffSeen.worker], calls);
  await customer.context().close();
  await staff.context().close();
});

test("search, notes and the access record work on sealed chats", async () => {
  const page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(page);
  await page.getByRole("textbox", { name: "بحث في المحادثات" }).fill("البطارية");
  const row = (user) => page.locator(`[data-support-row="${user.user.id}"]`);
  await row(second).waitFor({ state: "detached", timeout: wait });
  await row(buyer).waitFor({ timeout: wait });
  await snap(page, "seal-5-search");
  await page.getByTestId("support-profile-toggle").click();
  const note = page.getByRole("textbox", { name: "ملاحظة داخلية (للإدارة فقط)" });
  await note.fill("زبون مميز");
  await page.getByRole("button", { name: "حفظ الملاحظة" }).click();
  await page.getByText("تم الحفظ", { exact: true }).waitFor({ timeout: wait });
  assert.equal(await note.inputValue(), "زبون مميز");
  const [saved] =
    await sql`select get_byte(note_ciphertext,0) as format from private.support_inbox_preferences where customer_id = ${buyer.user.id}`;
  assert.equal(saved.format, 1);
  const log = page.getByTestId("support-access-log");
  await log.locator("summary").click();
  await log.getByText(admin.user.email).first().waitFor({ timeout: wait });
  await log.scrollIntoViewIfNeeded();
  await snap(page, "seal-6-log");
  await page.context().close();
});

test("when the Worker is unreachable the chat says so and recovers by itself", async () => {
  const page = await customerPage(ui.browser, buyer.client, { lang: "ar", mobile: true });
  const seen = watch(page);
  await page.route("**/api/support-chat", (route) => route.abort());
  await page.goto(`${BASE_URL}/contact`);
  await page.getByTestId("contact-support-chat").click({ timeout: 90_000 });
  await page.getByTestId("support-message-unavailable").first().waitFor({ timeout: wait });
  await snap(page, "seal-7-unavailable");
  await page.unroute("**/api/support-chat");
  await text(page, "مرحبا، بدي أسأل عن آيفون").waitFor({ timeout: wait });
  assert.deepEqual(seen.errors, []);
  await page.context().close();
});

test("a tab that was open before protection was turned on never sends text to the database", async () => {
  const staff = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(staff);
  await seal(staff).click({ timeout: 90_000 });
  await staff.getByText("إيقاف الحماية…").click();
  await staff.getByRole("button", { name: "إيقاف الحماية", exact: true }).click();
  await staff.getByTestId("support-seal-setup").waitFor({ timeout: wait });
  assert.equal(await sealing(), false);

  const page = await customerPage(ui.browser, buyer.client, { lang: "ar", mobile: true });
  const seen = watch(page);
  await page.goto(`${BASE_URL}/contact`);
  await page.getByTestId("contact-support-chat").click({ timeout: 90_000 });
  const say = async (value) => {
    await page.getByTestId("support-message-input").fill(value);
    await page.getByTestId("support-message-send").click();
    await text(page, value).waitFor({ timeout: wait });
  };
  await say(`والحماية مطفية ${prefix}`);
  await page.waitForTimeout(2000);
  await staff.getByTestId("support-seal-backup").fill(masterKey);
  await staff.getByTestId("support-seal-enable").click();
  await staff.getByTestId("support-seal-enabled").waitFor({ timeout: wait });
  const secret = `بعد التشغيل فوراً ${prefix}`;
  await say(secret);
  await text(page, secret).waitFor({ timeout: wait });
  await page.waitForTimeout(2500);
  assert.ok(!seen.requests.join("\n").includes(prefix));
  assert.deepEqual(seen.errors, []);
  const [last] =
    await sql`select get_byte(body_ciphertext,0) as format from public.store_support_messages where customer_id = ${buyer.user.id} order by created_at desc limit 1`;
  assert.equal(last.format, 1);
  await page.context().close();
  await staff.context().close();
});

test("with the key missing the owner can still turn protection off, and chats go on", async () => {
  await restart("");
  const page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(page);
  await seal(page).click({ timeout: 90_000 });
  await page.getByText("المفتاح ناقص من Cloudflare", { exact: false }).waitFor({ timeout: wait });
  await snap(page, "seal-8-missing");
  await page.getByText("إيقاف الحماية…").click();
  await page.getByRole("button", { name: "إيقاف الحماية", exact: true }).click();
  await page
    .getByRole("button", { name: "إيقاف الحماية", exact: true })
    .waitFor({ state: "detached", timeout: wait });
  assert.equal(await sealing(), false);
  await page.keyboard.press("Escape");
  const value = `بدون مفتاح ${prefix}`;
  await page.getByTestId("support-message-input").fill(value);
  await page.getByTestId("support-message-send").click();
  await text(page, value).waitFor({ timeout: wait });
  await page.context().close();
});

test("a lost key needs a clear confirmation, and putting it back opens everything again", async () => {
  const next = newMasterKey();
  await restart(next);
  let page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(page);
  await seal(page).click({ timeout: 90_000 });
  await page.getByTestId("support-seal-backup").fill(next);
  await page.getByTestId("support-seal-enable").click();
  const lost = page.getByTestId("support-seal-lost");
  await lost.waitFor({ timeout: wait });
  await snap(page, "seal-9-lost");
  assert.equal(await sealing(), false);
  await lost.check();
  await page.getByTestId("support-seal-enable").click();
  await page.getByTestId("support-seal-enabled").waitFor({ timeout: wait });
  await page.getByTestId("support-seal-missing").waitFor({ timeout: wait });
  await page.keyboard.press("Escape");
  const value = `مفتاح جديد ${prefix}`;
  await page.getByTestId("support-message-input").fill(value);
  await page.getByTestId("support-message-send").click();
  await text(page, value).waitFor({ timeout: wait });
  await page.getByTestId("support-message-unavailable").first().waitFor({ timeout: wait });
  await page.context().close();

  await restart(next, masterKey);
  page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(page);
  await text(page, "مرحبا، بدي أسأل عن آيفون").waitFor({ timeout: 90_000 });
  await text(page, value).waitFor({ timeout: wait });
  await page.context().close();
});

test("a server that the database does not trust is reported to the owner", async () => {
  const page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await page.route("**/api/support-chat", (route) =>
    route.fulfill({ status: 503, json: { code: "SEAL_PROOF", message: "refused" } }),
  );
  await inbox(page);
  await seal(page).click({ timeout: 90_000 });
  await page.getByTestId("support-seal-unreachable").waitFor({ timeout: wait });
  await page.unroute("**/api/support-chat");
  await page.getByRole("button", { name: "جرّب مرة تانية" }).click();
  await page.getByTestId("support-seal-enabled").waitFor({ timeout: wait });
  await page.context().close();
});

// The Android app is a Trusted Web Activity: Chrome shows the site itself, opened like this.
test("the chat works as the Android app opens it, also after the phone was offline", async () => {
  const { defaultBrowserType, ...device } = devices["Pixel 7"];
  assert.equal(defaultBrowserType, "chromium");
  const page = await customerPage(ui.browser, buyer.client, { lang: "ar", device });
  const seen = watch(page);
  await page.goto(`${BASE_URL}/?source=android-app`, {
    referer: "android-app://store.spacecallapp.app/",
  });
  await page.goto(`${BASE_URL}/contact`);
  await page.getByTestId("contact-support-chat").click({ timeout: 90_000 });
  await text(page, "أهلاً، تفضل كيف منساعدك؟").waitFor({ timeout: wait });
  const say = async (value) => {
    await page.getByTestId("support-message-input").fill(value);
    await page.getByTestId("support-message-send").click();
  };
  await say(`من التطبيق ${prefix}`);
  await text(page, `من التطبيق ${prefix}`).waitFor({ timeout: wait });
  await page.waitForTimeout(1500);
  assert.deepEqual([seen.failed, seen.errors], [[], []]);

  const count = async () =>
    (
      await sql`select count(*)::int as n from public.store_support_messages where customer_id = ${buyer.user.id}`
    )[0].n;
  const before = await count();
  await page.context().setOffline(true);
  await say(`بدون نت ${prefix}`);
  await page.waitForTimeout(2500);
  assert.equal(await count(), before);
  await page.context().setOffline(false);
  const deadline = Date.now() + wait;
  while ((await count()) === before && Date.now() < deadline) await page.waitForTimeout(500);
  await page.waitForTimeout(6000);
  assert.equal(await count(), before + 1);
  assert.equal(await unsealed(), 0);
  assert.ok(!seen.requests.join("\n").includes(prefix));
  await snap(page, "seal-10-android");
  await page.context().close();
});
