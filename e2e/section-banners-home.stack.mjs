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
const categories = {};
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
      section_slug: entry.section_type === "deals" ? "deals" : slug(entry.section_slug),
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

/** A section asks for more products once it is near: wait until those are in. */
async function filled(page, name) {
  await section(page, name).scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  return section(page, name).locator("h3").allTextContents();
}
async function addProduct(name, brand, { stock = 5, daysAgo = 30, ...rest } = {}) {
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
}
async function addCategory(name, title, titleAr = null) {
  const [row] = await sql`insert into public.store_categories (name, name_ar, slug)
    values (${title}, ${titleAr}, ${slug(name)}) returning id`;
  return row.id;
}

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

/** How wide a control looks: on its middle line, the pixels that differ from its corner. */
async function visibleWidth(locator) {
  await locator.scrollIntoViewIfNeeded();
  const { data, info } = await sharp(await locator.screenshot({ scale: "css" }))
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x, y) => [0, 1, 2].map((c) => data[(y * info.width + x) * info.channels + c]);
  const corner = at(1, 1);
  const painted = Array.from({ length: info.width }, (_, x) => x).filter((x) =>
    at(x, info.height >> 1).some((value, c) => Math.abs(value - corner[c]) > 2),
  );
  return painted.length ? painted.at(-1) - painted[0] + 1 : 0;
}
const fontSize = (locator) =>
  locator.evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));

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
  categories.cables = await addCategory("cables", label("Cables"), label("كابلات"));
  await addProduct("a-gone", "Alpha", { stock: 0, sort_order: 1 });
  await addProduct("a-phone", "Alpha", { sort_order: 2, base_price: 80, compare_at_price: 70 });
  await addProduct("deal", "Filler", { sort_order: 9, base_price: 80, compare_at_price: 100 });
  // One that can go into the bag.
  await sql`insert into public.store_product_variants (product_id, price, compare_at_price, stock_quantity)
    values (${products.deal.id}, 80, 100, 5)`;
  await addProduct("b-phone", "Beta", { sort_order: 3 });
  await addProduct("g-phone", "Gamma", { sort_order: 4 });
  await addProduct("cable", null, { sort_order: 5, category_id: categories.cables });
  // "New items" already shows this one, so its own section would be empty.
  await addProduct("d-phone", "Delta", { sort_order: 6, daysAgo: 0 });
  // Enough others to fill the shelves above the brand sections.
  for (let index = 0; index < 16; index++) {
    await addProduct(`filler-${index}`, "Filler", {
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

  test("a banner section shows its products not seen yet before it repeats any", async () => {
    const id = await addCategory("covers", label("Covers"));
    // Six stand under "New items". The other two lie past the 48 products of the home catalogue.
    for (let index = 1; index <= 8; index++) {
      await addProduct(`cover-${index}`, "Delta", {
        category_id: id,
        ...(index <= 6 ? { sort_order: 7, daysAgo: 0 } : { sort_order: 9_000, daysAgo: 60 }),
      });
    }
    for (let index = 0; index < 30; index++) {
      await addProduct(`extra-${index}`, "Filler", { sort_order: 100, daysAgo: 90 });
    }
    try {
      await setBanners(
        { section_type: "category", section_slug: "covers" },
        { section_slug: "Delta" },
      );
      const page = await home();
      for (const name of ["covers", "Delta"]) {
        const titles = await filled(page, name);
        assert.deepEqual(titles.sort(), [label("cover-7"), label("cover-8")], name);
      }
      await close(page);
    } finally {
      await sql`update public.store_products set status = 'archived'
        where handle like ${`${slug("cover")}%`} or handle like ${`${slug("extra")}%`}`;
    }
  });

  test("a category never takes products from another one named like its address", async () => {
    // The address is unique, the name is not, and the table answers in no fixed order.
    const decoys = [await addCategory("before", slug("chargers"))];
    const chargers = await addCategory("chargers", label("Chargers"));
    decoys.push(await addCategory("after", slug("chargers")));
    await addProduct("charger", null, { sort_order: 10, category_id: chargers });
    for (const [index, category_id] of decoys.entries()) {
      await addProduct(`other-${index}`, null, { sort_order: 11, category_id });
    }
    await setBanners({ section_type: "category", section_slug: "chargers" });
    const page = await home();
    assert.deepEqual(await filled(page, "chargers"), [label("charger")]);
    await close(page);
  });

  test("a hero placeholder without a price never becomes a product card", async () => {
    await addProduct("placeholder", "Gamma", { base_price: 0, category_id: categories.cables });
    const [hero] = await sql`insert into public.store_collections (handle, title)
      values ('homepage-hero', ${label("Hero")})
      on conflict (handle) do update set handle = excluded.handle returning id`;
    await sql`insert into public.store_collection_products (collection_id, product_id)
      values (${hero.id}, ${products.placeholder.id})`;
    try {
      await setBanners(
        { section_type: "category", section_slug: "Cables" },
        { section_slug: "Gamma" },
      );
      const page = await home({
        before: (page) =>
          page.addInitScript(
            (handles) =>
              localStorage.setItem(
                "space-cell-recently-viewed",
                JSON.stringify({ state: { handles }, version: 0 }),
              ),
            [slug("placeholder"), slug("b-phone")],
          ),
      });
      assert.deepEqual(await filled(page, "Cables"), [label("cable")]);
      assert.deepEqual(await filled(page, "Gamma"), [label("g-phone")]);
      const recent = page.locator('section[aria-labelledby="recently-viewed"]');
      await recent.scrollIntoViewIfNeeded();
      assert.deepEqual(await recent.locator("h3").allTextContents(), [label("b-phone")]);
      await close(page);
    } finally {
      await sql`delete from public.store_collection_products
        where product_id = ${products.placeholder.id}`;
      await sql`delete from public.store_collections where title = ${label("Hero")}`;
      await sql`update public.store_products set status = 'archived'
        where id = ${products.placeholder.id}`;
    }
  });

  test("a customer who comes back to an open page sees the banners of today", async () => {
    await setBanners({ section_slug: "Alpha" });
    const page = await home({ before: (page) => page.clock.install() });
    await frame(page, "Alpha").waitFor();
    await sql`update public.cms_section_banners set is_enabled = false`;
    await page.clock.fastForward("02:00");
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
    await frame(page, "Alpha").waitFor({ state: "detached", timeout: 10_000 });
    assert.ok(await section(page, "Alpha").getByTestId("product-card").count());
    await close(page);
  });

  test("coming back to an open page never takes the sections away while the read fails", async () => {
    const page = await home({
      before: (page) =>
        page.route("**/rest/v1/cms_section_banners*", (route) =>
          route.fulfill({ status: 404, json: { code: "PGRST205", message: "no table" } }),
        ),
    });
    const alpha = section(page, "Alpha");
    await alpha.evaluate((element) => (element.dataset.sameElement = "yes"));
    const secondRead = page.waitForResponse("**/rest/v1/cms_section_banners*");
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true })),
    );
    await secondRead;
    await page.waitForTimeout(500);
    assert.equal(await alpha.getAttribute("data-same-element"), "yes");
    await close(page);
  });

  test("today’s deals banner opens all offers or the chosen product", async () => {
    for (const product_id of [null, products["a-phone"].id]) {
      await setBanners({ section_type: "deals", product_id });
      const page = await home();
      const panel = page.getByTestId("deals-section");
      const link = panel.locator("a:has([data-section-banner-frame])");
      await link.waitFor();
      const url = new URL(await link.getAttribute("href"), BASE_URL);
      assert.equal(url.pathname, product_id ? "/product/" + slug("a-phone") : "/shop");
      if (!product_id) assert.equal(url.searchParams.get("availability"), "on-sale");
      await panel.getByTestId("product-card").first().waitFor();
      await close(page);
    }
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

  test("titles, texts and icons stay compact on a phone, with a full 44px to tap", async () => {
    const page = await home();
    const alpha = section(page, "Alpha");
    const titles = await page
      .locator(".home-page h2:visible")
      .evaluateAll((nodes) =>
        nodes.map((node) => Number.parseFloat(getComputedStyle(node).fontSize)),
      );
    // The unified storefront scale sets phone section titles to 18px
    // (src/design-consistency.css and src/store-type-scale.css).
    assert.ok(titles.length > 3, `expected several visible section titles: ${titles}`);
    assert.ok(titles.every((size) => size === 18), `expected 18px phone section titles: ${titles}`);

    // An "All ..." link stands on the line of its title.
    const lifts = await page
      .locator(".home-page .home-section-header:visible:has(a)")
      .evaluateAll((rows) =>
        rows.map((row) => {
          const [title, link] = [row.querySelector("h2"), row.querySelector("a")].map((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const { top, bottom } = range.getBoundingClientRect();
            return (top + bottom) / 2;
          });
          return Math.abs(title - link);
        }),
      );
    assert.ok(lifts.length >= 3 && lifts.every((lift) => lift <= 4), `${lifts}`);

    const card = page.getByTestId("deals-section").getByTestId("product-card").first();
    assert.equal(await fontSize(card.locator("h3")), 13);
    assert.equal(await fontSize(card.locator(".product-card-price")), 15);
    assert.equal(await fontSize(card.locator("del")), 12);

    const add = card.getByRole("button", { name: /Add .* to bag/ });
    const heart = card.getByRole("button", { name: /^Save / });
    const arrow = alpha.getByRole("link", { name: `View all ${label("Alpha")}` });
    // The add disc and the brand arrow disc share one 28px size (src/store-icon-scale.css).
    // The section link also shows "View all", so only its disc is measured.
    for (const [control, widest, look = control] of [
      [add, 28],
      [heart, 18],
      [arrow, 28, arrow.locator("span.rounded-full")],
    ]) {
      const [box, looks] = [await control.boundingBox(), await visibleWidth(look)];
      assert.ok(looks > 10 && looks <= widest, `looks ${looks}px wide, at most ${widest}px`);
      assert.ok(box.width >= 44 && box.height >= 44, JSON.stringify(box));
      const edges = await control.evaluate((node) => {
        const { left, right, top, bottom } = node.getBoundingClientRect();
        const [x, y] = [(left + right) / 2, (top + bottom) / 2];
        const points = {
          top: [x, top + 1],
          bottom: [x, bottom - 1],
          left: [left + 1, y],
          right: [right - 1, y],
        };
        return Object.keys(points).filter(
          (side) => !node.contains(document.elementFromPoint(...points[side])),
        );
      });
      assert.deepEqual(edges, [], "these edges of the 44px do not answer a tap");
    }

    await add.click();
    const quantity = card.getByRole("group");
    await quantity.waitFor();
    const minus = await quantity.getByRole("button").first().boundingBox();
    assert.ok(minus.width >= 44 && minus.height >= 44, JSON.stringify(minus));
    const [stage, pill] = [
      await card.locator("a").first().boundingBox(),
      await visibleWidth(quantity),
    ];
    assert.ok(pill < stage.width * 0.62, `the quantity takes ${pill}px of ${stage.width}px`);
    await close(page);
  });

  test("the placeholder of a product row is as tall as its cards", async () => {
    const page = await home();
    const card = page.getByTestId("new-items").getByTestId("product-card").first();
    const real = await card.boundingBox();
    await close(page);

    // Without scripts the page stays as the server sent it, placeholders included.
    const context = await ui.browser.newContext({
      viewport: page.viewportSize(),
      javaScriptEnabled: false,
    });
    const first = await context.newPage();
    await first.goto(BASE_URL);
    const placeholder = await first
      .getByTestId("product-rail-skeleton")
      .first()
      .locator(".product-rail-items > div")
      .first()
      .boundingBox();
    await context.close();
    assert.ok(Math.abs(placeholder.width - real.width) < 1, `${placeholder.width} ${real.width}`);
    assert.ok(
      Math.abs(placeholder.height - real.height) <= 2,
      `${placeholder.height} ${real.height}`,
    );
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
      cables.getByRole("link", { name: `عرض الكل من ${label("كابلات")}` }).boundingBox(),
    ]);
    assert.ok(arrow.x < heading.x, "the arrow sits at the end of the line");
    assert.ok(arrow.width >= 44 && arrow.height >= 44);
    await section(page, "Alpha").getByText("نفد", { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    await snap(page, "home-banners-ar-mobile");
    await close(page);
  });
});
