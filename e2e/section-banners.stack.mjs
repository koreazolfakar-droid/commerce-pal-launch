// Home section banners: RLS, integrity rules and staff RPCs on a real PostgreSQL,
// through the real REST and Auth services. Run against the LOCAL stack only:
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:section-banners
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

const PUBLIC_COLUMNS = [
  "id",
  "section_type",
  "section_slug",
  "image_url",
  "desktop_image_url",
  "image_focal_x",
  "image_focal_y",
  "desktop_focal_x",
  "desktop_focal_y",
  "product_id",
  "sort_order",
  "ends_at",
  "hide_when_out_of_stock",
];
const IMAGE =
  "https://media.example.test/storage/v1/object/public/cms-media/section-banners/a.webp";
const actors = {};
const slug = (name) => `${prefix}-${name}`.toLowerCase();
const sections = ["one", "two", "three", "four", "five"].map(slug);
let productId;

const draft = (overrides = {}) => ({
  p_banner_id: null,
  p_section_type: "brand",
  p_section_slug: sections[0],
  p_image_url: IMAGE,
  ...overrides,
});
const save = (client, overrides) => rpc(client, "save_cms_section_banner", draft(overrides));

/** Seeds rows as the database owner, so that tests of reads do not rely on the RPCs. */
async function seed(rows) {
  for (const [index, row] of rows.entries()) {
    await sql`insert into public.cms_section_banners ${sql({
      section_type: "brand",
      section_slug: sections[index],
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

const visibleSlugs = async (client) => {
  const { data, error } = await client
    .from("cms_section_banners")
    .select(PUBLIC_COLUMNS.join(","))
    .order("sort_order");
  assert.equal(error, null, error?.message);
  return data.map((row) => row.section_slug);
};

before(async () => {
  for (const name of ["admin", "editor", "editorNoMfa", "customer"]) {
    actors[name] = await signedInUser(name);
  }
  await dashboardRole(actors.admin.user.id, "admin");
  await dashboardRole(actors.editor.user.id, "editor");
  await dashboardRole(actors.editorNoMfa.user.id, "editor");
  await elevateToAal2(actors.admin.client);
  await elevateToAal2(actors.editor.client);
  for (const [index, value] of sections.entries()) {
    await sql`insert into public.cms_brands (name, slug, is_visible, sort_order)
      values (${value}, ${value}, true, ${900 + index})`;
  }
  await sql`insert into public.store_categories (name, name_ar, slug)
    values ('Test category', 'فئة تجربة', ${slug("category")})`;
  [{ id: productId }] = await sql`
    insert into public.store_products (title, handle, status)
    values ('Banner product', ${slug("product")}, 'active') returning id`;
});

beforeEach(async () => {
  await sql`delete from public.cms_section_banners`;
});

after(async () => {
  try {
    await sql`delete from public.cms_section_banners`;
    // The catalog audit log refuses hard deletes, so products are archived.
    await sql`update public.store_products set status = 'archived' where handle like ${`${prefix}%`}`;
    await sql`delete from public.store_categories where slug like ${`${prefix}%`}`;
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
    seed([
      {},
      { starts_at: at(-hour), ends_at: at(hour) },
      { is_enabled: false },
      { starts_at: at(hour) },
      { starts_at: at(-2 * hour), ends_at: at(-hour) },
    ]),
  );

  test("an anonymous visitor sees only enabled banners inside their dates", async () => {
    assert.deepEqual(await visibleSlugs(anon), [sections[0], sections[1]]);
  });

  test("a signed-in customer sees exactly what an anonymous visitor sees", async () => {
    assert.deepEqual(await visibleSlugs(actors.customer.client), [sections[0], sections[1]]);
  });

  test("asking for a hidden banner directly returns nothing", async () => {
    const hidden = await anon
      .from("cms_section_banners")
      .select("id")
      .in("section_slug", sections.slice(2));
    assert.deepEqual(hidden.data, []);
  });

  test("a visitor cannot read the management columns", async () => {
    for (const column of ["is_enabled", "starts_at", "created_at", "updated_at"]) {
      const { error } = await anon.from("cms_section_banners").select(column);
      assert.equal(error?.code, "42501", `${column} must not be readable`);
    }
  });

  test("dashboard staff see every banner", async () => {
    const { data } = await actors.editor.client.from("cms_section_banners").select("*");
    assert.equal(data.length, 5);
  });

  test("a staff account without a verified session sees only public banners", async () => {
    assert.deepEqual(await visibleSlugs(actors.editorNoMfa.client), [sections[0], sections[1]]);
  });
});

describe("who can write", () => {
  const outsiders = () => ({
    visitor: anon,
    customer: actors.customer.client,
    "staff without MFA": actors.editorNoMfa.client,
  });

  test("outsiders cannot write to the table", async () => {
    await seed([{}, { is_enabled: false }]);
    const before = await sql`select * from public.cms_section_banners order by sort_order`;
    for (const [name, client] of Object.entries(outsiders())) {
      const table = () => client.from("cms_section_banners");
      const insert = await table().insert({ section_type: "brand", section_slug: sections[4] });
      assert.equal(insert.error?.code, "42501", `${name} insert`);
      await table().update({ is_enabled: true, sort_order: 99 }).eq("section_slug", sections[1]);
      await table().update({ is_enabled: false }).eq("section_slug", sections[0]);
      await table().delete().neq("sort_order", -1);
    }
    assert.deepEqual(
      await sql`select * from public.cms_section_banners order by sort_order`,
      before,
    );
  });

  test("outsiders cannot use the staff functions", async () => {
    await seed([{ is_enabled: false }]);
    const [{ id }] = await sql`select id from public.cms_section_banners`;
    for (const client of Object.values(outsiders())) {
      const denied = /permission denied|dashboard staff required/;
      await rejects(
        client,
        "save_cms_section_banner",
        draft({ p_section_slug: sections[1] }),
        denied,
      );
      await rejects(
        client,
        "set_cms_section_banner_enabled",
        { p_banner_id: id, p_is_enabled: true },
        denied,
      );
      await rejects(client, "reorder_cms_section_banners", { p_ids: [id] }, denied);
    }
    const [row] = await sql`select is_enabled from public.cms_section_banners`;
    assert.equal(row.is_enabled, false);
  });

  test("admins and editors can add and change a banner", async () => {
    for (const [index, actor] of [actors.admin, actors.editor].entries()) {
      const created = await save(actor.client, { p_section_slug: sections[index] });
      assert.equal(created.is_enabled, false, "a new banner starts off");
      assert.equal(created.hide_when_out_of_stock, true);
      assert.equal(created.image_focal_x, 50);
      const changed = await save(actor.client, {
        p_banner_id: created.id,
        p_section_slug: sections[index],
        p_desktop_image_url: IMAGE.replace("a.webp", "wide.webp"),
        p_image_focal_x: 20,
        p_image_focal_y: 80,
        p_desktop_focal_x: 10,
        p_desktop_focal_y: 30,
        p_product_id: productId,
        p_is_enabled: true,
      });
      assert.equal(changed.id, created.id);
      assert.deepEqual(
        [
          changed.image_focal_x,
          changed.image_focal_y,
          changed.desktop_focal_x,
          changed.desktop_focal_y,
        ],
        [20, 80, 10, 30],
      );
      assert.equal(changed.product_id, productId);
      assert.equal(changed.is_enabled, true);
      assert.equal(changed.sort_order, created.sort_order, "editing keeps the position");
    }
  });

  test("nobody in the dashboard can delete a banner", async () => {
    await seed([{}]);
    await actors.admin.client.from("cms_section_banners").delete().neq("sort_order", -1);
    const [{ n }] = await sql`select count(*)::int as n from public.cms_section_banners`;
    assert.equal(n, 1);
  });

  test("every staff change is written to the audit log", async () => {
    const banner = await save(actors.admin.client);
    await rpc(actors.admin.client, "set_cms_section_banner_enabled", {
      p_banner_id: banner.id,
      p_is_enabled: true,
    });
    const log = await sql`
      select action, actor_email from public.cms_audit_log
      where entity_type = 'section_banner' and entity_id = ${banner.id} order by created_at, id`;
    assert.deepEqual(log.map((row) => row.action).sort(), ["create", "enable"]);
    assert.ok(log.every((row) => row.actor_email === actors.admin.email));
  });
});

describe("rules the database enforces", () => {
  const editor = () => actors.editor.client;

  test("a banner cannot be enabled without a mobile image", async () => {
    const needsImage = /cms_section_banners_enabled_needs_image/;
    const banner = await save(editor(), { p_image_url: null });
    await rejects(
      editor(),
      "set_cms_section_banner_enabled",
      { p_banner_id: banner.id, p_is_enabled: true },
      needsImage,
    );
    await rejects(
      editor(),
      "save_cms_section_banner",
      draft({ p_banner_id: banner.id, p_image_url: "   ", p_is_enabled: true }),
      needsImage,
    );
    const desktopOnly = draft({
      p_banner_id: banner.id,
      p_image_url: null,
      p_desktop_image_url: IMAGE,
      p_is_enabled: true,
    });
    await rejects(editor(), "save_cms_section_banner", desktopOnly, needsImage);
    const direct = await editor()
      .from("cms_section_banners")
      .update({ is_enabled: true })
      .eq("id", banner.id);
    assert.match(direct.error?.message ?? "", needsImage);
  });

  test("an end date that is not after the start date is rejected", async () => {
    const start = "2027-01-10T10:00:00Z";
    for (const end of ["2027-01-09T10:00:00Z", start]) {
      await rejects(
        editor(),
        "save_cms_section_banner",
        draft({ p_starts_at: start, p_ends_at: end }),
        /cms_section_banners_schedule/,
      );
    }
    const open = await save(editor(), { p_ends_at: "2027-01-09T10:00:00Z" });
    assert.equal(open.starts_at, null, "one date alone is allowed");
  });

  test("a section has one banner, and a brand and a category may share a slug", async () => {
    await save(editor());
    await rejects(editor(), "save_cms_section_banner", draft(), /cms_section_banners_section_key/);
    await sql`insert into public.cms_section_banners (section_type, section_slug)
      values ('category', ${sections[0]})`;
  });

  test("deals only accepts the fixed slot and cannot be duplicated", async () => {
    const slot = { p_section_type: "deals", p_section_slug: "deals" };
    const banner = await save(editor(), slot);
    assert.equal(banner.section_type, "deals");
    await rejects(editor(), "save_cms_section_banner", draft(slot), /cms_section_banners_section_key/);
    await rejects(editor(), "save_cms_section_banner", draft({ p_section_type: "deals" }), /section_not_found/);
  });

  test("brand and category banners require existing sections", async () => {
    await rejects(
      editor(),
      "save_cms_section_banner",
      draft({ p_section_slug: slug("missing") }),
      /section_not_found/,
    );
    await rejects(
      editor(),
      "save_cms_section_banner",
      draft({ p_section_type: "category" }),
      /section_not_found/,
    );
    await rejects(
      editor(),
      "save_cms_section_banner",
      draft({ p_section_type: "collection" }),
      /section_not_found/,
    );
    const category = await save(editor(), {
      p_section_type: "category",
      p_section_slug: slug("category"),
    });
    assert.equal(category.section_type, "category");
  });

  test("a focal point stays inside the image and an image is a web address", async () => {
    await rejects(
      editor(),
      "save_cms_section_banner",
      draft({ p_image_focal_x: 101 }),
      /cms_section_banners_focal/,
    );
    await rejects(
      editor(),
      "save_cms_section_banner",
      draft({ p_image_url: "javascript:alert(1)" }),
      /cms_section_banners_image_url/,
    );
  });

  test("deleting a linked product keeps the banner without a product", async () => {
    const [product] = await sql`
      insert into public.store_products (title, handle, status)
      values ('Temporary', ${slug("temporary")}, 'active') returning id`;
    const banner = await save(editor(), { p_product_id: product.id });
    // The catalog audit trigger refuses hard deletes today; step around it here
    // to prove the foreign key itself, then roll everything back.
    let row;
    await undone(async (tx) => {
      await tx`alter table public.store_products disable trigger store_products_catalog_audit`;
      await tx`delete from public.store_products where id = ${product.id}`;
      [row] = await tx`
        select product_id from public.cms_section_banners where id = ${banner.id}`;
    });
    assert.deepEqual({ ...row }, { product_id: null });
  });

  test("a missing banner is reported, not ignored", async () => {
    const missing = "00000000-0000-4000-8000-000000000000";
    await rejects(
      editor(),
      "save_cms_section_banner",
      draft({ p_banner_id: missing }),
      /section_banner_not_found/,
    );
    await rejects(
      editor(),
      "set_cms_section_banner_enabled",
      { p_banner_id: missing, p_is_enabled: false },
      /section_banner_not_found/,
    );
  });
});

describe("ordering", () => {
  test("a new banner goes last and a new order is saved as a whole", async () => {
    const created = [];
    for (const value of sections.slice(0, 3)) {
      created.push(await save(actors.editor.client, { p_section_slug: value, p_is_enabled: true }));
    }
    assert.deepEqual(
      created.map((row) => row.sort_order),
      [0, 1, 2],
    );
    const [a, b, c] = created.map((row) => row.id);
    await rpc(actors.editor.client, "reorder_cms_section_banners", { p_ids: [c, a, b] });
    assert.deepEqual(await visibleSlugs(anon), [sections[2], sections[0], sections[1]]);
  });

  test("an outdated or repeated list is rejected and changes nothing", async () => {
    await seed([{}, {}, {}]);
    const ids = (await sql`select id from public.cms_section_banners order by sort_order`).map(
      (row) => row.id,
    );
    for (const list of [ids.slice(0, 2), [ids[0], ids[0], ids[1]], [...ids, ids[0]], []]) {
      await rejects(
        actors.editor.client,
        "reorder_cms_section_banners",
        { p_ids: list },
        /section_banners_changed/,
      );
    }
    assert.deepEqual(await visibleSlugs(anon), sections.slice(0, 3));
  });
});

describe("neighbouring features", () => {
  test("the migration needs no helper that production does not have", async () => {
    // The early CMS files of this repository never ran there, so this function is missing.
    const migration = readFileSync(
      new URL("../supabase/migrations/20261224195835_section_banners.sql", import.meta.url),
      "utf8",
    );
    let touched;
    await undone(async (tx) => {
      await tx`drop table public.cms_section_banners cascade`;
      await tx`drop function public.touch_updated_at() cascade`;
      await tx.unsafe(migration).simple();
      await tx`insert into public.cms_section_banners (section_type, section_slug, updated_at)
        values ('brand', ${sections[0]}, '2020-01-01')`;
      [touched] = await tx`update public.cms_section_banners set sort_order = 1
        returning updated_at > '2020-01-02' as now`;
    });
    assert.deepEqual({ ...touched }, { now: true });
  });

  test("an image used by a banner cannot be deleted from the media library", async () => {
    const paths = ["mobile", "desktop"].map((name) => `${prefix}/${name}.webp`);
    const url = (path) => `https://media.example.test/storage/v1/object/public/cms-media/${path}`;
    const assets = [];
    for (const path of paths) {
      assets.push(
        (
          await sql`insert into public.cms_media_assets (bucket_id, object_path, file_name)
            values ('cms-media', ${path}, ${path.split("/")[1]}) returning id`
        )[0],
      );
    }
    const banner = await save(actors.admin.client, {
      p_image_url: url(paths[0]),
      p_desktop_image_url: url(paths[1]),
    });
    const remove = (asset) =>
      actors.admin.client.from("cms_media_assets").delete().eq("id", asset.id).select("id");
    for (const asset of assets) {
      const usage = await rpc(actors.admin.client, "get_dashboard_media_usage", {
        p_asset_id: asset.id,
      });
      assert.deepEqual(usage, [{ source: "cms_section_banners", record_id: banner.id }]);
      assert.match((await remove(asset)).error?.message ?? "", /media_asset_in_use/);
    }
    await sql`delete from public.cms_section_banners`;
    for (const asset of assets) {
      assert.deepEqual((await remove(asset)).data, [{ id: asset.id }], "a free image can go");
    }
  });

  test("the hero table stays closed to direct visitor reads", async () => {
    const { error } = await anon.from("cms_hero_slides").select("id");
    assert.equal(error?.code, "42501");
  });
});
