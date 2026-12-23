import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ADMIN, CUSTOMER, STAFF, as, createReceivingDb, one, seedReceiving } from "./helpers/receiving-db.mjs";

const PHONE = "0123456789012";

async function setup() {
  const db = await createReceivingDb();
  const ids = await seedReceiving(db);
  // The seed's phone line: 10 units at $12, 8 already in stock.
  const call = (uid, text, params) => as(db, uid, async () => (await one(db, `select ${text} r`, params)).r);
  const api = {
    receive: (lines, uid = STAFF) =>
      call(uid, "public.create_store_receiving($1,$2,null,null,$3)", [
        ids.po, randomUUID(),
        JSON.stringify(lines.map(({ item, ...rest }) => ({ purchase_order_item_id: item, ...rest }))),
      ]),
    edit: (id, lines, uid = STAFF) =>
      call(uid, "public.update_store_receiving_draft($1,$2,null,null,$3)", [id, randomUUID(), JSON.stringify(lines)]),
    approve: (id, uid = STAFF) =>
      as(db, uid, () => one(db, "select * from public.approve_store_receiving($1)", [id])),
    addGift: (receivingId, input, uid = STAFF) =>
      call(uid, "public.add_receiving_gift($1,$2,$3)", [receivingId, input.requestId ?? randomUUID(), input]),
    removeGift: (id, uid = STAFF) => call(uid, "public.remove_receiving_gift($1)", [id]),
    setLevel: (variantId, min, max, uid = STAFF) =>
      call(uid, "public.set_stock_level($1,$2,$3)", [variantId, min, max]),
  };
  const freeUnits = (item, n) => db.query("update store_purchase_order_items set foc_quantity=$2 where id=$1", [item, n]);
  const stock = (variantId) =>
    one(db, "select stock_quantity qty, average_cost::float cost from store_product_variants where id=$1", [variantId]);
  const setStock = (variantId, qty, cost) =>
    db.query("update store_product_variants set stock_quantity=$2, average_cost=$3 where id=$1", [variantId, qty, cost]);
  const lineOf = (receivingId, item) =>
    one(db, "select * from store_receiving_items where receiving_id=$1 and purchase_order_item_id=$2", [receivingId, item]);
  return { db, ids, freeUnits, stock, setStock, lineOf, call, ...api };
}

// ---- Free of charge -------------------------------------------------------

test("the amount paid is spread over every unit received, free ones included", async () => {
  const { ids, freeUnits, setStock, receive, approve, stock, lineOf } = await setup();
  await setStock(ids.phoneV, 0, 0);
  await freeUnits(ids.phoneLine, 2); // 8 paid at $12 + 2 free
  const id = await receive([{ item: ids.phoneLine, received_quantity: 10 }]);
  assert.equal((await lineOf(id, ids.phoneLine)).foc_quantity, 2);
  await approve(id);
  assert.deepEqual(await stock(ids.phoneV), { qty: 10, cost: 9.6 });
});

test("a split delivery counts paid units first and ends at the same cost", async () => {
  const { ids, freeUnits, setStock, receive, approve, stock, lineOf } = await setup();
  await setStock(ids.phoneV, 0, 0);
  await freeUnits(ids.phoneLine, 2);
  const first = await receive([{ item: ids.phoneLine, received_quantity: 7 }]);
  assert.equal((await lineOf(first, ids.phoneLine)).foc_quantity, 0);
  await approve(first);
  const second = await receive([{ item: ids.phoneLine, received_quantity: 3 }]);
  assert.equal((await lineOf(second, ids.phoneLine)).foc_quantity, 2, "1 paid unit was left, so 2 are free");
  await approve(second);
  assert.deepEqual(await stock(ids.phoneV), { qty: 10, cost: 9.6 });
});

test("free units cannot exceed the units received or the units ordered", async () => {
  const { ids, freeUnits, receive } = await setup();
  await assert.rejects(freeUnits(ids.phoneLine, 11), /foc_quantity/);
  await assert.rejects(
    receive([{ item: ids.phoneLine, received_quantity: 3, foc_quantity: 4 }]),
    /free units cannot exceed received units/,
  );
});

test("purchase orders save the agreed free units, and older clients that omit them save zero", async () => {
  const { db, ids, call } = await setup();
  const items = JSON.stringify([
    { product_id: ids.phone, variant_id: ids.phoneV, expected_quantity: 12, unit_cost: 20, foc_quantity: 2 },
    { product_id: ids.cable, variant_id: ids.cableV, expected_quantity: 1, unit_cost: 3 },
  ]);
  const read = async (po) =>
    (await db.query("select foc_quantity n from store_purchase_order_items where purchase_order_id=$1 order by expected_quantity desc", [po])).rows.map((r) => r.n);
  const po = await call(STAFF, "public.create_store_purchase_order($1,'PO-F','USD',null,$2)", [ids.alpha, items]);
  assert.deepEqual(await read(po), [2, 0]);
  await call(STAFF, "public.update_store_purchase_order_draft($1,$2,null,'PO-F','USD',null,0,0,0,1,null,$3)", [po, ids.alpha, items.replace('"foc_quantity":2', '"foc_quantity":3')]);
  assert.deepEqual(await read(po), [3, 0]);
  await assert.rejects(
    call(STAFF, "public.create_store_purchase_order($1,'PO-G','USD',null,$2)", [ids.alpha, items.replace('"foc_quantity":2', '"foc_quantity":13')]),
    /free units must be between zero and the ordered quantity/,
  );
});

// ---- Price limit ----------------------------------------------------------

test("staff can approve a price within 2% of the order; beyond it needs an admin", async () => {
  const { ids, receive, approve } = await setup();
  const at = (unit_cost) => receive([{ item: ids.phoneLine, received_quantity: 1, unit_cost }]);
  await approve(await at(12.24));
  await approve(await at(11.76));
  for (const cost of [12.25, 11.75]) {
    const id = await at(cost);
    await assert.rejects(approve(id), /admin approval is required for a price difference above 2%/);
    assert.equal((await approve(id, ADMIN)).stock_units_added, 1);
  }
});

test("changing the number of free units away from the order needs an admin", async () => {
  const { ids, freeUnits, receive, approve } = await setup();
  await freeUnits(ids.phoneLine, 2);
  for (const foc_quantity of [0, 5]) {
    const id = await receive([{ item: ids.phoneLine, received_quantity: 10, foc_quantity }]);
    await assert.rejects(approve(id), /admin approval is required when free units differ from the order/);
  }
});

// ---- Rejected units -------------------------------------------------------

test("rejected units need a reason, never enter stock and stay owed by the supplier", async () => {
  const { db, ids, receive, approve, stock, lineOf } = await setup();
  await assert.rejects(
    receive([{ item: ids.phoneLine, received_quantity: 6, rejected_quantity: 4 }]),
    /rejected units need a reason/,
  );
  const id = await receive([
    { item: ids.phoneLine, received_quantity: 6, rejected_quantity: 4, rejection_reason: " Wrong colour " },
    { item: ids.cableLine, rejected_quantity: 1, rejection_reason: "Broken seal" },
  ]);
  const line = await lineOf(id, ids.phoneLine);
  assert.deepEqual([line.rejected_quantity, line.rejection_reason, line.missing_quantity], [4, "Wrong colour", 4]);
  const result = await approve(id);
  assert.equal(result.stock_units_added, 6);
  assert.equal((await stock(ids.phoneV)).qty, 14);
  assert.equal((await stock(ids.cableV)).qty, 0);
  assert.equal((await one(db, "select private.receiving_line_remaining($1) n", [ids.phoneLine])).n, 4);
});

test("an older client that edits a draft keeps its rejected units", async () => {
  const { ids, receive, edit, lineOf } = await setup();
  const id = await receive([{ item: ids.phoneLine, received_quantity: 6, rejected_quantity: 2, rejection_reason: "Bent" }]);
  const { id: lineId } = await lineOf(id, ids.phoneLine);
  await edit(id, [{ receiving_item_id: lineId, received_quantity: 5, damaged_quantity: 0, unit_cost: 12 }]);
  let line = await lineOf(id, ids.phoneLine);
  assert.deepEqual([line.received_quantity, line.rejected_quantity, line.rejection_reason], [5, 2, "Bent"]);
  await edit(id, [{ receiving_item_id: lineId, received_quantity: 5, damaged_quantity: 0, unit_cost: 12, rejected_quantity: 0 }]);
  line = await lineOf(id, ids.phoneLine);
  assert.deepEqual([line.rejected_quantity, line.rejection_reason], [0, null]);
});

test("a scan session can record rejected units, even on a line with nothing accepted", async () => {
  const { ids, call, lineOf } = await setup();
  await call(STAFF, "public.receiving_scan($1,$2,$3)", [ids.po, randomUUID(), PHONE]);
  const id = await call(STAFF, "public.receiving_scan_create_draft($1,'INV-R',null,null,$2)", [
    ids.po,
    JSON.stringify([
      { poItemId: ids.phoneLine, quantity: 1, reason: "Scratched" },
      { poItemId: ids.cableLine, quantity: 2, reason: "Wrong model" },
    ]),
  ]);
  const phone = await lineOf(id, ids.phoneLine);
  const cable = await lineOf(id, ids.cableLine);
  assert.deepEqual([phone.received_quantity, phone.rejected_quantity], [1, 1]);
  assert.deepEqual([cable.received_quantity, cable.rejected_quantity, cable.rejection_reason], [0, 2, "Wrong model"]);
});

test("the scan draft call without rejected units still works", async () => {
  const { ids, call, lineOf } = await setup();
  await call(STAFF, "public.receiving_scan($1,$2,$3)", [ids.po, randomUUID(), PHONE]);
  const id = await call(STAFF, "public.receiving_scan_create_draft(p_po_id => $1, p_invoice_number => 'INV-O')", [ids.po]);
  assert.equal((await lineOf(id, ids.phoneLine)).rejected_quantity, 0);
});

// ---- Gifts from outside the order -----------------------------------------

test("any staff member can add a gift with a reason; it enters stock at no cost when approved", async () => {
  const { db, ids, setStock, receive, addGift, approve, stock } = await setup();
  await setStock(ids.tabletV, 1, 30);
  const id = await receive([{ item: ids.phoneLine, received_quantity: 1 }]);
  const gift = await addGift(id, { variantId: ids.tabletV, quantity: 2, reason: "Launch gift" });
  assert.deepEqual([gift.title, gift.quantity, gift.reason], ["Tablet", 2, "Launch gift"]);
  assert.equal((await stock(ids.tabletV)).qty, 1, "nothing moves before approval");
  await approve(id);
  assert.deepEqual(await stock(ids.tabletV), { qty: 3, cost: 10 });
  const move = await one(db, "select * from store_inventory_movements where variant_id=$1", [ids.tabletV]);
  assert.deepEqual([move.movement_type, move.quantity_delta, move.reference_id, move.created_by], ["purchase", 2, id, STAFF]);
  const event = await one(db, "select actor_id, details from store_procurement_events where event_type='receiving_gift_added'");
  assert.equal(event.actor_id, STAFF);
  assert.equal(event.details.reason, "Launch gift");
  assert.equal((await one(db, "select stock_quantity n from store_products where id=$1", [ids.tablet])).n, 3);
});

test("a gift can be found by its barcode, and a repeated request adds it once", async () => {
  const { db, ids, receive, addGift } = await setup();
  const id = await receive([{ item: ids.phoneLine, received_quantity: 1 }]);
  const input = { code: "7777777777777", quantity: 1, reason: "Gift", requestId: randomUUID() };
  const first = await addGift(id, input);
  assert.equal((await addGift(id, input)).id, first.id);
  assert.equal((await one(db, "select count(*)::int n from store_receiving_gifts")).n, 1);
  await assert.rejects(addGift(id, { code: "nope", quantity: 1, reason: "Gift" }), /gift_product_not_found/);
  await assert.rejects(addGift(id, { code: "55555555", quantity: 1, reason: "Gift" }), /gift_product_ambiguous/);
});

test("a gift is refused without a reason, for an ordered item, or for a serial-tracked product", async () => {
  const { db, ids, receive, addGift } = await setup();
  const id = await receive([{ item: ids.phoneLine, received_quantity: 1 }]);
  const gift = (o) => addGift(id, { variantId: ids.tabletV, quantity: 1, reason: "Gift", ...o });
  await assert.rejects(gift({ reason: " " }), /gift_reason_required/);
  await assert.rejects(gift({ quantity: 0 }), /gift_quantity_invalid/);
  await assert.rejects(gift({ variantId: ids.phoneV }), /gift_on_purchase_order/);
  await db.query("update store_products set serial_tracking=true where id=$1", [ids.tablet]);
  await assert.rejects(gift({}), /gift_serial_tracked/);
});

test("gifts can be removed from a draft but not from an approved or voided receipt", async () => {
  const { db, ids, receive, addGift, removeGift, approve } = await setup();
  const id = await receive([{ item: ids.phoneLine, received_quantity: 1 }]);
  const a = await addGift(id, { variantId: ids.tabletV, quantity: 1, reason: "Gift" });
  await removeGift(a.id);
  assert.equal((await one(db, "select count(*)::int n from store_procurement_events where event_type='receiving_gift_removed'")).n, 1);
  const b = await addGift(id, { variantId: ids.tabletV, quantity: 1, reason: "Gift" });
  await approve(id);
  await assert.rejects(removeGift(b.id), /receiving_not_draft/);
  await assert.rejects(addGift(id, { variantId: ids.tabletV, quantity: 1, reason: "Late" }), /receiving_not_draft/);
});

test("a gift added after the approver opened the receipt blocks a stale approval", async () => {
  const { db, ids, receive, addGift } = await setup();
  const id = await receive([{ item: ids.phoneLine, received_quantity: 1 }]);
  const { updated_at } = await one(db, "select updated_at::text from store_receivings where id=$1", [id]);
  await addGift(id, { variantId: ids.tabletV, quantity: 1, reason: "Gift" });
  await assert.rejects(
    as(db, STAFF, () => db.query("select * from public.approve_store_receiving_v2($1,$2)", [id, updated_at])),
    /procurement_version_conflict/,
  );
});

// ---- Stock levels ---------------------------------------------------------

test("staff set a minimum and maximum per variant; clearing both removes the level", async () => {
  const { db, ids, setLevel } = await setup();
  assert.deepEqual(await setLevel(ids.phoneV, 5, 30), { variantId: ids.phoneV, min: 5, max: 30 });
  await setLevel(ids.phoneV, 6, null);
  const row = await one(db, "select min_quantity, max_quantity, updated_by from store_stock_levels where variant_id=$1", [ids.phoneV]);
  assert.deepEqual(row, { min_quantity: 6, max_quantity: null, updated_by: STAFF });
  await assert.rejects(setLevel(ids.phoneV, 10, 5), /stock_level_invalid/);
  await assert.rejects(setLevel(ids.phoneV, -1, 5), /stock_level_invalid/);
  await setLevel(ids.phoneV, null, null);
  assert.equal((await one(db, "select count(*)::int n from store_stock_levels")).n, 0);
});

test("the scan screen gets the free units and stock levels of each line", async () => {
  const { ids, freeUnits, setLevel, call } = await setup();
  await freeUnits(ids.phoneLine, 2);
  await setLevel(ids.phoneV, 5, 15);
  const state = await call(STAFF, "public.receiving_scan_state($1)", [ids.po]);
  const line = state.lines.find((l) => l.poItemId === ids.phoneLine);
  assert.deepEqual([line.freeOrdered, line.minStock, line.maxStock], [2, 5, 15]);
});

// ---- Access ---------------------------------------------------------------

test("customers and anonymous users can neither read nor change any of it", async () => {
  const { db, ids, receive, addGift, setLevel } = await setup();
  const id = await receive([{ item: ids.phoneLine, received_quantity: 1 }]);
  await addGift(id, { variantId: ids.tabletV, quantity: 1, reason: "Gift" });
  await setLevel(ids.phoneV, 1, 2);
  await assert.rejects(addGift(id, { variantId: ids.tabletV, quantity: 1, reason: "x" }, CUSTOMER), /dashboard_staff_required/);
  await assert.rejects(setLevel(ids.phoneV, 1, 2, CUSTOMER), /dashboard_staff_required/);
  for (const table of ["store_receiving_gifts", "store_stock_levels"]) {
    assert.equal((await as(db, CUSTOMER, () => db.query(`select * from ${table}`))).rows.length, 0);
    assert.equal((await as(db, STAFF, () => db.query(`select * from ${table}`))).rows.length, 1);
    await assert.rejects(as(db, null, () => db.query(`select * from ${table}`), "anon"), /permission denied/);
    await assert.rejects(as(db, ADMIN, () => db.query(`delete from ${table}`)), /permission denied/);
  }
  for (const call of ["add_receiving_gift(null,null,null)", "remove_receiving_gift(null)", "set_stock_level(null,null,null)"]) {
    await assert.rejects(as(db, null, () => db.query(`select public.${call}`), "anon"), /permission denied/);
  }
});

// ---- Rollback -------------------------------------------------------------

test("the rollback scripts restore the previous schema, functions and grants exactly", async () => {
  const shape = (db) =>
    db.query(`
      select 'f' k, p.oid::regprocedure::text n, md5(p.prosrc) || p.prosecdef || coalesce(p.proconfig::text, '')
        || has_function_privilege('anon', p.oid, 'execute') || has_function_privilege('authenticated', p.oid, 'execute') v
      from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      union all select 'c', conrelid::regclass || '.' || conname, pg_get_constraintdef(oid) from pg_constraint
      where connamespace = 'public'::regnamespace
      union all select 't', tgrelid::regclass || '.' || tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal
      union all select 'a', attrelid::regclass || '.' || attname, atttypid::regtype::text from pg_attribute a
        join pg_class c on c.oid = a.attrelid
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and attnum > 0 and not attisdropped
      order by 1, 2`).then((r) => r.rows);
  const before = await shape(
    await createReceivingDb({ migrations: ["20261222100000_product_barcodes.sql", "20261222100100_receiving_scan.sql"] }),
  );
  const db = await createReceivingDb();
  for (const name of ["20261223100100_stock_levels", "20261223100000_receiving_terms"])
    await db.exec(await readFile(new URL(`../supabase/rollbacks/${name}.down.sql`, import.meta.url), "utf8"));
  assert.deepEqual(await shape(db), before);
});
