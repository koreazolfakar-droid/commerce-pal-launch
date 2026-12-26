// Home page ad cards: RLS, integrity rules and staff RPCs on a real PostgreSQL,
// through the real REST and Auth services. Run against the LOCAL stack only:
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:ad-cards
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

const PUBLIC_COLUMNS =
  "id,link_type,link_slug,title_ar,title_en,logo_url,image_url,product_ids,sort_order,ends_at,placement";
const url = (path) => `https://media.example.test/storage/v1/object/public/cms-media/${path}`;
const IMAGE = url("ad-cards/a.webp");
const MISSING = "00000000-0000-4000-8000-000000000000";
const actors = {};
const slug = (name) => `${prefix}-${name}`.toLowerCase();
let products;

const draft = (overrides = {}) => ({
  p_card_id: null,
  p_link_type: "brand",
  p_link_slug: slug("brand"),
  p_title_ar: "تسوّق المجموعة",
  p_image_url: IMAGE,
  ...overrides,
});
const save = (client, overrides) => rpc(client, "save_cms_ad_card", draft(overrides));
const editor = () => actors.editor.client;

/** Seeds rows as the database owner, so that tests of reads do not rely on the RPCs. */
async function seed(...rows) {
  for (const [index, row] of rows.entries()) {
    await sql`insert into public.cms_ad_cards ${sql({
      link_type: "brand",
      link_slug: slug("brand"),
      title_en: `card ${index}`,
      image_url: IMAGE,
      is_enabled: true,
      sort_order: index,
      ...row,
    })}`;
  }
}

/** Runs a change that only this test may see, then takes it back. */
async function undone(change) {
  await sql
    .begin(async (tx) => {
      await change(tx);
      throw new Error("roll back");
    })
    .catch((error) => assert.equal(error.message, "roll back"));
}

const visible = async (client) => {
  const { data, error } = await client
    .from("cms_ad_cards")
    .select(PUBLIC_COLUMNS)
    .order("sort_order");
  assert.equal(error, null, error?.message);
  return data.map((row) => row.title_en);
};

before(async () => {
  for (const name of ["admin", "editor", "editorNoMfa", "customer"]) {
    actors[name] = await signedInUser(`ad-${name}`);
  }
  await dashboardRole(actors.admin.user.id, "admin");
  await dashboardRole(actors.editor.user.id, "editor");
  await dashboardRole(actors.editorNoMfa.user.id, "editor");
  await elevateToAal2(actors.admin.client);
  await elevateToAal2(actors.editor.client);
  await sql`insert into public.cms_brands (name, slug, is_visible, sort_order)
    values (${slug("brand")}, ${slug("brand")}, true, 900)`;
  await sql`insert into public.store_collections (title, handle)
    values ('Test collection', ${slug("collection")})`;
  products = [];
  for (const name of ["a", "b", "c", "d"]) {
    const [row] = await sql`
      insert into public.store_products (title, handle, status)
      values (${name}, ${slug(name)}, 'active') returning id`;
    products.push(row.id);
  }
});

beforeEach(() => sql`delete from public.cms_ad_cards`);

after(async () => {
  try {
    await sql`delete from public.cms_ad_cards`;
    // The catalog audit log refuses hard deletes, so products are archived.
    await sql`update public.store_products set status = 'archived' where handle like ${`${prefix}%`}`;
    await sql`delete from public.store_collections where handle like ${`${prefix}%`}`;
    await sql`delete from public.cms_brands where slug like ${`${prefix}%`}`;
    for (const { user } of Object.values(actors)) await service.auth.admin.deleteUser(user.id);
  } finally {
    await sql.end();
  }
});

describe("what a visitor can read", () => {
  const hour = 3_600_000;
  const at = (offset) => new Date(Date.now() + offset);

  beforeEach(() =>
    seed(
      {},
      { starts_at: at(-hour), ends_at: at(hour) },
      { is_enabled: false },
      { starts_at: at(hour) },
      { starts_at: at(-2 * hour), ends_at: at(-hour) },
    ),
  );

  test("everyone outside the dashboard sees only enabled cards inside their dates", async () => {
    for (const client of [anon, actors.customer.client, actors.editorNoMfa.client]) {
      assert.deepEqual(await visible(client), ["card 0", "card 1"]);
    }
  });

  test("a visitor cannot read the management columns", async () => {
    for (const column of ["is_enabled", "starts_at", "created_at", "updated_at"]) {
      const { error } = await anon.from("cms_ad_cards").select(column);
      assert.equal(error?.code, "42501", `${column} must not be readable`);
    }
  });

  test("dashboard staff see every card", async () => {
    const { data } = await editor().from("cms_ad_cards").select("*");
    assert.equal(data.length, 5);
  });
});

describe("who can write", () => {
  const outsiders = () => ({
    visitor: anon,
    customer: actors.customer.client,
    "staff without MFA": actors.editorNoMfa.client,
  });

  test("outsiders cannot write to the table", async () => {
    await seed({}, { is_enabled: false });
    const rows = () => sql`select * from public.cms_ad_cards order by sort_order`;
    const before = await rows();
    for (const [name, client] of Object.entries(outsiders())) {
      const table = () => client.from("cms_ad_cards");
      const insert = await table().insert({ link_type: "brand", link_slug: slug("brand") });
      assert.equal(insert.error?.code, "42501", `${name} insert`);
      await table().update({ is_enabled: true }).eq("sort_order", 1);
      await table().update({ is_enabled: false }).eq("sort_order", 0);
      await table().delete().neq("sort_order", -1);
    }
    assert.deepEqual(await rows(), before);
  });

  test("outsiders cannot use the staff functions", async () => {
    await seed({ is_enabled: false });
    const [{ id }] = await sql`select id from public.cms_ad_cards`;
    const denied = /permission denied|dashboard staff required/;
    for (const client of Object.values(outsiders())) {
      await rejects(client, "save_cms_ad_card", draft(), denied);
      await rejects(
        client,
        "set_cms_ad_card_enabled",
        { p_card_id: id, p_is_enabled: true },
        denied,
      );
      await rejects(client, "reorder_cms_ad_cards", { p_ids: [id] }, denied);
    }
    const rows = await sql`select is_enabled from public.cms_ad_cards`;
    assert.deepEqual(
      rows.map((row) => row.is_enabled),
      [false],
    );
  });

  test("admins and editors can add and change a card", async () => {
    for (const actor of [actors.admin, actors.editor]) {
      const created = await save(actor.client);
      assert.equal(created.is_enabled, false, "a new card starts off");
      assert.deepEqual(created.product_ids, []);
      const changed = await save(actor.client, {
        p_card_id: created.id,
        p_link_type: "collection",
        p_link_slug: slug("collection"),
        p_title_ar: "  عنوان  ",
        p_title_en: "Title",
        p_logo_url: url("ad-cards/logo.webp"),
        p_product_ids: [products[2], products[0], products[1]],
        p_is_enabled: true,
      });
      assert.equal(changed.id, created.id);
      assert.deepEqual([changed.title_ar, changed.title_en], ["عنوان", "Title"]);
      assert.deepEqual(changed.product_ids, [products[2], products[0], products[1]]);
      assert.equal(changed.is_enabled, true);
      assert.equal(changed.sort_order, created.sort_order, "editing keeps the position");
    }
  });

  test("nobody in the dashboard can delete a card", async () => {
    await seed({});
    await actors.admin.client.from("cms_ad_cards").delete().neq("sort_order", -1);
    assert.equal((await sql`select 1 from public.cms_ad_cards`).length, 1);
  });

  test("every staff change is written to the audit log", async () => {
    const card = await save(actors.admin.client);
    await rpc(actors.admin.client, "set_cms_ad_card_enabled", {
      p_card_id: card.id,
      p_is_enabled: true,
    });
    const log = await sql`
      select action, actor_email from public.cms_audit_log
      where entity_type = 'ad_card' and entity_id = ${card.id}`;
    assert.deepEqual(log.map((row) => row.action).sort(), ["create", "enable"]);
    assert.ok(log.every((row) => row.actor_email === actors.admin.email));
  });
});

describe("rules the database enforces", () => {
  test("a card needs a picture and a phrase before it is turned on", async () => {
    for (const [missing, rule] of [
      [{ p_image_url: "  " }, /cms_ad_cards_enabled_needs_image/],
      [{ p_title_ar: "  " }, /cms_ad_cards_enabled_needs_title/],
    ]) {
      const card = await save(editor(), missing);
      await rejects(
        editor(),
        "set_cms_ad_card_enabled",
        { p_card_id: card.id, p_is_enabled: true },
        rule,
      );
      await rejects(
        editor(),
        "save_cms_ad_card",
        draft({ ...missing, p_card_id: card.id, p_is_enabled: true }),
        rule,
      );
    }
    const english = await save(editor(), {
      p_title_ar: null,
      p_title_en: "Only English",
      p_is_enabled: true,
    });
    assert.equal(english.is_enabled, true, "one language is enough");
  });

  test("the page a card opens must exist", async () => {
    for (const link of [
      { p_link_slug: slug("missing") },
      { p_link_type: "collection" },
      { p_link_type: "category" },
    ]) {
      await rejects(editor(), "save_cms_ad_card", draft(link), /ad_card_link_not_found/);
    }
  });

  test("products must exist, once each, and three at most", async () => {
    for (const ids of [[MISSING], [products[0], products[0]]]) {
      await rejects(
        editor(),
        "save_cms_ad_card",
        draft({ p_product_ids: ids }),
        /ad_card_product_not_found/,
      );
    }
    await rejects(
      editor(),
      "save_cms_ad_card",
      draft({ p_product_ids: products }),
      /cms_ad_cards_products/,
    );
  });

  test("images are web addresses, a phrase has a limit, and dates run forward", async () => {
    for (const [change, rule] of [
      [{ p_image_url: "javascript:alert(1)" }, /cms_ad_cards_image_url/],
      [{ p_logo_url: "javascript:alert(1)" }, /cms_ad_cards_logo_url/],
      [{ p_title_en: "x".repeat(81) }, /cms_ad_cards_title/],
      [
        { p_starts_at: "2027-01-10T10:00:00Z", p_ends_at: "2027-01-10T10:00:00Z" },
        /cms_ad_cards_schedule/,
      ],
    ]) {
      await rejects(editor(), "save_cms_ad_card", draft(change), rule);
    }
  });

  test("a card stands under the deals until another place is chosen, and keeps its place", async () => {
    const card = await save(editor());
    assert.equal(card.placement, "after_deals");
    const change = (more) => save(editor(), { p_card_id: card.id, ...more });
    assert.equal((await change({ p_placement: "after_hero" })).placement, "after_hero");
    assert.equal((await change({ p_title_en: "Title" })).placement, "after_hero");
    await rejects(
      editor(),
      "save_cms_ad_card",
      draft({ p_placement: "somewhere" }),
      /cms_ad_cards_placement/,
    );
  });

  test("a missing card is reported, not ignored", async () => {
    await rejects(editor(), "save_cms_ad_card", draft({ p_card_id: MISSING }), /ad_card_not_found/);
    await rejects(
      editor(),
      "set_cms_ad_card_enabled",
      { p_card_id: MISSING, p_is_enabled: false },
      /ad_card_not_found/,
    );
  });

  test("a new order is saved as a whole, and an outdated list changes nothing", async () => {
    const cards = [];
    for (const title of ["one", "two", "three"]) {
      cards.push(await save(editor(), { p_title_en: title, p_is_enabled: true }));
    }
    const [a, b, c] = cards.map((card) => card.id);
    await rpc(editor(), "reorder_cms_ad_cards", { p_ids: [c, a, b] });
    assert.deepEqual(await visible(anon), ["three", "one", "two"]);
    for (const ids of [[a, b], [a, a, b], [a, b, c, a], []]) {
      await rejects(editor(), "reorder_cms_ad_cards", { p_ids: ids }, /ad_cards_changed/);
    }
    assert.deepEqual(await visible(anon), ["three", "one", "two"]);
  });
});

describe("neighbouring features", () => {
  const file = (path) => readFileSync(new URL(`../supabase/${path}`, import.meta.url), "utf8");
  const names = ["20261225190000_ad_cards", "20261225220000_ad_card_placement"];
  const [migration, placement] = names.map((name) => file(`migrations/${name}.sql`));
  const [rollback, placementRollback] = names.map((name) =>
    file(`rollbacks/${name}.down.sql`).replace(/^(begin|commit);$/gm, ""),
  );

  test("the migration needs no helper that production does not have, and rolls back", async () => {
    let touched;
    let left;
    let one;
    await undone(async (tx) => {
      await tx.unsafe(placementRollback).simple();
      [one] = await tx`select pronargs::int as arguments,
        has_function_privilege('anon', oid, 'execute') as visitor,
        has_function_privilege('authenticated', oid, 'execute') as staff
        from pg_proc where proname = 'save_cms_ad_card'`;
      await tx.unsafe(rollback).simple();
      [left] = await tx`select to_regclass('public.cms_ad_cards') as card,
        (select count(*)::int from pg_proc where proname like '%cms_ad_card%') as functions`;
      await tx`drop function public.touch_updated_at() cascade`;
      await tx.unsafe(migration).simple();
      await tx.unsafe(placement).simple();
      await tx`insert into public.cms_ad_cards (link_type, link_slug, updated_at)
        values ('brand', ${slug("brand")}, '2020-01-01')`;
      [touched] = await tx`update public.cms_ad_cards set sort_order = 1
        returning updated_at > '2020-01-02' as now`;
    });
    assert.deepEqual({ ...one }, { arguments: 11, visitor: false, staff: true });
    assert.deepEqual({ ...left }, { card: null, functions: 0 });
    assert.deepEqual({ ...touched }, { now: true });
  });

  test("a picture or logo of a card cannot be deleted from the media library", async () => {
    const assets = [];
    for (const name of ["picture", "logo"]) {
      const path = `${prefix}/${name}.webp`;
      const [asset] =
        await sql`insert into public.cms_media_assets (bucket_id, object_path, file_name)
        values ('cms-media', ${path}, ${name}) returning id`;
      assets.push({ ...asset, url: url(path) });
    }
    const card = await save(actors.admin.client, {
      p_image_url: assets[0].url,
      p_logo_url: assets[1].url,
    });
    const remove = (asset) =>
      actors.admin.client.from("cms_media_assets").delete().eq("id", asset.id).select("id");
    for (const asset of assets) {
      assert.deepEqual(
        await rpc(actors.admin.client, "get_dashboard_media_usage", { p_asset_id: asset.id }),
        [{ source: "cms_ad_cards", record_id: card.id }],
      );
      assert.match((await remove(asset)).error?.message ?? "", /media_asset_in_use/);
    }
    await sql`delete from public.cms_ad_cards`;
    for (const asset of assets) assert.deepEqual((await remove(asset)).data, [{ id: asset.id }]);
  });
});
