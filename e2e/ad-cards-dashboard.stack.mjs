// The "Ad cards" dashboard page in a real browser against the LOCAL stack.
// File storage is not part of that stack, so uploads are answered here.
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:ad-cards
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import sharp from "sharp";

import { BASE_URL, snap, staffPage, startCareUi } from "./care/ui-harness.mjs";
import { dashboardRole, elevateToAal2, prefix, service, signedInUser, sql } from "./care/stack.mjs";

const ui = {};
const slug = (name) => `${prefix}-${name}`.toLowerCase();
const label = (name) => `${name} ${prefix}`;
const products = {};
let staff;
let picture;

const rows = () => sql`select * from public.cms_ad_cards order by sort_order`;
const row = (page, title) =>
  page.locator("[data-ad-card-row]", { has: page.getByText(title, { exact: true }) });

async function seed(...entries) {
  for (const [index, { link = "Anker", ...entry }] of entries.entries()) {
    await sql`insert into public.cms_ad_cards ${sql({
      link_type: "brand",
      link_slug: slug(link),
      title_en: `Card ${index}`,
      image_url: `${BASE_URL}/card-fixture.png`,
      is_enabled: true,
      sort_order: index,
      ...entry,
    })}`;
  }
}

async function open(options) {
  const page = await staffPage(ui.browser, staff.client, options);
  page.failures = [];
  page.on("pageerror", (error) => page.failures.push(error.message));
  const image = { contentType: "image/png", body: picture };
  await page.route("**/card-fixture.png", (route) => route.fulfill(image));
  await page.route("**/storage/v1/object/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill(image)
      : route.fulfill({ json: { Id: "object", Key: "cms-media/object" } }),
  );
  // The local baseline lacks the unique index this older RPC relies on.
  await page.route("**/rpc/register_cms_media_asset", (route) => {
    const { p_object_path: path, p_file_name: name } = route.request().postDataJSON();
    return route.fulfill({
      json: { id: "asset", bucket_id: "cms-media", object_path: path, file_name: name },
    });
  });
  await page.goto(`${BASE_URL}/dashboard/homepage/ad-cards`);
  await page.locator("[data-ad-cards-ready]").waitFor({ timeout: 90_000 });
  return page;
}
const close = async (page) => {
  assert.deepEqual(page.failures, []);
  await page.context().close();
};

before(async () => {
  staff = await signedInUser("card-editor");
  await dashboardRole(staff.user.id, "editor");
  await elevateToAal2(staff.client);
  for (const [index, name] of ["Anker", "Empty", "Hidden"].entries()) {
    await sql`insert into public.cms_brands (name, slug, is_visible, sort_order)
      values (${label(name)}, ${slug(name)}, ${name !== "Hidden"}, ${900 + index})`;
  }
  await sql`insert into public.store_collections (title, title_ar, handle)
    values (${label("Travel")}, ${label("سفر")}, ${slug("travel")})`;
  for (const [name, brand, stock] of [
    ["charger", "Anker", 5],
    ["cable", "Anker", 5],
    ["gone", "Anker", 0],
    ["other", "Hidden", 5],
  ]) {
    const [{ id }] = await sql`
      insert into public.store_products (title, handle, status, brand_id, stock_quantity)
      select ${label(name)}, ${slug(name)}, 'active', id, ${stock}
      from public.cms_brands where slug = ${slug(brand)} returning id`;
    products[name] = id;
  }
  picture = await sharp({
    create: { width: 1600, height: 800, channels: 3, background: "#3b6ea5" },
  })
    .png()
    .toBuffer();
  Object.assign(ui, await startCareUi());
});

beforeEach(() => sql`delete from public.cms_ad_cards`);

after(async () => {
  try {
    await ui.close?.();
    await sql`delete from public.cms_ad_cards`;
    await sql`update public.store_products set status = 'archived' where handle like ${`${prefix}%`}`;
    await sql`delete from public.store_collections where handle like ${`${prefix}%`}`;
    await sql`delete from public.cms_brands where slug like ${`${prefix}%`}`;
    await service.auth.admin.deleteUser(staff.user.id);
  } finally {
    await sql.end();
  }
});

describe("ad cards page", () => {
  test("a new card is checked, then saved with its picture, logo, phrase and products", async () => {
    const page = await open();
    await page.getByText("No ad cards yet").waitFor();
    await page.getByRole("button", { name: "New card" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New card" });
    const save = dialog.getByRole("button", { name: "Save" });
    const alert = dialog.getByRole("alert");

    // Each missing part is named before anything is sent.
    await dialog.getByRole("switch", { name: "Visible on the store" }).click();
    await save.click();
    await alert.getByText("Choose a brand or collection").waitFor();
    await dialog
      .getByLabel("Opens this brand or collection")
      .selectOption(`brand:${slug("Anker")}`);
    await save.click();
    await alert.getByText("Write the phrase before turning the card on.").waitFor();
    await dialog.getByLabel("Phrase in Arabic").fill("تسوّق مجموعة أنكر");
    await dialog.getByLabel("Phrase in English").fill("Shop the Anker collection");
    await save.click();
    await alert.getByText("Add a picture before turning the card on.").waitFor();
    assert.equal((await rows()).length, 0);

    for (const [field, confirm] of [
      ["Card picture", "Use this crop"],
      ["Card logo", "Save adjustment"],
    ]) {
      await dialog
        .getByLabel(field, { exact: true })
        .setInputFiles({ name: "art.png", mimeType: "image/png", buffer: picture });
      await page.getByRole("button", { name: confirm }).click();
      await dialog.getByText(`${field} compression preview`).waitFor();
    }
    const preview = dialog.locator("[data-ad-card-preview]");
    await preview.getByText("Shop the Anker collection").waitFor();
    const place = dialog.getByLabel("Place on the home page");
    assert.equal(await place.locator("option:checked").textContent(), "Under today’s deals");
    await place.selectOption({ label: "Under the hero" });
    await dialog.getByLabel("Product 1").selectOption(products.cable);
    await dialog.getByLabel("Product 3").selectOption(products.charger);
    assert.equal(
      await dialog.getByLabel("Product 2").locator(`option[value="${products.cable}"]`).count(),
      0,
      "a product cannot be chosen twice",
    );
    await snap(page, "ad-card-form");
    await save.click();
    await dialog.waitFor({ state: "detached" });

    const [saved] = await rows();
    assert.deepEqual(
      [saved.link_type, saved.link_slug, saved.title_ar, saved.title_en, saved.is_enabled],
      ["brand", slug("Anker"), "تسوّق مجموعة أنكر", "Shop the Anker collection", true],
    );
    assert.deepEqual(saved.product_ids, [products.cable, products.charger]);
    assert.equal(saved.placement, "after_hero");
    for (const url of [saved.image_url, saved.logo_url]) {
      assert.match(url, /\/cms-media\/ad-cards\/.+\.webp$/);
    }
    const added = row(page, "Shop the Anker collection");
    await added.getByText("Live", { exact: true }).waitFor();
    await added.getByText("Under the hero", { exact: true }).waitFor();
    assert.equal(
      await added.getByRole("button", { name: /^Move/ }).count(),
      0,
      "one card has no order to change",
    );
    await close(page);
  });

  test("editing keeps what was not touched, and closing with changes asks first", async () => {
    await seed({
      product_ids: [products.gone, products.charger],
      title_ar: "كرت",
      placement: "after_brands",
    });
    const [before] = await rows();
    const page = await open();
    await page.getByRole("button", { name: "Edit Card 0" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit card" });
    assert.equal(await dialog.getByLabel("Product 1").inputValue(), products.gone);
    assert.match(
      await dialog.getByLabel("Product 1").locator("option:checked").textContent(),
      /Sold out/,
    );
    await dialog.getByLabel("Phrase in English").fill("New phrase");
    page.once("dialog", (question) => question.dismiss());
    await dialog.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await dialog.isVisible(), true);
    await dialog
      .getByLabel("Opens this brand or collection")
      .selectOption(`collection:${slug("travel")}`);
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached" });
    const [after] = await rows();
    assert.deepEqual(
      { ...after, updated_at: null },
      {
        ...before,
        updated_at: null,
        title_en: "New phrase",
        link_type: "collection",
        link_slug: slug("travel"),
      },
    );
    await close(page);
  });

  test("each card shows the status a customer would meet", async () => {
    const at = (days) => new Date(Date.now() + days * 86_400_000);
    await seed(
      {},
      { starts_at: at(2) },
      { ends_at: at(-1) },
      { is_enabled: false },
      { link: "Empty" },
      {},
      { image_url: null, is_enabled: false },
      { link: "Hidden" },
      {},
    );
    const page = await open();
    for (const [index, ...texts] of [
      [0, "Live"],
      [1, "Scheduled"],
      [2, "Expired"],
      [3, "Off"],
      [4, "Not showing", "No product in stock"],
      [5, "Live"],
      [6, "Add a picture and a phrase to turn it on"],
      [7, "Not showing", "The page it opens is not on the store"],
      [8, "Waiting for a place"],
    ]) {
      for (const text of texts) {
        await row(page, `Card ${index}`).getByText(text, { exact: true }).waitFor();
      }
    }
    assert.equal(await row(page, "Card 6").getByRole("switch").isDisabled(), true);
    await snap(page, "ad-cards-list");
    await close(page);
  });

  test("the switch and the order buttons change the saved cards", async () => {
    await seed({}, {}, {});
    const page = await open();
    await row(page, "Card 0").getByRole("switch").click();
    await row(page, "Card 0").getByText("Off", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Move Card 2 up" }).click();
    await page.getByText("moved to position 2 of 3").waitFor();
    assert.deepEqual(
      (await rows()).map((entry) => [entry.title_en, entry.is_enabled]),
      [
        ["Card 0", false],
        ["Card 2", true],
        ["Card 1", true],
      ],
    );
    await close(page);
  });

  test("a missing table is explained in words, in Arabic too", async () => {
    const page = await staffPage(ui.browser, staff.client, { lang: "ar" });
    await page.route("**/rest/v1/cms_ad_cards**", (route) =>
      route.fulfill({ status: 404, json: { code: "PGRST205", message: "not found" } }),
    );
    await page.goto(`${BASE_URL}/dashboard/homepage/ad-cards`);
    await page.getByText("كروت الإعلانات لسا مش مجهّزة بقاعدة البيانات").waitFor();
    await page.context().close();
  });

  test("on an Arabic phone the page and the form fit the screen", async () => {
    await seed({ title_ar: "عروض نهاية السنة على كل سماعات وشواحن وبطاريات الماركة" });
    const page = await open({ lang: "ar", mobile: true });
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    assert.equal(await overflow(), 0);
    await snap(page, "ad-cards-list-ar-mobile");
    await page.getByRole("button", { name: /^تعديل/ }).click();
    const dialog = page.getByRole("dialog", { name: "تعديل الكرت" });
    await dialog.getByLabel("العبارة بالعربي").waitFor();
    assert.equal(await overflow(), 0);
    assert.doesNotMatch(
      (await dialog.innerText()).replaceAll(prefix, "").replaceAll("Card 0", ""),
      /\b(Phrase|Picture|Automatic|Product|Logo|Save|Starts|Ends)\b/i,
      "nothing is left in English",
    );
    await snap(page, "ad-card-form-ar-mobile");
    await close(page);
  });
});
