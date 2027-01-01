// Free units, rejected units, gifts, the approval limit, the printed receiving
// note and stock levels in a real browser, answered by the real migrations in
// PGlite. Nothing reaches a real backend.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { serveFromDatabase } from "./helpers/pglite-rest.mjs";
import { ADMIN, STAFF, createReceivingDb, one, seedReceiving } from "./helpers/receiving-db.mjs";
import { switchDashboardLanguage, toggleDashboardTheme } from "./helpers/dashboard-account.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const shots = process.env.SPACE_CALL_SCREENSHOTS || "";
if (shots) mkdirSync(shots, { recursive: true });

const db = await createReceivingDb();
const ids = await seedReceiving(db);
// PO-1: 8 phones are paid at $12 and 2 are free.
await db.query("update store_purchase_order_items set foc_quantity = 2 where id = $1", [
  ids.phoneLine,
]);
if (!(await one(db, "select 1 from store_procurement_locations where is_active")))
  await db.query(
    "insert into store_procurement_locations(name, code) values ('Main store', 'MAIN')",
  );

// Granted to staff in production; the test database has only the procurement migrations.
await db.exec(
  "grant select on store_products, store_product_variants, store_product_images, store_inventory_movements to authenticated",
);

const picture = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#475569"/></svg>')}`;
await db.query("update store_product_images set url=$1 where is_primary", [picture]);
await db.query("update store_product_variants set image_url=$1 where image_url is not null", [
  picture,
]);

const { browser, context } = await createDashboardBrowser();
let uid = STAFF;
await serveFromDatabase(context, db, () => uid);
await context.route(
  (url) => url.pathname.endsWith("/rest/v1/user_roles"),
  (route) =>
    route.fulfill({
      json: {
        user_id: "x",
        role: uid === ADMIN ? "admin" : "editor",
        mfa_required: true,
        mfa_enrolled_at: new Date().toISOString(),
      },
    }),
);

await context.route(
  (url) => url.pathname.endsWith("/rest/v1/rpc/dashboard_inventory_products_page"),
  async (route) => {
    const rows = (
      await db.query(`select p.id product_id, p.title product_name, p.status product_status, v.id variant_id,
    v.title variant_title, v.sku, v.barcode, v.stock_quantity stock, v.track_inventory, v.is_active variant_active
    from store_products p join store_product_variants v on v.product_id=p.id order by p.title`)
    ).rows;
    const products = [...new Set(rows.map((row) => row.product_id))].map((id) => {
      const variants = rows.filter((row) => row.product_id === id);
      return {
        ...variants[0],
        brand: "",
        category_id: null,
        category: "",
        image: "",
        total_count: 4,
        product_stock: variants.reduce((sum, row) => sum + row.stock, 0),
        variants,
      };
    });
    return route.fulfill({ json: products });
  },
);

const page = await context.newPage();
page.setDefaultTimeout(12_000);
const problems = [];
page.on("pageerror", (error) => problems.push(error.message));
page.on("dialog", (dialog) => dialog.accept());
const shot = async (name) =>
  shots && page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
const layouts = async (name) => {
  for (const lang of ["EN", "AR"]) {
    await page.setViewportSize({ width: 1440, height: 1000 });
    if (lang === "AR") await switchDashboardLanguage(page);
    for (const width of [375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 1, `${name} ${lang} ${width} has no sideways scroll (${wide}px)`);
      await shot(`${name}-${lang.toLowerCase()}-${width}`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await switchDashboardLanguage(page);
};
const stock = async (id) =>
  (await one(db, "select stock_quantity n from store_product_variants where id=$1", [id])).n;

try {
  await page.setViewportSize({ width: 1440, height: 1000 });

  // A new order: 10 paid + 2 free are stored as 12 units, and only 10 are owed.
  await page.goto(`${origin}/dashboard/purchase-orders/new`);
  await page.getByLabel("Paid qty").first().fill("10");
  await page.getByLabel("Free qty").first().fill("2");
  await page.getByLabel("Unit cost").first().fill("20");
  await page.getByText("$200.00").filter({ visible: true }).first().waitFor();
  await page.getByPlaceholder("PO-2026-001").fill("PO-FREE");
  await layouts("order");
  await page.getByRole("button", { name: "Save PO draft" }).click();
  await page.waitForURL(/\/dashboard\/purchase-orders$/);
  const order = await one(
    db,
    `select o.id, i.expected_quantity e, i.foc_quantity f from store_purchase_orders o
    join store_purchase_order_items i on i.purchase_order_id=o.id where o.po_number='PO-FREE'`,
  );
  assert.deepEqual([order.e, order.f], [12, 2]);
  await page.goto(`${origin}/dashboard/purchase-orders/${order.id}`);
  await page.getByText("2 free").filter({ visible: true }).first().waitFor();
  await page.getByText("$200.00").filter({ visible: true }).first().waitFor();
  await page.goto(`${origin}/dashboard/purchase-orders/${order.id}/edit`);
  await page.getByLabel("Paid qty").waitFor();
  assert.deepEqual(
    [
      await page.getByLabel("Paid qty").inputValue(),
      await page.getByLabel("Free qty").inputValue(),
    ],
    ["10", "2"],
  );

  // Scan nine phones; the paid eight come first, so one is free. Reject one case.
  await page.goto(`${origin}/dashboard/receiving-scan/${ids.po}`);
  const input = page.getByTestId("receiving-scan-input");
  await input.waitFor();
  await page.getByLabel("Quantity for next scan").fill("9");
  await input.focus();
  await page.keyboard.type("0123456789012");
  await page.keyboard.press("Enter");
  await page.getByText("9 / 10").first().waitFor();
  const phone = page.getByTestId("receiving-scan-line").filter({ hasText: "Phone" });
  assert.match(await phone.innerText(), /1 \/ 2[\s\S]*\$96\.00/);
  await page.getByRole("button", { name: "Record rejected units" }).click();
  await page.getByRole("dialog").getByRole("combobox").selectOption({ label: "Case · Red" });
  await page.getByLabel("Reason").fill("Wrong color");
  await page.getByRole("button", { name: "Add to receipt" }).click();
  await page.getByTestId("scan-rejection").waitFor();
  await page.reload();
  await page.getByTestId("scan-rejection").waitFor();
  await layouts("scan");
  await page.getByLabel("Supplier invoice number").fill("INV-9");
  await page.getByRole("button", { name: "Create receiving draft" }).click();
  await page.waitForURL(/\/dashboard\/receivings\//);
  const receiptUrl = page.url();
  const receiptId = receiptUrl.split("/").pop();

  // The receipt: free and rejected units are there, and only paid units are owed.
  await page.getByText("$96.00").filter({ visible: true }).first().waitFor();
  const line = (sku) =>
    page
      .locator("article.rc-line", { has: page.getByLabel("Invoice cost") })
      .filter({ hasText: sku })
      .last();
  const phoneRow = line("Phone");
  assert.equal(await phoneRow.getByLabel("Of which free").inputValue(), "1");
  assert.equal(await line("Case · Red").getByLabel("Rejected", { exact: true }).inputValue(), "1");
  await phoneRow.getByLabel("Received").fill("10");
  assert.equal(await phoneRow.getByLabel("Of which free").inputValue(), "2");

  // A gift: refused when it is on the order or not in the system, else listed.
  await page.getByRole("button", { name: "Add a gift" }).click();
  const dialog = page.getByRole("dialog");
  for (const [code, message] of [
    ["0123456789012", /This product is on the order/],
    ["NOPE", /not in the system/],
  ]) {
    await dialog.getByLabel(/Scan the barcode/).fill(code);
    await dialog.getByLabel("Quantity").fill("3");
    await dialog.getByLabel("Reason").fill("Launch promotion");
    await dialog.getByRole("button", { name: "Add gift" }).click();
    await dialog.getByRole("alert").getByText(message).waitFor();
  }
  await dialog.getByLabel(/Scan the barcode/).fill("7777777777777");
  await dialog.getByRole("button", { name: "Add gift" }).click();
  await page.getByTestId("receiving-gift").getByText("Tablet").waitFor();
  assert.equal(
    await phoneRow.getByLabel("Received").inputValue(),
    "10",
    "adding a gift keeps unsaved numbers",
  );

  // More than 2% above the order: staff are told, and the database refuses.
  await phoneRow.getByLabel("Invoice cost").fill("13");
  await page.getByTestId("receiving-admin-limits").getByText(/2%/).waitFor();
  await page.getByText("$104.00").waitFor(); // 8 paid × $13, before saving
  await layouts("receipt");
  await page.getByRole("button", { name: "Approve receiving" }).click();
  await page
    .getByText(
      "The price differs from the order by more than 2%. An admin must approve this receipt.",
    )
    .waitFor();
  assert.equal(await stock(ids.phoneV), 8);
  await phoneRow.getByLabel("Invoice cost").fill("12.24");
  await page.getByTestId("receiving-admin-limits").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Approve receiving" }).click();
  await page.getByText("Stock and inventory movements were recorded").waitFor();
  assert.deepEqual(
    [await stock(ids.phoneV), await stock(ids.caseRed), await stock(ids.tabletV)],
    [18, 0, 3],
  );
  assert.equal(await page.getByRole("button", { name: "Add a gift" }).count(), 0);
  await page.getByText("Rejected because: Wrong color").waitFor();
  await layouts("approved");

  // The printed note has quantities, the gift and signatures, and no prices.
  await page.evaluate(() => {
    window.print = () => {
      window.printed = true;
    };
  });
  await page.getByRole("button", { name: "Print receiving note" }).click();
  await page.waitForFunction(() => window.printed);
  await page.emulateMedia({ media: "print" });
  const note = page.getByTestId("receiving-note");
  await note.waitFor({ state: "visible" });
  const text = await note.innerText();
  assert.match(text, /Goods received note/i);
  assert.match(
    text,
    /INV-9[\s\S]*Phone[\s\S]*Tablet[\s\S]*Launch promotion[\s\S]*Wrong color[\s\S]*Received by/,
  );
  assert.doesNotMatch(text, /\$|12\.24/);
  assert.equal(
    await page.getByRole("button", { name: "Open PO" }).isVisible(),
    false,
    "only the note is printed",
  );
  await shot("note");
  await page.emulateMedia({ media: "screen" });

  // The form without a scanner: a line may hold only rejected units, with a reason.
  await page.goto(`${origin}/dashboard/receiving/${ids.po}`);
  await page.getByLabel("Rejected: Cable").fill("1");
  await page.getByPlaceholder(/INV/).first().fill("INV-10");
  await page.getByRole("button", { name: "Create receiving draft" }).click();
  await page.getByText("Cable: write why the units were rejected.").waitFor();
  await page.getByLabel("Rejection reason: Cable").fill("Torn box");
  await shot("manual");
  await page.getByRole("button", { name: "Create receiving draft" }).click();
  await page.getByText("INV-10").filter({ visible: true }).first().waitFor();
  const manual = await one(
    db,
    `select i.received_quantity r, i.rejected_quantity x, i.rejection_reason w from store_receiving_items i
    join store_receivings r on r.id=i.receiving_id where r.invoice_number='INV-10'`,
  );
  assert.deepEqual(manual, { r: 0, x: 1, w: "Torn box" });

  // Stock levels: set on the inventory page, used by the reorder list and the scan screen.
  await page.goto(`${origin}/dashboard/inventory`);
  await page.getByRole("button", { name: /^Phone/, expanded: false }).first().click();
  await page.getByRole("button", { name: /Stock levels: Phone/ }).click();
  await page.getByRole("spinbutton", { name: "Minimum" }).fill("20");
  await page.getByRole("spinbutton", { name: "Maximum" }).fill("5");
  await page.getByRole("button", { name: "Save levels" }).click();
  await page.getByText(/the maximum above the minimum/).waitFor();
  await page.getByRole("spinbutton", { name: "Maximum" }).fill("30");
  await page.getByRole("button", { name: "Save levels" }).click();
  await page.getByText("Min 20 · Max 30").waitFor();
  await page.getByText("Below min 20").waitFor();
  await layouts("inventory");
  await page.goto(`${origin}/dashboard/procurement`);
  const suggestion = page.getByRole("row").filter({ hasText: "Phone" });
  await suggestion.getByText("Min 20 · Max 30").waitFor();
  await layouts("reorder");

  assert.equal(
    (
      await one(
        db,
        "select count(*)::int n from store_procurement_events where receiving_id=$1 and event_type='receiving_gift_added'",
        [receiptId],
      )
    ).n,
    1,
  );
  assert.deepEqual(problems, []);
  console.log("PASS: free units, gifts, limits, note and stock levels");
} catch (error) {
  await page.screenshot({ path: `${shots || "/tmp"}/failure.png`, fullPage: true });
  console.error(problems, page.url());
  throw error;
} finally {
  await browser.close();
}
process.exit(0);
