// Reviews & questions: the queue, answering, hiding with a reason, a refused save, and the
// states before the database part is installed and when it does not answer.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const saved = [];
const asked = [];
let refuse = false;
let list = "rows";

function fixtures(url, request) {
  if (url.pathname.endsWith("/rpc/moderate_product_feedback")) {
    saved.push(request.postDataJSON());
    return refuse
      ? { status: 400, json: { message: "Invalid moderation" } }
      : { status: 204, body: "" };
  }
  if (url.pathname.endsWith("/rpc/list_product_feedback_admin")) {
    asked.push(request.postDataJSON());
    if (list === "missing") return { status: 404, json: { code: "PGRST202", message: "no" } };
    if (list === "down") return { status: 500, json: { code: "XX000", message: "no" } };
  }
  const answer = dashboardSampleData(url, request);
  if (list === "newer" && url.pathname.endsWith("/rpc/list_product_feedback_admin")) {
    const rows = answer.json ?? JSON.parse(answer.body);
    const added = { ...rows[0], id: "00000000-0000-4000-8000-000000001899", body: "Just in" };
    return { json: [added, ...rows] };
  }
  return answer;
}

const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
context.setDefaultTimeout(15_000);
const errors = [];
try {
  await context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/dashboard/reviews`);
  const rows = page.locator(".sc-feedback-list button");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 3);
  assert.deepEqual(asked[0], { p_state: "pending", p_offset: 0 });

  // Answer and publish; a refusal keeps the words.
  const reply = page.getByRole("textbox", { name: "Store response" });
  const reason = page.getByRole("textbox", { name: "Moderation reason (required to hide)" });
  await reply.fill("Thank you!");
  refuse = true;
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByText("Unable to update feedback.").waitFor();
  assert.equal(await reply.inputValue(), "Thank you!");
  // Another item asks before the typed answer is dropped.
  page.once("dialog", (dialog) => dialog.dismiss());
  await rows.nth(1).click();
  assert.equal(await reply.inputValue(), "Thank you!");
  refuse = false;
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByText("Feedback updated.").waitFor();
  assert.deepEqual(saved.at(-1), {
    p_id: "00000000-0000-4000-8000-000000001801",
    p_state: "published",
    p_reply: "Thank you!",
    p_reason: null,
  });

  // Hiding needs a reason.
  await rows.nth(2).click();
  await page.getByText("2 reports on this feedback").waitFor();
  const hide = page.getByRole("button", { name: "Hide", exact: true });
  assert.equal(await hide.isDisabled(), true);
  await reason.fill("Asks for a private refund");
  await hide.click();
  await page.waitForFunction(() => document.querySelectorAll(".sc-feedback-editor").length === 1);
  assert.equal(saved.at(-1).p_state, "hidden");
  assert.equal(saved.at(-1).p_reason, "Asks for a private refund");

  // The other states, kept in the address.
  await page.getByRole("button", { name: "Published", exact: true }).click();
  await page.getByRole("button", { name: "Save response", exact: true }).waitFor();
  await page.waitForURL((url) => url.searchParams.get("status") === "published");
  await page.getByRole("button", { name: "Return to review", exact: true }).click();
  await page.waitForTimeout(300);
  assert.equal(saved.at(-1).p_state, "pending");

  // A new review that arrives while an answer is typed changes the list, not the answer.
  const typing = await context.newPage();
  await typing.setViewportSize({ width: 1440, height: 900 });
  await typing.clock.install();
  await typing.goto(`${origin}/dashboard/reviews`);
  const answer = typing.getByRole("textbox", { name: "Store response" });
  await answer.fill("A long answer");
  const about = await typing.locator(".sc-feedback-body").innerText();
  list = "newer";
  await typing.clock.fastForward("10:00");
  await context.setOffline(true);
  await typing.waitForTimeout(200);
  await context.setOffline(false);
  await typing.getByText("Just in").waitFor();
  assert.equal(await answer.inputValue(), "A long answer");
  assert.equal(await typing.locator(".sc-feedback-body").innerText(), about);
  list = "rows";
  await typing.close();

  // Phones: the list, then one item in a dialog.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/dashboard/reviews`);
  await rows.first().waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  await rows.nth(1).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Store response" }).fill("Yes, up to 30W.");
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await dialog.waitFor({ state: "detached" });
  assert.equal(saved.at(-1).p_reply, "Yes, up to 30W.");
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok((await overflow()) <= 0);
  await page.setViewportSize({ width: 320, height: 640 });
  assert.ok((await overflow()) <= 0);

  // Before the database part is installed, and when it does not answer.
  list = "missing";
  await page.reload();
  await page.getByText("Reviews & Q&A aren't switched on yet").waitFor();
  list = "down";
  await page.getByRole("button", { name: "Check again" }).click();
  await page.getByText("Couldn't load feedback").waitFor();
  list = "rows";
  await page.getByRole("button", { name: "Retry" }).click();
  await rows.first().waitFor();

  assert.deepEqual(errors, []);
  console.log("Reviews: queue, answers, hiding, refusals, phone and unavailable states passed.");
} finally {
  await browser.close();
}
