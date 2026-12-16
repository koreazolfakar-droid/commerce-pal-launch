import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const sql = (name) =>
  readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");

async function editorDatabase() {
  const db = new PGlite();
  await db.exec(
    await readFile(new URL("./fixtures/product-editor-stock-schema.sql", import.meta.url), "utf8"),
  );
  await db.exec(`
    alter table store_categories add column slug text;
    create table auth.users(id uuid primary key);
    insert into auth.users values(auth.uid());
    alter table store_products add tags text[] default '{}', add title_ar text,
      add description_ar text, add description_html text;
    grant usage on schema private, auth to authenticated;
  `);
  await db.exec(await sql("20260916184231_native_catalog_audit_log"));
  const variantMigration = await sql("20260919082451_product_management_step5");
  await db.exec(
    variantMigration.slice(
      variantMigration.indexOf("create or replace function public.create_store_product_variant"),
      variantMigration.indexOf("create or replace function public.reorder_store_product_variants"),
    ),
  );
  const rateLimit = await sql("20260914035830_remove_legacy_cms_admin_token_and_add_ai_rate_limit");
  await db.exec("create role service_role");
  await db.exec(rateLimit.slice(rateLimit.indexOf("create table if not exists public.edge_rate_limits")));
  for (const name of [
    "20261102002445_product_editor_details",
    "20261129090000_advanced_product_editor",
    "20261129100000_advanced_product_variants",
    "20261129110000_product_csv_drafts",
  ])
    await db.exec(await sql(name));
  return db;
}

const one = async (db, query, params) => (await db.query(query, params)).rows[0];

test("product kind migration backfills old products without changing them, then enforces kind fields", async () => {
  const db = await editorDatabase();
  try {
    // Products that exist before the migration, shaped like production rows.
    await db.exec(`
      insert into store_categories(id, name, slug, spec_template) values
        ('00000000-0000-4000-8000-0000000000c1', 'Smartphone', 'smartphone', '{"sections":[]}'),
        ('00000000-0000-4000-8000-0000000000c2', 'Wireless Earbuds', 'wireless-earbuds', '{"sections":[]}'),
        ('00000000-0000-4000-8000-0000000000c3', 'Charger', 'charger', '{"sections":[]}');
      insert into store_products(id, title, handle, category_id, product_type, status, specifications) values
        ('00000000-0000-4000-8000-0000000000a1', 'iPhone 15', 'iphone-15', '00000000-0000-4000-8000-0000000000c1', 'Smartphone', 'active', '{"values":{},"keySpecs":[]}'),
        ('00000000-0000-4000-8000-0000000000a2', 'Galaxy S24', 'galaxy-s24', '00000000-0000-4000-8000-0000000000c1', 'Smartphone', 'active', '{"values":{},"keySpecs":[]}'),
        ('00000000-0000-4000-8000-0000000000a3', 'Buds', 'buds', '00000000-0000-4000-8000-0000000000c2', 'Wireless Earbuds', 'active', '{"values":{},"keySpecs":[]}'),
        ('00000000-0000-4000-8000-0000000000a4', 'Charger 20W', 'charger-20w', '00000000-0000-4000-8000-0000000000c3', 'Charger', 'active', '{"values":{"power":"20W"},"keySpecs":[]}');
      insert into store_product_variants(product_id, title, options) values
        ('00000000-0000-4000-8000-0000000000a1', 'Default', '{"Color":"Black","Storage":"128GB"}'),
        ('00000000-0000-4000-8000-0000000000a2', 'Blue 256', '{"Color":"Blue","Storage":"256GB"}'),
        ('00000000-0000-4000-8000-0000000000a2', 'Gray 512', '{"Color":"Gray","Storage":"512GB"}'),
        ('00000000-0000-4000-8000-0000000000a3', 'Default', '{"color":"White"}');
    `);
    const before = (await db.query(
      "select id, title, specifications, base_price, stock_quantity, status from store_products order by id",
    )).rows;
    const variantsBefore = (await db.query("select id, options from store_product_variants order by id")).rows;

    const migration = await sql("20261216090000_product_kind_attributes");
    await db.exec(migration);
    await db.exec(migration); // running twice changes nothing

    const rows = Object.fromEntries(
      (await db.query("select title, product_kind, attributes from store_products")).rows.map((row) => [
        row.title,
        row,
      ]),
    );
    assert.deepEqual(rows["iPhone 15"].attributes, { color: "Black", storage: "128GB" });
    assert.equal(rows["iPhone 15"].product_kind, "phone");
    // Several variants: colour and storage stay on the variants only.
    assert.deepEqual(rows["Galaxy S24"].attributes, {});
    assert.equal(rows["Galaxy S24"].product_kind, "phone");
    assert.deepEqual(rows.Buds.attributes, { connection: "wireless", color: "White" });
    assert.equal(rows.Buds.product_kind, "headphones");
    assert.equal(rows["Charger 20W"].product_kind, "general");
    assert.deepEqual(rows["Charger 20W"].attributes, {});

    // Nothing that existed was changed.
    assert.deepEqual(
      (await db.query(
        "select id, title, specifications, base_price, stock_quantity, status from store_products order by id",
      )).rows,
      before,
    );
    assert.deepEqual((await db.query("select id, options from store_product_variants order by id")).rows, variantsBefore);

    const input = {
      p_title: "Alfa $10",
      p_status: "draft",
      p_price: 10,
      p_stock: 5,
      p_specifications: {},
      p_collection_ids: [],
    };
    const save = async (kind, attributes, editor = input) =>
      (
        await one(
          db,
          `select save_store_typed_product($1::jsonb, '{"tags":[]}'::jsonb, '{}'::jsonb, null, null, false, $2, $3::jsonb) as result`,
          [editor, kind, attributes],
        )
      ).result;

    // Internet card: provider and package are required.
    await assert.rejects(save("internet-card", {}), /provider is required/);
    await assert.rejects(save("internet-card", { provider: "alfa" }), /package is required/);
    await assert.rejects(save("internet-card", { provider: "mtc", package: "$10" }), /unknown option/);
    // A field of another kind (the hidden IMEI or storage) is rejected, not stored.
    await assert.rejects(
      save("internet-card", { provider: "alfa", package: "$10", storage: "128 GB" }),
      /storage is not allowed for kind internet-card/,
    );
    await assert.rejects(
      save("internet-card", { provider: "alfa", package: "$10", imei: "35" }),
      /imei is not allowed/,
    );
    // Rejected saves left no product behind (one transaction).
    assert.equal((await one(db, "select count(*)::int as n from store_products where title='Alfa $10'")).n, 0);

    const card = await save("internet-card", { provider: "alfa", package: "$10", validity: "30 days" });
    assert.equal(card.product_kind, "internet-card");
    assert.deepEqual(
      (await one(db, "select attributes from store_products where id=$1", [card.id])).attributes,
      { provider: "alfa", package: "$10", validity: "30 days" },
    );

    // Phone: nothing required, IMEI is not a product field.
    const phone = await save("phone", {}, { ...input, p_title: "Pixel 9" });
    assert.equal(phone.product_kind, "phone");
    await assert.rejects(save("phone", { imei: "356938035643809" }, { ...input, p_title: "Pixel 10" }), /imei is not allowed/);

    // Headphones: wired/wireless required, only the two options.
    await assert.rejects(save("headphones", { color: "Black" }, { ...input, p_title: "Sony" }), /connection is required/);
    await assert.rejects(save("headphones", { connection: "bluetooth" }, { ...input, p_title: "Sony" }), /unknown option/);
    const headphones = await save("headphones", { connection: "wired" }, { ...input, p_title: "Sony" });
    assert.equal(headphones.product_kind, "headphones");

    // General: no extra fields at all.
    await assert.rejects(save("general", { color: "Red" }, { ...input, p_title: "Cable" }), /not allowed for kind general/);
    assert.ok((await save("general", {}, { ...input, p_title: "Cable" })).id);
    await assert.rejects(save("tablet", {}, { ...input, p_title: "Tab" }), /unknown product kind/);

    // Old save path and CSV-style inserts keep working: they start as general.
    const old = await one(
      db,
      `select save_store_advanced_product($1::jsonb, '{"tags":[]}'::jsonb, '{}'::jsonb, null, null, false) as result`,
      [{ ...input, p_title: "Old editor" }],
    );
    assert.equal(
      (await one(db, "select product_kind from store_products where id=$1", [old.result.id])).product_kind,
      "general",
    );
    // A direct write is checked too, not only the RPC.
    await assert.rejects(
      db.query("update store_products set product_kind='headphones', attributes='{}' where id=$1", [old.result.id]),
      /connection is required/,
    );
    // Changing other columns of a backfilled product does not re-check it.
    await db.query("update store_products set stock_quantity = 3 where title='Galaxy S24'");
    // Server jobs (service_role) still insert products: the check trigger can
    // read the kind definitions as that role too.
    await db.exec(`
      grant usage on schema private to service_role;
      grant select, insert on store_products to service_role;
      set role service_role;
      insert into store_products(title, handle, status) values ('Server import', 'server-import', 'draft');
      reset role;
    `);
    assert.equal(
      (await one(db, "select product_kind from store_products where handle='server-import'")).product_kind,
      "general",
    );
  } finally {
    await db.close();
  }
});

test("rollback removes the kind columns and functions", async () => {
  const db = await editorDatabase();
  try {
    await db.exec("create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text, name text)");
    // The live database recorded this migration under another version number,
    // so the rollback has to find it by name, and leave other records alone.
    await db.exec(`insert into supabase_migrations.schema_migrations values
      ('20261216071218', 'product_kind_attributes'), ('20261215000000', 'earlier_migration')`);
    await db.exec(await sql("20261216090000_product_kind_attributes"));
    await db.exec(
      await readFile(new URL("../docs/products/product-kind-attributes-rollback.sql", import.meta.url), "utf8"),
    );
    const columns = (await db.query(
      "select column_name from information_schema.columns where table_name='store_products' and column_name in ('product_kind','attributes')",
    )).rows;
    assert.deepEqual(columns, []);
    assert.equal((await one(db, "select to_regprocedure('save_store_typed_product(jsonb,jsonb,jsonb,numeric,text,boolean,text,jsonb)') as f")).f, null);
    assert.deepEqual(
      (await db.query("select version, name from supabase_migrations.schema_migrations order by version")).rows,
      [{ version: "20261215000000", name: "earlier_migration" }],
    );
  } finally {
    await db.close();
  }
});
