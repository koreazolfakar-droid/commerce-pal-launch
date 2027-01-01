// Scan & Receive in a real browser. The scan RPCs are answered by the real
// migrations running in PGlite, so the screen and the database rules are
// tested together. Nothing reaches a real backend.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createDashboardBrowser } from "./helpers/dashboard-browser.mjs";
import { ADMIN, STAFF, as as runAs, createReceivingDb, one, seedReceiving } from "./helpers/receiving-db.mjs";
import { switchDashboardLanguage, toggleDashboardTheme } from "./helpers/dashboard-account.mjs";

const origin = process.env.SPACE_CALL_DASHBOARD_ORIGIN || "http://127.0.0.1:5173";
const shots = process.env.SPACE_CALL_SCREENSHOTS || "";
if (shots) mkdirSync(shots, { recursive: true });

// One database connection: calls take turns so they never share a role.
let turn = Promise.resolve();
const as = (...args) => {
  const next = turn.then(() => runAs(...args));
  turn = next.catch(() => {});
  return next;
};
const db = await createReceivingDb();
const ids = await seedReceiving(db);
const picture = (color, label) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="${color}"/><text x="100" y="112" font-size="34" font-family="sans-serif" text-anchor="middle" fill="white">${label}</text></svg>`)}`;
await db.query("update store_product_images set url=$1 where url='primary.jpg'", [picture("#334155", "Phone")]);
await db.query("update store_product_variants set image_url=$1 where image_url='cable.jpg'", [picture("#0f766e", "Cable")]);
await db.query("update store_product_images set url=$1 where url='tablet.jpg'", [picture("#7c3aed", "Tablet")]);
await db.query("update store_product_variants set image_url=$1 where image_url='tablet.jpg'", [picture("#7c3aed", "Tablet")]);

const { browser, context } = await createDashboardBrowser();
let uid = STAFF;
let online = true;
let sent = 0;
let dropAnswer = false;
const RPC = /\/rest\/v1\/rpc\/(receiving_scan\w*|save_product_barcode|review_product_barcode)$/;
await context.route((url) => RPC.test(url.pathname), async (route) => {
  if (!online) return route.abort("internetdisconnected");
  const name = new URL(route.request().url()).pathname.match(RPC)[1];
  const args = Object.entries(route.request().postDataJSON() ?? {});
  if (name === "receiving_scan") sent++;
  try {
    const text = `select public.${name}(${args.map(([key], i) => `${key} => $${i + 1}`).join(", ")}) r`;
    const value = await as(db, uid, async () =>
      (await one(db, text, args.map(([, v]) => v))).r);
    if (dropAnswer) {
      dropAnswer = false;
      return route.abort("connectionreset");
    }
    return route.fulfill({ json: value ?? null });
  } catch (error) {
    // The same statuses PostgREST uses.
    const status = /^(55|P0002)/.test(error.code ?? "") ? 500 : error.code === "42501" ? 403 : 400;
    return route.fulfill({ status, json: { message: error.message, code: error.code ?? "P0001", details: null, hint: null } });
  }
});
await context.route((url) => url.pathname.endsWith("/rest/v1/store_purchase_orders") && url.searchParams.get("select")?.startsWith("id,po_number,status,expected_at"), (route) =>
  route.fulfill({ json: [{ id: ids.po, po_number: "PO-1", status: "ordered", expected_at: "2026-12-23", store_suppliers: { name: "Alpha" } }] }));
await context.route((url) => url.pathname.endsWith("/rest/v1/store_product_barcodes"), async (route) =>
  route.fulfill({
    json: (await db.query("select b.*, p.title pt, v.title vt from store_product_barcodes b join store_products p on p.id=b.product_id join store_product_variants v on v.id=b.variant_id where b.status='pending'")).rows
      .map((row) => ({ ...row, store_products: { title: row.pt }, store_product_variants: { title: row.vt }, store_suppliers: null })),
  }));
await context.route((url) => url.pathname.endsWith("/rest/v1/user_roles"), (route) =>
  route.fulfill({ json: { user_id: "x", role: uid === ADMIN ? "admin" : "editor", mfa_required: true, mfa_enrolled_at: new Date().toISOString() } }));

const page = await context.newPage();
page.setDefaultTimeout(12_000);
const problems = [];
page.on("pageerror", (error) => problems.push(error.message));
const counted = async (item) => (await as(db, STAFF, async () =>
  (await one(db, "select public.receiving_scan_state($1) r", [ids.po])).r)).lines.find((l) => l.poItemId === item).counted;
const result = page.getByTestId("receiving-scan-result");
const showing = (name) => page.waitForSelector(`[data-testid=receiving-scan-result][data-result=${name}]`);
/** A USB scanner: fast keys to whatever has the focus, then Enter. */
const wedge = async (code) => {
  await page.keyboard.type(code);
  await page.keyboard.press("Enter");
};
const idle = () => page.waitForFunction(() => {
  const key = Object.keys(localStorage).find((k) => k.startsWith("space-call:receiving-scan:") && !k.endsWith("muted"));
  return key && JSON.parse(localStorage.getItem(key)).pending.length === 0;
});
const shot = async (name, target = page) => shots && target.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
const noOverflow = async (label, target = page) =>
  assert.ok(await target.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${label} has no sideways scroll`);

try {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const response = await page.goto(`${origin}/dashboard/receiving-scan`);
  if (process.env.SPACE_CALL_EXPECT_HEADERS) assert.match(response.headers()["permissions-policy"], /camera=\(self\)/);
  await page.getByRole("button", { name: /Alpha/ }).click();
  const input = page.getByTestId("receiving-scan-input");
  await input.waitFor();
  assert.ok(await input.evaluate((el) => el === document.activeElement), "ready to scan without a click");

  // Counted with no button press, picture and count shown.
  await wedge("0123456789012");
  await showing("accepted");
  assert.match(await result.innerText(), /Phone[\s\S]*1 \/ 10/);
  assert.ok(await result.locator("img").count(), "the product picture is shown");
  await wedge("0123456789012");
  await page.waitForFunction(() => /2 \/ 10/.test(document.querySelector("[data-testid=receiving-scan-result]").innerText));

  // Refusals.
  await wedge("7777777777777");
  await showing("not_on_po");
  assert.match(await result.innerText(), /Tablet/);
  await shot("desktop-refused");
  await wedge("NEW-CODE");
  await showing("unknown_code");
  await wedge("CB-1");
  await showing("accepted");
  await wedge("CB-1");
  await showing("exceeds_remaining");
  assert.equal(await counted(ids.cableLine), 1);

  // Shared barcode: pick the variant.
  await wedge("55555555");
  await page.getByText("Which one is it?").waitFor();
  await page.getByRole("button", { name: /Blue/ }).first().click();
  await showing("accepted");
  assert.equal(await counted(ids.blueLine), 1);

  // After a click elsewhere, the scanner still reaches the scan field.
  await page.getByRole("button", { name: /Sound on/ }).click();
  await wedge("0123456789012");
  await idle();
  assert.equal(await counted(ids.phoneLine), 3);
  assert.ok(await page.getByRole("button", { name: /Sound off/ }).isVisible(), "Enter did not press the button again");

  // Damaged with a quantity, then undo.
  await page.getByRole("button", { name: "Damaged", exact: true }).click();
  await page.getByLabel("Quantity for next scan").fill("2");
  await input.focus();
  await wedge("0123456789012");
  await page.getByText(/Counted · Damaged/).waitFor();
  assert.equal(await counted(ids.phoneLine), 5);
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Undo last" }).click();
  await page.waitForFunction(() => /Undone/.test(document.body.innerText));
  assert.equal(await counted(ids.phoneLine), 3);
  await page.getByRole("button", { name: "Good", exact: true }).click();
  await shot("desktop-session");

  // An answer lost on the way back is retried and still counted once.
  await input.focus();
  dropAnswer = true;
  const before = sent;
  await wedge("0123456789012");
  await page.getByText(/saved on this device/).waitFor();
  await page.getByRole("button", { name: "Try again" }).click();
  await idle();
  assert.equal(sent - before, 2);
  assert.equal(await counted(ids.phoneLine), 4);

  // Offline scans survive a reload.
  online = false;
  await input.focus();
  await wedge("0123456789012");
  await wedge("0123456789012");
  await page.getByText(/2 scans saved on this device/).waitFor();
  online = true;
  await page.reload();
  await input.waitFor();
  await idle();
  assert.equal(await counted(ids.phoneLine), 6);

  // A keyboard in Arabic is reported, never sent.
  const quiet = sent;
  await input.fill("ؤلا-1");
  await input.press("Enter");
  await page.getByText(/keyboard is set to Arabic/).waitFor();
  assert.equal(sent, quiet);

  // Staff link waits for an admin; the admin approves; then it counts.
  await page.getByRole("button", { name: "Link", exact: true }).click();
  await page.getByLabel("Product on this order").selectOption({ label: "Phone (PH-1)" });
  await page.getByLabel("Pieces per scan").fill("2");
  await shot("desktop-link");
  await page.getByRole("button", { name: "Send for approval" }).click();
  await page.getByText("Sent to an admin for approval.").waitFor();
  uid = ADMIN;
  await page.goto(`${origin}/dashboard/receiving-scan`);
  await page.getByRole("button", { name: "Approve" }).click();
  await page.getByText("Code approved.").waitFor();
  await page.getByText("Codes waiting for approval").waitFor({ state: "detached" });
  await shot("desktop-home");
  uid = STAFF;
  await page.goto(`${origin}/dashboard/receiving-scan/${ids.po}`);
  await input.waitFor();
  await wedge("NEW-CODE");
  await showing("accepted");
  assert.equal(await counted(ids.phoneLine), 8);

  // Layouts: phone, tablet, laptop, in both languages.
  for (const lang of ["en", "ar"]) {
    if (lang === "ar") {
      await page.setViewportSize({ width: 1280, height: 860 });
      await switchDashboardLanguage(page);
      await page.getByText("المعدود الآن").waitFor();
      await input.focus();
      await wedge("55555555");
      await page.getByText("أي واحد منهم؟").waitFor();
      await page.getByRole("button", { name: /Red/ }).first().click();
      await showing("accepted");
      await page.waitForTimeout(500);
    }
    for (const [width, height] of [[375, 812], [768, 1024], [1280, 800]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(150);
      await noOverflow(`${lang} ${width}`);
      await shot(`${lang}-${width}`);
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await switchDashboardLanguage(page);
  await page.getByText("Counted now").waitFor();

  // Finish: invoice number is required, then one ordinary draft.
  await page.getByRole("button", { name: "Create receiving draft" }).click();
  await page.getByText("Enter the supplier invoice number.").waitFor();
  await page.getByLabel("Supplier invoice number").fill("INV-77");
  await page.getByRole("button", { name: "Create receiving draft" }).click();
  await page.waitForURL(/\/dashboard\/receivings\//);
  const receipt = await one(db, "select status, invoice_number n from store_receivings");
  assert.deepEqual(receipt, { status: "draft", n: "INV-77" });
  assert.equal((await one(db, "select stock_quantity n from store_product_variants where id=$1", [ids.phoneV])).n, 8, "no stock before approval");
  await page.goto(`${origin}/dashboard/receiving-scan/${ids.po}`);
  await page.getByRole("button", { name: "Open draft" }).waitFor();

  // A scan saved offline that arrives after the draft exists is shown as refused.
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({
    pending: [{ requestId: crypto.randomUUID(), code: "0123456789012", poItemId: null, quantity: 1, condition: "usable" }],
    invoice: "", receiver: "", notes: "",
  })), `space-call:receiving-scan:${ids.po}`);
  await page.goto(`${origin}/dashboard/receiving-scan`);
  await page.goto(`${origin}/dashboard/receiving-scan/${ids.po}`);
  await page.getByRole("alert").getByText("0123456789012").waitFor();

  assert.deepEqual(problems, []);
  console.log("PASS: Scan & Receive browser flow");
} catch (error) {
  await page.screenshot({ path: `${shots || "/tmp"}/failure.png` });
  throw error;
} finally {
  await browser.close();
}
