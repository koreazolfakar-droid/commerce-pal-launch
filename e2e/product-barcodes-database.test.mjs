import assert from "node:assert/strict";
import test from "node:test";
import { ADMIN, CUSTOMER, STAFF, as, createReceivingDb, one, seedReceiving } from "./helpers/receiving-db.mjs";

async function setup() {
  const db = await createReceivingDb({ migrations: ["20261222100000_product_barcodes.sql"] });
  const ids = await seedReceiving(db);
  const save = (uid, input) =>
    as(db, uid, async () => (await one(db, "select public.save_product_barcode($1) r", [input])).r);
  const review = (uid, id, decision) =>
    as(db, uid, async () => (await one(db, "select public.review_product_barcode($1,$2) r", [id, decision])).r);
  return { db, ids, save, review };
}

test("scan keys treat UPC-A, EAN-13 and GTIN-14 as one number and keep other codes distinct", async () => {
  const { db } = await setup();
  const key = async (v) => (await one(db, "select private.scan_code_key($1) k", [v])).k;
  assert.equal(await key("123456789012"), await key("0123456789012"));
  assert.equal(await key("00123456789012"), await key("0123456789012"));
  assert.notEqual(await key("10123456789012"), await key("0123456789012"), "a case pack is another code");
  assert.equal(await key("  ab-1 "), "ab-1");
  assert.notEqual(await key("0012"), await key("12"), "short internal codes keep their zeros");
  assert.equal(await key("   "), null);
});

test("an admin barcode is live at once; a staff barcode waits for approval", async () => {
  const { ids, save, review } = await setup();
  const admin = await save(ADMIN, { code: "1000", variantId: ids.cableV });
  assert.equal(admin.status, "approved");
  const staff = await save(STAFF, { code: "2000", variantId: ids.cableV, supplierId: ids.alpha, unitsPerScan: 12, packageLabel: "Box" });
  assert.deepEqual([staff.status, staff.unitsPerScan, staff.packageLabel], ["pending", 12, "Box"]);
  await assert.rejects(review(STAFF, staff.id, "approved"), /dashboard_admin_required/);
  assert.equal((await review(ADMIN, staff.id, "approved")).status, "approved");
  assert.equal((await review(ADMIN, staff.id, "retired")).status, "retired");
  await assert.rejects(review(ADMIN, staff.id, "approved"), /barcode_not_pending/);
});

test("a code can never point at two products, whichever source holds it", async () => {
  const { ids, save, review } = await setup();
  // Variant barcode, product barcode, SKU.
  for (const code of ["123456789012", "55555555", "ph-1"])
    await assert.rejects(save(ADMIN, { code, variantId: ids.cableV }), /barcode_in_use/);
  await assert.rejects(save(ADMIN, { code: "55555555", variantId: ids.caseRed }), /barcode_in_use/);
  await save(ADMIN, { code: "S-1", variantId: ids.cableV, supplierId: ids.alpha });
  await assert.rejects(save(ADMIN, { code: "s-1", variantId: ids.phoneV, supplierId: ids.alpha }), /barcode_in_use/);
  await assert.rejects(save(ADMIN, { code: "s-1", variantId: ids.phoneV }), /barcode_in_use/);
  // Another supplier may use the same private code for something else.
  assert.equal((await save(ADMIN, { code: "S-1", variantId: ids.phoneV, supplierId: ids.beta })).status, "approved");
  // Two pending proposals for one code: the second is refused at approval at the latest.
  const first = await save(STAFF, { code: "P-1", variantId: ids.cableV });
  await assert.rejects(save(STAFF, { code: "P-1", variantId: ids.phoneV }), /barcode_in_use/);
  await review(ADMIN, first.id, "rejected");
  assert.equal((await save(STAFF, { code: "P-1", variantId: ids.phoneV })).status, "pending");
});

test("bad input is refused", async () => {
  const { ids, save } = await setup();
  await assert.rejects(save(ADMIN, { code: "  ", variantId: ids.cableV }), /barcode_required/);
  await assert.rejects(save(ADMIN, { code: "1", variantId: ids.cableV, unitsPerScan: 0 }), /barcode_units_invalid/);
  await assert.rejects(save(ADMIN, { code: "1", variantId: ids.po }), /variant_not_found/);
});

test("customers and anonymous callers cannot read or write barcodes, and nobody writes the table directly", async () => {
  const { db, ids, save } = await setup();
  await save(ADMIN, { code: "1000", variantId: ids.cableV });
  await assert.rejects(save(CUSTOMER, { code: "3", variantId: ids.cableV }), /dashboard_staff_required/);
  assert.equal(await as(db, CUSTOMER, async () => (await db.query("select * from store_product_barcodes")).rows.length), 0);
  assert.equal(await as(db, STAFF, async () => (await db.query("select * from store_product_barcodes")).rows.length), 1);
  await assert.rejects(as(db, null, () => db.query("select * from store_product_barcodes"), "anon"), /permission denied/);
  await assert.rejects(
    as(db, ADMIN, () => db.query("update store_product_barcodes set units_per_scan = 99")),
    /permission denied/,
  );
  await assert.rejects(
    as(db, null, () => db.query("select public.save_product_barcode('{}'::jsonb)"), "anon"),
    /permission denied/,
  );
});
