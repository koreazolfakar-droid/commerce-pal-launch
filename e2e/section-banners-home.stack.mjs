// The section banners on the storefront home page, in a real browser that
// reads as an ordinary visitor from the LOCAL stack (real rows, real RLS).
// The CMS Edge Function is not part of that stack, so its answer is given here.
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:section-banners
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import sharp from "sharp";

import { BASE_URL, customerPage, snap, startCareUi } from "./care/ui-harness.mjs";
import { prefix, sql } from "./care/stack.mjs";

const ui = {};
const slug = (name) => `${prefix}-${name}`.toLowerCase();
const label = (name) => `${name} ${prefix}`;
const products = {};
let brands;
const picture = {};

const setBanners = async (...entries) => {
  await sql`delete from public.cms_section_banners`;
  for (const [index, entry] of entries.entries()) {
    await sql`insert into public.cms_section_banners ${sql({
      section_type: "brand",
      image_url: `${BASE_URL}/wide-banner.png`,
      is_enabled: true,
      sort_order: index,
      ...entry,
      section_slug: slug(entry.section_slug),
    })}`;
  }
};

const section = (page, name) =>
  page.locator(`[data-testid="brand-showcases"] [data-facet-slug="${slug(name)}"]`);
const frame = (page, name) => section(page, name).locator("[data-section-banner-frame]");
const order = (page) =>
  page
    .locator('[data-testid="brand-showcases"] [data-facet-slug]')
    .evaluateAll(
      (nodes, start) =>
        nodes
          .map((node) => node.dataset.facetSlug)
          .flatMap((value) => (value.startsWith(start) ? [value.slice(start.length)] : [])),
      `${prefix}-`,
    );

/** Opens the home page and waits until the featured test brands are on it. */
async function home({
  lang = "en",
  mobile = true,
  shows = ["Alpha", "Beta"],
  before: prepare,
} = {}) {
  const page = await customerPage(ui.browser, null, { lang, mobile });
  page.failures = [];
  page.on("pageerror", (error) => page.failures.push(error.message));
  await page.route("**/functions/v1/public-cms", (route) => route.fulfill({ json: { brands } }));
  for (const name of ["wide", "tall"]) {
    await page.route(`**/${name}-banner.png`, (route) =>
      route.fulfill({ contentType: "image/png", body: picture[name] }),
    );
  }
  await prepare?.(page);
  await page.goto(BASE_URL);
  for (const name of shows) await section(page, name).waitFor({ timeout: 90_000 });
  return page;
}
const close = async (page) => {
  assert.deepEqual(page.failures, []);
  await page.context().close();
};

before(async () => {
  for (const [name, tall] of [
    ["wide", 300],
    ["tall", 2400],
  ]) {
    picture[name] = await sharp({
      create: { width: 1200, height: tall, channels: 3, background: "#3b6ea5" },
    })
      .png()
      .toBuffer();
  }
  for (const [index, name] of ["Alpha", "Beta", "Gamma", "Delta", "Filler"].entries()) {
    await sql`insert into public.cms_brands (name, slug, is_visible, is_featured, sort_order)
      values (${label(name)}, ${slug(name)}, true, ${index < 2}, ${900 + index})`;
  }
  brands = await sql`select id, name, slug, logo_url, href, sort_order, is_visible, is_featured
    from public.cms_brands where slug like ${`${prefix}%`} order by sort_order`;
  await sql`insert into public.store_categories (name, name_ar, slug)
    values (${label("Cables")}, ${label("كابلات")}, ${slug("cables")})`;
  const add = async (name, brand, { stock = 5, daysAgo = 30, ...rest } = {}) => {
    [products[name]] = await sql`insert into public.store_products ${sql({
      title: label(name),
      title_ar: label(`منتج ${name}`),
      handle: slug(name),
      status: "active",
      base_price: 10,
      stock_quantity: stock,
      created_at: new Date(Date.now() - daysAgo * 86_400_000),
      brand_id: brand ? brands.find((row) => row.slug === slug(brand)).id : null,
      ...rest,
    })} returning id`;
  };
  await add("a-gone", "Alpha", { stock: 0, sort_order: 1 });
  await add("a-phone", "Alpha", { sort_order: 2, base_price: 80, compare_at_price: 70 });
  await add("deal", "Filler", { sort_order: 9, base_price: 80, compare_at_price: 100 });
  await add("b-phone", "Beta", { sort_order: 3 });
  await add("g-phone", "Gamma", { sort_order: 4 });
  const [cables] = await sql`select id from public.store_categories where slug = ${slug("cables")}`;
  await add("cable", null, { sort_order: 5, category_id: cables.id });
  // "New items" already shows this one, so its own section would be empty.
  await add("d-phone", "Delta", { sort_order: 6, daysAgo: 0 });
  // Enough others to fill the shelves above the brand sections.
  for (let index = 0; index < 16; index++) {
    await add(`filler-${index}`, "Filler", {
      sort_order: 20 + index,
      daysAgo: 1,
      best_seller: index < 6,
    });
  }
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
  } finally {
    await sql.end();
  }
});

describe("section banners on the home page", () => {
  test("sections with a visible banner come first, and the rest keep their order", async () => {
    let page = await home();
    assert.deepEqual(await order(page), ["alpha", "beta"]);
    assert.equal(await page.locator("[data-section-banner-frame]").count(), 0);
    await close(page);

    // Gamma is not a featured brand, and Cables has no merchandising collection.
    await setBanners(
      { section_type: "category", section_slug: "Cables" },
      { section_slug: "Gamma" },
      { section_slug: "Beta" },
    );
    page = await home();
    await section(page, "Cables").getByTestId("product-card").first().waitFor();
    assert.deepEqual(await order(page), ["cables", "gamma", "beta", "alpha"]);
    for (const name of ["Cables", "Gamma", "Beta"]) {
      assert.equal(await frame(page, name).count(), 1, name);
      assert.ok(await section(page, name).getByTestId("product-card").count(), name);
    }
    assert.equal(await frame(page, "Alpha").count(), 0);
    await snap(page, "home-banners-mobile");
    await close(page);
  });

  test("turning a banner off removes the image only, with no gap", async () => {
    const measure = (page) =>
      section(page, "Alpha").evaluate((node) => {
        const rail = node.querySelector('[role="list"]').getBoundingClientRect();
        const heading = node.querySelector("h2").parentElement.getBoundingClientRect();
        return { gap: rail.top - heading.bottom, cards: node.querySelectorAll("article").length };
      });
    let page = await home();
    const plain = await measure(page);
    await close(page);

    await setBanners({ section_slug: "Alpha" });
    page = await home();
    await frame(page, "Alpha").waitFor();
    const shown = await measure(page);
    assert.equal(shown.cards, plain.cards);
    assert.equal(Math.round(shown.gap - plain.gap), 96 + 12);
    await close(page);

    await sql`update public.cms_section_banners set is_enabled = false`;
    page = await home();
    assert.deepEqual(await measure(page), plain);
    assert.equal(await frame(page, "Alpha").count(), 0);
    await close(page);
  });

  test("a sold out product hides its banner, unless staff chose to keep it", async () => {
    await setBanners({ section_slug: "Beta", product_id: products["a-gone"].id });
    let page = await home();
    assert.equal(await frame(page, "Beta").count(), 0);
    assert.deepEqual(await order(page), ["alpha", "beta"]);
    assert.ok(await section(page, "Beta").getByTestId("product-card").count());
    await close(page);

    await sql`update public.cms_section_banners set hide_when_out_of_stock = false`;
    page = await home();
    const link = frame(page, "Beta").locator("xpath=ancestor::a");
    assert.equal(await link.getAttribute("href"), `/product/${slug("a-gone")}`);
    assert.equal(await frame(page, "Beta").locator("img").getAttribute("alt"), label("a-gone"));
    await close(page);
  });

  test("a draft or archived product is never linked", async () => {
    await sql`update public.store_products set status = 'draft' where id = ${products["b-phone"].id}`;
    try {
      await setBanners({ section_slug: "Alpha", product_id: products["b-phone"].id });
      let page = await home({ shows: ["Alpha"] });
      assert.equal(await frame(page, "Alpha").count(), 0);
      await close(page);

      await sql`update public.cms_section_banners set hide_when_out_of_stock = false`;
      page = await home({ shows: ["Alpha"] });
      const link = frame(page, "Alpha").locator("xpath=ancestor::a");
      assert.equal(await link.getAttribute("href"), `/brand/${slug("Alpha")}`);
      assert.equal(await frame(page, "Alpha").locator("img").getAttribute("alt"), label("Alpha"));
      await close(page);
    } finally {
      await sql`update public.store_products set status = 'active' where id = ${products["b-phone"].id}`;
    }
  });

  test("a tall image never makes the banner taller", async () => {
    await setBanners({ section_slug: "Alpha", image_url: `${BASE_URL}/tall-banner.png` });
    for (const [mobile, height] of [
      [true, 96],
      [false, 160],
    ]) {
      const page = await home({ mobile });
      const box = frame(page, "Alpha");
      await box.scrollIntoViewIfNeeded();
      await page.waitForFunction(
        (node) => node.querySelector("img").naturalHeight === 2400,
        await box.elementHandle(),
      );
      assert.equal((await box.boundingBox()).height, height);
      await snap(page, `home-banner-tall-${mobile ? "mobile" : "desktop"}`);
      await close(page);
    }
  });

  test("the page keeps working when the table, the read or the image fails", async () => {
    await setBanners({ section_slug: "Alpha" });
    const answers = {
      "missing table": { status: 404, json: { code: "PGRST205", message: "no table" } },
      "failed read": { status: 500, json: { code: "XX000", message: "down" } },
    };
    for (const [name, answer] of Object.entries(answers)) {
      const page = await home({
        before: (page) =>
          page.route("**/rest/v1/cms_section_banners*", (route) => route.fulfill(answer)),
      });
      assert.deepEqual(await order(page), ["alpha", "beta"], name);
      assert.equal(await page.locator("[data-section-banner-frame]").count(), 0, name);
      await close(page);
    }
    const page = await home({
      before: (page) => page.route("**/wide-banner.png", (route) => route.abort()),
    });
    await section(page, "Alpha").scrollIntoViewIfNeeded();
    await frame(page, "Alpha").waitFor({ state: "detached" });
    assert.ok(await section(page, "Alpha").getByTestId("product-card").count());
    await close(page);
  });

  test("a product already shown above repeats only when its section would be empty", async () => {
    await setBanners({ section_slug: "Delta" });
    const page = await home();
    await section(page, "Delta").waitFor();
    assert.deepEqual(
      await page
        .getByTestId("new-items")
        .locator("h3", { hasText: label("d-phone") })
        .count(),
      1,
    );
    assert.deepEqual(await section(page, "Delta").locator("h3").allTextContents(), [
      label("d-phone"),
    ]);
    await close(page);
  });

  test("sold out products go last without an add button, and only real discounts are struck through", async () => {
    const page = await home();
    const cards = section(page, "Alpha").getByTestId("product-card");
    assert.deepEqual(await cards.locator("h3").allTextContents(), [
      label("a-phone"),
      label("a-gone"),
    ]);
    const [phone, gone] = [cards.nth(0), cards.nth(1)];
    assert.equal(await phone.getByRole("button", { name: /Add .* to bag/ }).count(), 1);
    assert.equal(await gone.getByRole("button", { name: /Add .* to bag/ }).count(), 0);
    await gone.getByText("Sold out", { exact: true }).waitFor();
    // A compare-at price below the real one is not a discount.
    assert.equal(await phone.locator("del").count(), 0);
    const deal = page.getByTestId("deals-section").getByTestId("product-card").first();
    assert.equal(await deal.locator("h3").textContent(), label("deal"));
    assert.equal(await deal.locator("del").textContent(), "$100.00");
    // No quick view (eye) button on these cards.
    assert.equal(await page.getByRole("button", { name: /Quick view/i }).count(), 0);
    for (const button of await phone.getByRole("button").all()) {
      const box = await button.boundingBox();
      assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify(box));
    }
    await close(page);
  });

  test("Arabic names the section, the image and the card, and reads right to left", async () => {
    await setBanners({ section_type: "category", section_slug: "Cables" });
    const page = await home({ lang: "ar" });
    const cables = section(page, "Cables");
    await cables.waitFor();
    assert.equal(await cables.locator("h2").textContent(), label("كابلات"));
    assert.equal(await frame(page, "Cables").locator("img").getAttribute("alt"), label("كابلات"));
    const [heading, arrow] = await Promise.all([
      cables.locator("h2").boundingBox(),
      cables.getByRole("link", { name: `تسوّق ${label("كابلات")}` }).boundingBox(),
    ]);
    assert.ok(arrow.x < heading.x, "the arrow sits at the end of the line");
    assert.ok(arrow.width >= 44 && arrow.height >= 44);
    await section(page, "Alpha").getByText("نفد", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await snap(page, "home-banners-ar-mobile");
    await close(page);
  });
});
