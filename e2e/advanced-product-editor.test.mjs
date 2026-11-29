import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const sql = (name) =>
  readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");

test("advanced editor drafts, publication, variant and CSV transactions, and cost RLS", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      await readFile(
        new URL("./fixtures/product-editor-stock-schema.sql", import.meta.url),
        "utf8",
      ),
    );
    await db.exec(`
      alter table store_categories add column slug text;
      insert into store_categories(id, name, slug, spec_template)
      values(gen_random_uuid(), 'Displays', 'monitors', '{"sections":[]}'), (gen_random_uuid(), 'Phone Accessories', 'accessories', '{"sections":[]}');
      create table auth.users(id uuid primary key);
      insert into auth.users values(auth.uid());
      alter table store_products add tags text[] default '{}', add title_ar text,
        add description_ar text, add description_html text;
      grant usage on schema private, auth to authenticated;
      grant select (id, title, handle, status) on store_products to anon;
      alter table store_products enable row level security;
      create policy catalog_active_read on store_products for select to anon using (status = 'active');
    `);
    await db.exec(await sql("20260916184231_native_catalog_audit_log"));
    const variantMigration = await sql("20260919082451_product_management_step5");
    await db.exec(
      variantMigration.slice(
        variantMigration.indexOf("create or replace function public.create_store_product_variant"),
        variantMigration.indexOf(
          "create or replace function public.reorder_store_product_variants",
        ),
      ),
    );
    const rateLimit = await sql(
      "20260914035830_remove_legacy_cms_admin_token_and_add_ai_rate_limit",
    );
    await db.exec("create role service_role");
    await db.exec(
      rateLimit.slice(rateLimit.indexOf("create table if not exists public.edge_rate_limits")),
    );
    for (const name of [
      "20261102002445_product_editor_details",
      "20261129090000_advanced_product_editor",
      "20261129100000_advanced_product_variants",
      "20261129110000_product_csv_drafts",
      "20261129130000_monitor_and_accessory_spec_templates",
    ])
      await db.exec(await sql(name));

    assert.equal(
      (
        await db.query(
          "select count(*)::int as count from store_categories where jsonb_array_length(spec_template->'sections')>0",
        )
      ).rows[0].count,
      2,
    );
    const input = {
      p_title: "Used example",
      p_status: "draft",
      p_price: 0,
      p_stock: 0,
      p_specifications: {},
      p_collection_ids: [],
    };
    const catalog = { condition: "used", grade: "A", batteryHealth: 93, noindex: true };
    const save = async (editor, details = catalog) =>
      (
        await db.query(
          "select save_store_advanced_product($1::jsonb, '{\"tags\":[]}'::jsonb, $2::jsonb, 110, 'test-phone') as result",
          [editor, details],
        )
      ).rows[0].result;
    const draft = await save(input);
    assert.ok(draft.id);
    assert.equal(draft.handle, "test-phone");
    assert.equal(
      (await db.query("select base_price from store_products where id=$1", [draft.id])).rows[0]
        .base_price,
      "0",
    );
    await assert.rejects(
      save({ ...input, p_product_id: draft.id, p_price: 170, p_status: "active" }),
      /requires a title, an image/,
    );
    await assert.rejects(
      save({ ...input, p_product_id: draft.id }, { ...catalog, batteryHealth: 101 }),
      /battery measurement/,
    );
    await db.query(
      "insert into store_product_images(product_id,url,is_primary) values($1,'https://example.test/product.webp',true)",
      [draft.id],
    );
    await save({ ...input, p_product_id: draft.id, p_price: 170, p_status: "active" });
    assert.equal(
      (await db.query("select status from store_products where id=$1", [draft.id])).rows[0].status,
      "active",
    );
    assert.equal(
      (
        await db.query(
          "select expected_cost from store_product_expected_costs where product_id=$1",
          [draft.id],
        )
      ).rows[0].expected_cost,
      "110.00",
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int as count from store_catalog_audit_log where after_data ? 'expected_cost'",
        )
      ).rows[0].count,
      1,
    );

    const variant = {
      p_title: "Silver",
      p_price: 170,
      p_stock: 0,
      p_options: { color: "Silver", condition: "used" },
      p_track_inventory: true,
      p_allow_backorder: false,
      p_sort_order: 10,
      p_is_active: true,
    };
    const batch = (items) =>
      db.query("select save_store_advanced_variants($1, $2::jsonb)", [
        draft.id,
        JSON.stringify(items),
      ]);
    await assert.rejects(
      batch([variant, { ...variant, p_options: { Color: " SILVER ", condition: "used" } }]),
      /duplicate variant option/,
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int as count from store_product_variants where product_id=$1",
          [draft.id],
        )
      ).rows[0].count,
      1,
    );
    await batch([variant, { ...variant, p_options: { color: "Silver", condition: "brand_new" } }]);
    assert.equal(
      (
        await db.query(
          "select count(*)::int as count from store_product_variants where product_id=$1",
          [draft.id],
        )
      ).rows[0].count,
      3,
    );

    const preserved = await save({
      ...input,
      p_product_id: draft.id,
      p_price: 0,
      p_stock: -1,
      p_status: "active",
    });
    assert.equal(preserved.variant_managed_separately, true);
    assert.equal(
      (
        await db.query(
          "select min(price)::int as price from store_product_variants where product_id=$1",
          [draft.id],
        )
      ).rows[0].price,
      170,
    );

    const csv = {
      row: 2,
      title: "CSV Laptop",
      slug: "csv-laptop",
      sku: "LAPTOP-1",
      description: "",
      barcode: "",
      price: 540,
      options: { RAM: "16 GB" },
      condition: "brand_new",
      customSpecs: [],
    };
    const importRows = (rows) =>
      db.query("select import_store_product_drafts($1::jsonb) as count", [JSON.stringify(rows)]);
    await assert.rejects(
      importRows([csv, { ...csv, slug: "other", row: 3 }]),
      /CSV row 3: SKU or barcode already exists/,
    );
    assert.equal(
      (
        await db.query(
          "select count(*)::int as count from store_products where handle = 'csv-laptop'",
        )
      ).rows[0].count,
      0,
    );
    assert.equal(
      (await importRows([csv, { ...csv, row: 3, sku: "LAPTOP-2", options: { RAM: "32 GB" } }]))
        .rows[0].count,
      1,
    );

    const conflicts = (
      await db.query("select check_store_product_csv_conflicts($1::jsonb) as errors", [
        JSON.stringify([csv]),
      ])
    ).rows[0].errors;
    assert.equal(conflicts.length, 2);
    assert.ok(conflicts.every((error) => error.row === 2));
    await db.exec("set role anon");
    assert.equal(
      (await db.query("select title from store_products where handle = 'csv-laptop'")).rows.length,
      0,
    );
    await assert.rejects(
      db.query("select * from store_product_expected_costs"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select import_store_product_drafts('[]'::jsonb)"),
      /permission denied/,
    );
    await db.exec("reset role");
    await db.exec(
      "create or replace function private.is_dashboard_staff() returns boolean language sql as $$ select false $$",
    );
    await db.exec("set role authenticated");
    assert.equal((await db.query("select * from store_product_expected_costs")).rows.length, 0);
    await assert.rejects(importRows([csv]), /dashboard staff required/);
  } finally {
    await db.close();
  }
});

test("serialized devices share the receiving ledger and preserve warranty and return history", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      await readFile(
        new URL("./fixtures/product-editor-stock-schema.sql", import.meta.url),
        "utf8",
      ),
    );
    await db.exec(`
      create table auth.users(id uuid primary key);
      insert into auth.users values(auth.uid());
      grant usage on schema auth, private to authenticated;
      alter table store_products add catalog_details jsonb, add serial_tracking boolean not null default false;
      alter table store_product_variants add catalog_details jsonb;
      alter table store_inventory_movements add reference_id text;
      create table store_receivings(id uuid primary key, status text not null);
      create table store_purchase_order_items(id uuid primary key, product_id uuid, variant_id uuid);
      create table store_receiving_items(id uuid primary key, receiving_id uuid, purchase_order_item_id uuid,
        received_quantity integer, damaged_quantity integer);
      create table store_orders(id uuid primary key, status text not null, payment_status text not null);
      create table store_order_items(id uuid primary key, order_id uuid, variant_id uuid, product_id uuid, quantity integer);
    `);
    const receiving = await sql("20260919152000_procurement_management_upgrade");
    await db.exec(
      receiving.slice(
        receiving.indexOf("create table if not exists public.store_receiving_serials"),
        receiving.indexOf(
          "for each row execute function private.sync_receiving_serial_inventory_status();",
        ) +
          "for each row execute function private.sync_receiving_serial_inventory_status();".length,
      ),
    );
    await db.exec(await sql("20261129120000_serialized_sales_and_warranty"));
    const [product, variant, po, receipt, receivingItem, order, line, secondOrder, secondLine] =
      Array.from(
        { length: 9 },
        (_, index) => `00000000-0000-4000-8000-${String(index + 20).padStart(12, "0")}`,
      );
    await db.query(
      "insert into store_products(id,title,handle,serial_tracking,catalog_details) values($1,'Phone','phone',true,$2::jsonb)",
      [
        product,
        {
          warranty: {
            type: "store",
            duration: 2,
            unit: "months",
            start: "activation",
            provider: "Space Call",
          },
        },
      ],
    );
    await db.query(
      "insert into store_product_variants(id,product_id,stock_quantity) values($1,$2,0)",
      [variant, product],
    );
    await db.query("insert into store_purchase_order_items values($1,$2,$3)", [
      po,
      product,
      variant,
    ]);
    await db.query("insert into store_receivings values($1,'draft')", [receipt]);
    await db.query("insert into store_receiving_items values($1,$2,$3,1,0)", [
      receivingItem,
      receipt,
      po,
    ]);
    await assert.rejects(
      db.query("update store_receivings set status='approved' where id=$1", [receipt]),
      /before approval/,
    );

    const imei = "356938035643809";
    await db.query(
      "insert into store_receiving_serials(receiving_item_id,imei1,serial_number) values($1,$2,'SNCODE001')",
      [receivingItem, imei],
    );
    await assert.rejects(
      db.query("insert into store_receiving_serials(receiving_item_id,imei2) values($1,$2)", [
        receivingItem,
        imei,
      ]),
      /already recorded/,
    );
    await assert.rejects(
      db.query(
        "insert into store_receiving_serials(receiving_item_id,imei1,imei2) values($1,$2,$2)",
        [receivingItem, imei],
      ),
      /must be different/,
    );
    await assert.rejects(
      db.query("update store_product_variants set stock_quantity=1 where id=$1", [variant]),
      /must match received devices/,
    );
    await db.transaction(async (tx) => {
      await tx.query("update store_product_variants set stock_quantity=1 where id=$1", [variant]);
      await tx.query("update store_receivings set status='approved' where id=$1", [receipt]);
    });

    await db.query("insert into store_orders values($1,'new','paid'),($2,'new','paid')", [
      order,
      secondOrder,
    ]);
    await db.query(
      "insert into store_order_items(id,order_id,variant_id,product_id,quantity) values($1,$2,$3,$4,1),($5,$6,$3,$4,1)",
      [line, order, variant, product, secondLine, secondOrder],
    );
    const reserve = (orderId) =>
      db.transaction(async (tx) => {
        await tx.query(
          "update store_product_variants set stock_quantity=greatest(stock_quantity-1,0) where id=$1",
          [variant],
        );
        await tx.query("update store_orders set status='confirmed' where id=$1", [orderId]);
      });
    await reserve(order);
    await assert.rejects(reserve(secondOrder), /insufficient serialized devices/);
    const assignments = async (orderId) =>
      (await db.query("select get_dashboard_order_serial_assignments($1) as data", [orderId]))
        .rows[0].data;
    const [assignment] = await assignments(order);
    assert.equal(assignment.imei1, imei);
    await assert.rejects(
      db.query("update store_orders set status='out_for_delivery' where id=$1", [order]),
      /verify the assigned serials/,
    );
    const process = (identifier, isReturn) =>
      db.query("select process_dashboard_order_serial($1,$2,$3,$4)", [
        order,
        assignment.id,
        identifier,
        isReturn,
      ]);
    await assert.rejects(process("other", false), /does not match/);
    await process(imei, false);
    await db.query("update store_products set catalog_details = null where id=$1", [product]);
    await db.query("update store_orders set status='delivered' where id=$1", [order]);
    const coverage = () =>
      db.query(
        "select warranty_snapshot,warranty_sale_date::text,warranty_expires_on::text from store_order_items where id=$1",
        [line],
      );
    const warranty = (await coverage()).rows[0];
    assert.equal(warranty.warranty_snapshot.provider, "Space Call");
    assert.equal(warranty.warranty_expires_on, null);
    await db.query("select activate_store_order_warranty($1,$2,$3)", [
      order,
      line,
      warranty.warranty_sale_date,
    ]);
    assert.ok((await coverage()).rows[0].warranty_expires_on > warranty.warranty_sale_date);
    await db.query("update store_orders set payment_status='refunded' where id=$1", [order]);
    await process("sncode001", true);
    await assert.rejects(process(imei, true), /does not match/);
    assert.equal((await assignments(order))[0].releaseReason, "customer_return");
    assert.equal(
      (
        await db.query(
          "select count(*)::int as count from store_inventory_movements where movement_type='return'",
        )
      ).rows[0].count,
      1,
    );
    await reserve(secondOrder);
    assert.equal((await assignments(secondOrder))[0].imei1, imei);

    const [secondAssignment] = await assignments(secondOrder);
    const processSecond = (isReturn) =>
      db.query("select process_dashboard_order_serial($1,$2,$3,$4)", [
        secondOrder,
        secondAssignment.id,
        imei,
        isReturn,
      ]);
    await processSecond(false);
    await db.query("update store_orders set status='out_for_delivery' where id=$1", [secondOrder]);
    const cancelSecond = () =>
      db.transaction(async (tx) => {
        await tx.query(
          "update store_product_variants set stock_quantity=stock_quantity+1 where id=$1",
          [variant],
        );
        await tx.query("update store_orders set status='cancelled' where id=$1", [secondOrder]);
      });
    await assert.rejects(cancelSecond(), /confirm returned devices before cancelling/);
    assert.equal(
      (await db.query("select stock_quantity from store_product_variants where id=$1", [variant]))
        .rows[0].stock_quantity,
      0,
    );
    await processSecond(true);
    await cancelSecond();
    assert.equal((await assignments(secondOrder))[0].releaseReason, "order_cancel");

    await db.exec("set role anon");
    await assert.rejects(assignments(order), /permission denied/);
    await db.exec("reset role");
    await db.exec(
      "create or replace function private.is_dashboard_staff() returns boolean language sql as $$ select false $$",
    );
    await db.exec("set role authenticated");
    await assert.rejects(assignments(order), /dashboard staff required/);
  } finally {
    await db.close();
  }
});
