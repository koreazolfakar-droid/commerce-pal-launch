// Collections: RPC rules, RLS, concurrency and large catalogs on a real
// PostgreSQL, through the real REST and Auth services. LOCAL stack only:
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:collections
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import {
  anon,
  dashboardRole,
  elevateToAal2,
  prefix,
  rejects,
  rpc,
  service,
  signedInUser,
  sql,
} from "./care/stack.mjs";

const MISSING = "00000000-0000-4000-8000-000000000000";
const slug = (name) => `${prefix}-${name}`.toLowerCase();
const actors = {};
let products;
let collection;
let brand;
let category;

const admin = () => actors.admin.client;
const editor = () => actors.editor.client;
const colleague = () => actors.colleague.client;

const create = (client, title, extra = {}) =>
  rpc(client, "create_store_collection", { p_title: title, p_handle: slug(title), ...extra });
const profile = (row, changes = {}) => ({
  p_collection_id: row.id,
  p_title: row.title,
  p_handle: row.handle,
  p_title_ar: row.title_ar,
  p_description: row.description,
  p_image_url: row.image_url,
  p_is_active: row.is_active,
  p_is_featured: row.is_featured,
  p_seo_title: row.seo_title,
  p_seo_description: row.seo_description,
  p_expected_version: row.version,
  ...changes,
});
const stored = async (id = collection.id) =>
  (
    await sql`select product_id, sort_order from public.store_collection_products
      where collection_id = ${id} order by sort_order, product_id`
  ).map((row) => [row.product_id, row.sort_order]);
const dense = (ids) => ids.map((id, index) => [id, index]);
const seedLinks = (ids, id = collection.id, order = (index) => index) =>
  sql`insert into public.store_collection_products ${sql(
    ids.map((product_id, index) => ({ collection_id: id, product_id, sort_order: order(index) })),
  )}`;
const order = () =>
  sql`select id, sort_order from public.store_collections order by sort_order, title, id`;
const asItems = (ids) => ids.map((id, sort_order) => ({ id, sort_order }));

async function seedProducts(count, make) {
  const rows = Array.from({ length: count }, (_, index) => make(index));
  for (let start = 0; start < rows.length; start += 500)
    await sql`insert into public.store_products ${sql(rows.slice(start, start + 500))}`;
  return rows.map((row) => row.id);
}

before(async () => {
  for (const [name, role] of [
    ["admin", "admin"],
    ["editor", "editor"],
    ["colleague", "editor"],
    ["customer", null],
  ]) {
    actors[name] = await signedInUser(`collections-${name}`);
    if (role) {
      await dashboardRole(actors[name].user.id, role);
      await elevateToAal2(actors[name].client);
    }
  }
  [brand] = await sql`insert into public.cms_brands (name, slug, is_visible, sort_order)
    values (${`${prefix} Brand`}, ${slug("brand")}, true, 900) returning id`;
  [category] = await sql`insert into public.store_categories (name, slug, is_active, sort_order)
    values (${`${prefix} Category`}, ${slug("category")}, true, 900) returning id`;
  products = await seedProducts(6, (index) => ({
    id: randomUUID(),
    handle: slug(`p${index}`),
    title: `${prefix} Phone model-${index}`,
    title_ar: `هاتف ${prefix} طراز-${index}`,
    status: index === 5 ? "draft" : "active",
    base_price: 100 + index,
    currency: "USD",
    stock_quantity: index,
    sku: `${prefix}-SKU-${index}`,
    brand_id: index < 2 ? brand.id : null,
    category_id: index < 3 ? category.id : null,
  }));
});

beforeEach(async () => {
  // Each case starts with products that belong to no collection.
  await sql`delete from public.store_collection_products where product_id = any(${products})`;
  collection = await create(admin(), `Case ${randomUUID().slice(0, 8)}`);
});

after(async () => {
  try {
    await sql.begin(async (tx) => {
      // The catalog audit trigger cannot log a product that is already gone.
      await tx`set local session_replication_role = replica`;
      const own = tx`select id from public.store_products where handle like ${`${prefix}%`}`;
      await tx`delete from public.store_collection_products where product_id in (${own})`;
      await tx`delete from public.store_product_barcodes where product_id in (${own})`;
      await tx`delete from public.store_product_variants where product_id in (${own})`;
      await tx`delete from public.store_products where handle like ${`${prefix}%`}`;
    });
    await sql`delete from public.store_collections where handle like ${`${prefix}%`}`;
    await sql`delete from public.cms_brands where slug = ${slug("brand")}`;
    await sql`delete from public.store_categories where slug = ${slug("category")}`;
    for (const { user } of Object.values(actors)) {
      await sql`delete from public.user_roles where user_id = ${user.id}`;
      await service.auth.admin.deleteUser(user.id);
    }
  } finally {
    await sql.end();
  }
});

describe("creating a collection", () => {
  test("stores every field, the Arabic title included, at the end of the list", async () => {
    const id = randomUUID();
    const row = await create(editor(), "Full", {
      p_id: id,
      p_title_ar: "  مجموعة كاملة ",
      p_description: "Text\nwith lines",
      p_image_url: " https://media.example.test/a.webp ",
      p_is_active: false,
      p_is_featured: true,
      p_seo_title: "SEO",
      p_seo_description: "SEO text",
    });
    assert.deepEqual(
      {
        id: row.id,
        title: row.title,
        title_ar: row.title_ar,
        handle: row.handle,
        description: row.description,
        image_url: row.image_url,
        is_active: row.is_active,
        is_featured: row.is_featured,
        seo_title: row.seo_title,
        seo_description: row.seo_description,
        version: row.version,
      },
      {
        id,
        title: "Full",
        title_ar: "مجموعة كاملة",
        handle: slug("full"),
        description: "Text\nwith lines",
        image_url: "https://media.example.test/a.webp",
        is_active: false,
        is_featured: true,
        seo_title: "SEO",
        seo_description: "SEO text",
        version: 1,
      },
    );
    assert.equal((await order()).at(-1).id, id);
  });

  test("sending the same create twice returns the collection, not a second one", async () => {
    const id = randomUUID();
    const first = await create(editor(), "Replay", { p_id: id });
    const second = await create(editor(), "Replay", { p_id: id });
    assert.deepEqual(second, first);
    const [{ count }] =
      await sql`select count(*)::int from public.store_collections where handle = ${slug("replay")}`;
    assert.equal(count, 1);
  });

  test("a handle that is taken is refused by name", async () => {
    await rejects(
      editor(),
      "create_store_collection",
      { p_title: "Other", p_handle: collection.handle },
      /^collection handle already exists$/,
    );
  });

  test("text that is too long or missing is refused, never cut", async () => {
    const attempt = (changes, pattern) =>
      rejects(
        editor(),
        "create_store_collection",
        { p_title: "Limits", p_handle: slug("limits"), ...changes },
        pattern,
      );
    await attempt({ p_title: " a " }, /collection title required/);
    await attempt({ p_title: null }, /collection title required/);
    await attempt({ p_title: "t".repeat(161) }, /collection title too long/);
    await attempt({ p_title_ar: "ع".repeat(161) }, /collection arabic title too long/);
    await attempt({ p_handle: "h".repeat(161) }, /collection handle too long/);
    await attempt({ p_title: "عربي", p_handle: "عربي" }, /valid collection handle required/);
    await attempt({ p_description: "d".repeat(5001) }, /collection description too long/);
    await attempt({ p_seo_title: "s".repeat(201) }, /collection seo title too long/);
    await attempt({ p_seo_description: "s".repeat(501) }, /collection seo description too long/);
    await attempt(
      { p_image_url: `https://a.test/${"i".repeat(2000)}` },
      /collection image url too long/,
    );
    for (const url of ["javascript:alert(1)", "data:image/png;base64,AA", "//evil.test/a", "a b"])
      await attempt({ p_image_url: url }, /collection image url invalid/);
    const longest = await create(editor(), "Limits", {
      p_title: "ع".repeat(160),
      p_title_ar: "ع".repeat(160),
      p_description: "d".repeat(5000),
      p_seo_title: "s".repeat(200),
      p_seo_description: "s".repeat(500),
    });
    assert.equal(longest.title.length, 160);
    assert.equal(longest.description.length, 5000);
  });

  test("collections created at the same moment get different positions", async () => {
    const rows = await Promise.all(
      Array.from({ length: 12 }, (_, index) =>
        create([admin(), editor(), colleague()][index % 3], `Race ${index}`),
      ),
    );
    assert.equal(new Set(rows.map((row) => row.sort_order)).size, 12);
  });
});

describe("editing a collection", () => {
  test("a stale save is refused and changes nothing", async () => {
    const mine = collection;
    const theirs = await rpc(
      colleague(),
      "update_store_collection",
      profile(collection, { p_title: "Colleague" }),
    );
    assert.equal(theirs.version, mine.version + 1);
    await rejects(
      editor(),
      "update_store_collection",
      profile(mine, { p_title: "Mine" }),
      /^collection was changed by someone else$/,
    );
    const [row] =
      await sql`select title, version from public.store_collections where id = ${mine.id}`;
    assert.deepEqual({ ...row }, { title: "Colleague", version: 2 });
    const merged = await rpc(
      editor(),
      "update_store_collection",
      profile(theirs, { p_title: "Merged" }),
    );
    assert.equal(merged.version, 3);
  });

  test("two saves at the same moment: one wins, the other is told", async () => {
    const results = await Promise.all(
      [editor(), colleague()].map((client, index) =>
        client.rpc("update_store_collection", profile(collection, { p_title: `Save ${index}` })),
      ),
    );
    assert.equal(results.filter((result) => !result.error).length, 1);
    assert.match(
      results.find((result) => result.error).error.message,
      /collection was changed by someone else/,
    );
  });

  test("sending the same save twice succeeds twice and counts once", async () => {
    const change = profile(collection, { p_title: "Once", p_title_ar: "مرة" });
    const first = await rpc(editor(), "update_store_collection", change);
    const second = await rpc(editor(), "update_store_collection", change);
    assert.deepEqual(second, first);
    assert.equal(first.version, 2);
  });

  test("an open page from before this release can still save", async () => {
    const { p_expected_version: _version, ...old } = profile(collection, { p_title: "Old page" });
    assert.equal((await rpc(editor(), "update_store_collection", old)).title, "Old page");
  });

  test("products and order do not make an open editor stale", async () => {
    await rpc(editor(), "add_store_collection_products", {
      p_collection_id: collection.id,
      p_product_ids: products.slice(0, 2),
    });
    const ids = (await order()).map((row) => row.id).reverse();
    await rpc(editor(), "reorder_store_collections", { p_items: asItems(ids) });
    const saved = await rpc(
      editor(),
      "update_store_collection",
      profile(collection, { p_title: "Still fresh" }),
    );
    assert.equal(saved.version, 2);
  });

  test("a normal save never touches the products", async () => {
    await seedLinks(products.slice(0, 4));
    await rpc(editor(), "update_store_collection", profile(collection, { p_description: "New" }));
    assert.deepEqual(await stored(), dense(products.slice(0, 4)));
  });

  test("a collection with an Arabic handle keeps it and can be saved", async () => {
    const handle = `الأجهزة-${prefix}`;
    await sql`update public.store_collections set handle = ${handle} where id = ${collection.id}`;
    const [row] = await sql`select * from public.store_collections where id = ${collection.id}`;
    const saved = await rpc(
      editor(),
      "update_store_collection",
      profile(row, { p_title_ar: "الأجهزة" }),
    );
    assert.equal(saved.handle, handle);
    assert.equal(saved.title_ar, "الأجهزة");
    await sql`update public.store_collections set handle = ${slug("arabic-done")} where id = ${collection.id}`;
  });

  test("wrong input is refused", async () => {
    const other = await create(editor(), "Taken handle");
    await rejects(
      editor(),
      "update_store_collection",
      profile(collection, { p_handle: other.handle }),
      /collection handle already exists/,
    );
    await rejects(
      editor(),
      "update_store_collection",
      profile(collection, { p_title: "x".repeat(161) }),
      /collection title too long/,
    );
    await rejects(
      editor(),
      "update_store_collection",
      profile(collection, { p_collection_id: MISSING }),
      /collection not found/,
    );
  });
});

describe("the products of a collection", () => {
  const set = (ids, extra) =>
    rpc(editor(), "set_store_collection_products", {
      p_collection_id: collection.id,
      p_product_ids: ids,
      ...extra,
    });

  test("a missing list is refused; it never means 'remove everything'", async () => {
    await seedLinks(products.slice(0, 3));
    for (const name of [
      "set_store_collection_products",
      "add_store_collection_products",
      "remove_store_collection_products",
    ]) {
      const args = { p_collection_id: collection.id };
      await rejects(admin(), name, { ...args, p_product_ids: null }, /product list required/);
      await rejects(
        admin(),
        name,
        { ...args, p_product_ids: [products[0], null] },
        /product id required/,
      );
    }
    assert.deepEqual(await stored(), dense(products.slice(0, 3)));
  });

  test("an empty list is a real answer: an admin can empty a collection", async () => {
    await seedLinks(products.slice(0, 3));
    const result = await rpc(admin(), "set_store_collection_products", {
      p_collection_id: collection.id,
      p_product_ids: [],
    });
    assert.deepEqual(result.previous_product_ids, products.slice(0, 3));
    assert.deepEqual(await stored(), []);
  });

  test("a product sent twice is stored once, at its first place", async () => {
    await set([products[2], products[0], products[2], products[1], products[0]]);
    assert.deepEqual(await stored(), dense([products[2], products[0], products[1]]));
  });

  test("an unknown product or collection is refused as a whole", async () => {
    await seedLinks([products[0]]);
    await rejects(
      editor(),
      "add_store_collection_products",
      { p_collection_id: collection.id, p_product_ids: [products[1], MISSING] },
      /one or more products do not exist/,
    );
    await rejects(
      editor(),
      "add_store_collection_products",
      { p_collection_id: MISSING, p_product_ids: [products[1]] },
      /collection not found/,
    );
    assert.deepEqual(await stored(), dense([products[0]]));
  });

  test("adding appends, repeats change nothing, and the answer can be undone", async () => {
    await seedLinks(products.slice(0, 2));
    const add = (ids) =>
      rpc(editor(), "add_store_collection_products", {
        p_collection_id: collection.id,
        p_product_ids: ids,
      });
    const added = await add([products[3], products[1], products[2], products[3]]);
    assert.equal(added.changed, true);
    assert.deepEqual(added.product_ids, [products[0], products[1], products[3], products[2]]);
    assert.equal((await add([products[3], products[2]])).changed, false);
    assert.deepEqual(await stored(), dense(added.product_ids));

    await rpc(admin(), "set_store_collection_products", {
      p_collection_id: collection.id,
      p_product_ids: added.previous_product_ids,
      p_expected_product_ids: added.product_ids,
    });
    assert.deepEqual(await stored(), dense(products.slice(0, 2)));
  });

  test("removing names the products and closes the gap", async () => {
    await seedLinks(products.slice(0, 4));
    const remove = (ids) =>
      rpc(admin(), "remove_store_collection_products", {
        p_collection_id: collection.id,
        p_product_ids: ids,
      });
    const removed = await remove([products[1], products[1], MISSING]);
    assert.deepEqual(await stored(), dense([products[0], products[2], products[3]]));
    assert.equal((await remove([products[1]])).changed, false);
    await rpc(admin(), "set_store_collection_products", {
      p_collection_id: collection.id,
      p_product_ids: removed.previous_product_ids,
      p_expected_product_ids: removed.product_ids,
    });
    assert.deepEqual(await stored(), dense(products.slice(0, 4)));
  });

  test("undo is refused when a colleague changed the list meanwhile", async () => {
    await seedLinks(products.slice(0, 3));
    const removed = await rpc(admin(), "remove_store_collection_products", {
      p_collection_id: collection.id,
      p_product_ids: [products[0]],
    });
    await rpc(colleague(), "add_store_collection_products", {
      p_collection_id: collection.id,
      p_product_ids: [products[4]],
    });
    await rejects(
      admin(),
      "set_store_collection_products",
      {
        p_collection_id: collection.id,
        p_product_ids: removed.previous_product_ids,
        p_expected_product_ids: removed.product_ids,
      },
      /collection products were changed by someone else/,
    );
    assert.deepEqual(await stored(), dense([products[1], products[2], products[4]]));
  });

  test("sending the same list twice is not a conflict, a different one is", async () => {
    await seedLinks(products.slice(0, 3));
    const wanted = {
      p_collection_id: collection.id,
      p_product_ids: [products[2], products[0], products[1]],
      p_expected_product_ids: products.slice(0, 3),
    };
    assert.equal((await rpc(editor(), "set_store_collection_products", wanted)).changed, true);
    // The answer was lost and the dashboard sends the same request again.
    assert.equal((await rpc(editor(), "set_store_collection_products", wanted)).changed, false);
    await rejects(
      editor(),
      "set_store_collection_products",
      { ...wanted, p_product_ids: [products[1], products[0], products[2]] },
      /collection products were changed by someone else/,
    );
    assert.deepEqual(await stored(), dense(wanted.p_product_ids));
  });

  test("moving works next to a product and to a place, also from a broken order", async () => {
    // Repeated and missing positions, as the product editor used to leave them.
    await seedLinks(products.slice(0, 4), collection.id, (index) => [0, 0, 5, 5][index]);
    const start = (await stored()).map(([id]) => id);
    const [a, b, c, d] = start;
    const move = (id, target) =>
      rpc(editor(), "move_store_collection_product", {
        p_collection_id: collection.id,
        p_product_id: id,
        ...target,
      });
    await move(c, { p_before_product_id: b });
    assert.deepEqual(await stored(), dense([a, c, b, d]));
    await move(a, { p_after_product_id: d });
    assert.deepEqual(await stored(), dense([c, b, d, a]));
    await move(a, { p_after_product_id: d });
    assert.deepEqual(await stored(), dense([c, b, d, a]));
    await move(d, { p_position: 1 });
    assert.deepEqual(await stored(), dense([d, c, b, a]));
    await move(d, { p_position: 999 });
    assert.deepEqual(await stored(), dense([c, b, a, d]));

    const refuse = (id, target, pattern) =>
      rejects(
        editor(),
        "move_store_collection_product",
        { p_collection_id: collection.id, p_product_id: id, ...target },
        pattern,
      );
    await refuse(a, {}, /one target position required/);
    await refuse(a, { p_position: 0 }, /one target position required/);
    await refuse(a, { p_position: 1, p_before_product_id: b }, /one target position required/);
    await refuse(a, { p_before_product_id: a }, /one target position required/);
    await refuse(products[5], { p_position: 1 }, /product is not in this collection/);
    await refuse(a, { p_before_product_id: products[5] }, /changed by someone else/);
    assert.deepEqual(await stored(), dense([c, b, a, d]));
  });

  test("changes at the same moment do not lose each other", async () => {
    await seedLinks([products[0]]);
    await Promise.all(
      products.slice(1).map((id, index) =>
        rpc([admin(), editor(), colleague()][index % 3], "add_store_collection_products", {
          p_collection_id: collection.id,
          p_product_ids: [id],
        }),
      ),
    );
    const rows = await stored();
    assert.deepEqual(new Set(rows.map(([id]) => id)), new Set(products));
    assert.deepEqual(
      rows.map(([, position]) => position),
      [0, 1, 2, 3, 4, 5],
    );
  });

  test("the product editor adds at the end and never moves the product", async () => {
    await seedLinks(products.slice(0, 4));
    const second = await create(admin(), "Second");
    await seedLinks([products[0]], second.id);
    await rpc(editor(), "set_store_product_collections", {
      p_product_id: products[2],
      p_collection_ids: [second.id, collection.id, second.id],
    });
    assert.deepEqual(await stored(), dense(products.slice(0, 4)));
    assert.deepEqual(await stored(second.id), dense([products[0], products[2]]));
    await rpc(admin(), "set_store_product_collections", {
      p_product_id: products[2],
      p_collection_ids: [second.id],
    });
    assert.deepEqual(
      (await stored()).map(([id]) => id),
      [products[0], products[1], products[3]],
    );
    await rejects(
      admin(),
      "set_store_product_collections",
      { p_product_id: products[2], p_collection_ids: [null] },
      /collection id required/,
    );
  });
});

describe("the order of the collections", () => {
  const reorder = (items, extra) =>
    editor().rpc("reorder_store_collections", { p_items: items, ...extra });
  const refuse = async (items, pattern, extra) => {
    const previous = (await order()).map((row) => ({ ...row }));
    const { error } = await reorder(items, extra);
    assert.ok(error, `should refuse ${JSON.stringify(items)?.slice(0, 80)}`);
    assert.match(error.message, pattern);
    assert.deepEqual(
      (await order()).map((row) => ({ ...row })),
      previous,
      "a refused order changes nothing",
    );
  };

  test("a complete list is stored without gaps", async () => {
    await create(editor(), "Order second");
    const ids = (await order()).map((row) => row.id);
    const next = [ids.at(-1), ...ids.slice(0, -1)];
    const { error } = await reorder(
      next.map((id, index) => ({ id, sort_order: index * 10 })),
      { p_expected_ids: ids },
    );
    assert.equal(error, null);
    assert.deepEqual(
      (await order()).map((row) => [row.id, row.sort_order]),
      dense(next),
    );
    // The same request again, still naming the old order: already done, no conflict.
    const again = await reorder(asItems(next), { p_expected_ids: ids });
    assert.equal(again.error, null);
  });

  test("malformed, repeated, unknown and partial lists are refused as a whole", async () => {
    await create(editor(), "Order refuse");
    const ids = (await order()).map((row) => row.id);
    const items = asItems([...ids].reverse());
    await refuse(null, /items must be an array/);
    await refuse({ id: ids[0] }, /items must be an array/);
    for (const broken of [
      "text",
      null,
      {},
      { id: ids[0] },
      { sort_order: 0 },
      { id: "not-a-uuid", sort_order: 0 },
      { id: ids[0], sort_order: "1" },
      { id: ids[0], sort_order: 1.5 },
      { id: ids[0], sort_order: -1 },
      { id: ids[0], sort_order: 99999999999 },
      { id: ids[0], sort_order: null },
    ])
      await refuse([broken, ...items.slice(1)], /each item needs an id and a sort_order/);
    await refuse([...items, { id: ids[0], sort_order: 900 }], /a collection is listed twice/);
    await refuse(
      items.map((item, index) => (index ? item : { ...item, sort_order: 1 })),
      /two collections have the same position/,
    );
    await refuse(
      [{ id: MISSING, sort_order: 0 }, ...items.slice(1)],
      /one or more collections do not exist/,
    );
    await refuse(items.slice(1), /the collection list was changed by someone else/);
    await refuse([], /the collection list was changed by someone else/);
    await refuse(items, /the collection list was changed by someone else/, {
      p_expected_ids: [...ids].reverse(),
    });
  });
});

describe("finding products", () => {
  const search = (args = {}, client = editor()) =>
    rpc(client, "search_collection_products", { p_collection_id: collection.id, ...args });
  const ids = (result) => result.items.map((item) => item.id);

  test("by English title, Arabic title, SKU and barcode", async () => {
    const variant = randomUUID();
    await sql`insert into public.store_product_variants (id, product_id, title, sku, barcode, price, sort_order)
      values (${variant}, ${products[1]}, 'Blue', ${`${prefix}-VAR`}, '0190199267558', 55, 0)`;
    await sql`insert into public.store_product_barcodes (product_id, variant_id, code, code_key, status)
      values (${products[1]}, ${variant}, ${`${prefix}-BOX`}, ${`${prefix}-box`.toLowerCase()}, 'approved')`;

    assert.deepEqual(ids(await search({ p_search: `${prefix} phone model-3` })), [products[3]]);
    assert.deepEqual(ids(await search({ p_search: `طراز-3 ${prefix} هاتف` })), [products[3]]);
    assert.equal((await search({ p_search: `${prefix}-sku-4` })).items[0].id, products[4]);
    for (const code of [
      `${prefix}-var`,
      `${prefix}-box`,
      "0190199267558",
      "190199267558",
      "00190199267558",
    ])
      assert.deepEqual(ids(await search({ p_search: code })), [products[1]], code);
    const found = (await search({ p_search: `${prefix}-var` })).items[0];
    assert.equal(found.sku, `${prefix}-VAR`);
    assert.equal(found.price, 55);
    assert.equal(found.currency, "USD");
  });

  test("wildcards are ordinary characters", async () => {
    assert.equal((await search({ p_search: "%" })).total, 0);
    assert.equal((await search({ p_search: `${prefix}_phone` })).total, 0);
    assert.equal((await search({ p_search: "\\" })).total, 0);
  });

  test("members keep their stored order and their real place while searching", async () => {
    // Two products share a place, as the product editor used to store them.
    await seedLinks([products[3], products[1], products[4]], collection.id, (index) =>
      index === 0 ? 0 : 5,
    );
    const places = (result) => result.items.map((item) => [item.id, item.position]);
    const members = await search({ p_membership: "in" });
    const real = (await stored()).map(([id], index) => [id, index + 1]);
    assert.deepEqual(places(members), real);
    const last = real[2];
    const model = products.indexOf(last[0]);
    const found = await search({ p_membership: "in", p_search: `${prefix} model-${model}` });
    assert.deepEqual(places(found), [last], "the third product stays number three");
    const outside = await search({ p_membership: "out", p_search: prefix });
    assert.ok(outside.items.length > 0);
    assert.ok(outside.items.every((item) => item.position === null && !item.is_member));
  });

  test("filters by brand, category, status and membership", async () => {
    await seedLinks([products[4], products[0]]);
    const find = (args) => search({ p_search: prefix, ...args });
    assert.deepEqual(ids(await find({ p_brand_id: brand.id })), products.slice(0, 2));
    assert.deepEqual(ids(await find({ p_category_id: category.id })), products.slice(0, 3));
    assert.deepEqual(ids(await find({ p_status: "draft" })), [products[5]]);
    assert.deepEqual(ids(await find({ p_membership: "in" })), [products[4], products[0]]);
    assert.deepEqual(ids(await find({ p_membership: "out" })), [
      products[1],
      products[2],
      products[3],
      products[5],
    ]);
    const all = await find({});
    assert.deepEqual(
      all.items.filter((item) => item.is_member).map((item) => item.id),
      [products[0], products[4]],
    );
    await rejects(
      editor(),
      "search_collection_products",
      { p_collection_id: collection.id, p_membership: "x" },
      /unknown membership filter/,
    );
    await rejects(
      editor(),
      "search_collection_products",
      { p_collection_id: MISSING },
      /collection not found/,
    );
  });
});

test("a collection larger than one API answer loses nothing", async () => {
  const many = await seedProducts(1250, (index) => ({
    id: randomUUID(),
    handle: slug(`many-${index}`),
    title: `${prefix} Many ${String(index).padStart(4, "0")}`,
    status: "active",
    base_price: 1,
    sku: `${prefix}-many-${index}`,
  }));
  await seedLinks(many);
  const answer = await editor()
    .from("store_collection_products")
    .select("product_id")
    .eq("collection_id", collection.id);
  assert.equal(answer.data.length, 1000, "the API still cuts long answers");

  // What the dashboard does while it only knows the first page.
  await rpc(editor(), "update_store_collection", profile(collection, { p_description: "Edited" }));
  await rpc(editor(), "add_store_collection_products", {
    p_collection_id: collection.id,
    p_product_ids: [products[0]],
  });
  await rpc(editor(), "move_store_collection_product", {
    p_collection_id: collection.id,
    p_product_id: many[1],
    p_before_product_id: many[0],
  });
  const removed = await rpc(admin(), "remove_store_collection_products", {
    p_collection_id: collection.id,
    p_product_ids: [many[2]],
  });
  const expected = [many[1], many[0], ...many.slice(3), products[0]];
  assert.equal(removed.product_ids.length, 1250);
  assert.deepEqual(await stored(), dense(expected));

  // The picker pages through all of them, without repeats.
  const seen = [];
  for (let offset = 0; ; offset += 100) {
    const page = await rpc(editor(), "search_collection_products", {
      p_collection_id: collection.id,
      p_membership: "in",
      p_limit: 100,
      p_offset: offset,
    });
    assert.equal(page.total, 1250);
    seen.push(...page.items.map((item) => item.id));
    if (!page.items.length) break;
  }
  assert.deepEqual(seen, expected);
});

describe("access", () => {
  const calls = () => [
    ["create_store_collection", { p_title: "No", p_handle: slug("no") }],
    ["update_store_collection", profile(collection, { p_title: "No" })],
    ["delete_store_collection", { p_collection_id: collection.id }],
    [
      "set_store_collection_products",
      { p_collection_id: collection.id, p_product_ids: [products[0]] },
    ],
    [
      "add_store_collection_products",
      { p_collection_id: collection.id, p_product_ids: [products[0]] },
    ],
    [
      "remove_store_collection_products",
      { p_collection_id: collection.id, p_product_ids: [products[0]] },
    ],
    [
      "move_store_collection_product",
      { p_collection_id: collection.id, p_product_id: products[0], p_position: 1 },
    ],
    [
      "set_store_product_collections",
      { p_product_id: products[0], p_collection_ids: [collection.id] },
    ],
    ["reorder_store_collections", { p_items: [] }],
    ["search_collection_products", { p_collection_id: collection.id }],
  ];

  test("visitors and customers cannot call any of the functions", async () => {
    for (const [name, args] of calls()) {
      await rejects(anon, name, args, /permission denied|authentication required/);
      await rejects(actors.customer.client, name, args, /dashboard staff required/);
    }
    const [row] = await sql`select title from public.store_collections where id = ${collection.id}`;
    assert.equal(row.title, collection.title);
  });

  test("only an admin deletes a collection, and its links go with it", async () => {
    await seedLinks(products.slice(0, 2));
    await rejects(
      editor(),
      "delete_store_collection",
      { p_collection_id: collection.id },
      /dashboard admin required to delete a collection/,
    );
    assert.equal((await stored()).length, 2);
    await rpc(admin(), "delete_store_collection", { p_collection_id: collection.id });
    assert.deepEqual(await stored(), []);
    await rejects(
      admin(),
      "delete_store_collection",
      { p_collection_id: collection.id },
      /collection not found/,
    );
  });

  test("a removal that RLS refuses is an error, never a silent success", async () => {
    await seedLinks(products.slice(0, 3));
    const { error } = await editor().rpc("remove_store_collection_products", {
      p_collection_id: collection.id,
      p_product_ids: [products[1]],
    });
    // The repository lets only admins delete a link; production also lets
    // editors. Either way the answer has to match what is stored.
    const left = (await stored()).map(([id]) => id);
    if (error) {
      assert.match(error.message, /dashboard admin required to remove products/);
      assert.deepEqual(left, products.slice(0, 3));
    } else {
      assert.deepEqual(left, [products[0], products[2]]);
    }
  });

  test("a hidden collection stays hidden from visitors, also when it is featured", async () => {
    await seedLinks(products.slice(0, 2));
    await sql`update public.store_collections set is_active = false, is_featured = true where id = ${collection.id}`;
    const hidden = await anon.from("store_collections").select("id").eq("id", collection.id);
    assert.deepEqual(hidden.data, []);
    const links = await anon
      .from("store_collection_products")
      .select("product_id")
      .eq("collection_id", collection.id);
    assert.deepEqual(links.data, []);
    await sql`update public.store_collections set is_active = true, title_ar = 'ظاهرة' where id = ${collection.id}`;
    const shown = await anon
      .from("store_collections")
      .select("title_ar,is_featured")
      .eq("id", collection.id)
      .single();
    assert.deepEqual(shown.data, { title_ar: "ظاهرة", is_featured: true });
  });
});
