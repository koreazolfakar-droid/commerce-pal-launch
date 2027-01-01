// The "Section banners" dashboard page in a real browser against the LOCAL
// stack. File storage is not part of that stack, so uploads are answered here.
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:section-banners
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

const rows = () => sql`select * from public.cms_section_banners order by sort_order`;
const names = (page) => page.locator("[data-section-banner] [data-section-name]").allTextContents();
const row = (page, name) => page.locator("[data-section-banner]", { hasText: label(name) });

async function seed(...entries) {
  for (const [index, entry] of entries.entries()) {
    await sql`insert into public.cms_section_banners ${sql({
      section_type: "brand",
      image_url: `${BASE_URL}/banner-fixture.png`,
      is_enabled: true,
      sort_order: index,
      ...entry,
    })}`;
  }
}

async function open(options) {
  const page = await staffPage(ui.browser, staff.client, options);
  await page.route("**/banner-fixture.png", (route) =>
    route.fulfill({ contentType: "image/png", body: picture }),
  );
  await page.route("**/storage/v1/object/**", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ contentType: "image/png", body: picture })
      : route.fulfill({ json: { Id: "object", Key: "cms-media/object" } }),
  );
  // The local baseline lacks the unique index this older RPC relies on.
  await page.route("**/rpc/register_cms_media_asset", (route) => {
    const { p_object_path: path, p_file_name: name } = route.request().postDataJSON();
    return route.fulfill({
      json: { id: "asset", bucket_id: "cms-media", object_path: path, file_name: name },
    });
  });
  await page.goto(`${BASE_URL}/dashboard/homepage/section-banners`);
  await page.locator("[data-section-banners-ready]").waitFor({ timeout: 90_000 });
  return page;
}

before(async () => {
  staff = await signedInUser("banner-editor");
  await dashboardRole(staff.user.id, "editor");
  await elevateToAal2(staff.client);
  for (const [index, name] of ["Apple", "Anker", "Sony"].entries()) {
    await sql`insert into public.cms_brands (name, slug, is_visible, sort_order)
      values (${label(name)}, ${slug(name)}, true, ${900 + index})`;
  }
  await sql`insert into public.store_categories (name, name_ar, slug)
    values (${label("Tablets")}, ${label("أجهزة لوحية")}, ${slug("tablets")})`;
  for (const [name, stock] of [
    ["phone", 5],
    ["gone", 0],
  ]) {
    [products[name]] = await sql`
      insert into public.store_products (title, handle, status, brand_id, stock_quantity)
      select ${label(name)}, ${slug(name)}, 'active', id, ${stock}
      from public.cms_brands where slug = ${slug("Apple")} returning id`;
  }
  picture = await sharp({
    create: { width: 1200, height: 300, channels: 3, background: "#3b6ea5" },
  })
    .png()
    .toBuffer();
  Object.assign(ui, await startCareUi());
});

beforeEach(() => sql`delete from public.cms_section_banners`);

after(async () => {
  try {
    await ui.close?.();
    await sql`delete from public.cms_section_banners`;
    await sql`update public.store_products set status = 'archived' where handle like ${`${prefix}%`}`;
    await sql`delete from public.store_categories where slug like ${`${prefix}%`}`;
    await sql`delete from public.cms_brands where slug like ${`${prefix}%`}`;
    await service.auth.admin.deleteUser(staff.user.id);
  } finally {
    await sql.end();
  }
});

describe("section banners page", () => {
  test("an empty page offers the first step, and a new banner is saved with its image", async () => {
    const page = await open();
    await page.getByText("No section banners yet").waitFor();
    await snap(page, "banners-empty");
    await page.getByRole("button", { name: "New banner" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New banner" });
    await dialog.getByLabel("Home section").selectOption(`brand:${slug("Apple")}`);

    // Turning it on without an image is refused before anything is sent.
    await dialog.getByRole("switch", { name: "Visible on the store" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByText("Add a mobile image before turning the banner on.").waitFor();
    assert.equal((await rows()).length, 0);

    await dialog
      .getByLabel("Mobile image", { exact: true })
      .setInputFiles({ name: "apple.png", mimeType: "image/png", buffer: picture });
    await page.getByRole("button", { name: "Use this crop" }).click();
    await dialog.locator('[data-banner-preview="mobile"] img').waitFor();
    await dialog.getByLabel("Open a product (optional)").selectOption(products.phone.id);
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached" });

    const [saved] = await rows();
    assert.equal(saved.section_slug, slug("Apple"));
    assert.equal(saved.is_enabled, true);
    assert.equal(saved.product_id, products.phone.id);
    assert.match(saved.image_url, /\/cms-media\/section-banners\/.+\.webp$/);
    await row(page, "Apple").getByText("Live", { exact: true }).waitFor();
    await page.context().close();
  });

  test("nothing can be changed while a banner is saving, so no edit is lost", async () => {
    const page = await open();
    let finishUpload;
    const upload = new Promise((resolve) => (finishUpload = resolve));
    await page.route("**/storage/v1/object/**", async (route) => {
      if (route.request().method() === "GET") return route.fallback();
      await upload;
      return route.fallback();
    });
    await page.getByRole("button", { name: "New banner" }).first().click();
    const dialog = page.getByRole("dialog", { name: "New banner" });
    await dialog.getByLabel("Home section").selectOption(`brand:${slug("Apple")}`);
    await dialog
      .getByLabel("Mobile image", { exact: true })
      .setInputFiles({ name: "apple.png", mimeType: "image/png", buffer: picture });
    await page.getByRole("button", { name: "Use this crop" }).click();
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByRole("button", { name: "Saving…" }).waitFor();
    for (const field of [
      dialog.getByRole("switch", { name: "Visible on the store" }),
      dialog.getByLabel("Home section"),
      dialog.getByLabel("Mobile image", { exact: true }),
      dialog.getByLabel("Ends (optional)"),
    ])
      assert.equal(await field.isDisabled(), true);
    finishUpload();
    await dialog.waitFor({ state: "detached" });
    assert.equal((await rows()).length, 1);
    await page.context().close();
  });

  test("each banner shows the status a customer would meet", async () => {
    const day = 86_400_000;
    const at = (days) => new Date(Date.now() + days * day);
    await seed(
      { section_slug: slug("Apple"), product_id: products.gone.id },
      { section_slug: slug("Anker"), starts_at: at(2) },
      { section_slug: slug("Sony"), ends_at: at(-1) },
      { section_type: "category", section_slug: slug("tablets"), is_enabled: false },
    );
    const page = await open();
    for (const [name, status] of [
      ["Apple", "Product sold out"],
      ["Anker", "Scheduled"],
      ["Sony", "Expired"],
      ["Tablets", "Off"],
    ]) {
      await row(page, name).getByText(status, { exact: true }).waitFor();
    }
    await snap(page, "banners-list");
    await page.getByRole("button", { name: "Categories 1" }).click();
    assert.deepEqual(await names(page), [label("Tablets")]);
    await page.context().close();
  });

  test("the switch turns a banner off and on, and stays closed without an image", async () => {
    await seed(
      { section_slug: slug("Apple") },
      { section_slug: slug("Anker"), image_url: null, is_enabled: false },
    );
    const page = await open();
    const toggle = row(page, "Apple").getByRole("switch");
    await toggle.click();
    await row(page, "Apple").getByText("Off", { exact: true }).waitFor();
    assert.equal((await rows())[0].is_enabled, false);
    await toggle.click();
    await row(page, "Apple").getByText("Live", { exact: true }).waitFor();
    assert.equal((await rows())[0].is_enabled, true);
    assert.equal(await row(page, "Anker").getByRole("switch").isDisabled(), true);
    await row(page, "Anker").getByText("Add an image to turn it on").waitFor();
    await page.context().close();
  });

  test("while a banner is switching its form stays closed, and the other banners still work", async () => {
    await seed({ section_slug: slug("Apple") }, { section_slug: slug("Anker") });
    const page = await open();
    let finish;
    const held = new Promise((resolve) => (finish = resolve));
    await page.route("**/rpc/set_cms_section_banner_enabled", async (route) => {
      await held;
      return route.fallback();
    });
    const edit = row(page, "Apple").getByRole("button", { name: /^Edit/ });
    await row(page, "Apple").getByRole("switch").click();
    await row(page, "Anker").getByRole("switch").click();
    // A form opened now would hold the old state, and saving it would undo the switch.
    assert.equal(await edit.isDisabled(), true);
    finish();
    await row(page, "Apple").getByText("Off", { exact: true }).waitFor();
    await row(page, "Anker").getByText("Off", { exact: true }).waitFor();
    assert.deepEqual(
      (await rows()).map((entry) => entry.is_enabled),
      [false, false],
    );
    assert.equal(await edit.isDisabled(), false);
    await page.context().close();
  });

  test("a banner of a renamed or deleted section asks for another section", async () => {
    await seed({ section_slug: slug("renamed") });
    const page = await open();
    await page.getByRole("button", { name: `Edit ${slug("renamed")}` }).click();
    const dialog = page.getByRole("dialog", { name: "Edit banner" });
    const choice = dialog.getByLabel("Home section");
    // It must not look as if another section were already chosen.
    assert.equal(await choice.inputValue(), "");
    await dialog
      .getByText("This brand or category no longer exists. Choose another section.")
      .waitFor();
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.getByRole("alert").getByText("Choose a section").waitFor();

    const first = "deals:deals";
    assert.equal(await choice.locator('option[value="deals:deals"]').textContent(), "Today’s deals");
    await choice.selectOption(first);
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached" });
    const [saved] = await rows();
    assert.equal(`${saved.section_type}:${saved.section_slug}`, first);
    await page.context().close();
  });

  test("a date typed in one go keeps its four digit year", async () => {
    await seed({ section_slug: slug("Apple") });
    const page = await open();
    const failures = [];
    page.on("pageerror", (error) => failures.push(error.message));
    await row(page, "Apple").getByRole("button", { name: /^Edit/ }).click();
    const ends = page.getByRole("dialog").getByLabel("Ends (optional)");
    await ends.focus();
    await page.keyboard.type("123120260930PM");
    assert.equal(await ends.inputValue(), "2026-12-31T21:30");
    // A browser may still hand over a year the calendar does not know.
    await ends.fill("10000-01-01T00:00");
    assert.equal(await ends.inputValue(), "");
    assert.deepEqual(failures, []);
    await page.context().close();
  });

  test("dates are compared as moments, in whatever time zone the database answers", async () => {
    await seed({ section_slug: slug("Apple"), starts_at: "2030-01-01T10:00:00Z" });
    const page = await open();
    // The same moment, as a database set to Beirut time writes it.
    await page.route("**/rest/v1/cms_section_banners*", async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace("T10:00:00+00:00", "T12:00:00+02:00");
      return route.fulfill({ response, body });
    });
    await page.reload();
    await row(page, "Apple").getByRole("button", { name: /^Edit/ }).click();
    const dialog = page.getByRole("dialog", { name: "Edit banner" });
    const oneHourLater = await page.evaluate(() => {
      const end = new Date("2030-01-01T11:00:00Z");
      return new Date(end - end.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    });
    await dialog.getByLabel("Ends (optional)").fill(oneHourLater);
    await dialog.getByRole("button", { name: "Save" }).click();
    await dialog.waitFor({ state: "detached", timeout: 10_000 });
    assert.equal((await rows())[0].ends_at.toISOString(), "2030-01-01T11:00:00.000Z");
    await page.context().close();
  });

  test("the order changes with the mouse and with the keyboard", async () => {
    await seed(
      { section_slug: slug("Apple") },
      { section_slug: slug("Anker") },
      { section_slug: slug("Sony") },
    );
    const page = await open();
    const saved = async () => (await rows()).map((entry) => entry.section_slug);
    const down = page.getByRole("button", { name: `Move ${label("Apple")} down` });
    await down.focus();
    await page.keyboard.press("Enter");
    await page.getByText(`${label("Apple")} moved to position 2 of 3`).waitFor();
    assert.deepEqual(await saved(), ["Anker", "Apple", "Sony"].map(slug));
    assert.equal(await down.evaluate((node) => node === document.activeElement), true);

    await row(page, "Sony").locator("[draggable=true]").dragTo(row(page, "Anker"));
    await page.getByText(`${label("Sony")} moved to position 1 of 3`).waitFor();
    assert.deepEqual(await saved(), ["Sony", "Anker", "Apple"].map(slug));
    assert.deepEqual(await names(page), ["Sony", "Anker", "Apple"].map(label));
    await page.context().close();
  });

  test("unsaved changes are kept until the editor confirms", async () => {
    await seed({ section_slug: slug("Apple") });
    const page = await open();
    await row(page, "Apple").getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("switch", { name: "Visible on the store" }).click();
    await dialog.getByText("Unsaved changes").waitFor();
    page.once("dialog", (prompt) => prompt.dismiss());
    await dialog.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await dialog.isVisible(), true);
    page.once("dialog", (prompt) => prompt.accept());
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.equal((await rows())[0].is_enabled, true);
    await page.context().close();
  });

  test("a failed load offers a retry", async () => {
    await seed({ section_slug: slug("Apple") });
    const page = await staffPage(ui.browser, staff.client);
    let fail = true;
    await page.route("**/rest/v1/cms_section_banners*", (route) =>
      fail
        ? route.fulfill({ status: 500, json: { message: "database is resting" } })
        : route.fallback(),
    );
    await page.goto(`${BASE_URL}/dashboard/homepage/section-banners`);
    await page.getByRole("alert").getByText("database is resting").waitFor({ timeout: 60_000 });
    fail = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await row(page, "Apple").waitFor();
    await page.context().close();
  });

  test("the page works in Arabic on a phone without sideways scrolling", async () => {
    await seed(
      { section_slug: slug("Apple") },
      { section_type: "category", section_slug: slug("tablets") },
    );
    const page = await open({ lang: "ar", mobile: true });
    await page.getByRole("heading", { level: 1, name: "لوحات الأقسام" }).waitFor();
    await page.locator("[data-section-name]", { hasText: label("أجهزة لوحية") }).waitFor();
    const overflow = () =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
    assert.equal(await overflow(), 0);
    const small = await page
      .locator("[data-section-banner] :is(button, [role=switch])")
      .evaluateAll(
        (nodes) =>
          nodes
            .map((node) => node.getBoundingClientRect())
            .filter((box) => box.width < 43.5 || box.height < 43.5).length,
      );
    assert.equal(small, 0, "every control in a row is at least 44px");
    await snap(page, "banners-list-ar-mobile");
    await row(page, "Apple").getByRole("button", { name: "تعديل" }).click();
    await page.getByRole("dialog").waitFor();
    assert.equal(await overflow(), 0);
    await snap(page, "banners-form-ar-mobile");
    await page.context().close();
  });
});
