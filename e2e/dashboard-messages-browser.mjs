// The Messages page end to end: finding a chat, its menus, replying, the customer's
// orders and note, and what the page says when a save or a load is refused.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";
import { pressHeight } from "./helpers/press-area.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const calls = [];
/** Names of the calls the server refuses now. */
const refused = new Set();
const last = (name) => calls.filter((call) => call.name === name).at(-1)?.args;
const count = (name) => calls.filter((call) => call.name === name).length;
let blocked = false;
let closed = false;
let note = "";
let category = "";
const replies = [{ id: "00000000-0000-4000-8000-000000001600", body: "We are open from 10 to 8." }];

const post = (request) => {
  try {
    return request.postDataJSON() ?? {};
  } catch {
    return {};
  }
};
const no = { status: 500, json: { message: "refused by the test", code: "XX000" } };

function fixtures(url, request) {
  const rpc = url.pathname.match(/\/rpc\/(\w+)$/)?.[1];
  const args = rpc || url.pathname.startsWith("/api/") ? post(request) : {};
  if (url.pathname === "/api/support-chat") {
    const name = "chat:" + args.action;
    calls.push({ name, args });
    if (refused.has(name)) return { status: 403, json: { code: "42501" } };
    if (args.action === "send")
      return { json: { id: crypto.randomUUID(), created_at: new Date().toISOString() } };
    if (args.action === "note") {
      if (typeof args.note === "string") note = args.note;
      return { json: { note } };
    }
    if (args.action === "order_status") return { json: { id: crypto.randomUUID() } };
    return dashboardSampleData(url, request);
  }
  if (!rpc) return dashboardSampleData(url, request);
  calls.push({ name: rpc, args });
  if (refused.has(rpc)) return no;
  if (rpc === "support_inbox_action") {
    if (args.p_action === "category") category = args.p_value;
    return { json: { pinned: false, archived: false, category, note } };
  }
  if (rpc === "support_conversation_lifecycle") {
    if (args.p_action === "close") closed = true;
    if (args.p_action === "reopen") closed = false;
    if (args.p_action === "block") blocked = true;
    if (args.p_action === "unblock") blocked = false;
    const other = args.p_customer_id !== "00000000-0000-4000-8000-000000000551";
    return {
      json: {
        blocked: !other && blocked,
        closure_id: !other && closed ? "00000000-0000-4000-8000-000000001500" : null,
        closed_at: null,
        closed_by: closed ? "support" : null,
        rating: null,
      },
    };
  }
  if (rpc === "support_quick_replies") {
    if (args.p_action === "save")
      if (args.p_id) replies.find((row) => row.id === args.p_id).body = args.p_body;
      else replies.push({ id: crypto.randomUUID(), body: args.p_body });
    if (args.p_action === "delete")
      replies.splice(
        replies.findIndex((row) => row.id === args.p_id),
        1,
      );
    return { json: args.p_action === "list" ? replies : null };
  }
  if (rpc === "update_store_order_status")
    return { json: { id: args.p_order_id, status: args.p_status } };
  return dashboardSampleData(url, request);
}

const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
context.setDefaultTimeout(15_000);
const errors = [];
const newPage = async (lang, width, height) => {
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript((value) => localStorage.setItem("spacecall-language", value), lang);
  await page.setViewportSize({ width, height });
  await page.goto(`${origin}/dashboard/messages`);
  await page.locator("[data-support-row]").first().waitFor();
  return page;
};
const until = async (check, message) => {
  for (let tries = 0; tries < 100; tries += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.fail(message);
};

try {
  const page = await newPage("en", 1440, 900);
  const id = (name) => page.getByTestId(name);
  const rows = page.locator("[data-support-row]");
  const row = (name) => page.locator(".scm-row").filter({ hasText: name });
  const draft = id("support-message-input");
  const tabs = page.getByRole("group", { name: "Filter conversations" });

  // The list: tabs with true counts, the further filters, the order, the search and its keys.
  assert.equal(await rows.count(), 5);
  const tabText = async () => (await tabs.innerText()).replace(/\s+/g, " ").trim();
  await until(async () => (await tabText()) === "All 5 Needs reply 3 Unread 2", "tab counts");
  await tabs.getByRole("button", { name: "Unread", exact: true }).click();
  await until(async () => (await rows.count()) === 2, "unread chats");
  assert.equal(last("support_inbox_v2").p_filter, "all", "the counts keep reading the whole list");
  await until(async () => (await tabText()) === "All 5 Needs reply 3 Unread 2", "counts stay");
  await id("support-filters-toggle").click();
  await id("support-inbox-more-filters").selectOption("closed");
  await until(async () => (await rows.count()) === 1, "closed chats");
  await page.getByRole("button", { name: "Clear this filter" }).click();
  await until(async () => (await rows.count()) === 5, "all chats again");
  await id("support-filters-toggle").click();
  await id("support-inbox-sort").click();
  assert.equal(await id("support-inbox-sort").getAttribute("aria-pressed"), "true");
  await page.keyboard.press("Escape");
  assert.match(await rows.first().innerText(), /Nour/, "the longest wait comes first");
  await id("support-filters-toggle").click();
  await id("support-inbox-sort").click();
  const reads = count("support_inbox_v2");
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await until(() => count("support_inbox_v2") > reads, "Refresh reads the list");
  // An open row menu is brought into view once, not again at each refresh behind it.
  await rows.nth(1).hover();
  await page.locator("[data-support-row-menu]").nth(1).click();
  await page.locator(".scm-row-menu").waitFor();
  await page.evaluate(() => {
    window.pulls = 0;
    const pull = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (...args) {
      window.pulls += 1;
      return pull.apply(this, args);
    };
  });
  const again = count("support_inbox_v2");
  await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
  await until(() => count("support_inbox_v2") > again, "the list refreshes behind the menu");
  await page.waitForTimeout(200);
  assert.equal(await page.locator(".scm-row-menu").count(), 1);
  assert.equal(await page.evaluate(() => window.pulls), 0, "the list stays where it was scrolled");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.keyboard.press("?");
  await page.getByRole("region", { name: "Keyboard shortcuts" }).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("/");
  await page.keyboard.type("omar");
  await until(async () => (await rows.count()) === 1, "search by name");
  await page.getByRole("button", { name: "Clear search" }).click();
  await until(async () => (await rows.count()) === 5, "search cleared");

  // Chat security sits in the same menu.
  await id("support-filters-toggle").click();
  await id("support-seal-open").click();
  const security = page.getByRole("dialog", { name: "Chat security" });
  await security.waitFor();
  await security.getByText("Protection is on").waitFor();
  await security.getByRole("button", { name: "Close", exact: true }).click();

  // A row's own menu: each action, and a refused one.
  await row("Lea Khoury").hover();
  await row("Lea Khoury").getByRole("button", { name: "Conversation options" }).click();
  await row("Lea Khoury").getByRole("button", { name: "Pin", exact: true }).click();
  await until(() => last("support_inbox_action")?.p_action === "pin", "pin is sent");
  await row("Lea Khoury").locator("[data-support-row]").click({ button: "right" });
  await page.getByRole("combobox", { name: "Conversation category" }).selectOption("vip");
  await until(() => last("support_inbox_action")?.p_value === "vip", "category is sent");
  refused.add("support_inbox_action");
  await row("Lea Khoury").locator("[data-support-row]").click({ button: "right" });
  await row("Lea Khoury").getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByText("Could not save change. Try again.").waitFor();
  refused.delete("support_inbox_action");
  await page.mouse.click(900, 600);
  assert.equal(await page.locator(".scm-row-menu").count(), 0, "a press outside closes the menu");

  // The empty pane offers the longest wait; Alt+arrows walk the list.
  await id("support-open-longest-waiting").click();
  await id("support-chat-header").getByText("Nour Abi Nader").waitFor();
  await page.keyboard.press("Alt+ArrowUp");
  await id("support-chat-header").getByText("Omar Saleh").waitFor();
  await row("Rami Haddad").locator("[data-support-row]").click();
  await id("support-chat-header").getByText("Rami Haddad").waitFor();

  // Ready answers only fill the box, and what is typed stays with its customer.
  const ready = id("support-suggested-replies");
  await ready.getByRole("button", { name: "In stock, arrives tomorrow" }).click();
  assert.equal(await draft.inputValue(), "It's in stock and arrives tomorrow.");
  await ready.getByRole("button", { name: "Product link" }).click();
  assert.match(await draft.inputValue(), /\/product\/galaxy-s25-ultra-256gb$/);
  assert.equal(count("chat:send"), 0, "nothing is sent by a ready answer");
  await row("Omar Saleh").locator("[data-support-row]").click();
  await until(async () => (await draft.inputValue()) === "", "another chat has its own draft");
  await row("Rami Haddad").locator("[data-support-row]").click();
  await until(async () => /galaxy/.test(await draft.inputValue()), "the draft comes back");

  // Sending: a refusal keeps the message with Retry, then it goes.
  await draft.fill("We can deliver it tomorrow.");
  refused.add("chat:send");
  await draft.press("Control+Enter");
  await page.getByText("Send failed").waitFor();
  assert.equal(await draft.inputValue(), "");
  refused.delete("chat:send");
  await id("support-outbox-message").getByRole("button", { name: "Retry" }).click();
  await until(() => count("chat:send") >= 2, "Retry sends again");
  assert.equal(last("chat:send").body, "We can deliver it tomorrow.");
  assert.equal(last("chat:send").customer, "00000000-0000-4000-8000-000000000551");

  // Message tools: reply with a quote, message info.
  const bubble = page.locator("[data-support-message-id]").nth(1);
  await bubble.locator(".support-message-bubble").hover();
  await bubble.getByTestId("support-reply-quote").click();
  await id("support-reply-preview").waitFor();
  await id("support-reply-cancel").click();
  await bubble.getByTestId("support-message-actions").click();
  await id("support-message-menu-info").click();
  await id("support-message-info-close").click();

  // Search in the chat takes the keys at once and gives the focus back.
  const options = id("support-conversation-options");
  await options.click();
  await id("support-search-messages").click();
  await page.waitForFunction(() => document.activeElement?.tagName === "INPUT");
  await page.keyboard.type("Rami");
  await until(async () => (await page.locator("[data-support-message-id]").count()) === 1, "found");
  await page.keyboard.press("Escape");
  await until(async () => (await page.locator("[data-support-message-id]").count()) === 3, "back");
  await page.waitForFunction(
    () => document.activeElement?.dataset.testid === "support-conversation-options",
  );

  // Pending additions, with nothing waiting.
  await options.click();
  await id("support-additions-toggle").click();
  await page.getByText(/^No pending requests\./).waitFor();
  await id("support-additions-toggle").click();
  await page.getByText(/^No pending requests\./).waitFor({ state: "detached" });

  // Reply tools: saved replies (new, edit, delete, refused), a product card, an order's status.
  await id("support-tools-toggle").click();
  await id("support-quick-replies").click();
  await page.getByRole("button", { name: "New saved reply", exact: true }).click();
  await page.getByRole("textbox", { name: "Saved reply text" }).fill("Thanks, see you soon.");
  refused.add("support_quick_replies");
  await page.getByRole("button", { name: "Save reply", exact: true }).click();
  await page.getByText(/^Could not update reply\./).waitFor();
  refused.delete("support_quick_replies");
  await page.getByRole("button", { name: "Save reply", exact: true }).click();
  await page.getByRole("button", { name: "Thanks, see you soon.", exact: true }).waitFor();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete reply" }).last().click();
  await until(() => replies.length === 1, "the reply is deleted");
  await page.getByRole("button", { name: "We are open from 10 to 8.", exact: true }).click();
  assert.equal(await draft.inputValue(), "We are open from 10 to 8.");
  await draft.fill("");
  await page.getByRole("button", { name: "Order status", exact: true }).click();
  await page.getByRole("textbox", { name: "Order number" }).fill("60336-23430");
  await page.getByRole("button", { name: "Send status" }).click();
  await until(() => last("chat:order_status")?.number === "60336-23430", "order status is sent");
  await id("support-tools-toggle").click();
  await id("support-product-toggle").click();
  await page.getByRole("textbox", { name: "Search catalog" }).waitFor();
  await id("support-product-toggle").click();
  await page.getByRole("textbox", { name: "Search catalog" }).waitFor({ state: "detached" });

  // The customer beside the chat: orders with their next step, then the note.
  const panel = id("support-customer-profile");
  await panel.getByText("+961 70 000 101", { exact: true }).waitFor();
  await panel.getByText("4 in stock · Green sold out").waitFor();
  assert.equal(await id("support-account-order").count(), 1, "the newest order alone");
  await id("support-orders-all").click();
  await until(async () => (await id("support-account-order").count()) === 2, "all orders");
  await panel.getByRole("button", { name: "Cancelled", exact: true }).click();
  await panel.getByRole("button", { name: "All", exact: true }).click();
  const order = id("support-account-order").first();
  await order.getByTestId("support-order-toggle").click();
  await order.getByTestId("support-order-details").waitFor();
  assert.equal(await order.getByTestId("support-order-item").count(), 2);
  refused.add("update_store_order_status");
  await order.getByRole("button", { name: "Confirm order", exact: true }).click();
  await order.getByText(/^Could not confirm the status update\./).waitFor();
  refused.delete("update_store_order_status");
  await until(async () => order.getByTestId("support-order-advance").isEnabled(), "again possible");
  await order.getByRole("button", { name: "Confirm order", exact: true }).click();
  await order.getByText("Order status updated.").waitFor();
  assert.deepEqual(
    [
      last("update_store_order_status").p_status,
      last("update_store_order_status").p_expected_version,
    ],
    ["confirmed", 1],
  );
  await id("support-orders-all").click();
  assert.equal(await id("support-account-order").count(), 1);
  await id("support-organization").locator("summary").click();
  const staffNote = panel.getByRole("textbox", { name: "Internal note (staff only)" });
  await staffNote.fill("Prefers calls after 5");
  refused.add("chat:note");
  await panel.getByRole("button", { name: "Save note" }).click();
  await panel.getByText("Could not save.").waitFor();
  assert.equal(await staffNote.inputValue(), "Prefers calls after 5", "a refused note stays typed");
  refused.delete("chat:note");
  await panel.getByRole("button", { name: "Save note" }).click();
  await panel.getByText("Saved", { exact: true }).waitFor();
  assert.equal(note, "Prefers calls after 5");
  await id("support-account-facts").locator("summary").click();
  await panel.getByText("rami@example.test").waitFor();

  // Solved, opened again, blocked: each asks first, and a refusal says so.
  await id("support-end-chat").click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(closed, false);
  await id("support-end-chat").click();
  await id("support-confirm-action").click();
  await id("support-conversation-closed").waitFor();
  assert.equal(await id("support-end-chat").count(), 0);
  await id("support-reopen-chat").click();
  await draft.waitFor();
  await options.click();
  await id("support-block-toggle").click();
  await id("support-confirm-action").click();
  await id("support-conversation-blocked").waitFor();
  await id("support-unblock").click();
  await id("support-confirm-action").click();
  await until(() => !blocked, "unblocked");
  await page.close();

  // A phone, in Arabic: the list, a long press, one screen at a time.
  const phone = await newPage("ar", 390, 844);
  await phone.locator(".dashboard-phone-top").waitFor();
  assert.equal(await phone.getByTestId("support-chat-header").count(), 0);
  const second = phone.locator("[data-support-row]").nth(1);
  const spot = await second.boundingBox();
  const touch = await context.newCDPSession(phone);
  await touch.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: spot.x + 200, y: spot.y + 20 }],
  });
  await phone.locator(".scm-row-menu").waitFor();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  assert.equal(await phone.getByTestId("support-chat-header").count(), 0, "the chat stays closed");
  await phone.getByRole("button", { name: "إغلاق", exact: true }).click();
  await phone.locator(".scm-row-menu").waitFor({ state: "detached" });
  await phone.locator("[data-support-row]").first().click();
  await phone.getByTestId("support-message-input").waitFor();
  assert.equal(await phone.locator(".dashboard-phone-top").isVisible(), false);
  await phone.locator(".support-suggestions button").first().waitFor();
  for (const [name, control] of [
    ["a ready answer", phone.locator(".support-suggestions button").first()],
    ["Reply", phone.getByTestId("support-reply-quote").first()],
    ["the message menu", phone.getByTestId("support-message-actions").first()],
  ]) {
    const height = await pressHeight(control);
    assert.ok(height >= 44, `a finger hits ${name} (${height}px)`);
  }
  await phone.getByTestId("support-profile-toggle").click();
  await phone.getByTestId("support-customer-profile").getByText("آخر طلب").waitFor();
  assert.equal(await phone.getByTestId("support-message-input").isVisible(), false);
  await phone.getByTestId("support-profile-close").click();
  await phone.getByTestId("support-message-input").waitFor();
  await phone.getByTestId("support-back-to-inbox").click();
  await phone.waitForFunction(() => document.activeElement?.hasAttribute("data-support-row"));
  const small = await phone.evaluate(() =>
    [...document.querySelectorAll(".scm-page button")]
      .filter((node) => node.checkVisibility({ opacityProperty: true }))
      .filter((node) => !node.closest(".sc-list-tabs") && node.getBoundingClientRect().height < 44)
      .map((node) => node.outerHTML.slice(0, 80)),
  );
  assert.deepEqual(small, [], "touch targets on the list");
  await phone.close();

  // A list that cannot load says so and can be asked again.
  refused.add("support_inbox_v2");
  const broken = await context.newPage();
  await broken.goto(`${origin}/dashboard/messages`);
  await broken
    .getByRole("alert")
    .filter({ hasText: /تعذّر تحميل المحادثات|Could not load/ })
    .waitFor();
  refused.delete("support_inbox_v2");
  await broken.getByRole("button", { name: /إعادة المحاولة|Try again/ }).click();
  await broken.locator("[data-support-row]").first().waitFor();

  assert.deepEqual(errors, []);
  console.log("Messages: list, menus, replies, customer panel, refusals and the phone passed.");
} finally {
  await browser.close();
}
