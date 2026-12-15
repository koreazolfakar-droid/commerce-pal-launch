import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(
  new URL("../supabase/migrations/20261214150000_supplier_product_mapping.sql", import.meta.url),
  "utf8",
);
const rollback = await readFile(
  new URL("../docs/procurement/supplier-mapping-rollback.sql", import.meta.url),
  "utf8",
);

const STAFF = "00000000-0000-4000-8000-000000000010";

// Minimal stand-in for the live schema the migration builds on (checked against
// production: store_suppliers, store_products, store_product_variants,
// store_purchase_orders/_items, private.is_dashboard_staff).
const baseSchema = `
  create schema private;
  create schema auth;
  create schema supabase_migrations;
  create table supabase_migrations.schema_migrations(version text primary key, name text);
  create role anon;
  create role authenticated;
  create table auth.users(id uuid primary key);
  insert into auth.users values ('${STAFF}');
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function private.is_dashboard_staff() returns boolean language sql stable as $$
    select coalesce(current_setting('test.staff', true), 'false')::boolean $$;
  grant usage on schema private, auth, public to anon, authenticated;
  grant execute on function auth.uid(), private.is_dashboard_staff() to anon, authenticated;
  create table public.store_suppliers(id uuid primary key default gen_random_uuid(), name text not null, is_active boolean not null default true);
  create table public.store_products(id uuid primary key default gen_random_uuid(), title text not null);
  create table public.store_product_variants(id uuid primary key default gen_random_uuid(), product_id uuid not null references public.store_products(id) on delete cascade, title text);
  create table public.store_purchase_orders(id uuid primary key default gen_random_uuid(), supplier_id uuid not null references public.store_suppliers(id), status text not null, currency text not null default 'USD', created_at timestamptz not null default now());
  create table public.store_purchase_order_items(id uuid primary key default gen_random_uuid(), purchase_order_id uuid not null references public.store_purchase_orders(id) on delete cascade, product_id uuid references public.store_products(id), variant_id uuid references public.store_product_variants(id), expected_quantity integer not null, unit_cost numeric(12,2) not null, created_at timestamptz not null default now());
  alter table public.store_purchase_orders enable row level security;
  alter table public.store_purchase_order_items enable row level security;
  grant select on public.store_purchase_orders, public.store_purchase_order_items to authenticated;
  create policy po_staff on public.store_purchase_orders for select to authenticated using ((select private.is_dashboard_staff()));
  create policy poi_staff on public.store_purchase_order_items for select to authenticated using ((select private.is_dashboard_staff()));
`;

async function setup() {
  const db = new PGlite();
  await db.exec(baseSchema);
  await db.exec(migration);
  // Applying twice must be safe (if not exists / or replace).
  await db.exec(migration);
  const ids = (
    await db.query(`
      with s as (insert into store_suppliers(name) values ('Alpha'), ('Beta') returning id, name),
      p as (insert into store_products(title) values ('Phone'), ('Cable') returning id, title)
      select (select id from s where name='Alpha') a, (select id from s where name='Beta') b,
             (select id from p where title='Phone') phone, (select id from p where title='Cable') cable`)
  ).rows[0];
  const v = (
    await db.query(
      "insert into store_product_variants(product_id, title) values ($1,'128GB'), ($1,'256GB') returning id",
      [ids.phone],
    )
  ).rows;
  return { db, ...ids, v128: v[0].id, v256: v[1].id };
}

async function as(db, { staff = true } = {}, work) {
  await db.exec(
    `set role authenticated; select set_config('test.uid', '${STAFF}', false), set_config('test.staff', '${staff}', false);`,
  );
  try {
    return await work();
  } finally {
    await db.exec("reset role; select set_config('test.staff', 'false', false);");
  }
}

test("staff can link, the preferred supplier is unique, and rows stay consistent", async () => {
  const { db, a, b, phone, cable, v128 } = await setup();
  try {
    await as(db, {}, async () => {
      const first = (
        await db.query(
          "insert into store_supplier_products(supplier_id, product_id, supplier_sku, unit_cost, currency, is_preferred) values ($1,$2,'  A-1 ',10,'usd',true) returning *",
          [a, cable],
        )
      ).rows[0];
      assert.equal(first.supplier_sku, "A-1");
      assert.equal(first.currency, "USD");
      assert.equal(first.created_by, STAFF);

      // Second preferred for the same product demotes the first.
      await db.query(
        "insert into store_supplier_products(supplier_id, product_id, unit_cost, is_preferred) values ($1,$2,9,true)",
        [b, cable],
      );
      const preferred = (
        await db.query(
          "select supplier_id from store_supplier_products where product_id=$1 and is_preferred",
          [cable],
        )
      ).rows;
      assert.deepEqual(
        preferred.map((row) => row.supplier_id),
        [b],
      );

      // Same supplier + product twice is refused; variant-level link alongside product-level is fine.
      await assert.rejects(
        db.query("insert into store_supplier_products(supplier_id, product_id) values ($1,$2)", [
          a,
          cable,
        ]),
        /store_supplier_products_unique_link/,
      );
      await db.query(
        "insert into store_supplier_products(supplier_id, product_id, variant_id, is_preferred) values ($1,$2,$3,true)",
        [a, phone, v128],
      );
      await db.query(
        "insert into store_supplier_products(supplier_id, product_id, is_preferred) values ($1,$2,true)",
        [b, phone],
      );
      assert.equal(
        (
          await db.query(
            "select count(*)::int c from store_supplier_products where product_id=$1 and is_preferred",
            [phone],
          )
        ).rows[0].c,
        2,
        "variant and whole-product preferences are separate",
      );

      // Variant from another product is refused.
      await assert.rejects(
        db.query(
          "insert into store_supplier_products(supplier_id, product_id, variant_id) values ($1,$2,$3)",
          [b, cable, v128],
        ),
        /variant_not_in_product/,
      );
      // Target can't be moved; pausing clears preferred.
      await assert.rejects(
        db.query("update store_supplier_products set supplier_id=$1 where id=$2", [b, first.id]),
        /mapping_target_immutable/,
      );
      const paused = (
        await db.query(
          "update store_supplier_products set is_active=false, is_preferred=true where supplier_id=$1 and product_id=$2 returning is_preferred",
          [b, cable],
        )
      ).rows[0];
      assert.equal(paused.is_preferred, false);
      // Bad values are refused by checks.
      await assert.rejects(
        db.query(
          "insert into store_supplier_products(supplier_id, product_id, variant_id, unit_cost) values ($1,$2,$3,-1)",
          [b, phone, v128],
        ),
      );
      await assert.rejects(
        db.query(
          "insert into store_supplier_products(supplier_id, product_id, variant_id, min_order_quantity) values ($1,$2,$3,0)",
          [b, phone, v128],
        ),
      );

      // The upsert the dashboard uses for "Link all" skips existing links.
      await db.query(
        "insert into store_supplier_products(supplier_id, product_id, variant_id) values ($1,$2,null), ($3,$4,$5) on conflict (supplier_id, product_id, variant_id) do nothing",
        [a, cable, b, phone, v128],
      );
      assert.equal(
        (await db.query("select count(*)::int c from store_supplier_products")).rows[0].c,
        5,
      );
    });
  } finally {
    await db.close();
  }
});

test("row level security: only dashboard staff read or write links", async () => {
  const { db, a, cable } = await setup();
  try {
    await as(db, {}, () =>
      db.query("insert into store_supplier_products(supplier_id, product_id) values ($1,$2)", [
        a,
        cable,
      ]),
    );
    await as(db, { staff: false }, async () => {
      assert.equal(
        (await db.query("select count(*)::int c from store_supplier_products")).rows[0].c,
        0,
      );
      await assert.rejects(
        db.query("insert into store_supplier_products(supplier_id, product_id) values ($1,$2)", [
          a,
          cable,
        ]),
        /row-level security/,
      );
      assert.equal(
        (await db.query("delete from store_supplier_products returning id")).rows.length,
        0,
      );
      await assert.rejects(
        db.query("select * from dashboard_supplier_mapping_suggestions()"),
        /dashboard_staff_required/,
      );
    });
    await db.exec("set role anon");
    await assert.rejects(db.query("select * from store_supplier_products"), /permission denied/);
    await assert.rejects(
      db.query("select * from dashboard_supplier_mapping_suggestions()"),
      /permission denied/,
    );
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});

test("suggestions come from real purchase orders, skip linked pairs, and carry the latest cost", async () => {
  const { db, a, b, phone, cable, v256 } = await setup();
  try {
    await db.query(
      `
      with old as (insert into store_purchase_orders(supplier_id, status, created_at) values ($1, 'received', now() - interval '20 days') returning id),
           new as (insert into store_purchase_orders(supplier_id, status, created_at) values ($1, 'ordered', now() - interval '2 days') returning id),
           draft as (insert into store_purchase_orders(supplier_id, status) values ($2, 'draft') returning id),
           other as (insert into store_purchase_orders(supplier_id, status, currency) values ($2, 'closed', 'lbp') returning id)
      insert into store_purchase_order_items(purchase_order_id, product_id, variant_id, expected_quantity, unit_cost)
      select id, $3::uuid, null::uuid, 5, 8 from old
      union all select id, $3, null, 3, 7.25 from new
      union all select id, $3, null, 1, 1 from draft
      union all select id, $4, $5, 2, 900000 from other`,
      [a, b, cable, phone, v256],
    );
    await as(db, {}, async () => {
      const rows = (
        await db.query(
          "select * from dashboard_supplier_mapping_suggestions() order by supplier_id = $1 desc",
          [a],
        )
      ).rows;
      assert.equal(rows.length, 2, "draft purchase orders are not suggestions");
      const cableRow = rows.find((row) => row.product_id === cable);
      assert.equal(cableRow.supplier_id, a);
      assert.equal(Number(cableRow.last_unit_cost), 7.25);
      assert.equal(cableRow.order_count, 2);
      assert.equal(cableRow.total_quantity, 8);
      const phoneRow = rows.find((row) => row.product_id === phone);
      assert.equal(phoneRow.variant_id, v256);
      assert.equal(phoneRow.currency, "LBP");

      assert.equal(
        (await db.query("select * from dashboard_supplier_mapping_suggestions($1)", [b])).rows
          .length,
        1,
      );
      await db.query(
        "insert into store_supplier_products(supplier_id, product_id) values ($1,$2)",
        [a, cable],
      );
      const after = (await db.query("select * from dashboard_supplier_mapping_suggestions()")).rows;
      assert.deepEqual(
        after.map((row) => row.product_id),
        [phone],
      );
    });
  } finally {
    await db.close();
  }
});

test("rollback script removes everything the migration added", async () => {
  const { db } = await setup();
  try {
    await db.exec(
      "insert into supabase_migrations.schema_migrations values ('20261215065301', 'supplier_product_mapping')",
    );
    await db.exec(rollback);
    const left = (
      await db.query(`select
        to_regclass('public.store_supplier_products') t,
        to_regprocedure('public.dashboard_supplier_mapping_suggestions(uuid, integer)') f,
        to_regprocedure('private.store_supplier_products_before_write()') g,
        (select count(*)::int from supabase_migrations.schema_migrations) m`)
    ).rows[0];
    assert.deepEqual(left, { t: null, f: null, g: null, m: 0 });
  } finally {
    await db.close();
  }
});
