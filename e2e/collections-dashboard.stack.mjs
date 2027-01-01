// The Collections pages in a real browser against the LOCAL stack: the whole
// workflow of staff, two people at once, lost connections, and every width in
// both directions, light and dark.
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:collections
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import sharp from "sharp";

import { BASE_URL, customerPage, snap, startCareUi } from "./care/ui-harness.mjs";
import { dashboardRole, elevateToAal2, prefix, service, signedInUser, sql } from "./care/stack.mjs";

const REST = "**/rest/v1/rpc";
const PICTURE = `${BASE_URL}/collection-fixture.png`;
const TALL_PICTURE = `${BASE_URL}/collection-fixture-tall.png`;
const ui = {};
const actors = {};
let picture;
let tallPicture;
let products;
let brand;
let category;

const slug = (name) => `${prefix}-${name}`.toLowerCase();
const label = (name) => `${name} ${prefix}`;
/** The address the page makes from a title. */
const addressOf = (name) => `${name}-${prefix}`.toLowerCase();
const number = (index) => String(index + 1).padStart(2, "0");
// The search takes the words one by one. "m" is in no random prefix and in no
// barcode, so "m05" finds one product whatever the other digits are.
const productName = (index) => `Phone m${number(index)} ${prefix}`;

const one = async (id) => (await sql`select * from public.store_collections where id = ${id}`)[0];
const byHandle = async (handle) =>
  (await sql`select * from public.store_collections where handle = ${handle}`)[0];
const members = async (id) =>
  (
    await sql`select product_id from public.store_collection_products
      where collection_id = ${id} order by sort_order, product_id`
  ).map((row) => row.product_id);

async function collection(name, { count = 0, ...fields } = {}) {
  const [row] = await sql`insert into public.store_collections ${sql({
    title: label(name),
    title_ar: `مجموعة ${name}`,
    handle: slug(name),
    ...fields,
    sort_order: sql`(select coalesce(max(sort_order), -1) + 1 from public.store_collections)`,
  })} returning *`;
  if (count) {
    await sql`insert into public.store_collection_products ${sql(
      products
        .slice(0, count)
        .map((product_id, sort_order) => ({ collection_id: row.id, product_id, sort_order })),
    )}`;
  }
  return row;
}

async function open(
  path = "",
  { as = "admin", lang = "en", theme = "light", phone = false, ready } = {},
) {
  const { data } = await actors[as].client.auth.getSession();
  const context = await ui.browser.newContext(
    phone
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 1000 } },
  );
  await context.addInitScript(
    ({ session, lang, theme }) => {
      sessionStorage.setItem("sb-localhost-auth-token", JSON.stringify(session));
      localStorage.setItem("spacecall-language", lang);
      localStorage.setItem("spacecall-dashboard-theme", theme);
    },
    { session: data.session, lang, theme },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.failures = [];
  page.on("pageerror", (error) => page.failures.push(error.message));
  const image = { contentType: "image/png", body: picture };
  await page.route("**/collection-fixture.png", (route) => route.fulfill(image));
  await page.route("**/collection-fixture-tall.png", (route) =>
    route.fulfill({ ...image, body: tallPicture }),
  );
  await page.route("**/storage/v1/object/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill(image)
      : route.fulfill({ json: { Id: "object", Key: "cms-media/object" } }),
  );
  // Unread messages of another suite put an alert over the last row.
  await page.route(/\/rpc\/support_inbox/, (route) => route.fulfill({ json: [] }));
  await page.goto(`${BASE_URL}/dashboard/collections${path}`, { waitUntil: "domcontentloaded" });
  await page
    .locator(ready ?? (path ? "#collection-form" : "[data-collection]"))
    .first()
    .waitFor({ state: "attached", timeout: 90_000 });
  return page;
}
const close = async (page) => {
  assert.deepEqual(page.failures, []);
  await page.context().close();
};

const main = (page) => page.locator("#dashboard-main");
const save = (page) => main(page).getByRole("button", { name: "Save", exact: true }).first();
const field = (page, name) => page.locator(`[data-field="${name}"] :is(input, textarea)`);
const problem = (page, name) => page.locator(`[data-field="${name}"] [role=alert]`);
const said = (page, text) => page.getByText(text).first().waitFor();
/** The page confirms a save only when nothing is left to save. */
const saved = async (page) => {
  await said(page, "Collection saved.");
  await page.getByText("Unsaved collection changes").waitFor({ state: "detached" });
};
const row = (page, id) => page.locator(`[data-collection="${id}"]`);
const productRow = (page, index) => page.locator(`[data-product="${products[index]}"]`);
/** Scrolls the row away from the messages at the edge of the window, as a person would. */
const reach = async (page, index) => {
  const target = productRow(page, index);
  await target.evaluate((element) => element.scrollIntoView({ block: "center" }));
  return target;
};
/** The products on screen, as numbers of `products`. */
const shown = (page) =>
  page
    .locator("[data-product]")
    .evaluateAll((rows) => rows.map((item) => item.dataset.product))
    .then((ids) => ids.map((id) => products.indexOf(id)));
async function showsProducts(page, expected) {
  const deadline = Date.now() + 15_000;
  let now;
  do {
    now = await shown(page);
    if (JSON.stringify(now) === JSON.stringify(expected)) return;
    await page.waitForTimeout(100);
  } while (Date.now() < deadline);
  assert.deepEqual(now, expected);
}
const focused = (page) =>
  page.evaluate(() => ({
    action: document.activeElement?.dataset.action ?? null,
    row:
      document.activeElement?.closest("[data-product], [data-collection]")?.dataset.product ??
      document.activeElement?.closest("[data-collection]")?.dataset.collection ??
      null,
  }));
async function focusIs(page, expected) {
  await page
    .waitForFunction(
      ({ action, row }) => {
        const active = document.activeElement;
        const item = active?.closest("[data-product], [data-collection]");
        return (
          active?.dataset.action === action &&
          (item?.dataset.product ?? item?.dataset.collection) === row
        );
      },
      expected,
      { timeout: 10_000 },
    )
    .catch(async () => assert.deepEqual(await focused(page), expected));
}
const focusedField = (page, name) =>
  page.waitForFunction(
    (name) => document.activeElement?.closest("[data-field]")?.dataset.field === name,
    name,
  );
const productsTab = (page) => page.getByRole("tab", { name: /^Products/ }).click();
const range = (from, to) => Array.from({ length: to - from }, (_, index) => from + index);

/** The database stores the change, the browser never hears about it. */
async function loseAnswer(page, name, times = 1) {
  let left = times;
  await page.route(`${REST}/${name}`, async (route) => {
    if (left <= 0) return route.fallback();
    left -= 1;
    await route.fetch();
    return route.abort("connectionreset");
  });
}
/** A phone on a weak network: every request takes this much longer. */
const slow = (page, name, ms = 700) =>
  page.route(`${REST}/${name}`, async (route) => {
    await new Promise((done) => setTimeout(done, ms));
    return route.fallback();
  });
async function cut(page, name) {
  const pattern = `${REST}/${name}`;
  await page.route(pattern, (route) => route.abort("connectionreset"));
  return () => page.unroute(pattern);
}

before(async () => {
  for (const [name, role] of [
    ["admin", "admin"],
    ["editor", "editor"],
  ]) {
    actors[name] = await signedInUser(`collection-pages-${name}`);
    await dashboardRole(actors[name].user.id, role);
    await elevateToAal2(actors[name].client);
  }
  [brand] = await sql`insert into public.cms_brands (name, slug, is_visible, sort_order)
    values (${label("Brand")}, ${slug("brand")}, true, 900) returning id`;
  [category] = await sql`insert into public.store_categories (name, slug)
    values (${label("Category")}, ${slug("category")}) returning id`;
  const rows = Array.from({ length: 60 }, (_, index) => ({
    id: randomUUID(),
    title: productName(index),
    title_ar: `هاتف m${number(index)} ${prefix}`,
    handle: slug(`phone-${number(index)}`),
    status: index === 58 ? "draft" : "active",
    base_price: 100 + index,
    currency: "USD",
    stock_quantity: index === 59 ? 0 : 5,
    track_inventory: true,
    sku: `${prefix}-SKU-${number(index)}`,
    barcode: `77${Date.now().toString().slice(-8)}${number(index)}`,
    brand_id: index < 3 ? brand.id : null,
    category_id: index >= 55 ? category.id : null,
  }));
  await sql`insert into public.store_products ${sql(rows)}`;
  products = rows.map((item) => item.id);
  products.rows = rows;
  const draw = (width, height) =>
    sharp({ create: { width, height, channels: 3, background: "#3b6ea5" } })
      .png()
      .toBuffer();
  [picture, tallPicture] = [await draw(1200, 900), await draw(600, 1200)];
  await sql`insert into public.cms_media_assets (object_path, file_name, mime_type, size_bytes)
    values (${`${prefix}/shelf.png`}, ${`${prefix}-shelf.png`}, 'image/png', 1200)`;
  Object.assign(ui, await startCareUi());
});

const cleanCollections = () =>
  sql.begin(async (tx) => {
    await tx`set local session_replication_role = replica`;
    await tx`delete from public.store_collection_products where collection_id in
      (select id from public.store_collections where handle like ${`%${prefix}%`.toLowerCase()})`;
    await tx`delete from public.store_collections where handle like ${`%${prefix}%`.toLowerCase()}`;
  });
beforeEach(cleanCollections);

after(async () => {
  try {
    await ui.close?.();
    await cleanCollections();
    await sql.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`delete from public.cms_media_assets where object_path like ${`${prefix}/%`}`;
      await tx`delete from public.store_products where handle like ${`${prefix}%`.toLowerCase()}`;
    });
    await sql`delete from public.cms_brands where id = ${brand.id}`;
    await sql`delete from public.store_categories where id = ${category.id}`;
    for (const actor of Object.values(actors)) await service.auth.admin.deleteUser(actor.user.id);
  } finally {
    await sql.end();
  }
});

test("from an empty form to the store and back: create, fill, order, publish, delete", async () => {
  await collection("Neighbour");
  const page = await open();

  // Create, with the mistakes staff make.
  await page.getByRole("button", { name: "New collection" }).click();
  const dialog = page.getByRole("dialog", { name: "Create collection" });
  const create = dialog.getByRole("button", { name: "Create collection" });
  assert.equal(await dialog.getByRole("alert").count(), 0, "nothing is wrong before typing");
  await create.click();
  await problem(page, "title").getByText("Enter a title with at least two characters.").waitFor();
  await focusedField(page, "title");

  await field(page, "title").fill(label("Travel"));
  assert.equal(
    await field(page, "handle").inputValue(),
    addressOf("travel"),
    "the address follows",
  );
  await field(page, "titleAr").fill("سفر وتنقّل");
  await field(page, "handle").fill(slug("neighbour"));
  await create.click();
  await problem(page, "handle").getByText("Another collection already uses this handle.").waitFor();
  await focusedField(page, "handle");
  await field(page, "handle").fill(slug("travel"));
  await field(page, "description").fill("x".repeat(5001));
  await create.click();
  await problem(page, "description").getByText("Use up to 5000 characters.").waitFor();
  await focusedField(page, "description");
  assert.equal((await field(page, "description").inputValue()).length, 5001, "never cut");
  await field(page, "description").fill("Everything for a long flight.");
  await field(page, "imageUrl").fill("not an address");
  await create.click();
  await problem(page, "imageUrl").getByText("starts with https://").waitFor();
  await focusedField(page, "imageUrl");
  assert.equal(await byHandle(slug("travel")), undefined, "nothing was sent so far");

  // The picture comes from the media library.
  await dialog.getByRole("button", { name: "Select from library" }).click();
  await page
    .getByRole("dialog", { name: "Media library" })
    .getByText(`${prefix}-shelf.png`)
    .click();
  const picked = await field(page, "imageUrl").inputValue();
  assert.ok(picked.endsWith(`/cms-media/${prefix}/shelf.png`), picked);
  await page.locator('[data-image-state="ready"]').waitFor();
  await dialog.getByRole("switch", { name: "Featured" }).click();
  await snap(page, "collections-create");
  await create.click();

  // The editor opens with what the database stored.
  await page.locator("#collection-form").waitFor();
  const created = await byHandle(slug("travel"));
  assert.ok(page.url().endsWith(`/dashboard/collections/${created.id}`));
  assert.deepEqual(
    [created.title, created.title_ar, created.image_url, created.is_active, created.is_featured],
    [label("Travel"), "سفر وتنقّل", picked, true, true],
  );

  // Search listing: the counter, the preview and the text the store writes itself.
  const preview = page.locator(".sc-col-serp-result");
  assert.match(await preview.innerText(), /Lebanon/);
  await field(page, "seoTitle").fill("Travel gear");
  await field(page, "seoDescription").fill("Adapters, chargers and bags.");
  await preview.getByText("Adapters, chargers and bags.").waitFor();
  assert.match(
    await page.locator('[data-field="seoTitle"] .sc-col-count').innerText(),
    /^11 \/ 60/,
  );
  await said(page, "Unsaved collection changes");
  await save(page).click();
  await saved(page);

  // Products: by title, Arabic title, SKU and barcode; ticks survive each new search.
  await productsTab(page);
  await said(page, "No products in this collection.");
  await main(page).getByRole("button", { name: "Add products" }).click();
  const picker = page.getByRole("dialog", { name: "Add products" });
  const find = picker.getByRole("searchbox");
  for (const [words, index] of [
    [productName(4), 4],
    [products.rows[7].title_ar, 7],
    [products.rows[11].sku, 11],
    [products.rows[20].barcode, 20],
  ]) {
    await find.fill(words);
    await picker.getByRole("status").getByText("1 product", { exact: true }).waitFor();
    await picker.getByRole("checkbox", { name: productName(index) }).check();
  }
  await picker.getByRole("button", { name: "Add 4 products" }).click();
  await said(page, "4 products added to the collection.");
  await picker.waitFor({ state: "detached" });
  await showsProducts(page, [4, 7, 11, 20]);
  assert.deepEqual(
    await members(created.id),
    [4, 7, 11, 20].map((index) => products[index]),
  );

  // Order with the keyboard; the focus stays on the row that moves.
  await productRow(page, 11).locator('[data-action="up"]').focus();
  await page.keyboard.press("Enter");
  await showsProducts(page, [4, 11, 7, 20]);
  await focusIs(page, { action: "up", row: products[11] });
  await page.keyboard.press("Enter");
  await showsProducts(page, [11, 4, 7, 20]);
  await said(page, `${productName(11)} is now number 1.`);
  await productRow(page, 7).locator('[data-action="remove"]').click();
  await showsProducts(page, [11, 4, 20]);
  await focusIs(page, { action: "remove", row: products[20] });

  // Everything is there after a reload.
  await page.reload();
  await showsProducts(page, [11, 4, 20]);
  await page.getByRole("tab", { name: "Collection details" }).click();
  assert.equal(await field(page, "titleAr").inputValue(), "سفر وتنقّل");
  assert.equal(await field(page, "seoTitle").inputValue(), "Travel gear");

  // The store shows it, in Arabic too, in this order.
  const link = main(page).getByRole("link", { name: "Open in store" });
  assert.equal(await link.getAttribute("href"), `/collections/${slug("travel")}`);
  const store = await customerPage(ui.browser, null, { lang: "ar" });
  await store.goto(`${BASE_URL}/collections/${slug("travel")}`);
  await store.getByRole("heading", { level: 1, name: "سفر وتنقّل" }).waitFor({ timeout: 90_000 });
  const inStore = () =>
    store
      .locator("main a[href*='/product/']")
      .evaluateAll((links) => [...new Set(links.map((item) => item.getAttribute("href")))]);
  await store.locator("main a[href*='/product/']").first().waitFor();
  assert.deepEqual(
    (await inStore()).map((href) => href.split("/").pop()),
    [11, 4, 20].map((index) => products.rows[index].handle),
  );

  // A draft has no page in the store.
  await page.getByRole("switch", { name: "Active" }).click();
  await page.getByRole("switch", { name: "Featured" }).click();
  await save(page).click();
  await main(page).getByText("Draft", { exact: true }).waitFor();
  const hidden = await one(created.id);
  assert.deepEqual([hidden.is_active, hidden.is_featured], [false, false]);
  assert.equal(
    await main(page)
      .getByRole("button", { name: /Open in store/ })
      .getAttribute("aria-disabled"),
    "true",
  );
  await store.context().close();

  // Delete asks first.
  await main(page).getByRole("button", { name: "Delete", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: `Delete "${label("Travel")}"?` });
  await confirm.getByRole("button", { name: "Cancel" }).click();
  assert.ok(await one(created.id));
  await main(page).getByRole("button", { name: "Delete", exact: true }).click();
  await confirm.getByRole("button", { name: "Delete collection" }).click();
  await page.waitForURL("**/dashboard/collections");
  await said(page, "Collection deleted.");
  assert.equal(await one(created.id), undefined);
  assert.equal(
    (await sql`select count(*)::int as n from public.store_products where id = any(${products})`)[0]
      .n,
    60,
    "the products stay",
  );
  await close(page);
});

describe("the Collections page of the store", () => {
  const shot = (name) => `${BASE_URL}/storage/v1/object/${name}.png`;
  const tile = (page, item) => page.locator(`main a[href="/collections/${item.handle}"]`);
  const wantsPictures = (url) => decodeURIComponent(url).includes("store_product_images");
  const shopper = async (options) => {
    const page = await customerPage(ui.browser, null, options);
    page.setDefaultTimeout(20_000);
    page.failures = [];
    page.on("pageerror", (error) => page.failures.push(error.message));
    await page.route(/collection-fixture|\/storage\/v1\/object\//, (route) =>
      route.request().url().includes("broken")
        ? route.fulfill({ status: 404, body: "" })
        : route.fulfill({ contentType: "image/png", body: tallPicture }),
    );
    return page;
  };
  const link = (item, indexes) =>
    sql`insert into public.store_collection_products ${sql(
      indexes.map((index, sort_order) => ({
        collection_id: item.id,
        product_id: products[index],
        sort_order,
      })),
    )}`;
  let borrowed, own, drafted, full, empty;

  beforeEach(async () => {
    const image = { thumbnail_url: null, sort_order: 0, is_primary: true };
    // Number 0 has no picture, number 58 is a draft.
    await sql`insert into public.store_product_images ${sql([
      { ...image, product_id: products[2], url: shot("other"), is_primary: false },
      {
        ...image,
        product_id: products[2],
        url: shot("main"),
        thumbnail_url: shot("small"),
        sort_order: 1,
      },
      { ...image, product_id: products[3], url: shot("full"), thumbnail_url: shot("broken") },
      { ...image, product_id: products[58], url: shot("draft") },
    ])}`;
    borrowed = await collection("Borrowed");
    own = await collection("Own", { image_url: PICTURE });
    drafted = await collection("Drafted");
    full = await collection("Full");
    empty = await collection("Nothing");
    await link(borrowed, [0, 2, 3]);
    await link(own, [2]);
    await link(drafted, [58, 2]);
    await link(full, [3]);
  });
  afterEach(() => sql`delete from public.store_product_images where product_id = any(${products})`);

  test("shows the collection's own picture, else the first one of its products", async () => {
    for (const options of [{ lang: "en" }, { lang: "ar", mobile: true }]) {
      const page = await shopper(options);
      await page.goto(`${BASE_URL}/collections`, { waitUntil: "domcontentloaded" });
      for (const [item, src] of [
        [borrowed, shot("small")],
        [own, PICTURE],
        [drafted, shot("small")],
        // Its small picture is gone, so the full one takes its place.
        [full, shot("full")],
      ]) {
        const image = tile(page, item).locator(`img[src="${src}"]`);
        await image.scrollIntoViewIfNeeded({ timeout: 90_000 });
        await image.evaluate((node) => node.decode());
        assert.equal(await tile(page, item).locator("img").count(), 1, item.title);
        // Tall as it is, the picture stays inside its tile.
        const [inner, outer] = [await image.boundingBox(), await tile(page, item).boundingBox()];
        assert.ok(inner.height < outer.height && inner.width <= outer.width, item.title);
      }
      assert.equal(await tile(page, empty).locator("img").count(), 0);
      assert.equal(await tile(page, empty).locator("svg").count(), 1);
      const wide = () => document.documentElement.scrollWidth - innerWidth;
      assert.ok((await page.evaluate(wide)) <= 0);
      await snap(page, `store-collections-${options.lang}`);
      await close(page);
    }
  });

  test("sends the pictures with the page, and asks for them on no other page", async () => {
    const html = await (await fetch(`${BASE_URL}/collections`)).text();
    assert.ok(html.includes(`src="${shot("small")}"`));

    const page = await shopper();
    const asked = [];
    await page.route(
      (url) => url.pathname.endsWith("/store_collections") && wantsPictures(url.href),
      (route) => {
        asked.push(route.request().url());
        return route.abort("connectionreset");
      },
    );
    // The pictures of the server stay: the browser neither drops nor asks for them.
    await page.goto(`${BASE_URL}/collections`, { waitUntil: "networkidle" });
    assert.equal(await tile(page, borrowed).locator(`img[src="${shot("small")}"]`).count(), 1);
    await page.goto(`${BASE_URL}/about`, { waitUntil: "networkidle" });
    assert.deepEqual(asked, []);

    // Without the pictures the page still lists every collection.
    await page.locator('header a[href="/collections"]').first().click();
    await tile(page, own).locator("img").waitFor();
    await tile(page, borrowed).locator("svg").waitFor();
    assert.ok(asked.length);
    assert.equal(await page.locator(`main a[href*="${prefix.toLowerCase()}"]`).count(), 5);
    await close(page);
  });
});

describe("products of a collection", () => {
  test("the picker filters, pages, and never offers a product twice", async () => {
    const { id } = await collection("Picker", { count: 2 });
    const page = await open(`/${id}#add-products`);
    const picker = page.getByRole("dialog", { name: "Add products" });
    const total = (text) =>
      picker.locator(".sc-col-picker-total").getByText(text, { exact: true }).waitFor();
    assert.equal(new URL(page.url()).hash, "", "a reload does not open the picker again");
    await picker.getByRole("searchbox").fill(prefix);
    await total("60 products");
    const added = picker.getByRole("checkbox", { name: productName(0) });
    assert.deepEqual([await added.isChecked(), await added.isDisabled()], [true, true]);
    assert.equal(await picker.getByText("In this collection", { exact: true }).count(), 2);

    await picker.getByLabel("Hide products already added").check();
    await total("58 products");
    await picker.getByLabel("Brand").selectOption({ label: label("Brand") });
    await total("1 product");
    await picker.getByLabel("Brand").selectOption("");
    await picker.getByLabel("Category").selectOption({ label: label("Category") });
    await total("5 products");
    await picker.getByLabel("Status").selectOption("draft");
    await total("1 product");
    await picker.getByRole("searchbox").fill("nothing like this");
    await picker.getByText("No available products match.").waitFor();
    await picker.getByRole("button", { name: "Clear filters" }).click();

    // A whole page, then the next one: one request adds both.
    await picker.getByRole("searchbox").fill(prefix);
    await total("60 products");
    await picker.getByLabel("Select this page").check();
    await picker.getByText("23 selected").waitFor();
    await picker.getByRole("button", { name: "Next" }).click();
    await picker.getByText("Showing 26–50 of 60").waitFor();
    await picker.getByRole("checkbox", { name: productName(30) }).check();
    await picker.getByRole("button", { name: "Add 24 products" }).click();
    await said(page, "24 products added to the collection.");
    assert.deepEqual(await members(id), [...products.slice(0, 25), products[30]]);
    await page.getByRole("tab", { name: "Products 26" }).waitFor();
    await close(page);
  });

  test("a long collection is paged, searched, placed and undone", async () => {
    const { id } = await collection("Long", { count: 51 });
    const page = await open(`/${id}?tab=products`);
    await showsProducts(page, range(0, 25));
    const menu = async (index, item) => {
      const target = await reach(page, index);
      await target.getByRole("button", { name: /^More actions/ }).click();
      await page.getByRole("menuitem", { name: item }).click();
      // It fades out first; a press on the same button before that is lost.
      await page.getByRole("menu").waitFor({ state: "detached" });
    };

    // To a place on another page, then back with Undo.
    await menu(2, "Move to position…");
    const place = page.getByRole("dialog", { name: "Move to position" });
    await place.getByRole("spinbutton").fill("52");
    assert.equal(await place.getByRole("button", { name: "Move product" }).isDisabled(), true);
    await place.getByRole("spinbutton").fill("40");
    await place.getByRole("button", { name: "Move product" }).click();
    await said(page, `${productName(2)} is now number 40.`);
    assert.equal((await members(id)).indexOf(products[2]), 39);
    await showsProducts(page, [0, 1, ...range(3, 26)]);
    await main(page).getByRole("button", { name: "Undo" }).click();
    await said(page, "Change undone.");
    assert.deepEqual(await members(id), products.slice(0, 51));
    await showsProducts(page, range(0, 25));

    await menu(24, "Move to the top");
    await showsProducts(page, [24, ...range(0, 24)]);
    await menu(24, "Move to the end");
    await showsProducts(page, [...range(0, 24), 25]);
    assert.equal((await members(id)).at(-1), products[24]);

    // Down from the last row of a page moves it to the next page.
    await (await reach(page, 25)).locator('[data-action="down"]').click();
    await showsProducts(page, [...range(0, 24), 26]);
    assert.deepEqual(
      (await members(id)).slice(23, 27),
      [23, 26, 25, 27].map((index) => products[index]),
    );

    // Search keeps the real places and does not offer a step that would mislead.
    await main(page).getByRole("searchbox").fill(products.rows[40].sku);
    await showsProducts(page, [40]);
    const places = await members(id);
    assert.match(
      await productRow(page, 40).locator(".sc-col-row-place").innerText(),
      new RegExp(`${places.indexOf(products[40]) + 1}$`),
    );
    assert.equal(
      await productRow(page, 40).locator('[data-action="up"]').getAttribute("aria-disabled"),
      "true",
    );
    await main(page).getByRole("searchbox").fill("");
    await showsProducts(page, [...range(0, 24), 26]);

    // The last page goes away with its last product; the page before it is shown.
    await main(page).getByRole("button", { name: "Next" }).click();
    await page.getByText("Showing 26–50 of 51").waitFor();
    await main(page).getByRole("button", { name: "Next" }).click();
    await showsProducts(page, [24]);
    await productRow(page, 24).locator('[data-action="remove"]').click();
    await page.getByText("Showing 26–50 of 50").waitFor();
    assert.equal((await members(id)).length, 50);

    // Several at once, across the page, with Undo from the message. The first
    // Undo's message must be gone, or it would answer for this one too early.
    await page.getByText("Change undone.").first().waitFor({ state: "detached" });
    await main(page).getByLabel("Select this page").check();
    await main(page).getByText("25 selected").waitFor();
    await main(page)
      .getByRole("button", { name: "Remove from collection", exact: true })
      .last()
      .click();
    await said(page, "25 products removed from the collection.");
    assert.equal((await members(id)).length, 25);
    await main(page).getByRole("button", { name: "Undo" }).click();
    await said(page, "Change undone.");
    assert.equal((await members(id)).length, 50);
    await close(page);
  });

  test("a colleague's change is never overwritten", async () => {
    const { id } = await collection("Shared", { count: 4 });
    const page = await open(`/${id}?tab=products`);
    await showsProducts(page, [0, 1, 2, 3]);
    await productRow(page, 3).locator('[data-action="remove"]').click();
    await showsProducts(page, [0, 1, 2]);
    // The colleague adds one before Undo is pressed.
    await actors.editor.client.rpc("add_store_collection_products", {
      p_collection_id: id,
      p_product_ids: [products[9]],
    });
    await main(page).getByRole("button", { name: "Undo" }).click();
    await said(page, "Someone else changed this product list. The latest list is shown now.");
    await showsProducts(page, [0, 1, 2, 9]);

    // And removes the one this page is about to move.
    await actors.admin.client.rpc("remove_store_collection_products", {
      p_collection_id: id,
      p_product_ids: [products[1]],
    });
    await productRow(page, 1).locator('[data-action="up"]').click();
    await said(page, "This product is no longer in the collection. The latest list is shown now.");
    await showsProducts(page, [0, 2, 9]);
    assert.deepEqual(
      await members(id),
      [0, 2, 9].map((index) => products[index]),
    );
    await close(page);
  });

  test("a broken connection never leaves a wrong list on screen", async () => {
    const { id } = await collection("Offline", { count: 3 });
    const page = await open(`/${id}?tab=products`);
    await showsProducts(page, [0, 1, 2]);

    // Nothing arrived: the row goes back.
    const restore = await cut(page, "move_store_collection_product");
    await productRow(page, 2).locator('[data-action="up"]').click();
    await said(page, "The list shows what is saved now.");
    await showsProducts(page, [0, 1, 2]);
    await restore();

    // It was stored and only the answer was lost: asked once more, no error.
    await loseAnswer(page, "move_store_collection_product");
    await productRow(page, 2).locator('[data-action="up"]').click();
    await said(page, `${productName(2)} is now number 2.`);
    await showsProducts(page, [0, 2, 1]);
    assert.deepEqual(
      await members(id),
      [0, 2, 1].map((index) => products[index]),
    );

    // Adding fails: the picker keeps the ticks for the next try, and adds once.
    await main(page).getByRole("button", { name: "Add products" }).click();
    const picker = page.getByRole("dialog", { name: "Add products" });
    await picker.getByRole("searchbox").fill(productName(8));
    await picker.getByRole("checkbox", { name: productName(8) }).check();
    const again = await cut(page, "add_store_collection_products");
    await picker.getByRole("button", { name: "Add 1 product" }).click();
    await picker
      .getByRole("button", { name: "Add 1 product" })
      .and(page.locator(":enabled"))
      .waitFor();
    assert.equal((await members(id)).length, 3);
    await again();
    await loseAnswer(page, "add_store_collection_products");
    await picker.getByRole("button", { name: "Add 1 product" }).click();
    await picker.waitFor({ state: "detached" });
    await showsProducts(page, [0, 2, 1, 8]);
    assert.equal((await members(id)).length, 4);

    // The list itself does not load: say so, and load it on request.
    const list = await cut(page, "search_collection_products");
    await main(page).getByRole("searchbox").fill("Phone");
    await main(page).getByRole("button", { name: "Try again" }).waitFor();
    await list();
    await main(page).getByRole("button", { name: "Try again" }).click();
    await showsProducts(page, [0, 2, 1, 8]);
    await close(page);
  });

  test("on a slow connection every press counts, and undo takes all of them back", async () => {
    const { id } = await collection("Slow", { count: 6 });
    const page = await open(`/${id}?tab=products`);
    await showsProducts(page, range(0, 6));
    await slow(page, "move_store_collection_product");
    const stored = async () => (await members(id)).map((product) => products.indexOf(product));

    // Four presses while the first one is still being saved.
    await productRow(page, 5).locator('[data-action="up"]').focus();
    for (let press = 0; press < 4; press += 1) await page.keyboard.press("Enter");
    await showsProducts(page, [0, 5, 1, 2, 3, 4]);
    await focusIs(page, { action: "up", row: products[5] });
    await said(page, `${productName(5)} is now number 2.`);
    assert.deepEqual(await stored(), [0, 5, 1, 2, 3, 4]);
    await main(page).getByRole("button", { name: "Undo" }).click();
    await said(page, "Change undone.");
    assert.deepEqual(await stored(), range(0, 6));
    await showsProducts(page, range(0, 6));

    // Two products, one after the other.
    await (await reach(page, 0)).locator('[data-action="down"]').click();
    await (await reach(page, 5)).locator('[data-action="up"]').click();
    await showsProducts(page, [1, 0, 2, 3, 5, 4]);
    await said(page, `${productName(5)} is now number 5.`);
    assert.deepEqual(await stored(), [1, 0, 2, 3, 5, 4]);

    // The connection breaks after the first press: the rest is not guessed.
    let answers = 0;
    await page.route(`${REST}/move_store_collection_product`, (route) =>
      ++answers > 1 ? route.abort("connectionreset") : route.fallback(),
    );
    await productRow(page, 4).locator('[data-action="up"]').focus();
    for (let press = 0; press < 3; press += 1) await page.keyboard.press("Enter");
    await said(page, "The list shows what is saved now.");
    await showsProducts(page, [1, 0, 2, 3, 4, 5]);
    assert.deepEqual(await stored(), [1, 0, 2, 3, 4, 5]);
    await close(page);
  });

  test("an editor may add and order; what the database refuses is explained", async () => {
    const { id } = await collection("Roles", { count: 2 });
    const page = await open(`/${id}?tab=products`, { as: "editor" });
    await showsProducts(page, [0, 1]);
    await productRow(page, 1).locator('[data-action="up"]').click();
    await said(page, `${productName(1)} is now number 1.`);
    await productRow(page, 0).locator('[data-action="remove"]').click();
    await said(page, "Only an administrator can remove products from a collection.");
    await showsProducts(page, [1, 0]);
    assert.equal((await members(id)).length, 2);
    await close(page);
  });
});

describe("saving the details", () => {
  test("two people edit at once: both see it, and no text is lost", async () => {
    const { id } = await collection("Together");
    const [mine, theirs] = [await open(`/${id}`), await open(`/${id}`, { as: "editor" })];
    await field(theirs, "titleAr").fill("اسم الزميل");
    await field(theirs, "description").fill("Written by the colleague.");
    await save(theirs).click();
    await saved(theirs);

    await field(mine, "title").fill(label("Mine"));
    await field(mine, "description").fill("Written by me.");
    await save(mine).click();
    const notice = mine.locator(".sc-col-notice");
    await notice.getByText("Someone else saved this collection after you opened it").waitFor();
    const text = await notice.innerText();
    assert.match(text, /They changed: Arabic title, Description\./);
    assert.match(text, /You changed too: Description\./);
    assert.equal((await one(id)).description, "Written by the colleague.", "not overwritten");
    assert.equal(await field(mine, "description").inputValue(), "Written by me.", "not lost");
    await snap(mine, "collections-conflict");

    await notice.getByRole("button", { name: "Keep my edits" }).click();
    assert.equal(await field(mine, "titleAr").inputValue(), "اسم الزميل", "their field is kept");
    await save(mine).click();
    await saved(mine);
    const both = await one(id);
    assert.deepEqual(
      [both.title, both.title_ar, both.description],
      [label("Mine"), "اسم الزميل", "Written by me."],
    );

    // The colleague's page is the old one now; they take the latest.
    await field(theirs, "title").fill("Old page");
    await save(theirs).click();
    await theirs.getByRole("button", { name: "Use their version" }).click();
    assert.equal(await field(theirs, "title").inputValue(), label("Mine"));
    assert.equal(await theirs.getByText("Unsaved collection changes").count(), 0);
    await close(mine);
    await close(theirs);
  });

  test("a lost answer is checked before anything is sent again", async () => {
    const { id, version } = await collection("Lost");
    const page = await open(`/${id}`);
    let sent = 0;
    page.on("request", (request) => {
      if (request.url().endsWith("/rpc/update_store_collection")) sent += 1;
    });

    // Both attempts were stored, no answer came back: the page looks, and knows.
    await loseAnswer(page, "update_store_collection", 2);
    await field(page, "description").fill("Stored without an answer.");
    await save(page).click();
    await saved(page);
    assert.deepEqual([sent, (await one(id)).version], [2, version + 1]);

    // The connection is gone: say it, keep the text, and check first when it is back.
    const restore = await cut(page, "update_store_collection");
    await page.route("**/rest/v1/store_collections*", (route) => route.abort("connectionreset"));
    await field(page, "description").fill("Typed offline.");
    await save(page).click();
    await said(page, "The last save is not confirmed");
    assert.equal(await field(page, "description").inputValue(), "Typed offline.");
    assert.equal((await one(id)).description, "Stored without an answer.");
    await restore();
    await page.unroute("**/rest/v1/store_collections*");
    await save(page).click();
    await page.getByText("The last save is not confirmed").waitFor({ state: "detached" });
    await saved(page);
    assert.equal((await one(id)).description, "Typed offline.");
    await close(page);
  });

  test("a double click saves once, and errors stay beside their field", async () => {
    const taken = await collection("Taken");
    const { id, version } = await collection("Fields");
    const page = await open(`/${id}`);
    await field(page, "description").fill("Once.");
    await save(page).dblclick();
    await saved(page);
    assert.equal((await one(id)).version, version + 1);

    // Too long is shown while typing and refused on save, never cut.
    await field(page, "title").fill("t".repeat(161));
    await field(page, "titleAr").focus();
    await problem(page, "title").getByText("Use up to 160 characters.").waitFor();
    assert.equal(
      await page.locator('[data-field="title"] .sc-col-count').getAttribute("data-over"),
      "true",
    );
    await save(page).click();
    await focusedField(page, "title");
    await field(page, "title").fill(label("Fields"));

    // Only the database knows that a handle is taken.
    await field(page, "handle").fill(taken.handle);
    await said(page, "The current address stops working after you save:");
    await save(page).click();
    await problem(page, "handle")
      .getByText("Another collection already uses this handle.")
      .waitFor();
    assert.equal((await one(id)).handle, slug("fields"));
    await field(page, "handle").fill(slug("renamed"));
    assert.equal(await problem(page, "handle").count(), 0);
    await save(page).click();
    await saved(page);
    assert.equal((await one(id)).handle, slug("renamed"));

    // A picture that does not load is reported, not hidden.
    await page.route("**/missing.png", (route) => route.fulfill({ status: 404 }));
    await field(page, "imageUrl").fill(`${BASE_URL}/missing.png`);
    await page.locator('[data-image-state="failed"]').waitFor();
    await said(page, "This picture did not load");
    await main(page).getByRole("button", { name: "Discard" }).click();
    assert.equal(await field(page, "imageUrl").inputValue(), "");
    await close(page);
  });

  test("leaving with unsaved text asks first", async () => {
    const { id } = await collection("Guard");
    const page = await open(`/${id}`);
    await field(page, "description").fill("Not saved yet.");
    // The other tab of the same collection is not leaving.
    await productsTab(page);
    await said(page, "No products in this collection.");
    await said(page, "Unsaved collection changes");
    await page.getByRole("tab", { name: "Collection details" }).click();
    assert.equal(await field(page, "description").inputValue(), "Not saved yet.");

    const answers = [false, true];
    const questions = [];
    page.on("dialog", (dialog) => {
      questions.push(dialog.message());
      return answers.shift() ? dialog.accept() : dialog.dismiss();
    });
    const leave = main(page).locator(".dashboard-breadcrumb").getByText("Collections");
    await leave.click();
    await page.waitForTimeout(300);
    assert.equal(questions.length, 1);
    assert.equal(await field(page, "description").inputValue(), "Not saved yet.");
    await leave.click();
    await page.waitForURL("**/dashboard/collections");
    assert.equal((await one(id)).description, "");
    await close(page);
  });

  test("a wrong address and a failed load are explained", async () => {
    for (const id of [randomUUID(), "not-an-id"]) {
      const page = await open(`/${id}`, { ready: "text=Collection not found." });
      await page.getByRole("button", { name: "Back to collections" }).click();
      await page.waitForURL("**/dashboard/collections");
      await close(page);
    }
    const { id } = await collection("Reload");
    const page = await open("", { ready: "h1" });
    await page.route("**/rest/v1/store_collections*", (route) => route.abort("connectionreset"));
    await page.goto(`${BASE_URL}/dashboard/collections/${id}`);
    const again = page.getByRole("button", { name: "Try again" });
    await again.waitFor();
    await page.unroute("**/rest/v1/store_collections*");
    await again.click();
    await page.locator("#collection-form").waitFor();
    await close(page);
  });
});

describe("the list", () => {
  test("search, status and unfinished work narrow it; clearing brings it back", async () => {
    const ready = await collection("Ready", { count: 2, image_url: PICTURE, is_featured: true });
    const bare = await collection("Bare", { title_ar: null, is_active: false });
    const page = await open();
    const visible = async (item) => (await row(page, item.id).count()) === 1;
    const search = main(page).getByRole("searchbox");
    await search.fill(prefix);
    await main(page)
      .getByText(/^2 of \d+ shown/)
      .waitFor();
    assert.match(
      await row(page, ready.id).innerText(),
      /مجموعة Ready[\s\S]*2 products[\s\S]*Active/,
    );
    assert.match(await row(page, bare.id).innerText(), /0 products[\s\S]*Draft/);

    for (const [name, group, expected] of [
      [/^Active/, "tab", [true, false]],
      [/^Draft/, "tab", [false, true]],
      [/^Featured/, "tab", [true, false]],
      [/^All collections/, "tab", [true, true]],
    ]) {
      await main(page)
        .getByRole(group, { name })
        .or(main(page).getByRole("button", { name }))
        .first()
        .click();
      assert.deepEqual([await visible(ready), await visible(bare)], expected, String(name));
    }
    for (const name of [/^No products/, /^No Arabic title/, /^No own image/]) {
      const chip = main(page).getByRole("button", { name });
      await chip.click();
      assert.deepEqual([await visible(ready), await visible(bare)], [false, true], String(name));
      await chip.click();
    }
    // The view is in the address, so it survives a reload.
    await main(page)
      .getByRole("button", { name: /^No own image/ })
      .click();
    await page.reload();
    await row(page, bare.id).waitFor();
    assert.equal(await visible(ready), false);
    // The order of a part of the list would be a guess.
    assert.equal(
      await row(page, bare.id).locator('[data-action="up"]').getAttribute("aria-disabled"),
      "true",
    );
    await main(page).getByRole("button", { name: "Clear filters" }).click();
    await row(page, ready.id).waitFor();
    assert.equal(await search.inputValue(), "");
    await close(page);
  });

  test("a collection without its own picture shows the first one its products have", async () => {
    const shot = (name) => `${BASE_URL}/storage/v1/object/${name}.png`;
    // The first product has no picture. The third has three: its main one counts.
    await sql`insert into public.store_product_images ${sql([
      { product_id: products[2], url: shot("other"), sort_order: 0, is_primary: false },
      { product_id: products[2], url: shot("main"), sort_order: 1, is_primary: true },
      { product_id: products[3], url: shot("later"), sort_order: 0, is_primary: true },
    ])}`;
    try {
      const borrowed = await collection("Borrowed", { count: 5 });
      const own = await collection("Own", { count: 5, image_url: PICTURE });
      const none = await collection("None", { count: 2 });
      const empty = await collection("Nothing");
      for (const as of ["admin", "editor"]) {
        const page = await open("", { as });
        const thumb = async (item) => {
          const image = row(page, item.id).locator(".sc-catalog-thumb img");
          return (await image.count()) ? image.getAttribute("src") : null;
        };
        await row(page, borrowed.id).waitFor();
        assert.deepEqual(
          [await thumb(borrowed), await thumb(own), await thumb(none), await thumb(empty)],
          [shot("main"), PICTURE, null, null],
          as,
        );
        // Staff can still find it, to choose a better picture.
        await main(page)
          .getByRole("button", { name: /^No own image/ })
          .click();
        await row(page, own.id).waitFor({ state: "detached" });
        assert.equal(await row(page, borrowed.id).count(), 1);
        await close(page);
      }
    } finally {
      await sql`delete from public.store_product_images where product_id = any(${products})`;
    }
  });

  test("the order is stored, survives a lost answer, and never hides a colleague's change", async () => {
    const [a, b, c] = [await collection("A"), await collection("B"), await collection("C")];
    const page = await open();
    const order = async () =>
      (
        await sql`select id from public.store_collections
          where id = any(${[a.id, b.id, c.id]}) order by sort_order`
      ).map(({ id }) => [a.id, b.id, c.id].indexOf(id));
    const onScreen = () =>
      page
        .locator("[data-collection]")
        .evaluateAll((rows) => rows.map((item) => item.dataset.collection))
        .then((ids) =>
          ids.map((id) => [a.id, b.id, c.id].indexOf(id)).filter((index) => index >= 0),
        );

    await row(page, c.id).locator('[data-action="up"]').focus();
    await page.keyboard.press("Enter");
    await said(page, "Collection order saved.");
    assert.deepEqual(
      [await order(), await onScreen()],
      [
        [0, 2, 1],
        [0, 2, 1],
      ],
    );
    await focusIs(page, { action: "up", row: c.id });

    await loseAnswer(page, "reorder_store_collections", 2);
    await row(page, c.id).locator('[data-action="up"]').click();
    await page.waitForFunction(
      ([first, second]) => {
        const ids = [...document.querySelectorAll("[data-collection]")].map(
          (item) => item.dataset.collection,
        );
        return ids.indexOf(first) < ids.indexOf(second);
      },
      [c.id, a.id],
    );
    await page.getByText("Saving the new order…").waitFor({ state: "detached" });
    assert.deepEqual(
      [await order(), await onScreen()],
      [
        [2, 0, 1],
        [2, 0, 1],
      ],
    );

    // Refused: the list goes back to what is stored.
    const restore = await cut(page, "reorder_store_collections");
    await row(page, b.id).locator('[data-action="up"]').click();
    await said(page, "so this change is not confirmed.");
    await page.getByText("Saving the new order…").waitFor({ state: "detached" });
    assert.deepEqual(
      [await order(), await onScreen()],
      [
        [2, 0, 1],
        [2, 0, 1],
      ],
    );
    await restore();

    // A colleague adds one meanwhile: an order without it is refused.
    const d = await collection("D");
    await row(page, b.id).locator('[data-action="up"]').click();
    await said(page, "Someone else changed the collections. The latest order is shown now.");
    await row(page, d.id).waitFor();
    assert.deepEqual(await order(), [2, 0, 1]);

    await row(page, d.id)
      .getByRole("button", { name: /^More actions/ })
      .click();
    await page.getByRole("menuitem", { name: "Move to the top" }).click();
    await page.waitForFunction(
      (id) => document.querySelector("[data-collection]")?.dataset.collection === id,
      d.id,
    );
    await page.getByText("Saving the new order…").waitFor({ state: "detached" });
    const [first] = await sql`select id from public.store_collections order by sort_order limit 1`;
    assert.equal(first.id, d.id);
    await close(page);
  });

  test("on a slow connection every press counts", async () => {
    const made = [];
    for (const name of ["A", "B", "C", "D"]) made.push((await collection(name)).id);
    const page = await open();
    await slow(page, "reorder_store_collections");
    const stored = async () =>
      (
        await sql`select id from public.store_collections
          where id = any(${made}) order by sort_order`
      ).map(({ id }) => made.indexOf(id));

    await row(page, made[3]).locator('[data-action="up"]').focus();
    for (let press = 0; press < 3; press += 1) await page.keyboard.press("Enter");
    await said(page, "Collection order saved.");
    await page.getByText("Saving the new order…").waitFor({ state: "detached" });
    assert.deepEqual(await stored(), [3, 0, 1, 2]);
    await focusIs(page, { action: "up", row: made[3] });
    assert.deepEqual(
      (
        await page
          .locator("[data-collection]")
          .evaluateAll((rows) => rows.map((item) => item.dataset.collection))
      )
        .map((id) => made.indexOf(id))
        .filter((index) => index >= 0),
      [3, 0, 1, 2],
    );
    await close(page);
  });

  test("a create or delete whose answer is lost happens once", async () => {
    const old = await collection("Old");
    const page = await open();
    await loseAnswer(page, "delete_store_collection");
    await row(page, old.id)
      .getByRole("button", { name: /^More actions/ })
      .click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page
      .getByRole("dialog", { name: `Delete "${old.title}"?` })
      .getByRole("button", { name: "Delete collection" })
      .click();
    await said(page, "Collection deleted.");
    await row(page, old.id).waitFor({ state: "detached" });

    await page.getByRole("button", { name: "New collection" }).click();
    const dialog = page.getByRole("dialog", { name: "Create collection" });
    await field(page, "title").fill(label("Once"));
    await loseAnswer(page, "create_store_collection", 2);
    await dialog.getByRole("button", { name: "Create collection" }).click();
    await dialog.getByText("the same collection is not added twice").waitFor();
    await field(page, "titleAr").fill("مرة واحدة");
    await dialog.getByRole("button", { name: "Create collection" }).click();
    await page.locator("#collection-form").waitFor();
    const made =
      await sql`select title_ar from public.store_collections where handle like ${`${addressOf("once")}%`}`;
    assert.deepEqual(
      made.map((item) => item.title_ar),
      ["مرة واحدة"],
    );
    await close(page);
  });

  test("a list that does not load says so and loads again", async () => {
    const { id } = await collection("Back");
    const page = await open("", { ready: "h1" });
    await page.route("**/rest/v1/store_collections*", (route) => route.abort("connectionreset"));
    await page.reload();
    const again = main(page).getByRole("button", { name: "Try again" });
    await again.waitFor();
    assert.equal(await page.getByText("No collections yet").count(), 0, "failed is not empty");
    await page.unroute("**/rest/v1/store_collections*");
    await again.click();
    await row(page, id).waitFor();
    await close(page);
  });
});

/** What is wrong with the part of the page that belongs to Collections, in words. */
const layoutProblems = (page, { touch }) =>
  page.evaluate((touch) => {
    const problems = new Set();
    const box = (element) => element.getBoundingClientRect();
    const visible = (element) => {
      const { width, height } = box(element);
      return width > 1 && height > 1 && element.checkVisibility({ visibilityProperty: true });
    };
    const say = (element) =>
      (element.getAttribute("aria-label") || element.innerText || element.className)
        .toString()
        .trim()
        .slice(0, 60);
    const scope =
      document.querySelector("[role=dialog]") ?? document.querySelector("#dashboard-main");
    const sideways = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (sideways > 1) problems.add(`page scrolls sideways by ${sideways}px`);

    // Colours are written in oklch and color-mix: let the browser turn them into RGB.
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const paint = (colors) => {
      canvas.clearRect(0, 0, 1, 1);
      for (const color of colors) {
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
      }
      return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const light = (rgb) => {
      const [r, g, b] = rgb
        .map((value) => value / 255)
        .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const behind = (element) => {
      const layers = [];
      for (let node = element; node; node = node.parentElement)
        layers.unshift(getComputedStyle(node).backgroundColor);
      return layers;
    };
    // What is off, or already in the collection, is dimmed on purpose.
    const dimmed = (element) => {
      for (let node = element; node; node = node.parentElement)
        if (Number(getComputedStyle(node).opacity) < 1) return true;
      return false;
    };

    for (const element of scope.querySelectorAll("*")) {
      const text = [...element.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.data.trim(),
      );
      if (!text || !visible(element) || element.closest("svg, .sr-only") || dimmed(element))
        continue;
      const style = getComputedStyle(element);
      if (parseFloat(style.fontSize) < 11) problems.add(`tiny text: ${say(element)}`);
      const layers = behind(element);
      const [front, back] = [light(paint([...layers, style.color])), light(paint(layers))];
      const ratio = (Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05);
      if (ratio < 4.5) problems.add(`contrast ${ratio.toFixed(2)}: ${say(element)}`);
    }

    const scrolls = (element) => {
      for (
        let node = element.parentElement;
        node && node !== document.body;
        node = node.parentElement
      )
        if (
          /auto|scroll/.test(getComputedStyle(node).overflowX) &&
          node.scrollWidth > node.clientWidth + 1
        )
          return true;
      return false;
    };
    const controls = [
      ...scope.querySelectorAll(
        "a, button, input:not([type=hidden], [type=file], .sr-only), select, textarea, summary",
      ),
    ].filter(visible);
    for (const control of controls) {
      const { left, right, width, height } = box(control);
      if (!scrolls(control) && (left < -1 || right > innerWidth + 1))
        problems.add(`off screen: ${say(control)}`);
      const named =
        control.getAttribute("aria-label") ||
        control.getAttribute("aria-labelledby") ||
        control.innerText?.trim() ||
        control.labels?.length;
      if (!named) problems.add(`no name: ${control.outerHTML.slice(0, 80)}`);
      // A checkbox is pressed through its row or label; a link inside text is exempt (WCAG 2.5.8).
      if (
        touch &&
        control.matches(".sc-col :is(button, select, .sc-catalog-button, .sc-list-control)")
      )
        if (Math.min(width, height) < 43.5)
          problems.add(`small target ${Math.round(width)}x${Math.round(height)}: ${say(control)}`);
    }
    // A tall picture may not hang out of its square, where it would be cut.
    for (const image of scope.querySelectorAll(".sc-catalog-thumb img")) {
      const [inner, outer] = [box(image), box(image.parentElement)];
      if (inner.bottom > outer.bottom || inner.right > outer.right)
        problems.add(`cut picture: ${Math.round(inner.height)}px in ${Math.round(outer.height)}px`);
    }
    // Buttons of one row may not lie on each other.
    for (const bar of scope.querySelectorAll(
      ".sc-catalog-actions, .sc-catalog-detail-actions, .sc-col-row, .sc-col-savebar, .sc-col-picker-foot, tr",
    )) {
      const parts = [...bar.querySelectorAll("a, button, input")]
        .filter(visible)
        .map((element) => ({
          element,
          ...JSON.parse(JSON.stringify(box(element))),
        }));
      for (const [index, a] of parts.entries())
        for (const b of parts.slice(index + 1))
          if (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
          )
            problems.add(`overlap: ${say(a.element)} / ${say(b.element)}`);
    }
    return [...problems];
  }, touch);

/**
 * The published build loads catalog.css, which other pages share, after
 * collections.css; the dev server loads it before. The page must look the same.
 */
const ORDERED_STYLES = [
  ...["display", "position", "grid-template-columns", "grid-area", "align-items", "justify-self"],
  ...["padding", "margin", "gap", "min-width", "max-width", "min-height", "flex", "overflow"],
  ...["border-width", "border-radius", "background-color", "color", "opacity", "white-space"],
  ...["font-size", "font-weight", "line-height", "text-align", "vertical-align"],
];
const changesWithStyleOrder = (page) =>
  page.evaluate((names) => {
    const shared = document.querySelector('style[data-vite-dev-id$="/styles/catalog.css"]');
    if (!shared) return ["catalog.css is not on the page"];
    const parts = [
      ...document.querySelectorAll("#dashboard-main *, [role=dialog], [role=dialog] *"),
    ];
    const read = () =>
      parts.map((element) => {
        const style = getComputedStyle(element);
        return names.map((name) => `${name}: ${style.getPropertyValue(name)}`);
      });
    const before = read();
    const place = shared.nextSibling;
    const parent = shared.parentNode;
    document.head.append(shared);
    const after = read();
    parent.insertBefore(shared, place);
    const changes = new Set();
    for (const [index, element] of parts.entries())
      for (const [at, value] of before[index].entries())
        if (value !== after[index][at])
          changes.add(`${element.dataset.cell ?? element.className}: ${value}`);
    return [...changes].slice(0, 12);
  }, ORDERED_STYLES);

describe("every width, both directions, light and dark", () => {
  const LONG = "Gaming accessories for PlayStation, Xbox, Nintendo and PC with free delivery ";
  /** The clean-up before each step removes these, so each step makes its own. */
  const seedLong = async () => {
    const long = await collection("Long", {
      count: 60,
      title: `${LONG}${prefix}`,
      title_ar: `إكسسوارات الألعاب للبلايستيشن والإكس بوكس والكمبيوتر مع توصيل مجاني لكل لبنان ${prefix}`,
      is_featured: true,
      image_url: TALL_PICTURE,
      seo_title: "s".repeat(70),
    });
    await collection("Empty", {
      title_ar: null,
      is_active: false,
      image_url: `${BASE_URL}/gone.png`,
    });
    return long;
  };
  for (const [lang, phone, theme] of [
    ["ar", true, "light"],
    ["en", true, "dark"],
    ["ar", false, "dark"],
    ["en", false, "light"],
  ]) {
    test(`${lang}, ${phone ? "phone and tablet" : "desktop"}, ${theme}`, async (t) => {
      const widths = phone ? [320, 390, 768] : [1024, 1280, 1536, 1920];
      const check = async (page, name) => {
        for (const width of widths) {
          await page.setViewportSize({ width, height: phone && width < 768 ? 844 : 1000 });
          await page.waitForTimeout(250);
          assert.deepEqual(
            await layoutProblems(page, { touch: phone }),
            [],
            `${name} at ${width}px`,
          );
          assert.deepEqual(await changesWithStyleOrder(page), [], `${name} at ${width}px`);
          await snap(page, `${name}-${lang}-${theme}-${width}`);
        }
        await page.setViewportSize({ width: widths[1], height: 844 });
      };
      const options = { lang, phone, theme };

      await t.test("list and create form", async () => {
        const long = await seedLong();
        const page = await open("", options);
        assert.equal(
          await page.evaluate(() => document.documentElement.dir),
          lang === "ar" ? "rtl" : "ltr",
        );
        const tall = row(page, long.id).locator(".sc-catalog-thumb img");
        await tall.scrollIntoViewIfNeeded();
        await tall.evaluate((image) => image.decode());
        await check(page, "list");
        await main(page).getByRole("searchbox").fill("nothing like this");
        await page.locator(".sc-catalog-empty").waitFor();
        await check(page, "list-no-match");
        await main(page).getByRole("searchbox").fill("");
        await page.getByRole("button", { name: /^(New collection|مجموعة جديدة)$/ }).click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: /^(Create collection|إنشاء)/ })
          .click();
        await problem(page, "title").waitFor();
        await check(page, "create");
        await close(page);
      });
      await t.test("details with unsaved text", async () => {
        const long = await seedLong();
        const page = await open(`/${long.id}`, options);
        await field(page, "seoTitle").fill("s".repeat(210));
        await field(page, "handle").fill(slug("moved"));
        await page.locator(".sc-col-savebar").waitFor();
        await check(page, "details");
        await close(page);
      });
      await t.test("products and picker", async () => {
        const long = await seedLong();
        const page = await open(`/${long.id}?tab=products`, options);
        await page.locator("[data-product]").first().waitFor();
        await page.locator(".sc-col-row-check").first().check();
        await page.locator(".sc-col-row-check").nth(1).check();
        await check(page, "products");
        await main(page).locator(".sc-col-products-actions .dashboard-button-primary").click();
        await page.locator(".sc-col-pick").first().waitFor();
        await check(page, "picker");
        await close(page);
      });
    });
  }
});

test("the tabs, the dialogs and the switches work from the keyboard", async () => {
  const { id } = await collection("Keys", { count: 2 });
  const page = await open(`/${id}`);
  await page.getByRole("tab", { name: "Collection details" }).focus();
  await page.keyboard.press("ArrowRight");
  await showsProducts(page, [0, 1]);
  assert.equal(
    await page
      .getByRole("tab", { selected: true })
      .evaluate((tab) => tab === document.activeElement),
    true,
  );
  await page.keyboard.press("ArrowLeft");
  await page.getByRole("switch", { name: "Featured" }).focus();
  await page.keyboard.press("Space");
  assert.equal(
    await page.getByRole("switch", { name: "Featured" }).getAttribute("aria-checked"),
    "true",
  );
  await field(page, "description").focus();
  await page.keyboard.type("From the keyboard");
  await field(page, "seoTitle").focus();
  // Enter in a one-line field saves, as in every form.
  await page.keyboard.press("Enter");
  await saved(page);
  assert.equal((await one(id)).is_featured, true);

  // A dialog holds the focus and gives it back.
  await page.getByRole("tab", { name: /^Products/ }).click();
  const add = main(page).getByRole("button", { name: "Add products" });
  await add.focus();
  await page.keyboard.press("Enter");
  const picker = page.getByRole("dialog", { name: "Add products" });
  await page.waitForFunction(() => document.activeElement?.type === "search");
  for (let presses = 0; presses < 12; presses += 1) {
    await page.keyboard.press("Shift+Tab");
    assert.equal(await picker.evaluate((dialog) => dialog.contains(document.activeElement)), true);
  }
  await page.keyboard.press("Escape");
  await picker.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.textContent.trim() === "Add products");
  await close(page);
});
