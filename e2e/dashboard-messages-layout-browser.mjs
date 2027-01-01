// The Messages page uses the screen it is given: no unused side columns, no page scroll, one chat
// header, bubbles that fit their text, and the customer panel open where there is room for it.
// Its tools sit in two menus, as in the approved picture: the list's filters and the chat's "…".
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const { browser, context } = await createDashboardBrowser();
const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const at = (hour, minute = 0) => new Date(2026, 0, 5, hour, minute).toISOString();
const names = ["Fixture One", "Fixture Two"];
const inbox = names.map((_, n) => ({
  customer_id: id(70 + n),
  sender: n ? "customer" : "support",
  body: "Fixture preview",
  created_at: at(12 - n),
  unread_count: 0,
}));
const message = (n, customer, sender, body) => ({
  id: id(700 + n),
  customer_id: customer,
  sender,
  body,
  created_at: at(9, n),
});
const box = (page, selector) =>
  page.evaluate((query) => {
    const node = document.querySelector(query);
    const rect = node?.getBoundingClientRect();
    return rect?.width
      ? {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          end: rect.right,
          bottom: rect.bottom,
        }
      : null;
  }, selector);
const profile = "#support-customer-profile";
const open = async (page, n) => {
  await page.locator(`[data-support-row="${id(70 + n)}"]`).click();
  await page.locator(`[data-support-message-id="${id(700 + n * 10)}"]`).waitFor();
};

try {
  await context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
  await context.route(/\/rpc\/support_inbox_v[23]/, (route) => route.fulfill({ json: inbox }));
  await context.route("**/rpc/support_customer_profiles", (route) => {
    const wanted = route.request().postDataJSON().p_customer_ids;
    return route.fulfill({
      json: names
        .map((full_name, n) => ({
          customer_id: id(70 + n),
          full_name,
          phone: "+9617000000" + n,
          email: "",
          phone_verified: true,
          google_account: false,
          avatar_url: "",
          order_count: n,
          account_created_at: at(8),
        }))
        .filter((row) => wanted.includes(row.customer_id)),
    });
  });
  await context.route("**/rpc/read_store_support_thread", (route) => {
    const customer = route.request().postDataJSON().p_customer_id;
    const first = customer === id(70) ? 0 : 10;
    return route.fulfill({
      json: {
        messages: [
          message(first, customer, "customer", "Hi"),
          message(first + 1, customer, "support", "Hello"),
        ],
        has_older: false,
        has_newer: false,
      },
    });
  });
  await context.route("**/rpc/support_conversation_lifecycle", (route) =>
    route.fulfill({ json: { blocked: false, closure_id: null, rating: null } }),
  );
  await context.route("**/rpc/support_inbox_action", (route) =>
    route.fulfill({ json: { note: "", category: "", pinned: false, archived: false } }),
  );

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto(origin + "/dashboard/messages");
  await open(page, 0);

  // Wide screen: the workspace fills the area beside the navigation and ends above the fold.
  const main = await box(page, ".dashboard-desktop-content");
  const shell = await box(page, ".scm-shell");
  // The panel stands 8px from the edge and keeps 28px beside its content.
  assert.ok(
    shell.x - main.x <= 32 && main.end - shell.end <= 38,
    "Unused columns beside the chat: " + JSON.stringify({ main, shell }),
  );
  // Wide screens have no top bar, so the chats start at the top of the window.
  assert.equal(await page.locator(".dashboard-header").isVisible(), false);
  assert.ok(
    shell.y >= 0 && shell.y <= 32,
    "The title must not take a row above the chats, " + shell.y + "px used",
  );
  await page.locator(".scm-list").getByRole("heading", { name: "Messages", exact: true }).waitFor();
  assert.ok(
    900 - shell.bottom >= 0 && 900 - shell.bottom <= 38,
    "The chat must end at the bottom of the screen, ended at " + shell.bottom,
  );
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
    0,
    "The page itself must not scroll",
  );

  // One header row; the staff tools and the connection state live inside it.
  const header = await box(page, '[data-testid="support-chat-header"]');
  assert.ok(header.height <= 68, "The chat header takes one row, was " + header.height);
  for (const name of [
    "support-thread-sync",
    "support-conversation-options",
    "support-end-chat",
  ])
    await page.getByTestId("support-chat-header").getByTestId(name).waitFor();
  await page.getByTestId("support-conversation-options").click();
  for (const name of [
    "support-additions-toggle",
    "support-search-messages",
    "support-block-toggle",
  ])
    await page.getByTestId("support-chat-header").getByTestId(name).waitFor();
  await page.keyboard.press("Escape");
  await page.getByTestId("support-search-messages").waitFor({ state: "detached" });

  // As drawn, a one-line message is its line and its time under it, and nothing more.
  const bubble = await box(page, ".support-message-bubble");
  assert.ok(
    bubble.height <= 62 && bubble.width <= 90,
    "A one-line bubble fits its text, was " + JSON.stringify(bubble),
  );

  // The customer panel is open by itself, and stays closed once staff close it.
  await page.locator(profile).getByText("+961 70 000 000", { exact: true }).waitFor();
  await page.getByTestId("support-profile-close").click();
  await page.locator(profile).waitFor({ state: "detached" });
  await open(page, 1);
  assert.equal(
    await page.locator(profile).count(),
    0,
    "A closed panel stays closed for the next chat",
  );
  await page.getByTestId("support-profile-toggle").click();
  await page.locator(profile).waitFor();
  await open(page, 0);
  await page.locator(profile).waitFor();

  // Shrinking the window must bring the chat back, not leave the panel covering it.
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.locator(profile).waitFor({ state: "detached" });
  await page.getByTestId("support-message-input").waitFor();

  // Narrow chats: the customer's name stays readable, and hidden tools add no sideways scroll.
  const narrow = () =>
    page.evaluate(() => {
      const name = document.querySelector('[data-testid="support-profile-toggle"] .truncate');
      const log = document.querySelector(".support-transcript");
      return {
        cutName: name.scrollWidth - name.clientWidth,
        sideways: log.scrollWidth - log.clientWidth,
      };
    });
  await page.setViewportSize({ width: 1024, height: 768 });
  assert.deepEqual(await narrow(), { cutName: 0, sideways: 0 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByTestId("support-profile-toggle").click();
  await page.locator(profile).waitFor();
  assert.deepEqual(await narrow(), { cutName: 0, sideways: 0 });
  await page.getByTestId("support-profile-close").click();
  await page.locator(profile).waitFor({ state: "detached" });

  // The approved picture is drawn at 1440: the panel stands beside the chat there and above.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator(profile).waitFor();
  const panel = await box(page, profile);
  assert.equal(Math.round(panel.width), 280);
  assert.equal(Math.round(panel.bottom), Math.round((await box(page, ".scm-shell")).bottom));

  for (const [width, height] of [
    [1366, 768],
    [1024, 768],
    [768, 1024],
    [390, 844],
    [320, 640],
  ]) {
    await page.setViewportSize({ width, height });
    await page.locator(profile).waitFor({ state: "detached" });
    await page.getByTestId("support-message-input").waitFor();
    assert.equal(
      await page.locator(profile).count(),
      0,
      "The panel opens only on request at " + width,
    );
    const size = await page.evaluate(() => ({
      x: document.documentElement.scrollWidth - innerWidth,
      y: document.documentElement.scrollHeight - innerHeight,
      log:
        document.querySelector(".support-transcript").scrollWidth -
        document.querySelector(".support-transcript").clientWidth,
    }));
    assert.deepEqual(
      [size.x <= 0, size.y <= 0, size.log <= 0],
      [true, true, true],
      "Overflow at " + width + ": " + JSON.stringify(size),
    );
    // The chat's height follows the window through its resize listener, a frame later.
    await page
      .waitForFunction(
        (limit) =>
          document.querySelector("[data-support-staff-thread] form").getBoundingClientRect()
            .bottom <= limit,
        height,
        { timeout: 2000 },
      )
      .catch(() => {});
    const form = await box(page, "[data-support-staff-thread] form");
    assert.ok(form.bottom <= height, "The reply box stays on screen at " + width);
  }
  assert.deepEqual(errors, []);
  console.log(
    "Messages layout: full width, one header, compact bubbles, docked customer panel, small screens passed.",
  );
} finally {
  await browser.close();
}
