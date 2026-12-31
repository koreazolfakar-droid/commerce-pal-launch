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
/** Chat security is an entry of the inbox's tools menu; it shows once its status is known. */
async function openSeal(page) {
  const entry = page.getByTestId("support-seal-open");
  await entry.waitFor({ state: "attached", timeout: 90_000 });
  if (!(await entry.isVisible())) await page.getByTestId("support-filters-toggle").click();
  await entry.click();
}
const unsealed = async () =>
  (
    await sql`select count(*)::int as n from public.store_support_messages where get_byte(body_ciphertext,0) <> 1`
  )[0].n;

/** The site's server, as it runs in production: with the service key and maybe master keys. */
const start = (master = "", previous = "", spare = "") =>
  startCareUi({
    env: {
      SUPPORT_CHAT_MASTER_KEY: master,
      SUPPORT_CHAT_MASTER_KEY_PREVIOUS: previous,
      A_CHAT_KEY: spare,
    },
  });
/** "Turn off protection" asks for a word; without it the button does nothing. */
async function turnOff(page) {
  await page.getByText("إيقاف الحماية…").click();
  const confirm = page.getByRole("button", { name: "إيقاف الحماية", exact: true });
  assert.equal(await confirm.isDisabled(), true);
  await page.getByTestId("support-seal-off-word").fill("إيقاف");
  await confirm.click();
  await confirm.waitFor({ state: "detached", timeout: wait });
}
const advanced = (page) => page.getByTestId("support-seal-advanced").locator("summary");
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
  // An earlier run left chats under a master key that no longer exists, and this run would
  // rightly be refused without it.
  await sql`update private.support_sealed_settings set enabled = false`;
  await sql`delete from public.store_support_messages`;
  await sql`delete from private.support_inbox_preferences where note_key_id is not null`;
  await sql`delete from private.support_chat_keys`;
  await sql`update private.support_sealed_settings set master_id = null`;
  await sql`update private.support_sealed_settings set previous_id = null`;
  await sql`delete from private.support_security_events`;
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
  await openSeal(page);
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
  await openSeal(page);
  const backup = page.getByTestId("support-seal-backup");
  // More than turning on moves by itself; the open page does the rest. That fails at first, and
  // must continue without anyone touching the page.
  await sql`insert into public.store_support_messages
    select r.* from public.store_support_messages m, generate_series(1,75) n,
      lateral jsonb_populate_record(m, jsonb_build_object('id',gen_random_uuid(),'client_request_id',null,'created_at',m.created_at - n * interval '1 minute')) r
    where m.customer_id = ${second.user.id}`;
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
  await page.getByTestId("support-organization").locator("summary").click();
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
  await openSeal(staff);
  await advanced(staff).click();
  await turnOff(staff);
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

test("attempts by another account alert the owner, who can put the alert away", async () => {
  const refused = async (session, input) => {
    const { data } = await session.client.auth.getSession();
    const response = await fetch(`${BASE_URL}/api/support-chat`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: BASE_URL,
        authorization: `Bearer ${data.session.access_token}`,
      },
      body: JSON.stringify(input),
    });
    return { status: response.status, ...(await response.json()) };
  };
  await sql`delete from private.support_security_events`;
  for (let n = 0; n < 3; n++) {
    const answer = await refused(second, { action: "open", latest: [buyer.user.id] });
    assert.deepEqual([answer.status, answer.messages], [200, []]);
  }
  for (const lang of ["ar", "en"]) {
    const page = await staffPage(ui.browser, admin.client, { lang, mobile: true });
    const seen = watch(page);
    await page.goto(`${BASE_URL}/dashboard/messages`);
    await page.getByTestId("support-seal-alerts").waitFor({ timeout: 90_000 });
    await openSeal(page);
    const alert = page.getByTestId("support-security-alert");
    await alert.getByText(second.user.email).waitFor({ timeout: wait });
    await snap(page, `seal-11-alert-${lang}`);
    if (lang === "en") {
      await alert.getByRole("button").click();
      await alert.waitFor({ state: "detached", timeout: wait });
      await page.getByTestId("support-seal-alerts").waitFor({ state: "detached", timeout: wait });
      await page.getByTestId("support-security-log").locator("summary").click();
      await page.getByTestId("support-security-log").getByText(second.user.email).waitFor();
      await snap(page, "seal-12-log");
    }
    assert.deepEqual([seen.failed, seen.errors], [[], []]);
    await page.context().close();
  }
});

test("the owner replaces the key step by step, and a chat goes on all the time", async () => {
  await sql`delete from private.support_security_events`;
  let page = await staffPage(ui.browser, admin.client, { lang: "ar", mobile: true });
  await page.goto(`${BASE_URL}/dashboard/messages`);
  await openSeal(page);
  await advanced(page).click();
  await snap(page, "seal-13-advanced");
  await page.getByTestId("support-seal-change").click();
  await page.getByRole("button", { name: "إنشاء مفتاح" }).click();
  const next = await page.getByTestId("support-seal-key").textContent();
  await page.getByText("A_CHAT_KEY", { exact: true }).waitFor();
  await page.getByRole("button", { name: "حطيته، تأكد" }).click();
  await page.getByText("لسا ما وصل", { exact: false }).waitFor({ timeout: wait });
  // The key stays on the screen: it can still be copied.
  assert.equal(await page.getByTestId("support-seal-key").textContent(), next);
  await page.getByTestId("support-seal-changing").scrollIntoViewIfNeeded();
  await snap(page, "seal-14-new-key");
  await page.context().close();

  await restart(masterKey, "", next);
  page = await staffPage(ui.browser, admin.client, { lang: "ar", mobile: true });
  const buyerPage = await customerPage(ui.browser, buyer.client, { lang: "ar", mobile: true });
  await buyerPage.goto(`${BASE_URL}/contact`);
  await buyerPage.getByTestId("contact-support-chat").click({ timeout: 90_000 });
  const say = async (value) => {
    await buyerPage.getByTestId("support-message-input").fill(value);
    await buyerPage.getByTestId("support-message-send").click();
    await text(buyerPage, value).waitFor({ timeout: wait });
  };
  await say(`قبل المفتاح الجديد ${prefix}`);
  await page.goto(`${BASE_URL}/dashboard/messages`);
  await openSeal(page);
  // The change is not finished, so its step is open by itself. The old copy is not accepted.
  const backup = page.getByTestId("support-seal-backup");
  await backup.fill(masterKey, { timeout: wait });
  await page.getByTestId("support-seal-enable").click();
  await page.getByText("مش المفتاح الجديد", { exact: false }).waitFor({ timeout: wait });
  await backup.fill(next);
  await page.getByTestId("support-seal-enable").click();
  const old = page.getByTestId("support-seal-old");
  await old.getByText("SUPPORT_CHAT_MASTER_KEY", { exact: true }).waitFor({ timeout: wait });
  await old.scrollIntoViewIfNeeded();
  await snap(page, "seal-15-delete-old");
  const [keys] =
    await sql`select count(distinct master_id)::int as masters from private.support_chat_keys`;
  assert.equal(keys.masters, 1);
  await say(`بعد المفتاح الجديد ${prefix}`);
  await buyerPage.context().close();
  await page.context().close();

  // The old key is deleted at the Worker: everything opens, and a next change is offered.
  await restart("", "", next);
  page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(page);
  await text(page, "مرحبا، بدي أسأل عن آيفون").waitFor({ timeout: 90_000 });
  await text(page, `بعد المفتاح الجديد ${prefix}`).waitFor({ timeout: wait });
  assert.equal(await page.getByTestId("support-message-unavailable").count(), 0);
  await openSeal(page);
  // Changing the key always leaves an alert.
  await page.getByTestId("support-security-alert").waitFor({ timeout: wait });
  await advanced(page).click();
  await page.getByTestId("support-seal-change").waitFor({ timeout: wait });
  await page.context().close();
  masterKey = next;
});

test("with the key missing the owner can still turn protection off, and chats go on", async () => {
  await restart("");
  const page = await staffPage(ui.browser, admin.client, { lang: "ar" });
  await inbox(page);
  await openSeal(page);
  await page.getByText("المفتاح ناقص من Cloudflare", { exact: false }).waitFor({ timeout: wait });
  await snap(page, "seal-8-missing");
  await turnOff(page);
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
  await openSeal(page);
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
  await openSeal(page);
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
