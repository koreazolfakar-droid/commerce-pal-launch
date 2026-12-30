// The customers list with its side panel, and the customer's own page: what is
// asked for, what is saved, and what happens when a save is refused.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const customerId = (n) => `00000000-0000-4000-8000-000000000${500 + n}`;
const [rami, omar, nour, karim] = [1, 3, 4, 5].map(customerId);
const saves = [];
const creates = [];
const lists = [];
const stored = {};
let refuse = "";
let listFails = false;
let manyRows = false;

const FIELDS = {
  p_name: "name",
  p_email: "email",
  p_city: "city",
  p_default_address: "default_address",
  p_tags: "tags",
  p_is_vip: "is_vip",
  p_is_blocked: "is_blocked",
  p_internal_notes: "internal_notes",
};

function fixtures(url, request) {
  const rpc = url.pathname.match(/\/rpc\/(\w+)$/)?.[1];
  if (rpc === "update_store_customer_profile") {
    const args = request.postDataJSON();
    saves.push(args);
    if (refuse) return { status: 400, json: { message: refuse } };
    stored[args.p_customer_id] = Object.fromEntries(
      Object.entries(FIELDS).map(([arg, column]) => [column, args[arg]]),
    );
    return { json: {} };
  }
  if (rpc === "create_store_customer") {
    creates.push(request.postDataJSON());
    if (refuse) return { status: 400, json: { message: refuse } };
    return { json: { id: omar } };
  }
  const answer = dashboardSampleData(url, request);
  if (!url.pathname.endsWith("/rest/v1/store_customers") || request.method() !== "GET")
    return answer;
  const isList = url.searchParams.has("order") && url.searchParams.get("select") === "*";
  if (isList) {
    lists.push(url.searchParams);
    if (listFails) return { status: 500, json: { message: "connection lost" } };
  }
  const body = JSON.parse(answer.body);
  const current = (row) => (row ? { ...row, ...stored[row.id] } : row);
  return {
    ...answer,
    headers: {
      ...answer.headers,
      ...(isList && manyRows ? { "content-range": "0-4/45" } : {}),
    },
    body: JSON.stringify(Array.isArray(body) ? body.map(current) : current(body)),
  };
}

const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
const errors = [];
try {
  context.setDefaultTimeout(8000);
  await context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/dashboard/customers`);
  const rows = page.locator(".sc-table tbody tr");
  const panel = page.getByRole("complementary", { name: "Customer details" });
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const query = () => new URL(page.url()).searchParams;
  await panel.getByRole("heading", { name: "Nour Abi Nader" }).waitFor();
  assert.equal(await rows.count(), 5);
  assert.match(lists.at(-1).get("order"), /^total_spent\.desc,/);

  // The panel: the person picked stays in the address, and after a reload.
  await button("Rami Haddad").click();
  await panel.getByRole("heading", { name: "Rami Haddad" }).waitFor();
  assert.equal(query().get("customer"), rami);
  await page.reload();
  await panel.getByRole("heading", { name: "Rami Haddad" }).waitFor();

  // A tag: the whole profile is sent back with only the tags changed.
  await button("Nour Abi Nader").click();
  await panel.getByText("جملة").waitFor();
  await button("Add a tag", panel).click();
  refuse = "tags refused";
  await panel.getByRole("textbox", { name: "New tag" }).fill("Beirut, جملة");
  await page.keyboard.press("Enter");
  await page.getByText("Updating customer failed: tags refused").waitFor();
  assert.equal(
    await panel.getByRole("textbox", { name: "New tag" }).inputValue(),
    "Beirut, جملة",
    "a refused tag stays typed",
  );
  refuse = "";
  await button("Add", panel).click();
  await panel.getByText("Beirut", { exact: true }).waitFor();
  assert.deepEqual(saves.at(-1), {
    p_customer_id: nour,
    p_name: "Nour Abi Nader",
    p_email: "nour@example.test",
    p_city: "Saida",
    p_default_address: "Riad El Solh Street, Bldg 12",
    p_tags: ["جملة", "Beirut"],
    p_is_vip: true,
    p_is_blocked: false,
    p_internal_notes: "بيفضّل التوصيل بعد الضهر",
  });

  // A typed note: asked about before someone else is shown, and before leaving.
  const note = panel.getByRole("textbox", { name: "Note" });
  await note.fill("Call first");
  page.once("dialog", (dialog) => dialog.dismiss());
  await button("Rami Haddad").click();
  assert.equal(await note.inputValue(), "Call first");
  page.once("dialog", (dialog) => dialog.dismiss());
  await button("Edit", panel).click();
  assert.equal(new URL(page.url()).pathname, "/dashboard/customers");
  await button("Bought again 3").click();
  await page.waitForURL((url) => url.searchParams.get("filter") === "repeat");
  await page.waitForFunction(() => document.querySelectorAll(".sc-table tbody tr").length === 3);
  assert.equal(lists.at(-1).get("total_orders"), "gte.2");
  assert.equal(await note.inputValue(), "Call first", "a new list keeps the typed note");
  refuse = "note refused";
  await button("Save note", panel).click();
  await page.getByText("Updating customer failed: note refused").waitFor();
  assert.equal(await note.inputValue(), "Call first");
  refuse = "";
  await button("Save note", panel).click();
  await button("Save note", panel).waitFor({ state: "detached" });
  assert.equal(saves.at(-1).p_internal_notes, "Call first");
  assert.deepEqual(saves.at(-1).p_tags, ["جملة", "Beirut"]);

  // Block asks first; unblock is one press.
  await button("Block", panel).click();
  const confirm = page.getByRole("dialog", { name: /^Block .*Nour Abi Nader/ });
  await button("Cancel", confirm).click();
  const before = saves.length;
  await button("Block", panel).click();
  await button("Block customer", confirm).click();
  await button("Unblock", panel).waitFor();
  assert.equal(saves.length, before + 1);
  assert.equal(saves.at(-1).p_is_blocked, true);
  await rows.filter({ hasText: "Nour Abi Nader" }).getByText("Blocked").waitFor();
  await button("Unblock", panel).click();
  await button("Block", panel).waitFor();
  assert.equal(saves.at(-1).p_is_blocked, false);

  // Filters and the order reach the database, and one press clears them.
  await button("Filters").click();
  await page.getByRole("combobox", { name: "City", exact: true }).selectOption("Saida");
  await page.getByRole("combobox", { name: "Tag", exact: true }).selectOption("جملة");
  await page.getByRole("combobox", { name: "Last order", exact: true }).selectOption("90");
  await page.getByRole("combobox", { name: "Email", exact: true }).selectOption("with");
  await page.waitForFunction(
    () => document.querySelector(".sc-filter-panel .sc-count")?.textContent === "4",
  );
  await page.waitForTimeout(300);
  assert.equal(lists.at(-1).get("city"), "eq.Saida");
  assert.equal(lists.at(-1).get("tags"), 'cs.{"جملة"}');
  assert.match(lists.at(-1).get("last_order_at"), /^gte\./);
  assert.equal(lists.at(-1).get("email"), "not.is.null");
  await button("Clear filters").first().click();
  await page.waitForURL((url) => !url.searchParams.has("city") && !url.searchParams.has("filter"));
  await page.keyboard.press("Escape");
  await page.getByLabel("Sort customers").selectOption("name");
  await page.waitForURL((url) => url.searchParams.get("sort") === "name");
  await page.waitForTimeout(300);
  assert.match(lists.at(-1).get("order"), /^name\.asc,/);

  // The file holds what the list shows, without the internal note.
  const [download] = await Promise.all([page.waitForEvent("download"), button("Export").click()]);
  const csv = await readFile(await download.path(), "utf8");
  assert.equal(csv.trim().split("\r\n").length, 6);
  assert.match(csv, /"Nour Abi Nader","'\+96103000404","nour@example.test"/);
  assert.doesNotMatch(csv, /Call first/);

  // Nobody found, pages, and a list that does not load.
  const search = page.getByPlaceholder("Search name, phone, email or city");
  await search.fill("nobody at all");
  await page.getByText("No customers match these filters.").waitFor();
  await button("Clear filters").click();
  await button("Rami Haddad").waitFor();
  manyRows = true;
  await button("Refresh").click();
  await page.getByText("Page 1 of 3").waitFor();
  await button("Next page").click();
  await page.waitForURL((url) => url.searchParams.get("page") === "2");
  await page.getByText("Showing 21–40 of 45").waitFor();
  assert.equal(lists.at(-1).get("offset"), "20");
  manyRows = false;
  listFails = true;
  await button("Previous page").click();
  await page.getByRole("alert").getByText("connection lost").waitFor();
  listFails = false;
  await button("Retry").click();
  await button("Rami Haddad").waitFor();

  // A chat only for someone with an account; a call for the others.
  await button("Karim Jaber").click();
  await panel.getByRole("link", { name: "Call customer" }).waitFor();
  assert.equal(await panel.getByRole("button", { name: "Open the customer's chat" }).count(), 0);
  await panel.getByText("No orders for this customer yet.").waitFor();
  await button("Rami Haddad").click();
  await button("Open the customer's chat", panel).click();
  await page.waitForURL((url) => url.pathname === "/dashboard/messages");
  assert.match(query().get("customer") ?? "", /^00000000-/);
  await page.goBack();
  await panel.getByRole("heading", { name: "Rami Haddad" }).waitFor();

  // A new customer: a refused save keeps every field.
  await button("Add customer").click();
  const dialog = page.getByRole("dialog", { name: "Add customer" });
  await button("Create customer", dialog).click();
  await page.getByText("Enter a valid customer name and phone.").waitFor();
  assert.equal(creates.length, 0);
  await dialog.getByLabel("Name", { exact: true }).fill("Sara Nassar");
  await dialog.getByLabel("Phone", { exact: true }).fill("+961 71 222 333");
  await dialog.getByLabel("New tag").fill("Wholesale");
  await dialog.getByLabel("VIP customer").check();
  refuse = "phone already used";
  await button("Create customer", dialog).click();
  await page.getByText("Creating customer failed: phone already used").waitFor();
  assert.equal(await dialog.getByLabel("Name", { exact: true }).inputValue(), "Sara Nassar");
  refuse = "";
  await button("Create customer", dialog).click();
  await page.waitForURL((url) => url.pathname === `/dashboard/customers/${omar}`);
  assert.deepEqual(creates.at(-1), {
    p_name: "Sara Nassar",
    p_phone: "+961 71 222 333",
    p_email: null,
    p_city: null,
    p_default_address: null,
    p_tags: ["Wholesale"],
    p_is_vip: true,
    p_is_blocked: false,
    p_internal_notes: null,
  });

  // The customer's page: marks are saved at once and leave typed words alone.
  await page.goto(`${origin}/dashboard/customers/${karim}`);
  const city = page.getByLabel("City", { exact: true });
  await city.fill("Tyre");
  await page.getByLabel("New tag").fill("Slow payer");
  await page.keyboard.press("Enter");
  await button("Make VIP").click();
  await button("Remove VIP").waitFor();
  assert.equal(saves.at(-1).p_is_vip, true);
  assert.equal(saves.at(-1).p_city, "Zahle", "a mark does not save what is being typed");
  assert.equal(await city.inputValue(), "Tyre");
  refuse = "profile refused";
  await button("Save changes").click();
  await page.getByText("Updating customer failed: profile refused").waitFor();
  assert.equal(await city.inputValue(), "Tyre");
  refuse = "";
  await button("Save changes").click();
  await page.getByText("Customer profile saved.").waitFor();
  assert.equal(saves.at(-1).p_city, "Tyre");
  assert.deepEqual(saves.at(-1).p_tags, ["Slow payer"]);
  assert.equal(saves.at(-1).p_is_blocked, true);
  assert.ok(await button("Save changes").isDisabled());
  await button("Remove tag Slow payer").click();
  assert.ok(await button("Save changes").isEnabled());

  // Phones: a row opens the customer; no page is wider than the screen.
  await page.setViewportSize({ width: 390, height: 844 });
  page.once("dialog", (question) => question.accept());
  await page.goto(`${origin}/dashboard/customers`);
  assert.equal(await panel.count(), 0);
  await page.getByRole("button", { name: /^Nour Abi Nader/ }).click();
  await page.waitForURL((url) => url.pathname === `/dashboard/customers/${nour}`);
  await page.getByRole("heading", { name: "Nour Abi Nader" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

// Only admins may take the customers' data out.
const editor = await createDashboardBrowser({ role: "editor", fixtures: dashboardSampleData });
try {
  await editor.context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
  const page = await editor.context.newPage();
  await page.goto(`${origin}/dashboard/customers`);
  await page.getByRole("button", { name: /^Nour Abi Nader/ }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Export", exact: true }).count(), 0);
} finally {
  await editor.browser.close();
}
console.log("customers browser: ok");
