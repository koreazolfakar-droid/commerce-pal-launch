import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";

const { browser, context } = await createDashboardBrowser();
const customer = "00000000-0000-4000-8000-000000000077";
const row = { customer_id: customer, sender: "customer", body: "Fixture question", created_at: new Date().toISOString(), unread_count: 1 };
const messages = [{ ...row, id: "00000000-0000-4000-8000-000000000078" }];
let sent;
try {
  await context.route("**/rpc/support_inbox_v2", route => route.fulfill({ json: [row] }));
  await context.route("**/rpc/read_store_support_thread", route => route.fulfill({ json: { messages, has_older: false, has_newer: false } }));
  await context.route("**/rpc/support_conversation_lifecycle", route => route.fulfill({ json: { blocked: false, closure_id: null, rating: null } }));
  await context.route("**/api/support-chat", route => {
    sent = route.request().postDataJSON();
    if (sent.action !== "send") return route.fulfill({ status: 403, json: { code: "42501" } });
    return route.fulfill({ json: { id: "00000000-0000-4000-8000-000000000079", created_at: new Date().toISOString() } });
  });
  const page = await context.newPage();
  await page.goto((process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173") + "/dashboard/products");
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  const panel = page.getByRole("dialog", { name: "Quick reply" });
  await panel.getByTestId("support-message-input").fill("Fixture reply");
  await Promise.all([
    page.waitForResponse(response => response.url().includes("/api/support-chat") && response.request().postDataJSON().action === "send"),
    panel.getByTestId("support-message-send").click(),
  ]);
  assert.equal(sent.customer, customer);
  assert.equal(sent.sender, "support");
  assert.equal(sent.body, "Fixture reply");
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  assert.equal(new URL(page.url()).pathname, "/dashboard/products");
  row.created_at = new Date().toISOString();
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await panel.getByRole("button", { name: "Open full chat" }).click();
  await page.waitForURL(url => url.pathname === "/dashboard/messages" && url.searchParams.get("customer") === customer);
  await page.getByTestId("support-chat-header").waitFor();
  await page.getByText("Fixture question", { exact: true }).last().waitFor();
  // On a phone the alert and the page's own floating button share the bottom edge.
  await page.setViewportSize({ width: 390, height: 844 });
  row.created_at = new Date().toISOString();
  await page.goto(new URL("/dashboard/products", page.url()).href);
  const alert = page.locator(".dashboard-chat-alert");
  await alert.waitFor();
  const add = page.locator("button.dashboard-bottom-float").filter({ hasText: "Add product" });
  const [alertBox, addBox] = [await alert.boundingBox(), await add.boundingBox()];
  assert.ok(alertBox.y + alertBox.height <= addBox.y, "the alert covers Add product");
  console.log("Floating reply, close, later notification, handoff and phone placement passed.");
} finally {
  await browser.close();
}
