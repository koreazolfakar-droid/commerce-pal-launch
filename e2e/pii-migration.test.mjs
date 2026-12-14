// Staging validation of the customer PII encryption migration.
//
// Runs the production schema replica (e2e/fixtures/pii-live-schema.sql, the
// live definitions captured from the project) on PGlite, seeds legacy
// plaintext data through the ORIGINAL production functions, applies the
// migration twice, and then drives the real gateway code
// (supabase/functions/_shared/piiMaintenance.ts + piiRecords.ts) for backfill,
// verification, key rotation and plaintext restore. All keys are random
// test-only material generated per run.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import test, { before } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";

import {
  decryptPii,
  encryptPii,
  envelopeKeyId,
  loadPiiKeyring,
  phoneBlindIndex,
  piiFingerprint,
  serializeLocation,
} from "../supabase/functions/_shared/piiCrypto.ts";
import {
  decryptAddressRow,
  decryptCustomerRow,
  decryptOrderRow,
  decryptProfileRow,
  decryptSaleRow,
  encryptAddressFields,
  encryptPhone,
} from "../supabase/functions/_shared/piiRecords.ts";
import { runPiiMaintenance } from "../supabase/functions/_shared/piiMaintenance.ts";

const FIXTURE = readFileSync(new URL("./fixtures/pii-live-schema.sql", import.meta.url), "utf8");
const MIGRATION = readFileSync(
  new URL("../supabase/migrations/20261212120000_customer_pii_encryption.sql", import.meta.url),
  "utf8",
);
const ROLLBACK = readFileSync(
  new URL("../supabase/rollback/20261212120000_customer_pii_encryption_down.sql", import.meta.url),
  "utf8",
);

const K1 = randomBytes(32).toString("base64");
const K2 = randomBytes(32).toString("base64");
const INDEX = randomBytes(32).toString("base64");
const keyringK1 = () => loadPiiKeyring((name) => ({ PII_ENC_KEY_K1: K1, PII_INDEX_KEY: INDEX })[name]);
const keyringK2 = () =>
  loadPiiKeyring(
    (name) => ({ PII_ENC_KEY_K1: K1, PII_ENC_KEY_K2: K2, PII_ENC_ACTIVE_KEY_ID: "k2", PII_INDEX_KEY: INDEX })[name],
  );
const keyringOnlyK2 = () =>
  loadPiiKeyring((name) => ({ PII_ENC_KEY_K2: K2, PII_ENC_ACTIVE_KEY_ID: "k2", PII_INDEX_KEY: INDEX })[name]);

const CUSTOMER_A = randomUUID();
const CUSTOMER_B = randomUUID();
const STAFF = randomUUID();
const NOT_STAFF = randomUUID();
const PRODUCT = randomUUID();
const VARIANT = randomUUID();

const A_PHONE = "+961 81 813 805";
const A_PHONE_ALT = "0096181813805"; // different formatting would not match; same digits test below
const B_PHONE = "03 123 456";

let db;
let snapshot;

async function as(role, claims, fn) {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify(claims)]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}
const asCustomer = (id, fn) => as("authenticated", { sub: id, role: "authenticated", aal: "aal1" }, fn);
const asStaff = (fn, aal = "aal2") => as("authenticated", { sub: STAFF, role: "authenticated", aal }, fn);
const asService = (fn) => as("service_role", { role: "service_role" }, fn);

function callSql(name, args) {
  const keys = Object.keys(args);
  // `select * from fn() as r` yields one column "r" for scalar results and the
  // row's columns for composite results (store_customers, addresses, ...).
  const sql = `select * from public.${name}(${keys.map((key, index) => `${key} => $${index + 1}`).join(", ")}) as r`;
  const params = keys.map((key) => {
    const value = args[key];
    if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) return value;
    return value !== null && typeof value === "object" ? JSON.stringify(value) : value;
  });
  return db.query(sql, params).then((result) => {
    const row = result.rows[0];
    return row && Object.keys(row).length === 1 && "r" in row ? row.r : row;
  });
}
const serviceRpc = (name, args) => asService(() => callSql(name, args));

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => pattern.test(String(error?.message)));
}

function orderPayload(key, customer, extra = {}) {
  return {
    idempotency_key: key,
    customer,
    items: [{ product_id: PRODUCT, variant_id: VARIANT, quantity: 1 }],
    payment_method: "cash",
    expected_subtotal: 25,
    expected_delivery_fee: 3,
    ...extra,
  };
}

async function createLegacyOrder(user, phone, address, location) {
  return serviceRpc("create_store_order_for_customer_internal", {
    payload: orderPayload(`legacy-${randomUUID()}`, { name: "Rami Customer", phone, city: "Beirut", address }, location ? { delivery_location: location } : {}),
    p_customer_user_id: user,
  });
}

async function encryptedOrderPayload(keyring, key, { phone, address, location }) {
  const fp = (label, value) => piiFingerprint(keyring, label, value);
  const phoneEnc = await encryptPhone(keyring, phone);
  return orderPayload(key, {
    name: "Rami Customer",
    city: "Beirut",
    phone_fp: await fp("phone", phone.replace(/\D/g, "")),
    address_fp: await fp("address", address),
  }, {
    ...(location ? { delivery_location: { fp: await fp("location", serializeLocation(location)) } } : {}),
    pii: {
      phone_enc: phoneEnc.enc,
      phone_bidx: phoneEnc.bidx,
      address_enc: await encryptPii(keyring, "address", address),
      ...(location ? { location_enc: await encryptPii(keyring, "location", serializeLocation(location)) } : {}),
    },
  });
}

async function rows(sql, params = []) {
  return (await db.query(sql, params)).rows;
}

before(async () => {
  db = new PGlite({ extensions: { pgcrypto, uuid_ossp } });
  await db.exec(FIXTURE);

  // --- Legacy production-like data, written through the original functions ---
  await db.query(
    `insert into auth.users (id, email, phone, phone_confirmed_at) values
      ($1, 'a@example.test', '81813805', now()), ($2, 'b@example.test', null, null),
      ($3, 'staff@example.test', null, null), ($4, 'editor-less@example.test', null, null)`,
    [CUSTOMER_A, CUSTOMER_B, STAFF, NOT_STAFF],
  );
  await db.query(`insert into public.user_roles (user_id, role) values ($1, 'admin')`, [STAFF]);
  await db.query(`insert into public.cms_site_settings (key, value_text) values ('delivery_fee', '3')`);
  await db.query(
    `insert into public.store_products (id, title, handle, status, currency) values ($1, 'Phone case', 'phone-case', 'active', 'USD')`,
    [PRODUCT],
  );
  await db.query(
    `insert into public.store_product_variants (id, product_id, price, stock_quantity, track_inventory) values ($1, $2, 25, 100, true)`,
    [VARIANT, PRODUCT],
  );

  await createLegacyOrder(CUSTOMER_A, A_PHONE, "Hamra, Bliss Street, Building 12", { latitude: 33.8938, longitude: 35.5018, accuracy: 12.5 });
  await createLegacyOrder(CUSTOMER_A, "+961-81-813-805", "Achrafieh, Sassine", null);
  const legacyB = await createLegacyOrder(CUSTOMER_B, B_PHONE, "Jounieh, Main Road", { latitude: 33.98, longitude: 35.63 });

  // Complete B's order so a legacy sale exists.
  for (const status of ["confirmed", "processing", "ready", "out_for_delivery", "delivered"]) {
    await asStaff(() => callSql("update_store_order_status", { p_order_id: legacyB.order_id, p_status: status }));
  }
  await db.query(`update public.store_orders set payment_status = 'paid' where id = $1`, [legacyB.order_id]);
  await asStaff(() => callSql("update_store_order_status", { p_order_id: legacyB.order_id, p_status: "done" }));

  // Staff-managed CRM record with notes (legacy plaintext RPC).
  await asStaff(() =>
    callSql("create_store_customer", {
      p_name: "Walk-in Customer",
      p_phone: "+961 70 000 111",
      p_default_address: "Verdun, Rashid Karami",
      p_internal_notes: "prefers calls",
    }),
  );

  // Customer profiles and saved addresses (owner RLS, legacy client writes).
  await asCustomer(CUSTOMER_A, async () => {
    await db.query(`insert into public.store_customer_profiles (user_id, full_name, phone, email) values ($1, 'Rami', '81813805', 'a@example.test')`, [CUSTOMER_A]);
    await db.query(
      `insert into public.store_customer_addresses (user_id, nickname, address_type, area_street, building_name, floor, phone, delivery_instructions, latitude, longitude, is_draft, is_default, draft_step)
       values ($1, 'Home', 'apartment', 'Hamra, Bliss Street', 'Rose Building', '3', '81813805', 'Ring twice', 33.8938, 35.5018, false, true, 3)`,
      [CUSTOMER_A],
    );
  });
  await asCustomer(CUSTOMER_B, async () => {
    await db.query(`insert into public.store_customer_profiles (user_id, full_name, phone) values ($1, 'Lina', '03123456')`, [CUSTOMER_B]);
    await db.query(
      `insert into public.store_customer_addresses (user_id, nickname, address_type, formatted_address, phone, latitude, longitude, is_draft, is_default, draft_step)
       values ($1, 'Work', 'office', 'Jounieh, Main Road', '03123456', 33.98, 35.63, false, true, 3)`,
      [CUSTOMER_B],
    );
  });
  await db.query(
    `insert into public.store_support_messages (customer_id, sender, body_ciphertext, key_version)
     values ($1, 'customer', extensions.pgp_sym_encrypt('hello', private.store_support_key(1)), 1)`,
    [CUSTOMER_A],
  );

  snapshot = {
    orders: await rows(`select id, customer_phone, delivery_address, delivery_location, updated_at from public.store_orders order by id`),
    customers: await rows(`select id, phone, default_address, updated_at, total_orders from public.store_customers order by id`),
    addresses: await rows(`select * from public.store_customer_addresses order by id`),
    profiles: await rows(`select user_id, phone, updated_at from public.store_customer_profiles order by user_id`),
    sales: await rows(`select id, customer_phone from public.store_sales order by id`),
  };
  snapshot.customerOrders = {};
  for (const customer of snapshot.customers) {
    snapshot.customerOrders[customer.id] = (
      await asStaff(() => rows(`select id from public.get_store_customer_orders($1, 100) order by id`, [customer.id]))
    ).map((row) => row.id);
  }

  await db.exec(MIGRATION);
});

test("legacy data is seeded the way production holds it", () => {
  assert.equal(snapshot.orders.length, 3);
  assert.equal(snapshot.customers.length, 3);
  assert.equal(snapshot.sales.length, 1);
  assert.equal(snapshot.addresses.length, 2);
  assert.equal(snapshot.profiles.length, 2);
  const aCustomer = snapshot.customers.find((customer) => customer.total_orders === 2);
  assert.ok(aCustomer, "both of customer A's orders link to one CRM record by normalized phone");
});

test("migration is idempotent, keeps every plaintext value and snapshots it", async () => {
  await db.exec(MIGRATION);
  const orders = await rows(`select id, customer_phone, delivery_address, delivery_location, updated_at from public.store_orders order by id`);
  assert.deepEqual(orders, snapshot.orders);
  const backup = await rows(`select id, customer_phone from pii_backup.store_orders_20261212 order by id`);
  assert.deepEqual(backup.map((row) => row.customer_phone), snapshot.orders.map((row) => row.customer_phone));
  const status = await serviceRpc("pii_encryption_status", {});
  assert.equal(status.store_orders.needs_encryption, 3);
  assert.equal(status.store_customer_addresses.needs_encryption, 2);
  assert.equal(status.require_encrypted_writes, false);
  const saved = await rows(`select count(*)::int as n from private.pii_migration_function_backup`);
  assert.equal(saved[0].n, 14);
});

test("backfill encrypts every record, is resumable and changes no timestamps", async () => {
  const keyring = await keyringK1();
  const first = await runPiiMaintenance(keyring, serviceRpc, "backfill");
  assert.deepEqual(
    Object.fromEntries(Object.entries(first).map(([table, report]) => [table, [report.updated, report.failed, report.mismatched]])),
    {
      store_orders: [3, 0, 0],
      store_customers: [3, 0, 0],
      store_customer_addresses: [2, 0, 0],
      store_customer_profiles: [2, 0, 0],
      store_sales: [1, 0, 0],
    },
  );
  const second = await runPiiMaintenance(keyring, serviceRpc, "backfill");
  for (const report of Object.values(second)) assert.equal(report.read, 0, "nothing left to encrypt");

  const status = await serviceRpc("pii_encryption_status", {});
  for (const table of ["store_orders", "store_customers", "store_customer_addresses", "store_customer_profiles", "store_sales"]) {
    assert.equal(status[table].needs_encryption, 0, table);
    assert.equal(status[table].encrypted, status[table].total, table);
  }
  const orders = await rows(`select id, updated_at, customer_phone from public.store_orders order by id`);
  assert.deepEqual(orders.map((row) => [row.id, row.updated_at.toISOString(), row.customer_phone]),
    snapshot.orders.map((row) => [row.id, row.updated_at.toISOString(), row.customer_phone]));
  const profiles = await rows(`select user_id, updated_at from public.store_customer_profiles order by user_id`);
  assert.deepEqual(profiles.map((row) => row.updated_at.toISOString()), snapshot.profiles.map((row) => row.updated_at.toISOString()));
  const customers = await rows(`select id, updated_at from public.store_customers order by id`);
  assert.deepEqual(customers.map((row) => row.updated_at.toISOString()), snapshot.customers.map((row) => row.updated_at.toISOString()));
});

test("every record decrypts to its original value and blind indexes match", async () => {
  const keyring = await keyringK1();
  const verify = await runPiiMaintenance(keyring, serviceRpc, "verify");
  for (const [table, report] of Object.entries(verify)) {
    assert.equal(report.mismatched + report.failed, 0, table);
    assert.equal(report.updated, report.read, table);
  }
  const status = await serviceRpc("pii_encryption_status", {});
  for (const table of ["store_orders", "store_customers", "store_customer_addresses", "store_customer_profiles", "store_sales"]) {
    assert.equal(status[table].verified, status[table].total, table);
  }

  for (const original of snapshot.orders) {
    const [row] = await rows(`select * from public.store_orders where id = $1`, [original.id]);
    const encryptedOnly = { ...row, customer_phone: null, delivery_address: null, delivery_location: null };
    const decrypted = await decryptOrderRow(keyring, encryptedOnly);
    assert.equal(decrypted.customer_phone, original.customer_phone);
    assert.equal(decrypted.delivery_address, original.delivery_address);
    assert.deepEqual(decrypted.delivery_location, original.delivery_location);
    assert.equal(row.customer_phone_bidx, await phoneBlindIndex(keyring, original.customer_phone));
  }
  for (const original of snapshot.customers) {
    const [row] = await rows(`select * from public.store_customers where id = $1`, [original.id]);
    const decrypted = await decryptCustomerRow(keyring, { ...row, phone: null, default_address: null });
    assert.equal(decrypted.phone, original.phone);
    assert.equal(decrypted.default_address, original.default_address);
  }
  for (const original of snapshot.addresses) {
    const [row] = await rows(`select * from public.store_customer_addresses where id = $1`, [original.id]);
    const blank = Object.fromEntries(Object.keys(original).filter((key) => !["id", "user_id"].includes(key)).map((key) => [key, null]));
    const decrypted = await decryptAddressRow(keyring, { ...row, ...blank, address_details_enc: row.address_details_enc, phone_enc: row.phone_enc, location_enc: row.location_enc });
    for (const key of ["area_street", "building_name", "floor", "formatted_address", "delivery_instructions", "phone", "latitude", "longitude"]) {
      assert.equal(decrypted[key], original[key], key);
    }
  }
  for (const original of snapshot.profiles) {
    const [row] = await rows(`select * from public.store_customer_profiles where user_id = $1`, [original.user_id]);
    assert.equal((await decryptProfileRow(keyring, { ...row, phone: null })).phone, original.phone);
    assert.equal(row.phone_bidx, await phoneBlindIndex(keyring, original.phone));
  }
  const [sale] = await rows(`select * from public.store_sales`);
  assert.equal((await decryptSaleRow(keyring, { ...sale, customer_phone: null })).customer_phone, snapshot.sales[0].customer_phone);
});

test("order-customer relationships are preserved and now resolve by blind index", async () => {
  for (const [customerId, orderIds] of Object.entries(snapshot.customerOrders)) {
    const linked = await asStaff(() => rows(`select id from public.get_store_customer_orders($1, 100) order by id`, [customerId]));
    assert.deepEqual(linked.map((row) => row.id), orderIds);
  }
  const customers = await rows(`select phone_bidx from public.store_customers where phone_bidx is not null`);
  assert.equal(customers.length, 3);
});

test("verification detects tampered or swapped ciphertext", async () => {
  const keyring = await keyringK1();
  const [order] = await rows(`select id, customer_phone_enc, delivery_address_enc from public.store_orders where delivery_address_enc is not null limit 1`);
  // Swap the address ciphertext into the phone column (valid shape, wrong AAD).
  await db.query(`update public.store_orders set customer_phone_enc = delivery_address_enc where id = $1`, [order.id]);
  await db.query(`update public.store_orders set pii_verified_at = null where id = $1`, [order.id]);
  let report = await runPiiMaintenance(keyring, serviceRpc, "verify", ["store_orders"]);
  assert.equal(report.store_orders.failed, 1);
  assert.equal(report.store_orders.updated, 0);

  // Flip one ciphertext byte: authentication tag check fails.
  // Decide the replacement from the character being replaced (second to
  // last), not the last one: otherwise an "A" can be swapped for "A" and
  // nothing changes (about 1 run in 64, since ciphertext is random).
  const target = order.customer_phone_enc.at(-2);
  const flipped = order.customer_phone_enc.slice(0, -2) + (target === "A" ? "B" : "A") + order.customer_phone_enc.slice(-1);
  assert.notEqual(flipped, order.customer_phone_enc);
  await db.query(`update public.store_orders set customer_phone_enc = $2 where id = $1`, [order.id, flipped]);
  report = await runPiiMaintenance(keyring, serviceRpc, "verify", ["store_orders"]);
  assert.equal(report.store_orders.failed, 1);

  await db.query(`update public.store_orders set customer_phone_enc = $2 where id = $1`, [order.id, order.customer_phone_enc]);
  report = await runPiiMaintenance(keyring, serviceRpc, "verify", ["store_orders"]);
  assert.equal(report.store_orders.updated, 1);
});

test("encrypted checkout stores ciphertext only and links to the existing CRM record", async () => {
  const keyring = await keyringK1();
  const location = { latitude: 33.9, longitude: 35.5, accuracy: 8 };
  const key = `encrypted-${randomUUID()}`;
  const payload = await encryptedOrderPayload(keyring, key, { phone: "81 813 805 961".replace("81 813 805 961", "+96181813805"), address: "Hamra, new flat", location });
  const result = await serviceRpc("create_store_order_for_customer_internal", { payload, p_customer_user_id: CUSTOMER_A });
  assert.equal(result.replayed, false);
  const [row] = await rows(`select * from public.store_orders where id = $1`, [result.order_id]);
  assert.equal(row.customer_phone, null);
  assert.equal(row.delivery_address, null);
  assert.equal(row.delivery_location, null);
  assert.equal(row.customer_user_id, CUSTOMER_A);
  assert.ok(row.pii_encrypted_at);
  const decrypted = await decryptOrderRow(keyring, row);
  assert.equal(decrypted.customer_phone, "+96181813805");
  assert.equal(decrypted.delivery_address, "Hamra, new flat");
  assert.deepEqual(decrypted.delivery_location, location);

  const aCustomer = snapshot.customers.find((customer) => customer.total_orders === 2);
  const linked = await asStaff(() => rows(`select id from public.get_store_customer_orders($1, 100)`, [aCustomer.id]));
  assert.equal(linked.length, 3, "new encrypted order joins the customer's legacy orders");
  const [crm] = await rows(`select total_orders, phone, phone_enc, default_address, default_address_enc from public.store_customers where id = $1`, [aCustomer.id]);
  assert.equal(crm.total_orders, 3);
  assert.equal(crm.default_address, null, "superseded plaintext is not kept on the live row");
  assert.equal(await decryptPii(keyring, "address", crm.default_address_enc), "Hamra, new flat");
  assert.equal(await decryptPii(keyring, "phone", crm.phone_enc), "+96181813805");

  // Retries with fresh ciphertext but the same plaintext replay idempotently.
  const retry = await encryptedOrderPayload(keyring, key, { phone: "+96181813805", address: "Hamra, new flat", location });
  assert.notEqual(retry.pii.phone_enc, payload.pii.phone_enc, "fresh nonce per encryption");
  const replay = await serviceRpc("create_store_order_for_customer_internal", { payload: retry, p_customer_user_id: CUSTOMER_A });
  assert.equal(replay.replayed, true);
  assert.equal(replay.order_id, result.order_id);
  const changed = await encryptedOrderPayload(keyring, key, { phone: "+96181813805", address: "Different address", location });
  await rejects(serviceRpc("create_store_order_for_customer_internal", { payload: changed, p_customer_user_id: CUSTOMER_A }), /idempotency_key_conflict/);
});

test("order creation rejects mixed plaintext, malformed ciphertext and missing fields", async () => {
  const keyring = await keyringK1();
  const good = await encryptedOrderPayload(keyring, `bad-${randomUUID()}`, { phone: "+96181813805", address: "Somewhere 1", location: null });
  const create = (payload) => serviceRpc("create_store_order_for_customer_internal", { payload, p_customer_user_id: CUSTOMER_A });
  await rejects(create({ ...good, customer: { ...good.customer, phone: "+96181813805" } }), /invalid_encrypted_customer_data/);
  await rejects(create({ ...good, customer: { ...good.customer, address: "plain" } }), /invalid_encrypted_customer_data/);
  await rejects(create({ ...good, pii: { ...good.pii, phone_enc: "pii1.k1.short.bad" } }), /invalid_encrypted_customer_data/);
  await rejects(create({ ...good, pii: { ...good.pii, phone_bidx: "pb1.x" } }), /invalid_encrypted_customer_data/);
  await rejects(create({ ...good, delivery_location: { latitude: 1, longitude: 2 } }), /invalid_encrypted_customer_data/);
  await rejects(create({ ...good, pii: { ...good.pii, location_enc: good.pii.address_enc } }), /invalid_encrypted_customer_data/);
  // Order creation remains service-role only.
  await rejects(asCustomer(CUSTOMER_A, () => callSql("create_store_order_internal", { payload: good })), /permission denied/);
});

test("completed sales copy the ciphertext and blind index, not plaintext", async () => {
  const keyring = await keyringK1();
  const payload = await encryptedOrderPayload(keyring, `sale-${randomUUID()}`, { phone: "03 123 456", address: "Jounieh 2", location: null });
  const { order_id } = await serviceRpc("create_store_order_for_customer_internal", { payload, p_customer_user_id: CUSTOMER_B });
  for (const status of ["confirmed", "processing", "ready", "out_for_delivery", "delivered"]) {
    await asStaff(() => callSql("update_store_order_status", { p_order_id: order_id, p_status: status }));
  }
  await db.query(`update public.store_orders set payment_status = 'paid' where id = $1`, [order_id]);
  await asStaff(() => callSql("update_store_order_status", { p_order_id: order_id, p_status: "done" }));
  const [sale] = await rows(`select * from public.store_sales where order_id = $1`, [order_id]);
  assert.equal(sale.customer_phone, null);
  assert.equal(await decryptPii(keyring, "phone", sale.customer_phone_enc), "03 123 456");
  assert.equal(sale.customer_phone_bidx, await phoneBlindIndex(keyring, "03123456"));
  const [legacySale] = snapshot.sales;
  const [legacyRow] = await rows(`select customer_phone_bidx from public.store_sales where id = $1`, [legacySale.id]);
  assert.equal(legacyRow.customer_phone_bidx, sale.customer_phone_bidx, "legacy and new sales share the blind index");
});

test("customers and staff cannot write ciphertext columns directly; RLS still isolates rows", async () => {
  const keyring = await keyringK1();
  const forged = await encryptPii(keyring, "phone", "+96100000000");
  await rejects(asCustomer(CUSTOMER_A, () => db.query(`update public.store_customer_addresses set phone_enc = $1 where user_id = $2`, [forged, CUSTOMER_A])), /permission denied/);
  await rejects(asCustomer(CUSTOMER_A, () => db.query(`update public.store_customer_profiles set phone_bidx = 'pb1.' || repeat('A', 43) where user_id = $1`, [CUSTOMER_A])), /permission denied/);
  await rejects(asStaff(() => db.query(`update public.store_customers set phone_enc = $1`, [forged])), /permission denied/);
  await rejects(asCustomer(CUSTOMER_A, () => db.query(`truncate public.store_customer_addresses`)), /permission denied/);
  await rejects(
    asCustomer(CUSTOMER_A, () => db.query(`insert into public.store_customer_profiles (user_id, phone_enc) values ($1, $2) on conflict (user_id) do update set phone_enc = excluded.phone_enc`, [CUSTOMER_A, forged])),
    /permission denied/,
  );

  // Every column authenticated could write before the migration is still writable
  // (RLS decides rows), e.g. the upsert supabase-js sends for profile saves.
  await asCustomer(CUSTOMER_A, () =>
    db.query(
      `insert into public.store_customer_profiles (user_id, full_name) values ($1, 'Upsert Name')
       on conflict (user_id) do update set user_id = excluded.user_id, full_name = excluded.full_name`,
      [CUSTOMER_A],
    ),
  );
  const [upserted] = await rows(`select full_name from public.store_customer_profiles where user_id = $1`, [CUSTOMER_A]);
  assert.equal(upserted.full_name, "Upsert Name");
  await rejects(
    asCustomer(CUSTOMER_B, () => db.query(`update public.store_customer_profiles set user_id = $1 where user_id = $2`, [CUSTOMER_A, CUSTOMER_B])),
    /violates row-level security|duplicate key|permission denied/,
  );
  // Restore the seeded name: later tests search for it by name.
  await db.query(`update public.store_customer_profiles set full_name = 'Rami' where user_id = $1`, [CUSTOMER_A]);
  const [columnGrants] = await rows(`
    select bool_and(has_column_privilege('authenticated', 'public.' || table_name, column_name, 'update')) filter (where column_name !~ '(_enc|_bidx|phone_matches_auth)$|^pii_') as legacy_writable,
           bool_or(has_column_privilege('authenticated', 'public.' || table_name, column_name, 'update')) filter (where column_name ~ '(_enc|_bidx|phone_matches_auth)$|^pii_') as encrypted_writable
    from information_schema.columns
    where table_schema = 'public' and table_name in ('store_customer_addresses', 'store_customer_profiles', 'store_customers')`);
  const notWritable = await rows(`
    select table_name || '.' || column_name as col from information_schema.columns
    where table_schema = 'public' and table_name in ('store_customer_addresses', 'store_customer_profiles', 'store_customers')
      and column_name !~ '(_enc|_bidx|phone_matches_auth)$|^pii_'
      and not has_column_privilege('authenticated', 'public.' || table_name, column_name, 'update')`);
  assert.deepEqual(notWritable, []);
  assert.deepEqual(columnGrants, { legacy_writable: true, encrypted_writable: false });

  const otherAddresses = await asCustomer(CUSTOMER_B, () => rows(`select id from public.store_customer_addresses where user_id = $1`, [CUSTOMER_A]));
  assert.equal(otherAddresses.length, 0);
  const otherProfile = await asCustomer(CUSTOMER_B, () => rows(`select user_id from public.store_customer_profiles where user_id = $1`, [CUSTOMER_A]));
  assert.equal(otherProfile.length, 0);
  assert.equal((await asCustomer(CUSTOMER_A, () => rows(`select id from public.store_orders`))).length, 0);
  assert.equal((await asStaff(() => rows(`select id from public.store_orders`), "aal1")).length, 0, "staff need AAL2");
  assert.ok((await asStaff(() => rows(`select id from public.store_orders`))).length >= 5);

  for (const fn of [
    `select public.pii_maintenance_rows('store_orders', 'backfill')`,
    `select public.pii_maintenance_apply('store_orders', 'verify', '[]'::jsonb)`,
    `select public.pii_encryption_status()`,
    `select public.consume_pii_maintenance_token(repeat('a', 64), 'status')`,
    `select public.log_pii_access(null, 'staff', 'orders.decrypt', 'store_orders', 1, 'ok')`,
    `select public.create_store_customer_encrypted('${STAFF}', 'X Y', 'a', 'b')`,
  ]) {
    await rejects(asStaff(() => db.query(fn)), /permission denied/);
    await rejects(asCustomer(CUSTOMER_A, () => db.query(fn)), /permission denied/);
  }
  const rlsEnabled = await rows(`select relname, relrowsecurity from pg_class where relname in ('store_orders','store_sales','store_customers','store_customer_addresses','store_customer_profiles') order by relname`);
  assert.ok(rlsEnabled.every((row) => row.relrowsecurity), "RLS stays enabled on every PII table");
  const accessLogGrants = await rows(`select has_table_privilege('authenticated', 'private.pii_access_log', 'select') a, has_table_privilege('service_role', 'private.pii_access_log', 'select') s`);
  assert.deepEqual(accessLogGrants[0], { a: false, s: false });
});

test("saved address edit and finalize move ciphertext between the owner's rows only", async () => {
  const keyring = await keyringK1();
  const [home] = await rows(`select id from public.store_customer_addresses where user_id = $1 and is_draft = false`, [CUSTOMER_A]);
  const draft = await asCustomer(CUSTOMER_A, () => callSql("start_customer_address_edit", { p_address_id: home.id }));
  assert.equal(draft.area_street, null, "draft holds ciphertext only");
  assert.ok(draft.address_details_enc);
  await rejects(asCustomer(CUSTOMER_B, () => callSql("start_customer_address_edit", { p_address_id: home.id })), /address not found/);

  // Gateway save_draft: encrypt the edited details and write them for the owner.
  const enc = await encryptAddressFields(keyring, {
    details: { area_street: "Hamra, Makdessi Street", building_name: "Cedar", floor: "5", delivery_instructions: "Call on arrival" },
    phone: "81813805",
    location: { latitude: 33.8961, longitude: 35.4828 },
  });
  await asService(() => db.query(
    `update public.store_customer_addresses set address_details_enc = $1, phone_enc = $2, location_enc = $3 where id = $4 and user_id = $5 and is_draft`,
    [enc.address_details_enc, enc.phone_enc, enc.location_enc, draft.id, CUSTOMER_A],
  ));
  await rejects(asCustomer(CUSTOMER_B, () => callSql("finalize_customer_address", { p_address_id: draft.id })), /address not found/);
  const saved = await asCustomer(CUSTOMER_A, () => callSql("finalize_customer_address", { p_address_id: draft.id }));
  assert.equal(saved.id, home.id);
  const [row] = await rows(`select * from public.store_customer_addresses where id = $1`, [home.id]);
  assert.equal(row.area_street, null);
  assert.equal(row.latitude, null);
  const decrypted = await decryptAddressRow(keyring, row);
  assert.equal(decrypted.area_street, "Hamra, Makdessi Street");
  assert.equal(decrypted.latitude, 33.8961);
  assert.equal(decrypted.phone, "81813805");
  assert.equal((await rows(`select count(*)::int n from public.store_customer_addresses where user_id = $1 and is_draft`, [CUSTOMER_A]))[0].n, 0);

  // A new address finalized without location is refused.
  const fresh = await asCustomer(CUSTOMER_A, () => rows(`insert into public.store_customer_addresses (user_id, nickname, address_type, is_draft, draft_step) values ($1, 'Gym', 'other', true, 1) returning id`, [CUSTOMER_A]));
  await rejects(asCustomer(CUSTOMER_A, () => callSql("finalize_customer_address", { p_address_id: fresh[0].id })), /address location required/);
  await db.query(`delete from public.store_customer_addresses where id = $1`, [fresh[0].id]);
});

test("legacy plaintext edits invalidate stale ciphertext until re-encrypted", async () => {
  const keyring = await keyringK1();
  await asCustomer(CUSTOMER_B, () => db.query(`update public.store_customer_profiles set phone = '03 999 888' where user_id = $1`, [CUSTOMER_B]));
  let [profile] = await rows(`select * from public.store_customer_profiles where user_id = $1`, [CUSTOMER_B]);
  assert.equal(profile.phone_enc, null);
  assert.equal(profile.phone_bidx, null);
  await runPiiMaintenance(keyring, serviceRpc, "backfill", ["store_customer_profiles"]);
  [profile] = await rows(`select * from public.store_customer_profiles where user_id = $1`, [CUSTOMER_B]);
  assert.equal(await decryptPii(keyring, "phone", profile.phone_enc), "03 999 888");
  assert.equal(profile.phone, "03 999 888", "legacy plaintext retained until cleanup is approved");
});

test("staff CRM create and support search use ciphertext and blind indexes", async () => {
  const keyring = await keyringK1();
  const phone = await encryptPhone(keyring, "+961 71 222 333");
  const created = await serviceRpc("create_store_customer_encrypted", {
    p_actor_user_id: STAFF,
    p_name: "Encrypted Walk-in",
    p_phone_enc: phone.enc,
    p_phone_bidx: phone.bidx,
    p_default_address_enc: await encryptPii(keyring, "address", "Mar Mikhael"),
    p_tags: ["vip", " vip ", ""],
  });
  assert.equal(created.phone, null);
  assert.equal(created.phone_normalized, null);
  assert.deepEqual(created.tags, ["vip"]);
  await rejects(serviceRpc("create_store_customer_encrypted", { p_actor_user_id: STAFF, p_name: "Dup", p_phone_enc: phone.enc, p_phone_bidx: phone.bidx }), /customer phone already exists/);
  await rejects(serviceRpc("create_store_customer_encrypted", { p_actor_user_id: NOT_STAFF, p_name: "Nope", p_phone_enc: phone.enc, p_phone_bidx: phone.bidx }), /dashboard staff required/);
  const updated = await serviceRpc("update_store_customer_profile_encrypted", {
    p_actor_user_id: STAFF,
    p_customer_id: created.id,
    p_name: "Encrypted Walk-in",
    p_default_address_enc: null,
    p_internal_notes: "updated",
  });
  assert.equal(updated.default_address_enc, null);
  assert.equal(updated.internal_notes, "updated");

  const profiles = await asStaff(() => rows(`select * from public.support_customer_profiles($1)`, [[CUSTOMER_A]]));
  assert.equal(profiles.length, 1);
  assert.equal(profiles[0].phone, "");
  assert.equal(profiles[0].phone_verified, true, "profile phone matches the confirmed auth phone");

  const token = await phoneBlindIndex(keyring, "81-813-805");
  const found = await asStaff(() => rows(`select customer_id from public.support_inbox_v2(0, 'all', $1)`, [token]));
  assert.deepEqual(found.map((row) => row.customer_id), [CUSTOMER_A]);
  const other = await phoneBlindIndex(keyring, "96170000000");
  const list = await asStaff(() => rows(`select customer_id from public.support_inbox_v2(0, 'all', $1)`, [`${other},${token}`]));
  assert.deepEqual(list.map((row) => row.customer_id), [CUSTOMER_A], "any of up to four tokens matches");
  const tooMany = Array(5).fill(other).join(",");
  await rejects(asStaff(() => rows(`select customer_id from public.support_inbox_v2(0, 'all', $1)`, [tooMany])), /Invalid inbox filter/);
  const none = await asStaff(() => rows(`select customer_id from public.support_inbox_v2(0, 'all', '81813805')`));
  assert.equal(none.length, 0, "plaintext phone substring search is no longer possible");
  const byName = await asStaff(() => rows(`select customer_id from public.support_inbox_v2(0, 'all', 'rami')`));
  assert.equal(byName.length, 1);
});

test("maintenance tokens are single use, scoped and expire", async () => {
  const [{ token }] = await rows(`select private.issue_pii_maintenance_token('verify') as token`);
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(await serviceRpc("consume_pii_maintenance_token", { p_token: token, p_operation: "backfill" }), false);
  assert.equal(await serviceRpc("consume_pii_maintenance_token", { p_token: token, p_operation: "verify" }), true);
  assert.equal(await serviceRpc("consume_pii_maintenance_token", { p_token: token, p_operation: "verify" }), false);
  const stored = await rows(`select token_hash from private.pii_maintenance_tokens`);
  assert.ok(stored.every((row) => row.token_hash !== token), "only hashes are stored");
  const [{ expired }] = await rows(`select private.issue_pii_maintenance_token('status') as expired`);
  await db.query(`update private.pii_maintenance_tokens set expires_at = now() - interval '1 second' where used_at is null`);
  assert.equal(await serviceRpc("consume_pii_maintenance_token", { p_token: expired, p_operation: "status" }), false);
  await rejects(asService(() => db.query(`select private.issue_pii_maintenance_token('status')`)), /permission denied/);
});

test("key rotation rewraps every envelope and old keys can be retired", async () => {
  const keyring = await keyringK2();
  const report = await runPiiMaintenance(keyring, serviceRpc, "rewrap");
  for (const [table, entry] of Object.entries(report)) assert.equal(entry.failed + entry.mismatched, 0, table);
  const leftovers = await rows(`
    select count(*)::int n from (
      select customer_phone_enc e from public.store_orders union all select delivery_address_enc from public.store_orders
      union all select delivery_location_enc from public.store_orders union all select phone_enc from public.store_customers
      union all select default_address_enc from public.store_customers union all select phone_enc from public.store_customer_addresses
      union all select address_details_enc from public.store_customer_addresses union all select location_enc from public.store_customer_addresses
      union all select phone_enc from public.store_customer_profiles union all select customer_phone_enc from public.store_sales
    ) x where e is not null and split_part(e, '.', 2) <> 'k2'`);
  assert.equal(leftovers[0].n, 0);
  const onlyK2 = await keyringOnlyK2();
  const verify = await runPiiMaintenance(onlyK2, serviceRpc, "verify_all");
  for (const [table, entry] of Object.entries(verify)) {
    assert.equal(entry.failed + entry.mismatched, 0, table);
    assert.ok(entry.updated >= 1, table);
  }
  const [order] = await rows(`select customer_phone_enc from public.store_orders limit 1`);
  assert.equal(envelopeKeyId(order.customer_phone_enc), "k2");
});

test("enforced mode rejects new plaintext everywhere", async () => {
  await db.query(`update private.pii_settings set require_encrypted_writes = true`);
  await rejects(createLegacyOrder(CUSTOMER_A, "+96181813805", "Plain street", null), /encrypted_customer_data_required/);
  await rejects(asCustomer(CUSTOMER_A, () => db.query(`update public.store_customer_profiles set phone = '81000000' where user_id = $1`, [CUSTOMER_A])), /plaintext_pii_write_rejected/);
  await rejects(asCustomer(CUSTOMER_A, () => db.query(`insert into public.store_customer_addresses (user_id, nickname, phone, is_draft) values ($1, 'x', '81000000', true)`, [CUSTOMER_A])), /plaintext_pii_write_rejected/);
  await rejects(asStaff(() => callSql("create_store_customer", { p_name: "Plain Person", p_phone: "+961 76 111 222" })), /plaintext_pii_write_rejected/);
  // Clearing plaintext and non-PII edits remain allowed.
  await asCustomer(CUSTOMER_A, () => db.query(`update public.store_customer_profiles set full_name = 'Rami K' where user_id = $1`, [CUSTOMER_A]));
  const keyring = await keyringK2();
  const payload = await encryptedOrderPayload(keyring, `enforced-${randomUUID()}`, { phone: "+96181813805", address: "Hamra 9", location: null });
  const created = await serviceRpc("create_store_order_for_customer_internal", { payload, p_customer_user_id: CUSTOMER_A });
  assert.equal(created.replayed, false);
  await db.query(`update private.pii_settings set require_encrypted_writes = false`);
});

test("rollback recovery: plaintext can be restored from ciphertext and the down migration applies", async () => {
  const keyring = await keyringOnlyK2();
  const before = await serviceRpc("pii_encryption_status", {});
  assert.ok(before.store_orders.ciphertext_only_rows >= 3);
  const report = await runPiiMaintenance(keyring, serviceRpc, "restore_plaintext");
  for (const [table, entry] of Object.entries(report)) assert.equal(entry.failed + entry.mismatched, 0, table);
  const after = await serviceRpc("pii_encryption_status", {});
  for (const table of ["store_orders", "store_customers", "store_customer_addresses", "store_customer_profiles", "store_sales"]) {
    assert.equal(after[table].ciphertext_only_rows, 0, table);
  }
  const restored = await rows(`select customer_phone, customer_phone_enc, delivery_address from public.store_orders where delivery_address = 'Hamra, new flat'`);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].customer_phone, "+96181813805");

  await db.exec(ROLLBACK);
  const definition = await rows(`select pg_get_functiondef('public.create_store_order_internal(jsonb)'::regprocedure) d`);
  assert.doesNotMatch(definition[0].d, /pii/);
  // Legacy plaintext checkout works again after rollback.
  const legacy = await createLegacyOrder(CUSTOMER_A, "+96181813805", "Back to plaintext", null);
  assert.equal(legacy.replayed, false);
  const aCustomer = snapshot.customers.find((customer) => customer.total_orders === 2);
  const linked = await asStaff(() => rows(`select id from public.get_store_customer_orders($1, 100)`, [aCustomer.id]));
  assert.ok(linked.length >= 4, "CRM linking by normalized phone still works after rollback");
});
