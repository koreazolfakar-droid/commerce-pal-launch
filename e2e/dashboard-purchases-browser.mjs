// Purchasing: the orders list and its next steps, creating and editing an
// order, the order's life from draft to closed, suppliers with their products,
// and the reorder list. Every kind of save is also refused once.
import assert from "node:assert/strict";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { dashboardSampleData } from "./helpers/dashboard-sample-data.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:4173";
const views = (process.env.SPACE_CALL_DASHBOARD_VIEWS || "desktop-en,phone-ar").split(",");
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const DRAFT = id(810);
const PENDING = id(811);
const LATE = id(801);

/** Every write the page sends, in order: { name, args }. */
const writes = [];
/** Names answered with an error instead. */
const refused = new Set();
/** Order id -> status, to walk one order through its whole life. */
const statuses = new Map();
/** A delivery date for the draft, late in the evening so a time zone slip shows. */
let draftDate = "";
const REFUSAL = "Refused by the test database";
const WRITES =
  /^(create|update|submit|approve|issue|close|reject|reopen|cancel|delete)_store_purchase_order/;

function fixtures(url, request) {
  const [, rpc, name] = url.pathname.match(/\/rest\/v1\/(rpc\/)?(\w+)$/) ?? [];
  if (!name) return dashboardSampleData(url, request);
  const table = !rpc && ["POST", "PATCH", "DELETE"].includes(request.method());
  if (table || (rpc && WRITES.test(name))) {
    const key = rpc ? name.replace(/_v2$/, "") : `${request.method()} ${name}`;
    const args = request.postDataJSON() ?? {};
    writes.push({ name: key, args, query: Object.fromEntries(url.searchParams) });
    if (refused.has(key)) return { status: 400, json: { message: REFUSAL } };
    if (rpc) return { json: args.p_purchase_order_id ?? id(899) };
    return { json: { id: id(898), name: "New", is_active: true, unit_cost: 1, ...args } };
  }
  const answer = dashboardSampleData(url, request);
  if (name === "store_purchase_orders" && answer && (statuses.size || draftDate)) {
    const body = JSON.parse(answer.body ?? JSON.stringify(answer.json));
    const change = (row) => ({
      ...row,
      status: statuses.get(row.id) ?? row.status,
      expected_at: draftDate && row.id === DRAFT ? draftDate : row.expected_at,
    });
    const { body: _body, ...rest } = answer;
    return { ...rest, json: Array.isArray(body) ? body.map(change) : body && change(body) };
  }
  return answer;
}

const only = (name) => writes.filter((write) => write.name === name);

async function run(view) {
  const phone = view.startsWith("phone");
  const ar = view.endsWith("ar");
  const L = (en, arabic) => (ar ? arabic : en);
  writes.length = 0;
  statuses.clear();
  refused.clear();
  const { browser, context } = await createDashboardBrowser({ role: "admin", fixtures });
  draftDate = "";
  const errors = [];
  try {
    context.setDefaultTimeout(15_000);
    await context.addInitScript(
      (lang) => localStorage.setItem("spacecall-language", lang),
      ar ? "ar" : "en",
    );
    const page = await context.newPage();
    page.on("pageerror", (error) => errors.push(error.message));
    const messages = [];
    page.on("dialog", (dialog) => {
      messages.push(dialog.message());
      void dialog.accept();
    });
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1440, height: 900 });
    const open = async (path) => {
      await page.goto(`${origin}/dashboard${path}`);
      await page.locator("main h1, header h1").first().waitFor({ state: "attached" });
    };
    const fits = async () =>
      assert.ok(
        await page.evaluate(
          () => document.scrollingElement.scrollWidth <= document.scrollingElement.clientWidth,
        ),
        `no sideways scrolling (${view}, ${page.url()})`,
      );
    const button = (name) => page.getByRole("button", { name, exact: true });
    /** Presses, expects the refusal to be told, then presses again and expects one good save. */
    const refusedThenSaved = async (name, press) => {
      const before = only(name).length;
      refused.add(name);
      await press();
      await page.getByText(REFUSAL).first().waitFor();
      refused.delete(name);
      await press();
      await page.waitForFunction(() => true);
      for (let tries = 0; only(name).length < before + 2 && tries < 50; tries += 1)
        await page.waitForTimeout(100);
      assert.equal(only(name).length, before + 2, name);
      return only(name).at(-1).args;
    };

    // The list: stages, overdue, search, and its filters in the address.
    await open("/purchase-orders");
    const orders = phone ? page.locator(".sc-cards > li") : page.locator(".sc-table tbody tr");
    await orders.first().waitFor();
    const all = await orders.count();
    await page.getByRole("button", { name: L(/^Draft/, /^مسودة/) }).click();
    assert.equal(new URL(page.url()).searchParams.get("status"), "draft");
    assert.equal(await orders.count(), 1);
    // Phones have an "All" chip; the desktop strip is cleared with the link beside the filters.
    await (
      phone
        ? page.getByRole("button", { name: L(/^All statuses/, /^الكل/) })
        : button(L("Clear filters", "مسح الفلاتر")).first()
    ).click();
    assert.equal(await orders.count(), all);
    const late = phone
      ? page.locator(".sc-purchases-late")
      : page.locator(".sc-purchases-late").getByRole("button");
    await late.click();
    assert.equal(new URL(page.url()).searchParams.get("delivery"), "overdue");
    assert.equal(await orders.count(), 1);
    await late.click();
    await page.getByRole("searchbox").first().fill("zzz");
    await page.waitForFunction(() => !document.querySelector(".sc-cards > li, .sc-table tbody tr"));
    await button(L("Clear filters", "مسح الفلاتر")).first().click();
    assert.equal(await orders.count(), all);
    await fits();
    if (!phone) {
      const submit = page.getByRole("button", { name: L(/^Submit PO /, /^إرسال أمر الشراء /) });
      const sent = await refusedThenSaved("submit_store_purchase_order", () => submit.click());
      assert.equal(sent.p_purchase_order_id, DRAFT);
      assert.ok(sent.p_expected_updated_at, "a submit says which version it read");
      const approve = page.locator(".sc-table tbody").getByRole("button", {
        name: L(/^Approve PO /, /^الموافقة على أمر الشراء |^موافقة/),
      });
      const dialog = page.getByRole("dialog");
      await approve.click();
      await dialog.waitFor();
      const agreed = await refusedThenSaved("approve_store_purchase_order", () =>
        dialog.locator("button.is-primary, .sc-btn.is-primary").last().click(),
      );
      assert.equal(agreed.p_purchase_order_id, PENDING);
      await dialog.waitFor({ state: "detached" });
    }
    await orders.first().click();
    await page.waitForURL(/\/purchase-orders\/[0-9a-f-]{36}$/);

    // One order from draft to closed; each step refused once before it goes through.
    const steps = [
      ["submit_store_purchase_order", "pending_approval", "Submit for approval", "إرسال للاعتماد"],
      ["reject_store_purchase_order", "rejected", "Reject", "رفض"],
      ["reopen_store_purchase_order", "draft", "Reopen draft", "إعادة فتح المسودة"],
      [
        "approve_store_purchase_order",
        "approved",
        "Approve PO",
        "اعتماد أمر الشراء",
        "pending_approval",
      ],
      ["issue_store_purchase_order", "ordered", "Issue PO", "إصدار أمر الشراء"],
      ["close_store_purchase_order", "closed", "Close PO", "إغلاق أمر الشراء", "received"],
    ];
    for (const [rpc, next, en, arabic, from] of steps) {
      if (from) statuses.set(DRAFT, from);
      await open(`/purchase-orders/${DRAFT}`);
      const press = button(L(en, arabic));
      await press.waitFor();
      let args;
      if (rpc.startsWith("reject")) {
        await press.click();
        const dialog = page.getByRole("dialog");
        const confirm = dialog.locator("button[type=submit]");
        assert.ok(await confirm.isDisabled(), "a refusal needs a reason");
        await dialog.getByRole("textbox").fill("Too expensive");
        refused.add(rpc);
        await confirm.click();
        await page.getByText(REFUSAL).first().waitFor();
        assert.equal(await dialog.getByRole("textbox").inputValue(), "Too expensive");
        refused.delete(rpc);
        statuses.set(DRAFT, next);
        await confirm.click();
        await dialog.waitFor({ state: "detached" });
        args = only(rpc).at(-1).args;
        assert.equal(args.p_reason, "Too expensive");
      } else {
        args = await refusedThenSaved(rpc, () => press.click());
        statuses.set(DRAFT, next);
      }
      assert.equal(args.p_purchase_order_id, DRAFT);
      await fits();
    }
    statuses.set(DRAFT, "ordered");
    await open(`/purchase-orders/${DRAFT}`);
    await button(L("Receive PO", "استلام أمر شراء")).waitFor();
    await button(L("Scan & receive", "امسح واستلم")).waitFor();
    await button(L("Purchase order actions", "إجراءات أمر الشراء")).click();
    await page.getByRole("menuitem", { name: L("Cancel PO", "إلغاء أمر الشراء") }).click();
    await page.getByRole("dialog").getByRole("textbox").fill("Not needed");
    await page.getByRole("dialog").locator("button[type=submit]").click();
    await page.getByRole("dialog").waitFor({ state: "detached" });
    assert.equal(only("cancel_store_purchase_order")[0].args.p_reason, "Not needed");
    statuses.clear();

    // Create: the reorder link brings the item and its supplier.
    await open(`/purchase-orders/new?variant=${id(403)}&supplier=${id(702)}`);
    const number = page.getByPlaceholder("PO-2026-001");
    await number.waitFor();
    await number.fill("PO-TEST-9");
    const fields = page.getByRole("combobox");
    await page.waitForFunction(
      (supplier) =>
        [...document.querySelectorAll("select")].some((field) => field.value === supplier),
      id(702),
    );
    assert.ok(
      (await fields.evaluateAll((list) => list.map((field) => field.value))).includes(id(403)),
      "the item of the link is the first line",
    );
    await page.getByRole("spinbutton", { name: L("Paid qty", "الكمية المدفوعة") }).fill("6");
    await page.getByRole("spinbutton", { name: L("Unit cost", "تكلفة الوحدة") }).fill("12.5");
    await page.getByRole("spinbutton", { name: L("Shipping", "الشحن") }).fill("5");
    await page.getByText("$80.00").first().waitFor();
    await fits();
    refused.add("create_store_purchase_order");
    const save = button(L("Save PO draft", "حفظ مسودة أمر الشراء"));
    await save.click();
    await page.getByText(REFUSAL).first().waitFor();
    assert.equal(await number.inputValue(), "PO-TEST-9", "a refused save keeps what was typed");
    refused.delete("create_store_purchase_order");
    await save.click();
    await page.waitForURL(/\/purchase-orders$/);
    const created = only("create_store_purchase_order");
    assert.equal(created.length, 2);
    assert.equal(created[1].args.p_po_number, "PO-TEST-9");
    assert.equal(created[1].args.p_supplier_id, id(702));
    assert.deepEqual(
      created[1].args.p_items.map((item) => [item.variant_id, item.expected_quantity]),
      [[id(403), 6]],
    );
    assert.equal(created[1].args.p_shipping_amount, 5);

    // Edit: the delivery date survives a save, and leaving asks first.
    draftDate = "2027-01-15T22:30:00.000Z";
    await open(`/purchase-orders/${DRAFT}/edit`);
    const quantity = page
      .getByRole("spinbutton", { name: L("Paid qty", "الكمية المدفوعة") })
      .first();
    await quantity.waitFor();
    const when = await page.locator("input[type=datetime-local]").inputValue();
    assert.ok(when, "the draft has a delivery date");
    await quantity.fill("9");
    const saveEdit = button(L("Save draft changes", "حفظ تعديلات المسودة"));
    refused.add("update_store_purchase_order_draft");
    await saveEdit.click();
    await page.getByText(REFUSAL).first().waitFor();
    refused.delete("update_store_purchase_order_draft");
    await saveEdit.click();
    await page.waitForURL(new RegExp(`${DRAFT}$`));
    const edited = only("update_store_purchase_order_draft").at(-1).args;
    assert.equal(edited.p_expected_at, draftDate);
    draftDate = "";

    // Suppliers: a new one, a change, a place, and the products of one of them.
    await open("/suppliers");
    const dialog = page.getByRole("dialog");
    await button(L("New supplier", "مورد جديد")).click();
    await dialog.getByPlaceholder(L("Supplier name", "اسم المورد")).fill("Cedar Mobile");
    const saveSupplier = dialog.getByRole("button", { name: L("Save supplier", "حفظ المورد") });
    await refusedThenSaved("POST store_suppliers", () => saveSupplier.click());
    await dialog.waitFor({ state: "detached" });
    await page
      .getByRole("button", { name: /Anker Levant/ })
      .first()
      .click();
    await dialog.getByRole("checkbox").uncheck();
    const changed = await refusedThenSaved("PATCH store_suppliers", () => saveSupplier.click());
    assert.equal(changed.is_active, false);
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("button", { name: /Main shop/ }).click();
    await dialog.getByRole("textbox").last().fill("Hamra, Bliss street");
    await refusedThenSaved("PATCH store_procurement_locations", () =>
      dialog.locator("button[type=submit]").click(),
    );
    await dialog.waitFor({ state: "detached" });
    await fits();

    await open("/suppliers?view=mapping");
    const products = page.getByTestId("mapping-row");
    await products.first().waitFor();
    const unlinked = page.getByRole("button", { name: L(/^No supplier yet/, /^بلا مورّد ?\d/) });
    await unlinked.click();
    assert.ok((await products.count()) > 0);
    await products.first().click();
    await dialog.getByRole("button", { name: L("Add supplier", "زيد مورّد") }).click();
    await dialog.getByRole("combobox").first().selectOption({ index: 1 });
    await dialog.getByRole("spinbutton").first().fill("11");
    const linked = await refusedThenSaved("POST store_supplier_products", () =>
      dialog.locator("button[type=submit]").click(),
    );
    assert.equal(linked.unit_cost, 11);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    await button(L("Suggest from purchase orders", "اقتراحات من أوامر الشراء")).click();
    await dialog.getByRole("button", { name: L("Link", "اربط"), exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await fits();

    // Reorder: a wrong target says so; "Order" opens the form with the item.
    await open("/procurement");
    const target = page.getByRole("spinbutton");
    await target.fill("0");
    await page.locator("#procurement-target-error").waitFor();
    await target.fill("25");
    await page.getByRole("link", { name: L(/^Order iPhone/, /^اطلب iPhone/) }).click();
    await page.waitForURL(/\/purchase-orders\/new\?variant=.+&supplier=/);
    await fits();

    assert.deepEqual(errors, []);
    assert.ok(messages.length, "a submit asks first");
    console.log(`Purchasing checks passed (${view}).`);
  } finally {
    await browser.close();
  }
}

for (const view of views) await run(view);

// Staff see that an order waits for an admin; they are not offered the decision.
statuses.clear();
const { browser, context } = await createDashboardBrowser({ fixtures });
try {
  await context.addInitScript(() => localStorage.setItem("spacecall-language", "en"));
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${origin}/dashboard/purchase-orders`);
  await page.locator(".sc-table tbody tr").first().waitFor();
  assert.equal(await page.getByRole("button", { name: /^Approve PO/ }).count(), 0);
  await page.goto(`${origin}/dashboard/purchase-orders/${PENDING}`);
  await page.getByText("This order waits for an admin to approve it.").waitFor();
  assert.equal(await page.getByRole("button", { name: /^(Approve PO|Reject)$/ }).count(), 0);
  await page.goto(`${origin}/dashboard/purchase-orders/${LATE}`);
  await page.getByRole("button", { name: "Receive PO", exact: true }).waitFor();
  console.log("Purchasing checks passed (staff).");
} finally {
  await browser.close();
}
