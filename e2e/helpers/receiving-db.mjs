// Runs the real procurement migrations in an in-process Postgres (PGlite), so
// receiving rules are tested as database behaviour and not as source text.
import { readFile } from "node:fs/promises";
import { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const sql = (name) =>
  readFile(new URL(`../../supabase/migrations/${name}`, import.meta.url), "utf8");

export const STAFF = "00000000-0000-4000-8000-000000000010";
export const ADMIN = "00000000-0000-4000-8000-000000000011";
export const CUSTOMER = "00000000-0000-4000-8000-000000000012";

const platform = `
  create schema private; create schema auth; create schema storage;
  create role anon; create role authenticated; create role service_role;
  create table auth.users(id uuid primary key);
  insert into auth.users values ('${STAFF}'), ('${ADMIN}'), ('${CUSTOMER}');
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function private.is_dashboard_staff() returns boolean language sql stable as $$
    select auth.uid() in ('${STAFF}'::uuid, '${ADMIN}'::uuid) $$;
  create function private.is_dashboard_admin() returns boolean language sql stable as $$
    select auth.uid() = '${ADMIN}'::uuid $$;
  create function private.store_touch_updated_at() returns trigger language plpgsql as $$
    begin new.updated_at := clock_timestamp(); return new; end $$;
  grant usage on schema private, auth, public to anon, authenticated;
  grant execute on all functions in schema auth, private to anon, authenticated;
  create table public.cms_brands(id uuid primary key);
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid primary key, bucket_id text, name text);
`;

export const NEW_MIGRATIONS = [
  "20261222100000_product_barcodes.sql",
  "20261222100100_receiving_scan.sql",
  "20261223100000_receiving_terms.sql",
  "20261223100100_stock_levels.sql",
];

const open = new Set();
after(() => Promise.all([...open].map((db) => db.close())));

const templates = new Map();

/** A fresh database per call, copied from one migrated template per file. */
export async function createReceivingDb({ migrations = NEW_MIGRATIONS } = {}) {
  const key = migrations.join();
  if (!templates.has(key)) templates.set(key, migrate(migrations));
  const db = await (await templates.get(key)).clone();
  open.add(db);
  return db;
}

async function migrate(migrations) {
  const db = new PGlite();
  open.add(db);
  await db.exec(platform);
  const catalog = await sql("20260916111500_native_store_catalog.sql");
  await db.exec(
    catalog.slice(0, catalog.indexOf("create table if not exists public.store_collections")),
  );
  // Added to production by 20261129090000_advanced_product_editor.sql.
  await db.exec("alter table store_products add column serial_tracking boolean not null default false");
  const movements = catalog.indexOf("create table if not exists public.store_inventory_movements");
  await db.exec(catalog.slice(movements, catalog.indexOf(");", movements) + 2));
  for (const name of [
    "20260919120000_procurement_receiving_schema.sql",
    "20260919123000_procurement_receiving_workflows.sql",
    "20260919124500_harden_procurement_rpc_exposure.sql",
    "20260919125500_fix_receiving_approval_ambiguity.sql",
    "20260919152000_procurement_management_upgrade.sql",
    "20260928053000_inventory_procurement_optimistic_concurrency.sql",
    "20261214150000_supplier_product_mapping.sql",
    ...migrations,
  ]) {
    try {
      await db.exec(await sql(name));
    } catch (cause) {
      throw new Error(`${name}: ${cause.message}`, { cause });
    }
  }
  return db;
}

/** Run work as an API user: role authenticated + the caller's uid. */
export async function as(db, uid, work, role = "authenticated") {
  await db.exec(
    `select set_config('test.uid', '${uid ?? ""}', false); set role ${role};`,
  );
  try {
    return await work();
  } finally {
    await db.exec("reset role; select set_config('test.uid', '', false);");
  }
}

export const one = async (db, text, params = []) => (await db.query(text, params)).rows[0];

/**
 * PO "PO-1" (supplier Alpha, ordered): phone ×10 @12, cable ×1 @3,
 * case red ×5 and case blue ×5 (one product-level barcode shared by both).
 * Tablet is in the catalog but not on the PO.
 */
export async function seedReceiving(db) {
  const row = (text, params) => one(db, text, params);
  const alpha = (await row("insert into store_suppliers(name) values ('Alpha') returning id")).id;
  const beta = (await row("insert into store_suppliers(name) values ('Beta') returning id")).id;
  const product = async (handle, fields = {}) =>
    (
      await row(
        "insert into store_products(title, handle, status, barcode, sku) values ($1,$2,$3,$4,$5) returning id",
        [fields.title ?? handle, handle, fields.status ?? "active", fields.barcode ?? null, fields.sku ?? null],
      )
    ).id;
  const variant = async (productId, fields = {}) =>
    (
      await row(
        "insert into store_product_variants(product_id, title, sku, barcode, image_url, stock_quantity) values ($1,$2,$3,$4,$5,$6) returning id",
        [productId, fields.title ?? "Default", fields.sku ?? null, fields.barcode ?? null, fields.image ?? null, fields.stock ?? 0],
      )
    ).id;

  const phone = await product("phone", { title: "Phone" });
  const phoneV = await variant(phone, { barcode: "0123456789012", sku: "PH-1", stock: 8 });
  await db.query(
    "insert into store_product_images(product_id, url, sort_order, is_primary) values ($1,'second.jpg',0,false), ($1,'primary.jpg',5,true)",
    [phone],
  );
  const cable = await product("cable", { title: "Cable" });
  const cableV = await variant(cable, { sku: "CB-1", image: "cable.jpg" });
  const cases = await product("case", { title: "Case", barcode: "55555555" });
  const caseRed = await variant(cases, { title: "Red", sku: "CS-R" });
  const caseBlue = await variant(cases, { title: "Blue", sku: "CS-B" });
  const tablet = await product("tablet", { title: "Tablet" });
  const tabletV = await variant(tablet, { barcode: "7777777777777", sku: "TB-1", image: "tablet.jpg" });

  const po = (
    await row(
      "insert into store_purchase_orders(supplier_id, po_number, status) values ($1,'PO-1','ordered') returning id",
      [alpha],
    )
  ).id;
  const line = async (productId, variantId, title, quantity, cost) =>
    (
      await row(
        "insert into store_purchase_order_items(purchase_order_id, product_id, variant_id, title_snapshot, expected_quantity, unit_cost) values ($1,$2,$3,$4,$5,$6) returning id",
        [po, productId, variantId, title, quantity, cost],
      )
    ).id;
  const phoneLine = await line(phone, phoneV, "Phone", 10, 12);
  const cableLine = await line(cable, cableV, "Cable", 1, 3);
  const redLine = await line(cases, caseRed, "Case · Red", 5, 2);
  const blueLine = await line(cases, caseBlue, "Case · Blue", 5, 2);
  return {
    alpha, beta, po, phone, phoneV, phoneLine, cable, cableV, cableLine,
    cases, caseRed, caseBlue, redLine, blueLine, tablet, tabletV,
  };
}
