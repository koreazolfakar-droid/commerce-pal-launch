import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(new URL("../supabase/migrations/20261214111500_support_order_addition_expiry_replay.sql", import.meta.url), "utf8");
const db = new PGlite();
const customer = "00000000-0000-4000-8000-000000000001";
const order = "00000000-0000-4000-8000-000000000002";
const request = "00000000-0000-4000-8000-000000000003";

before(async () => {
  await db.exec(`
    create schema auth;
    create schema private;
    create table public.store_orders (
      id uuid primary key, customer_user_id uuid not null,
      status text not null, payment_status text not null,
      version integer not null, total numeric(12,2) not null
    );
    create table private.support_order_additions (
      id uuid primary key, customer_id uuid not null, order_id uuid not null,
      variant_id uuid not null, quantity integer not null,
      unit_price numeric(12,2) not null, previous_total numeric(12,2) not null,
      order_version integer not null, status text not null
    );
    create table private.support_conversation_state (
      customer_id uuid primary key, blocked_at timestamptz, closure_id uuid
    );
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub','')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
    create function private.is_dashboard_staff() returns boolean language sql stable as
      $$ select false $$;
  `);
  await db.exec(migration);
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: customer, is_anonymous: "false" }),
  ]);
});

after(() => db.close());

async function seed({ orderStatus = "new", paymentStatus = "unpaid", version = 7, total = 125, requestStatus = "pending" } = {}) {
  await db.query("delete from private.support_order_additions");
  await db.query("delete from public.store_orders");
  await db.query(
    "insert into public.store_orders(id,customer_user_id,status,payment_status,version,total) values($1,$2,$3,$4,$5,$6)",
    [order, customer, orderStatus, paymentStatus, version, total],
  );
  await db.query(
    "insert into private.support_order_additions(id,customer_id,order_id,variant_id,quantity,unit_price,previous_total,order_version,status) values($1,$2,$3,$4,1,25,125,7,$5)",
    [request, customer, order, "00000000-0000-4000-8000-000000000004", requestStatus],
  );
}

async function replay() {
  const result = await db.query(
    "select private.support_order_additions_impl($1,'request',$2,$3,$4,1,25,125) as result",
    [customer, request, order, "00000000-0000-4000-8000-000000000004"],
  );
  return result.rows[0].result;
}

async function expectProjection(input, expected) {
  await seed(input);
  const beforeOrder = (await db.query("select * from public.store_orders where id=$1", [order])).rows[0];
  const beforeRequest = (await db.query("select * from private.support_order_additions where id=$1", [request])).rows[0];
  const result = await replay();
  assert.equal(result.status, expected);
  assert.deepEqual((await db.query("select * from public.store_orders where id=$1", [order])).rows[0], beforeOrder);
  assert.deepEqual((await db.query("select * from private.support_order_additions where id=$1", [request])).rows[0], beforeRequest);
}

test("valid pending replay remains pending and is read-only", async () => {
  await expectProjection({}, "pending");
});

test("delivered, cancelled, and processing orders expire pending replay", async () => {
  for (const status of ["delivered", "cancelled", "processing"]) {
    await expectProjection({ orderStatus: status }, "expired");
  }
});

test("paid order expires pending replay even while its lifecycle status is amendable", async () => {
  await expectProjection({ paymentStatus: "paid" }, "expired");
});

test("order version drift expires pending replay", async () => {
  await expectProjection({ version: 8 }, "expired");
});

test("order total drift expires pending replay", async () => {
  await expectProjection({ total: 126 }, "expired");
});

test("approved and rejected terminal requests are preserved on stale orders", async () => {
  for (const status of ["approved", "rejected"]) {
    await expectProjection({ orderStatus: "delivered", paymentStatus: "paid", version: 9, total: 200, requestStatus: status }, status);
  }
});

test("same idempotency key with a changed quote is rejected without mutation", async () => {
  await seed();
  await assert.rejects(
    db.query(
      "select private.support_order_additions_impl($1,'request',$2,$3,$4,2,25,125)",
      [customer, request, order, "00000000-0000-4000-8000-000000000004"],
    ),
    /Request identifier conflict/,
  );
  const row = (await db.query("select quantity,status from private.support_order_additions where id=$1", [request])).rows[0];
  assert.deepEqual(row, { quantity: 1, status: "pending" });
});


test("missing order expires pending replay without mutating the stored request", async () => {
  await seed();
  await db.query("delete from public.store_orders where id=$1", [order]);
  const beforeRequest = (await db.query("select * from private.support_order_additions where id=$1", [request])).rows[0];
  const result = await replay();
  assert.equal(result.status, "expired");
  assert.deepEqual((await db.query("select * from private.support_order_additions where id=$1", [request])).rows[0], beforeRequest);
});
