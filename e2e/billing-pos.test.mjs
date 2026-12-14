// Billing and point-of-sale migration, run against the production schema
// replica on PGlite (captured before the customer PII encryption rollout),
// minimal procurement/serial tables, the real serial lifecycle trigger and then
// the billing migration.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import test, { before } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const FIXTURE = read("./fixtures/billing-live-schema.sql");
const SERIAL_MIGRATION = read(
  "../supabase/migrations/20261129120000_serialized_sales_and_warranty.sql",
);
const BILLING_MIGRATION = read("../supabase/migrations/20261214120000_billing_pos_invoices.sql");
const SAFEUPDATE_FIX = read("../supabase/migrations/20261214120100_fix_pos_sale_safeupdate.sql");
const CASH_CONTROLS = read(
  "../supabase/migrations/20261214130000_pos_cash_controls_and_return_serials.sql",
);

function extractFunction(source, signature) {
  const start = source.indexOf(`create or replace function ${signature}`);
  assert.ok(start >= 0, `missing ${signature}`);
  const bodyStart = source.indexOf("as $$", start);
  const end = source.indexOf("$$;", bodyStart + 5);
  return source.slice(start, end + 3);
}

const PROCUREMENT_STUBS = `
create table public.store_product_images (
  id uuid primary key default gen_random_uuid(), product_id uuid, url text,
  is_primary boolean not null default false, sort_order integer not null default 0
);
create table public.store_purchase_order_items (id uuid primary key default gen_random_uuid(), variant_id uuid);
create table public.store_receiving_items (
  id uuid primary key default gen_random_uuid(),
  purchase_order_item_id uuid references public.store_purchase_order_items(id)
);
create table public.store_receiving_serials (
  id uuid primary key default gen_random_uuid(),
  receiving_item_id uuid not null references public.store_receiving_items(id),
  serial_number text not null, imei1 text, imei2 text, condition text not null default 'new',
  inventory_status text not null default 'in_stock'
    check (inventory_status in ('pending','in_stock','damaged','sold','returned','voided')),
  created_at timestamptz not null default now()
);
create table private.store_order_serial_assignments (
  id uuid primary key default gen_random_uuid(),
  order_item_id uuid not null references public.store_order_items(id),
  serial_id uuid not null references public.store_receiving_serials(id),
  reserved_at timestamptz not null default now(),
  reserved_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  sold_at timestamptz,
  cancellation_return_at timestamptz,
  cancellation_return_by uuid references auth.users(id) on delete set null,
  released_at timestamptz,
  released_by uuid references auth.users(id) on delete set null,
  release_reason text check (release_reason in ('order_cancel', 'customer_return'))
);
create unique index store_order_serial_assignments_open_serial
  on private.store_order_serial_assignments(serial_id) where released_at is null;
create function private.store_warranty_expiry(p jsonb, d date) returns date language sql immutable as $$ select d + 365 $$;
`;

const ADMIN = randomUUID();
const EDITOR = randomUUID();
const OUTSIDER = randomUUID();
const CASE_PRODUCT = randomUUID();
const CASE_VARIANT = randomUUID();
const CABLE_PRODUCT = randomUUID();
const CABLE_VARIANT = randomUUID();
const PHONE_PRODUCT = randomUUID();
const PHONE_VARIANT = randomUUID();
const PHONE_SERIALS = ["SN-A1", "SN-A2", "SN-A3"];

let db;

async function as(userId, fn) {
  await db.exec("set role authenticated");
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: userId, role: "authenticated", aal: "aal2" }),
  ]);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}

async function rpc(userId, name, args = {}) {
  const keys = Object.keys(args);
  const sql = `select public.${name}(${keys.map((key, index) => `${key} => $${index + 1}`).join(", ")}) as r`;
  const params = keys.map((key) => {
    const value = args[key];
    return value !== null && typeof value === "object" ? JSON.stringify(value) : value;
  });
  return as(userId, async () => (await db.query(sql, params)).rows[0].r);
}
const admin = (name, args = {}) => rpc(ADMIN, name, args);
const editor = (name, args = {}) => rpc(EDITOR, name, args);

async function rejects(promise, pattern) {
  await assert.rejects(promise, (error) => {
    assert.match(String(error?.message), pattern);
    return true;
  });
}

const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const key = () => `pos-test-${randomUUID()}`;
const stock = async (variant) =>
  (await one("select stock_quantity from public.store_product_variants where id = $1", [variant]))
    .stock_quantity;

async function setSettings(patch) {
  const current = await admin("get_billing_settings");
  return admin("update_billing_settings", {
    p_settings: patch,
    p_expected_version: current.version,
  });
}

let shift;

// Supabase loads pg_safeupdate for API requests: a DELETE or UPDATE without a
// WHERE clause fails with "DELETE requires a WHERE clause", even inside a
// SECURITY DEFINER function. PGlite cannot load that extension, so check the
// statements of every billing function directly.
test("billing functions never run DELETE or UPDATE without WHERE (pg_safeupdate)", async () => {
  const rows = (
    await db.query(
      `select n.nspname || '.' || p.proname as name, p.prosrc
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname in ('public', 'private')
         and (p.proname like 'billing\\_%' or p.proname like 'pos\\_%'
           or p.proname in ('get_billing_settings', 'update_billing_settings', 'list_invoices',
             'get_invoice', 'issue_order_invoice', 'record_invoice_payment', 'void_invoice',
             'store_sales_copy_source'))`,
    )
  ).rows;
  assert.equal(rows.length, 26, `expected billing functions, found ${rows.length}`);
  const offenders = [];
  for (const { name, prosrc } of rows) {
    const statements = prosrc.replace(/--[^\n]*/g, "").split(";");
    for (const statement of statements) {
      const match = statement.match(/(?:^|\b(?:then|else|loop|begin)\s+)((?:delete\s+from|update)\s[\s\S]*)$/i);
      const text = match ? match[1] : statement.trim();
      if (/^(delete\s+from|update)\s/i.test(text) && !/\bwhere\b/i.test(text)) {
        offenders.push(`${name}: ${text.replace(/\s+/g, " ").slice(0, 120)}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

before(async () => {
  db = new PGlite({ extensions: { pgcrypto, uuid_ossp } });
  await db.exec(FIXTURE);
  await db.exec(PROCUREMENT_STUBS);
  await db.exec(
    extractFunction(SERIAL_MIGRATION, "private.apply_order_serial_and_warranty_lifecycle()"),
  );
  await db.exec(BILLING_MIGRATION);
  // Applying twice must be safe.
  await db.exec(BILLING_MIGRATION);
  await db.exec(SAFEUPDATE_FIX);
  await db.exec(CASH_CONTROLS);
  // Applying twice must be safe.
  await db.exec(CASH_CONTROLS);

  await db.query(
    `insert into auth.users (id, email) values ($1, 'admin@example.test'), ($2, 'editor@example.test'), ($3, 'outsider@example.test')`,
    [ADMIN, EDITOR, OUTSIDER],
  );
  await db.query(
    `insert into public.user_roles (user_id, role) values ($1, 'admin'), ($2, 'editor')`,
    [ADMIN, EDITOR],
  );

  await db.query(
    `insert into public.store_products (id, title, title_ar, handle, status, currency, sku, barcode, serial_tracking) values
      ($1, 'Phone case', 'غطاء هاتف', 'phone-case', 'active', 'USD', 'CASE-1', '6291000000011', false),
      ($2, 'USB-C cable', null, 'usb-c-cable', 'active', 'USD', 'CBL-1', '6291000000028', false),
      ($3, 'Galaxy phone', null, 'galaxy-phone', 'active', 'USD', 'PH-1', null, true)`,
    [CASE_PRODUCT, CABLE_PRODUCT, PHONE_PRODUCT],
  );
  await db.query(
    `insert into public.store_product_variants (id, product_id, price, stock_quantity, track_inventory, average_cost, sku, barcode) values
      ($1, $2, 25, 50, true, 10, 'CASE-1', '6291000000011'),
      ($3, $4, 9.99, 20, true, 3, 'CBL-1', '6291000000028'),
      ($5, $6, 300, 3, true, 220, 'PH-1', null)`,
    [CASE_VARIANT, CASE_PRODUCT, CABLE_VARIANT, CABLE_PRODUCT, PHONE_VARIANT, PHONE_PRODUCT],
  );
  const poItem = await one(
    `insert into public.store_purchase_order_items (variant_id) values ($1) returning id`,
    [PHONE_VARIANT],
  );
  const receivingItem = await one(
    `insert into public.store_receiving_items (purchase_order_item_id) values ($1) returning id`,
    [poItem.id],
  );
  for (const [index, serial] of PHONE_SERIALS.entries()) {
    await db.query(
      `insert into public.store_receiving_serials (receiving_item_id, serial_number, imei1, created_at)
       values ($1, $2, $3, now() - make_interval(mins => $4))`,
      [receivingItem.id, serial, `35000000000000${index}`, 10 - index],
    );
  }
});

test("settings are staff-readable and only admins can change them, with version checks", async () => {
  const settings = await editor("get_billing_settings");
  assert.equal(settings.secondaryCurrency, "LBP");
  assert.equal(Number(settings.exchangeRate), 89500);
  assert.equal(settings.taxEnabled, false);
  assert.equal(settings.canEdit, false);

  await rejects(
    editor("update_billing_settings", {
      p_settings: { taxEnabled: true },
      p_expected_version: settings.version,
    }),
    /admin_required/,
  );
  await rejects(rpc(OUTSIDER, "get_billing_settings"), /dashboard staff required/);
  await rejects(
    admin("update_billing_settings", { p_settings: { taxRate: 5 }, p_expected_version: 999 }),
    /settings_version_conflict/,
  );
  await rejects(setSettings({ exchangeRate: -1 }), /invalid_settings|check constraint/);

  const updated = await setSettings({ businessName: "Space Call", taxNumber: "123456-601" });
  assert.equal(updated.businessName, "Space Call");
  assert.equal(updated.version, settings.version + 1);

  // Tables are not writable directly.
  await rejects(
    as(ADMIN, () => db.query("update public.store_billing_settings set tax_rate = 50")),
    /permission denied/,
  );
});

test("a shift opens once per register and a sale requires it", async () => {
  await rejects(
    editor("pos_create_sale", {
      p_payload: {
        idempotency_key: key(),
        items: [{ variant_id: CASE_VARIANT, quantity: 1 }],
        expected_total: 25,
        payments: [{ method: "cash", currency: "USD", amount: 25 }],
      },
    }),
    /shift_required/,
  );
  shift = await editor("pos_open_shift", {
    p_register_label: "Main",
    p_opening_usd: 100,
    p_opening_secondary: 500000,
  });
  assert.equal(shift.status, "open");
  await rejects(
    editor("pos_open_shift", {
      p_register_label: "main",
      p_opening_usd: 0,
      p_opening_secondary: 0,
    }),
    /shift_already_open/,
  );
  const current = await editor("pos_current_shift", { p_register_label: "Main" });
  assert.equal(current.id, shift.id);
});

test("catalog search finds by barcode, SKU, serial/IMEI and name", async () => {
  const byBarcode = await editor("pos_catalog_search", { p_query: "6291000000028", p_limit: 10 });
  assert.equal(byBarcode[0].variantId, CABLE_VARIANT);
  const bySku = await editor("pos_catalog_search", { p_query: "case-1", p_limit: 10 });
  assert.equal(bySku[0].variantId, CASE_VARIANT);
  const bySerial = await editor("pos_catalog_search", { p_query: "SN-A2", p_limit: 10 });
  assert.equal(bySerial[0].variantId, PHONE_VARIANT);
  assert.equal(bySerial[0].matchedSerial, "SN-A2");
  const byImei = await editor("pos_catalog_search", { p_query: "350000000000002", p_limit: 10 });
  assert.equal(byImei[0].matchedSerial, "350000000000002");
  const byArabic = await editor("pos_catalog_search", { p_query: "غطاء", p_limit: 10 });
  assert.equal(byArabic[0].variantId, CASE_VARIANT);
  assert.deepEqual(await editor("pos_catalog_search", { p_query: "", p_limit: 10 }), []);
});

test("cash sale in USD and LBP completes the order, moves stock and gives change", async () => {
  const before = await stock(CASE_VARIANT);
  const idempotencyKey = key();
  const payload = {
    idempotency_key: idempotencyKey,
    shift_id: shift.id,
    items: [
      { variant_id: CASE_VARIANT, quantity: 2 },
      { variant_id: CABLE_VARIANT, quantity: 1, discount: 0.99 },
    ],
    cart_discount: 4,
    expected_total: 55, // 50 + 9.99 - 0.99 - 4
    payments: [
      { method: "cash", currency: "USD", amount: 20 },
      { method: "cash", currency: "LBP", amount: 4000000 }, // 44.69 USD
    ],
    change_currency: "LBP",
  };
  const invoice = await editor("pos_create_sale", { p_payload: payload });
  assert.equal(invoice.kind, "invoice");
  assert.match(invoice.number, /^INV-\d{6}$/);
  assert.equal(invoice.status, "paid");
  assert.equal(invoice.replayed, false);
  assert.equal(Number(invoice.total), 55);
  assert.equal(Number(invoice.discountTotal), 4.99);
  assert.equal(Number(invoice.changeTotal), 9.69);
  assert.equal(invoice.customerName, "Walk-in customer");
  assert.equal(invoice.lines.length, 2);
  const allocated = invoice.lines.reduce((sum, line) => sum + Number(line.allocatedTotal), 0);
  assert.equal(Math.round(allocated * 100), 5500);
  const change = invoice.payments.find((payment) => payment.kind === "change");
  assert.equal(change.currency, "LBP");
  assert.equal(Number(change.amount), 867000); // 9.69 * 89500 = 867,255 rounded to 1,000

  assert.equal(await stock(CASE_VARIANT), before - 2);
  const order = await one("select * from public.store_orders where id = $1", [invoice.orderId]);
  assert.equal(order.status, "done");
  assert.equal(order.payment_status, "paid");
  assert.equal(order.source, "pos");
  assert.equal(order.payment_method, "cash");
  assert.equal(order.customer_phone, null);
  const sale = await one("select * from public.store_sales where order_id = $1", [invoice.orderId]);
  assert.equal(sale.source, "pos");
  assert.equal(Number(sale.total), 55);
  const movements = await one(
    "select count(*)::int as n from public.store_inventory_movements where reference_id = $1 and movement_type = 'sale'",
    [invoice.orderId],
  );
  assert.equal(movements.n, 2);

  // Replaying the same request returns the same invoice and changes nothing.
  const replay = await editor("pos_create_sale", { p_payload: payload });
  assert.equal(replay.id, invoice.id);
  assert.equal(replay.replayed, true);
  assert.equal(await stock(CASE_VARIANT), before - 2);
});

test("sale validation: price drift, short payment, card overpayment, stock and discount limits", async () => {
  const base = {
    shift_id: shift.id,
    items: [{ variant_id: CASE_VARIANT, quantity: 1 }],
    expected_total: 25,
    payments: [{ method: "cash", currency: "USD", amount: 25 }],
  };
  await rejects(
    editor("pos_create_sale", {
      p_payload: { ...base, idempotency_key: key(), expected_total: 24 },
    }),
    /pricing_changed/,
  );
  await rejects(
    editor("pos_create_sale", {
      p_payload: {
        ...base,
        idempotency_key: key(),
        payments: [{ method: "cash", currency: "USD", amount: 20 }],
      },
    }),
    /payment_insufficient/,
  );
  await rejects(
    editor("pos_create_sale", {
      p_payload: {
        ...base,
        idempotency_key: key(),
        payments: [{ method: "card", currency: "USD", amount: 30 }],
      },
    }),
    /non_cash_overpayment/,
  );
  await rejects(
    editor("pos_create_sale", {
      p_payload: {
        ...base,
        idempotency_key: key(),
        items: [{ variant_id: CASE_VARIANT, quantity: 999 }],
        expected_total: 24975,
      },
    }),
    /insufficient_stock/,
  );
  // 30% off is above the cashier limit (20%) for editors, allowed for admins.
  const discounted = {
    ...base,
    items: [{ variant_id: CASE_VARIANT, quantity: 1, discount: 7.5 }],
    expected_total: 17.5,
    payments: [{ method: "card", currency: "USD", amount: 17.5, reference: "AUTH-1" }],
  };
  await rejects(
    editor("pos_create_sale", { p_payload: { ...discounted, idempotency_key: key() } }),
    /discount_limit_exceeded/,
  );
  const adminSale = await admin("pos_create_sale", {
    p_payload: { ...discounted, idempotency_key: key() },
  });
  assert.equal(Number(adminSale.total), 17.5);
  const order = await one("select payment_method from public.store_orders where id = $1", [
    adminSale.orderId,
  ]);
  assert.equal(order.payment_method, "card");
  await rejects(
    rpc(OUTSIDER, "pos_create_sale", { p_payload: { ...base, idempotency_key: key() } }),
    /dashboard staff required/,
  );
});

test("tax: exclusive adds TVA on top, inclusive extracts it", async () => {
  await setSettings({ taxEnabled: true, taxRate: 11, taxInclusive: false });
  const exclusive = await editor("pos_create_sale", {
    p_payload: {
      idempotency_key: key(),
      shift_id: shift.id,
      items: [{ variant_id: CASE_VARIANT, quantity: 4 }],
      expected_total: 111,
      payments: [{ method: "whish", currency: "USD", amount: 111 }],
    },
  });
  assert.equal(Number(exclusive.taxTotal), 11);
  assert.equal(exclusive.taxLabel, "TVA");
  assert.equal(Number(exclusive.subtotal), 100);
  const sale = await one("select tax_total from public.store_sales where order_id = $1", [
    exclusive.orderId,
  ]);
  assert.equal(Number(sale.tax_total), 11);

  await setSettings({ taxInclusive: true });
  const inclusive = await editor("pos_create_sale", {
    p_payload: {
      idempotency_key: key(),
      shift_id: shift.id,
      items: [{ variant_id: CASE_VARIANT, quantity: 4 }],
      expected_total: 100,
      payments: [{ method: "cash", currency: "USD", amount: 100 }],
    },
  });
  assert.equal(Number(inclusive.total), 100);
  assert.equal(Number(inclusive.taxTotal), 9.91);
  assert.equal(inclusive.taxInclusive, true);
  await setSettings({ taxEnabled: false, taxInclusive: false });
});

test("serialized devices: the scanned unit is sold, not the oldest one", async () => {
  await rejects(
    editor("pos_create_sale", {
      p_payload: {
        idempotency_key: key(),
        shift_id: shift.id,
        items: [{ variant_id: PHONE_VARIANT, quantity: 1 }],
        expected_total: 300,
        payments: [{ method: "cash", currency: "USD", amount: 300 }],
      },
    }),
    /serials_required/,
  );
  await rejects(
    editor("pos_create_sale", {
      p_payload: {
        idempotency_key: key(),
        shift_id: shift.id,
        items: [{ variant_id: PHONE_VARIANT, quantity: 1, serials: ["NOPE"] }],
        expected_total: 300,
        payments: [{ method: "cash", currency: "USD", amount: 300 }],
      },
    }),
    /serial_not_available/,
  );
  const invoice = await editor("pos_create_sale", {
    p_payload: {
      idempotency_key: key(),
      shift_id: shift.id,
      customer_name: "Rami",
      items: [{ variant_id: PHONE_VARIANT, quantity: 1, serials: ["350000000000002"] }],
      expected_total: 300,
      payments: [{ method: "transfer", currency: "USD", amount: 300, reference: "TRX-9" }],
    },
  });
  assert.deepEqual(invoice.lines[0].serials, ["350000000000002"]);
  const statuses = await db.query(
    "select serial_number, inventory_status from public.store_receiving_serials order by serial_number",
  );
  assert.deepEqual(
    statuses.rows.map((row) => `${row.serial_number}:${row.inventory_status}`),
    ["SN-A1:in_stock", "SN-A2:in_stock", "SN-A3:sold"],
  );
  const assignment = await one(
    `select a.verified_at, a.sold_at, s.serial_number from private.store_order_serial_assignments a
     join public.store_receiving_serials s on s.id = a.serial_id
     join public.store_order_items i on i.id = a.order_item_id where i.order_id = $1`,
    [invoice.orderId],
  );
  assert.equal(assignment.serial_number, "SN-A3");
  assert.ok(assignment.verified_at);
  assert.ok(assignment.sold_at);
  assert.equal(await stock(PHONE_VARIANT), 2);

  // Return the device: credit note, stock and serial come back.
  const note = await editor("pos_create_return", {
    p_payload: {
      idempotency_key: key(),
      invoice_id: invoice.id,
      shift_id: shift.id,
      reason: "Customer changed mind",
      lines: [{ line_id: invoice.lines[0].id, quantity: 1, serials: ["SN-A3"] }],
      refunds: [{ method: "transfer", currency: "USD", amount: 300 }],
    },
  });
  assert.equal(note.kind, "credit_note");
  assert.match(note.number, /^CN-\d{6}$/);
  assert.equal(Number(note.total), 300);
  assert.equal(await stock(PHONE_VARIANT), 3);
  const serial = await one(
    "select inventory_status from public.store_receiving_serials where serial_number = 'SN-A3'",
  );
  assert.equal(serial.inventory_status, "in_stock");
  const original = await admin("get_invoice", { p_invoice_id: invoice.id });
  assert.equal(original.status, "refunded");
  assert.equal(original.creditNotes.length, 1);
  assert.deepEqual(original.lines[0].returnedSerials, ["SN-A3"]);
  const order = await one("select payment_status from public.store_orders where id = $1", [
    invoice.orderId,
  ]);
  assert.equal(order.payment_status, "refunded");
});

test("partial returns refund the allocated share and cannot exceed what was sold", async () => {
  const invoice = await editor("pos_create_sale", {
    p_payload: {
      idempotency_key: key(),
      shift_id: shift.id,
      items: [{ variant_id: CABLE_VARIANT, quantity: 3 }],
      cart_discount: 2.97, // 10% off 29.97
      expected_total: 27,
      payments: [{ method: "cash", currency: "USD", amount: 27 }],
    },
  });
  const line = invoice.lines[0];
  const before = await stock(CABLE_VARIANT);
  const first = await editor("pos_create_return", {
    p_payload: {
      idempotency_key: key(),
      invoice_id: invoice.id,
      shift_id: shift.id,
      reason: "Faulty",
      lines: [{ line_id: line.id, quantity: 1 }],
      refunds: [{ method: "cash", currency: "USD", amount: 9 }],
    },
  });
  assert.equal(Number(first.total), 9);
  assert.equal(await stock(CABLE_VARIANT), before + 1);
  const partial = await one("select payment_status from public.store_orders where id = $1", [
    invoice.orderId,
  ]);
  assert.equal(partial.payment_status, "partially_refunded");

  await rejects(
    editor("pos_create_return", {
      p_payload: {
        idempotency_key: key(),
        invoice_id: invoice.id,
        shift_id: shift.id,
        reason: "Too many",
        lines: [{ line_id: line.id, quantity: 3 }],
        refunds: [{ method: "cash", currency: "USD", amount: 27 }],
      },
    }),
    /invalid_return_quantity/,
  );
  await rejects(
    editor("pos_create_return", {
      p_payload: {
        idempotency_key: key(),
        invoice_id: invoice.id,
        shift_id: shift.id,
        reason: "Wrong refund",
        lines: [{ line_id: line.id, quantity: 1 }],
        refunds: [{ method: "cash", currency: "USD", amount: 15 }],
      },
    }),
    /refund_amount_mismatch/,
  );
  const last = await editor("pos_create_return", {
    p_payload: {
      idempotency_key: key(),
      invoice_id: invoice.id,
      shift_id: shift.id,
      reason: "Rest of it",
      lines: [{ line_id: line.id, quantity: 2 }],
      refunds: [{ method: "cash", currency: "LBP", amount: 1611000 }], // 18.00 USD
    },
  });
  assert.equal(Number(last.total), 18);
  const refunded = await admin("get_invoice", { p_invoice_id: invoice.id });
  assert.equal(refunded.status, "refunded");
  assert.equal(Number(refunded.creditedTotal), 27);
  assert.equal(Number(refunded.lines[0].refundedTotal), 27);
});

test("web orders get an invoice; payments settle it and mark the order paid", async () => {
  // Only counter sales may omit the phone; web orders still require one.
  await rejects(
    db.query(
      `insert into public.store_orders (customer_name, currency, subtotal, total, source, status, delivery_type)
       values ('No phone', 'USD', 1, 1, 'web', 'new', 'paid')`,
    ),
    /store_orders_customer_phone_present/,
  );
  const webOrder = await one(
    `insert into public.store_orders (customer_name, customer_phone, currency, subtotal, shipping_total, total, source, status, delivery_type)
     values ('Online buyer', '+96170000000', 'USD', 50, 3, 53, 'web', 'confirmed', 'paid') returning id`,
  );
  await db.query(
    `insert into public.store_order_items (order_id, product_id, variant_id, title, unit_price, quantity, line_total)
     values ($1, $2, $3, 'Phone case', 25, 2, 50)`,
    [webOrder.id, CASE_PRODUCT, CASE_VARIANT],
  );
  const invoice = await editor("issue_order_invoice", { p_order_id: webOrder.id });
  assert.equal(invoice.channel, "web");
  assert.equal(invoice.status, "unpaid");
  assert.equal(Number(invoice.total), 53);
  assert.equal(Number(invoice.lines[0].allocatedTotal), 53);
  const again = await editor("issue_order_invoice", { p_order_id: webOrder.id });
  assert.equal(again.id, invoice.id);

  const partial = await editor("record_invoice_payment", {
    p_invoice_id: invoice.id,
    p_payments: [{ method: "cash", currency: "USD", amount: 20 }],
  });
  assert.equal(partial.status, "partial");
  await rejects(
    editor("record_invoice_payment", {
      p_invoice_id: invoice.id,
      p_payments: [{ method: "cash", currency: "USD", amount: 40 }],
    }),
    /payment_exceeds_balance/,
  );
  const paid = await editor("record_invoice_payment", {
    p_invoice_id: invoice.id,
    p_payments: [{ method: "whish", currency: "USD", amount: 33 }],
  });
  assert.equal(paid.status, "paid");
  const after = await one("select payment_status from public.store_orders where id = $1", [
    webOrder.id,
  ]);
  assert.equal(after.payment_status, "paid");

  await rejects(
    admin("void_invoice", { p_invoice_id: invoice.id, p_reason: "Mistake" }),
    /invoice_not_voidable/,
  );
});

test("invoice list filters and summarises", async () => {
  const all = await editor("list_invoices", { p_limit: 100 });
  assert.ok(all.total >= 8);
  assert.ok(Number(all.summary.invoiced) > 0);
  assert.ok(Number(all.summary.credited) >= 327);
  const notes = await editor("list_invoices", { p_kind: "credit_note" });
  assert.ok(notes.rows.every((row) => row.kind === "credit_note"));
  const search = await editor("list_invoices", { p_search: "Rami" });
  assert.ok(search.rows.some((row) => row.customerName === "Rami"));
});

test("cash movements and closing compute the expected drawer per currency", async () => {
  await rejects(
    editor("pos_record_cash_movement", {
      p_shift_id: shift.id,
      p_kind: "pay_out",
      p_currency: "USD",
      p_amount: 5,
      p_reason: "",
    }),
    /cash_movement_reason_required/,
  );
  await editor("pos_record_cash_movement", {
    p_shift_id: shift.id,
    p_kind: "pay_out",
    p_currency: "USD",
    p_amount: 5,
    p_reason: "Delivery tip",
  });
  const summary = await editor("pos_shift_summary", { p_shift_id: shift.id });
  // USD cash: opening 100 + 20 (sale 1) + 100 (inclusive sale) + 27 (cable) - 9 (refund) - 5 (pay out)
  assert.equal(Number(summary.expectedUsd), 233);
  // LBP cash: opening 500,000 + 4,000,000 - 867,000 change - 1,611,000 refund
  assert.equal(Number(summary.expectedSecondary), 2022000);
  assert.ok(summary.salesCount >= 5);

  const closed = await editor("pos_close_shift", {
    p_shift_id: shift.id,
    p_counted_usd: 230,
    p_counted_secondary: 2022000,
    p_notes: "3 USD short",
  });
  assert.equal(closed.status, "closed");
  assert.equal(Number(closed.expectedUsd), 233);
  assert.equal(Number(closed.countedUsd), 230);
  await rejects(
    editor("pos_record_cash_movement", {
      p_shift_id: shift.id,
      p_kind: "pay_in",
      p_currency: "USD",
      p_amount: 1,
      p_reason: "late",
    }),
    /shift_closed/,
  );
});

test("cashier pay-outs stay on their own shift, within the limit and the drawer", async () => {
  const move = (user, shiftId, kind, currency, amount) =>
    rpc(user, "pos_record_cash_movement", {
      p_shift_id: shiftId,
      p_kind: kind,
      p_currency: currency,
      p_amount: amount,
      p_reason: "Test movement",
    });
  const settings = await editor("get_billing_settings");
  assert.equal(Number(settings.maxCashierPayOutUsd), 50);

  const own = await editor("pos_open_shift", {
    p_register_label: "Main",
    p_opening_usd: 100,
    p_opening_secondary: 500000,
  });
  const front = await admin("pos_open_shift", {
    p_register_label: "Front",
    p_opening_usd: 40,
    p_opening_secondary: 0,
  });

  // Another person's shift: no movements, no closing.
  await rejects(move(EDITOR, front.id, "pay_out", "USD", 5), /shift_not_yours/);
  await rejects(move(EDITOR, front.id, "pay_in", "USD", 5), /shift_not_yours/);
  await rejects(
    editor("pos_close_shift", {
      p_shift_id: front.id,
      p_counted_usd: 40,
      p_counted_secondary: 0,
      p_notes: "not mine",
    }),
    /shift_not_yours/,
  );

  // The cashier limit is cumulative per shift and counts LBP at the shift rate.
  assert.equal(Number((await move(EDITOR, own.id, "pay_out", "USD", 30)).expectedUsd), 70);
  await rejects(move(EDITOR, own.id, "pay_out", "USD", 25), /cash_out_limit_exceeded/);
  await move(EDITOR, own.id, "pay_out", "USD", 20);
  await rejects(move(EDITOR, own.id, "pay_out", "LBP", 1000), /cash_out_limit_exceeded/);
  // Pay-ins are not limited.
  await move(EDITOR, own.id, "pay_in", "USD", 500);

  // Admins are not limited, but nobody can take more than the drawer holds.
  await rejects(move(ADMIN, own.id, "pay_out", "USD", 551), /cash_out_exceeds_drawer/);
  await rejects(move(ADMIN, own.id, "pay_out", "LBP", 500001), /cash_out_exceeds_drawer/);
  const emptied = await move(ADMIN, own.id, "pay_out", "USD", 550);
  assert.equal(Number(emptied.expectedUsd), 0);
  await rejects(move(ADMIN, own.id, "pay_out", "USD", 0.01), /cash_out_exceeds_drawer/);

  // Only admins change the limit; bad values are rejected cleanly.
  await rejects(
    editor("update_billing_settings", {
      p_settings: { maxCashierPayOutUsd: 100000 },
      p_expected_version: settings.version,
    }),
    /admin_required/,
  );
  await rejects(setSettings({ maxCashierPayOutUsd: -1 }), /invalid_settings/);
  await rejects(setSettings({ exchangeRate: 0 }), /invalid_settings/);
  const limited = await setSettings({ maxCashierPayOutUsd: 0 });
  assert.equal(Number(limited.maxCashierPayOutUsd), 0);
  await move(EDITOR, own.id, "pay_in", "USD", 10);
  await rejects(move(EDITOR, own.id, "pay_out", "USD", 1), /cash_out_limit_exceeded/);
  await setSettings({ maxCashierPayOutUsd: 50 });

  // Admins can close any shift; cashiers close their own.
  const closedFront = await admin("pos_close_shift", {
    p_shift_id: front.id,
    p_counted_usd: 40,
    p_counted_secondary: 0,
    p_notes: "end",
  });
  assert.equal(closedFront.status, "closed");
  const closedOwn = await editor("pos_close_shift", {
    p_shift_id: own.id,
    p_counted_usd: 10,
    p_counted_secondary: 500000,
    p_notes: "end",
  });
  assert.equal(closedOwn.status, "closed");
});

test("a return kept aside (no restock) still checks the serial against the invoice", async () => {
  const register = await editor("pos_open_shift", {
    p_register_label: "Main",
    p_opening_usd: 1000,
    p_opening_secondary: 0,
  });
  const available = (
    await db.query(
      "select serial_number from public.store_receiving_serials where inventory_status = 'in_stock' order by serial_number",
    )
  ).rows.map((row) => row.serial_number);
  assert.ok(available.length >= 2, `need two phones in stock, have ${available.length}`);
  const [kept, restocked] = available;
  const unsold = (
    await db.query(
      "select serial_number from public.store_receiving_serials where serial_number <> all($1::text[]) order by serial_number limit 1",
      [[kept, restocked]],
    )
  ).rows[0]?.serial_number;

  const invoice = await editor("pos_create_sale", {
    p_payload: {
      idempotency_key: key(),
      shift_id: register.id,
      items: [{ variant_id: PHONE_VARIANT, quantity: 2, serials: [kept, restocked] }],
      expected_total: 600,
      payments: [{ method: "cash", currency: "USD", amount: 600 }],
    },
  });
  const lineId = invoice.lines[0].id;
  const stockAfterSale = await stock(PHONE_VARIANT);
  const returnOf = (serial, restock) =>
    editor("pos_create_return", {
      p_payload: {
        idempotency_key: key(),
        invoice_id: invoice.id,
        shift_id: register.id,
        reason: "Faulty unit",
        restock,
        lines: [{ line_id: lineId, quantity: 1, serials: [serial] }],
        refunds: [{ method: "cash", currency: "USD", amount: 300 }],
      },
    });
  const status = async (serial) =>
    (
      await one(
        "select inventory_status from public.store_receiving_serials where serial_number = $1",
        [serial],
      )
    ).inventory_status;

  await rejects(returnOf("TOTALLY-FAKE", false), /serial_not_on_invoice/);
  if (unsold) await rejects(returnOf(unsold, false), /serial_not_on_invoice/);

  await returnOf(kept.toLowerCase(), false);
  assert.equal(await status(kept), "returned");
  assert.equal(await stock(PHONE_VARIANT), stockAfterSale);
  // The same unit cannot be returned again, kept aside or restocked.
  await rejects(returnOf(kept, false), /serial_not_on_invoice/);
  await rejects(returnOf(kept, true), /serial_not_on_invoice/);

  await returnOf(restocked, true);
  assert.equal(await status(restocked), "in_stock");
  assert.equal(await stock(PHONE_VARIANT), stockAfterSale + 1);

  // A unit kept aside is not sold again.
  await rejects(
    editor("pos_create_sale", {
      p_payload: {
        idempotency_key: key(),
        shift_id: register.id,
        items: [{ variant_id: PHONE_VARIANT, quantity: 1, serials: [kept] }],
        expected_total: 300,
        payments: [{ method: "cash", currency: "USD", amount: 300 }],
      },
    }),
    /serial_not_available/,
  );
});
