import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ADMIN, CUSTOMER, STAFF, as, createReceivingDb, one, seedReceiving } from "./helpers/receiving-db.mjs";

const PHONE = "0123456789012";

async function setup() {
  const db = await createReceivingDb();
  const ids = await seedReceiving(db);
  const call = (uid, text, params) => as(db, uid, async () => (await one(db, `select ${text} r`, params)).r);
  const api = {
    scan: (code, o = {}) =>
      call(o.uid ?? STAFF, "public.receiving_scan($1,$2,$3,$4,$5,$6)", [
        o.po ?? ids.po, o.requestId ?? randomUUID(), code, o.item ?? null, o.quantity ?? 1, o.condition ?? "usable",
      ]),
    state: (uid = STAFF) => call(uid, "public.receiving_scan_state($1)", [ids.po]),
    undo: (id, uid = STAFF) => call(uid, "public.receiving_scan_undo($1)", [id]),
    draft: (invoice, uid = STAFF) =>
      call(uid, "public.receiving_scan_create_draft($1,$2,$3,$4)", [ids.po, invoice, "Sam", "note"]),
    link: (uid, input) => call(uid, "public.save_product_barcode($1)", [input]),
    exceptions: (uid = STAFF) => call(uid, "public.receiving_scan_exceptions(null)", []),
    dismiss: (id, note, uid = STAFF) => call(uid, "public.receiving_scan_dismiss_exception($1,$2)", [id, note]),
  };
  const line = async (id) => (await api.state()).lines.find((l) => l.poItemId === id);
  return { db, ids, line, ...api };
}

test("only products on the selected purchase order are counted; everything else is logged and never added", async () => {
  const { db, ids, scan, line, state } = await setup();
  const ok = await scan(PHONE);
  assert.equal(ok.result, "accepted");
  assert.equal(ok.poItemId, ids.phoneLine);
  assert.deepEqual([ok.counted, ok.remaining], [1, 10]);
  assert.deepEqual(ok.product, { title: "Phone", imageUrl: "primary.jpg" });

  const other = await scan("7777777777777");
  assert.equal(other.result, "not_on_po");
  assert.deepEqual(other.product, { title: "Tablet", imageUrl: "tablet.jpg" });
  const unknown = await scan("999");
  assert.equal(unknown.result, "unknown_code");
  assert.equal(unknown.product, null);

  assert.equal((await line(ids.phoneLine)).counted, 1);
  assert.equal((await state()).lines.length, 4, "no line is added to the PO");
  assert.equal((await one(db, "select count(*)::int n from store_products")).n, 4, "no product is created");
  assert.equal((await one(db, "select count(*)::int n from store_receiving_scans")).n, 3, "every scan is logged");
  assert.equal((await one(db, "select stock_quantity n from store_product_variants where id=$1", [ids.phoneV])).n, 8);
});

test("the state shows what the receiver needs", async () => {
  const { ids, scan, line, state } = await setup();
  await scan(PHONE, { quantity: 2 });
  await scan(PHONE, { condition: "damaged" });
  const s = await state();
  assert.deepEqual([s.poNumber, s.supplierName, s.currency, s.blockedReason], ["PO-1", "Alpha", "USD", null]);
  const { barcode, ...phone } = await line(ids.phoneLine);
  assert.equal(barcode, PHONE);
  assert.deepEqual(phone, {
    poItemId: ids.phoneLine, productId: ids.phone, variantId: ids.phoneV, title: "Phone", sku: "PH-1",
    imageUrl: "primary.jpg", ordered: 10, freeOrdered: 0, minStock: null, maxStock: null, previouslyReceived: 0, remaining: 10,
    counted: 3, usable: 2, damaged: 1, unitCost: 12, currentStock: 8, serialTracking: false,
  });
  assert.deepEqual(s.recent.map((r) => [r.result, r.units, r.condition]), [["accepted", 1, "damaged"], ["accepted", 2, "usable"]]);
});

test("a repeated request is counted once and returns the same answer", async () => {
  const { ids, scan, line } = await setup();
  const requestId = randomUUID();
  const first = await scan(PHONE, { requestId });
  const second = await scan(PHONE, { requestId });
  assert.equal(second.scanId, first.scanId);
  assert.equal(second.replayed, true);
  assert.equal((await line(ids.phoneLine)).counted, 1);
  await assert.rejects(scan("CB-1", { requestId }), /scan_request_reused/);
});

test("a scan can never take a line past the remaining quantity", async () => {
  const { ids, scan, line } = await setup();
  assert.equal((await scan("cb-1")).result, "accepted");
  assert.equal((await scan("CB-1", { uid: ADMIN })).result, "exceeds_remaining");
  assert.equal((await scan("CB-1", { condition: "damaged" })).result, "exceeds_remaining");
  assert.equal((await scan(PHONE, { quantity: 11 })).result, "exceeds_remaining");
  assert.equal((await line(ids.cableLine)).counted, 1);
  assert.equal((await line(ids.phoneLine)).counted, 0);
});

test("UPC-A and EAN-13 readings of one code match", async () => {
  const { scan } = await setup();
  assert.equal((await scan("123456789012")).result, "accepted");
});

test("a barcode shared by two variants asks which one, and refuses a line it does not match", async () => {
  const { ids, scan, line } = await setup();
  const first = await scan("55555555");
  assert.equal(first.result, "ambiguous");
  assert.deepEqual(new Set(first.candidates), new Set([ids.redLine, ids.blueLine]));
  assert.equal((await scan("55555555", { item: ids.blueLine })).result, "accepted");
  assert.equal((await line(ids.blueLine)).counted, 1);
  await assert.rejects(scan("55555555", { item: ids.phoneLine }), /scan_line_mismatch/);
});

test("an item without a barcode can be counted by hand, and is marked as manual", async () => {
  const { db, ids, scan } = await setup();
  assert.equal((await scan(null, { item: ids.cableLine })).result, "accepted");
  assert.equal((await one(db, "select method from store_receiving_scans")).method, "manual");
  await assert.rejects(scan(null, { item: randomUUID() }), /purchase_order_item_not_found/);
  await assert.rejects(scan(null), /scan_code_required/);
});

test("linked codes: a box counts its units, pending links do not count, other suppliers' codes do not match", async () => {
  const { ids, scan, link, line } = await setup();
  await link(ADMIN, { code: "BOX-5", variantId: ids.phoneV, unitsPerScan: 5, supplierId: ids.alpha });
  await link(ADMIN, { code: "BETA-1", variantId: ids.phoneV, supplierId: ids.beta });
  await link(STAFF, { code: "NEW-1", variantId: ids.phoneV });
  const box = await scan("box-5");
  assert.deepEqual([box.result, box.units, box.counted], ["accepted", 5, 5]);
  assert.equal((await scan("BOX-5", { quantity: 2 })).result, "exceeds_remaining");
  assert.equal((await scan("BETA-1")).result, "unknown_code");
  assert.equal((await scan("NEW-1")).result, "unknown_code");
  assert.equal((await line(ids.phoneLine)).counted, 5);
});

test("supplier SKUs match, and a switched-off supplier link blocks the product", async () => {
  const { db, ids, scan } = await setup();
  await db.query("insert into store_supplier_products(supplier_id, product_id, variant_id, supplier_sku) values ($1,$2,$3,'ALPHA-9'),($4,$2,$3,'BETA-9')", [ids.alpha, ids.phone, ids.phoneV, ids.beta]);
  assert.equal((await scan("alpha-9")).result, "accepted");
  assert.equal((await scan("beta-9")).result, "unknown_code");
  await db.query("update store_supplier_products set is_active=false where supplier_id=$1", [ids.alpha]);
  assert.equal((await scan(PHONE)).result, "supplier_link_inactive");
});

test("archived products and inactive variants are refused", async () => {
  const { db, ids, scan } = await setup();
  await db.query("update store_product_variants set is_active=false where id=$1", [ids.phoneV]);
  await db.query("update store_products set status='archived' where id=$1", [ids.cable]);
  assert.equal((await scan(PHONE)).result, "inactive_product");
  assert.equal((await scan("CB-1")).result, "inactive_product");
  assert.equal((await scan(null, { item: ids.phoneLine })).result, "inactive_product");
});

test("undo removes a count once, keeps the trace, and rejected scans cannot be undone", async () => {
  const { db, ids, scan, undo, line } = await setup();
  const accepted = await scan(PHONE, { quantity: 3 });
  await undo(accepted.scanId);
  await undo(accepted.scanId);
  assert.equal((await line(ids.phoneLine)).counted, 0);
  const row = await one(db, "select undone_by, undone_at is not null as done from store_receiving_scans where id=$1", [accepted.scanId]);
  assert.deepEqual(row, { undone_by: STAFF, done: true });
  await assert.rejects(undo((await scan("999")).scanId), /scan_not_undoable/);
});

test("finishing creates one normal draft at PO cost, locks the scans, and approval updates stock and ledger", async () => {
  const { db, ids, scan, draft, undo, state } = await setup();
  const first = await scan(PHONE, { quantity: 6 });
  await scan(PHONE, { condition: "damaged" });
  await scan("CB-1");
  const id = await draft("INV-1");
  const lines = (await db.query("select purchase_order_item_id item, received_quantity r, damaged_quantity d, unit_cost::float c from store_receiving_items where receiving_id=$1 order by c desc", [id])).rows;
  assert.deepEqual(lines, [
    { item: ids.phoneLine, r: 6, d: 1, c: 12 },
    { item: ids.cableLine, r: 1, d: 0, c: 3 },
  ]);
  await assert.rejects(undo(first.scanId), /scan_locked/);
  await assert.rejects(scan(PHONE), /receiving_draft_exists/);
  await assert.rejects(draft("INV-2"), /receiving_draft_exists/);
  const blocked = await state();
  assert.deepEqual([blocked.blockedReason, blocked.draftId], ["draft_exists", id]);

  await as(db, STAFF, () => db.query("select * from public.approve_store_receiving($1)", [id]));
  assert.equal((await one(db, "select stock_quantity n from store_product_variants where id=$1", [ids.phoneV])).n, 14);
  assert.equal((await one(db, "select sum(quantity_delta)::int n from store_inventory_movements where variant_id=$1", [ids.phoneV])).n, 6);
  // Partial delivery: the session reopens for what is left.
  const next = (await state()).lines.find((l) => l.poItemId === ids.phoneLine);
  assert.deepEqual([next.previouslyReceived, next.remaining, next.counted], [6, 4, 0]);
  assert.equal((await scan(PHONE, { quantity: 4 })).result, "accepted");
});

test("a failed draft leaves the session untouched", async () => {
  const { ids, scan, draft, line, db } = await setup();
  await assert.rejects(draft("INV-1"), /nothing_scanned/);
  await scan(PHONE);
  await assert.rejects(draft("  "), /invoice number is required/);
  assert.equal((await line(ids.phoneLine)).counted, 1);
  assert.equal((await one(db, "select count(*)::int n from store_receivings")).n, 0);
});

test("voiding the draft does not lose the count", async () => {
  const { db, ids, scan, draft, line } = await setup();
  await scan(PHONE, { quantity: 4 });
  const id = await draft("INV-1");
  await as(db, STAFF, () => db.query("select public.void_store_receiving($1,'wrong invoice')", [id]));
  assert.equal((await line(ids.phoneLine)).counted, 4);
  await draft("INV-1b");
});

test("starting over clears the count but keeps the log, and stock received elsewhere is never exceeded", async () => {
  const { db, ids, scan, draft, line } = await setup();
  await scan("CB-1");
  // The same cable is received through the manual form meanwhile.
  await as(db, STAFF, async () => {
    const id = (await one(db, "select public.create_store_receiving($1,'M-1',null,null,$2) id", [ids.po, JSON.stringify([{ purchase_order_item_id: ids.cableLine, received_quantity: 1 }])])).id;
    await db.query("select * from public.approve_store_receiving($1)", [id]);
  });
  await assert.rejects(draft("INV-1"), /scan_count_exceeds_remaining/);
  await as(db, STAFF, () => db.query("select public.receiving_scan_reset($1)", [ids.po]));
  assert.equal((await line(ids.cableLine)).counted, 0);
  assert.equal((await one(db, "select count(*)::int n from store_receiving_scans")).n, 1);
});

test("cancelled orders and bad quantities are refused", async () => {
  const { db, ids, scan, state } = await setup();
  for (const quantity of [0, -1, 10001]) await assert.rejects(scan(PHONE, { quantity }), /scan_quantity_invalid/);
  await assert.rejects(scan(PHONE, { condition: "x" }), /scan_condition_invalid/);
  await db.query("update store_purchase_orders set status='cancelled' where id=$1", [ids.po]);
  await assert.rejects(scan(PHONE), /purchase_order_not_open/);
  assert.equal((await state()).blockedReason, "not_open");
});

test("exception queue groups repeats, closes when an admin links the code, and dismissal needs a reason", async () => {
  const { db, ids, scan, exceptions, link, dismiss } = await setup();
  await scan("NEW-9");
  await scan("new-9");
  await scan("7777777777777");
  let open = await exceptions();
  assert.deepEqual(open.map((e) => [e.code, e.result, e.times]).sort(), [["7777777777777", "not_on_po", 1], ["new-9", "unknown_code", 2]].sort());
  const tablet = open.find((e) => e.result === "not_on_po");
  assert.equal(tablet.product.title, "Tablet");
  await assert.rejects(dismiss(tablet.scanId, " "), /exception_note_required/);
  await dismiss(tablet.scanId, "Sent back with the driver");
  await link(ADMIN, { code: "NEW-9", variantId: ids.cableV, supplierId: ids.alpha });
  open = await exceptions();
  assert.deepEqual(open, []);
  const kept = await db.query("select exception_note, exception_closed_by from store_receiving_scans where result='not_on_po'");
  assert.deepEqual(kept.rows, [{ exception_note: "Sent back with the driver", exception_closed_by: STAFF }]);
  assert.equal((await scan("NEW-9")).result, "accepted");
});

test("customers and anonymous callers get nothing; the log cannot be written directly", async () => {
  const { db, ids, scan, state, draft, undo, exceptions } = await setup();
  const { scanId } = await scan(PHONE);
  for (const attempt of [
    () => scan(PHONE, { uid: CUSTOMER }), () => state(CUSTOMER), () => draft("X", CUSTOMER),
    () => undo(scanId, CUSTOMER), () => exceptions(CUSTOMER),
  ]) await assert.rejects(attempt(), /dashboard_staff_required/);
  assert.equal(await as(db, CUSTOMER, async () => (await db.query("select * from store_receiving_scans")).rows.length), 0);
  await assert.rejects(as(db, null, () => db.query("select public.receiving_scan_state($1)", [ids.po]), "anon"), /permission denied/);
  for (const write of [
    "update store_receiving_scans set units=99", "delete from store_receiving_scans",
    `insert into store_receiving_scans(purchase_order_id) values ('${ids.po}')`,
  ]) await assert.rejects(as(db, ADMIN, () => db.query(write)), /permission denied/);
});

test("rollback scripts remove everything the migrations add", async () => {
  const { db } = await setup();
  for (const name of [
    "20261223100100_stock_levels", "20261223100000_receiving_terms",
    "20261222100100_receiving_scan", "20261222100000_product_barcodes",
  ])
    await db.exec(await readFile(new URL(`../supabase/rollbacks/${name}.down.sql`, import.meta.url), "utf8"));
  const left = await one(db, "select (select count(*) from pg_class where relname in ('store_receiving_scans','store_product_barcodes'))::int t, (select count(*) from pg_proc where proname ~ 'receiving_scan|product_barcode|scan_code|resolve_product_code')::int f");
  assert.deepEqual(left, { t: 0, f: 0 });
});
