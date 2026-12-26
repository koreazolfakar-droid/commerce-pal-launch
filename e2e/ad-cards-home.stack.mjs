// The ad card on the storefront home page, in a real browser that reads as an
// ordinary visitor from the LOCAL stack (real rows, real RLS).
//   node e2e/helpers/prepare-commerce-stack.mjs && bun run test:ad-cards
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import sharp from "sharp";

import { BASE_URL, customerPage, snap, startCareUi } from "./care/ui-harness.mjs";
import { prefix, sql } from "./care/stack.mjs";
import { AD_CARD_PLACEMENTS } from "../src/lib/adCards.ts";

const ui = {};
const slug = (name) => `${prefix}-${name}`.toLowerCase();
const label = (name) => `${name} ${prefix}`;
const products = {};
let brands;
let picture;

const setCards = async (...entries) => {
  await sql`delete from public.cms_ad_cards`;
  for (const [index, { link = "Alpha", chosen = [], ...entry }] of entries.entries()) {
    await sql`insert into public.cms_ad_cards ${sql({
      link_type: "brand",
      link_slug: slug(link),
      title_ar: `تسوّق المجموعة ${index}`,
      title_en: `Shop the collection ${index}`,
      image_url: `${BASE_URL}/ad-picture.png`,
      product_ids: chosen.map((name) => products[name]),
      is_enabled: true,
      sort_order: index,
      ...entry,
    })}`;
  }
};

async function addProduct(name, brand, { stock = 5, price = 80, was = null, ...rest } = {}) {
  const [{ id }] = await sql`insert into public.store_products ${sql({
    title: label(name),
    title_ar: label(`منتج ${name}`),
    handle: slug(name),
    status: "active",
    base_price: price,
    compare_at_price: was,
    stock_quantity: stock,
    brand_id: brands.find((row) => row.slug === slug(brand)).id,
    created_at: new Date(Date.now() - 30 * 86_400_000),
    ...rest,
  })} returning id`;
  await sql`insert into public.store_product_variants (product_id, price, compare_at_price, stock_quantity)
    values (${id}, ${price}, ${was}, ${stock})`;
  products[name] = id;
}

const card = (page, index = 0) => page.locator("[data-ad-card]").nth(index);
const names = async (page, index) => {
  await card(page, index).getByTestId("ad-card-product").first().waitFor();
  const titles = await card(page, index).locator("h3").allTextContents();
  return titles.map((title) => title.trim().replace(` ${prefix}`, ""));
};

/** Opens the home page and waits until the shelves around the card are on it. */
async function home({ lang = "en", mobile = true, width, before: prepare } = {}) {
  const page = await customerPage(ui.browser, null, { lang, mobile });
  if (width) await page.setViewportSize({ width, height: 844 });
  page.failures = [];
  page.on("pageerror", (error) => page.failures.push(error.message));
  await page.route("**/functions/v1/public-cms", (route) => route.fulfill({ json: { brands } }));
  await page.route("**/ad-picture.png", (route) =>
    route.fulfill({ contentType: "image/png", body: picture }),
  );
  await prepare?.(page);
  await page.goto(BASE_URL);
  for (const shelf of ["deals-section", "new-items"]) {
    await page.getByTestId(shelf).waitFor({ timeout: 90_000 });
  }
  await page.waitForLoadState("networkidle");
  return page;
}
const close = async (page) => {
  assert.deepEqual(page.failures, []);
  await page.context().close();
};
const gapBetweenShelves = (page) =>
  page.evaluate(() => {
    const box = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
    return Math.round(box("new-items").top - box("deals-section").bottom);
  });

before(async () => {
  picture = await sharp({
    create: { width: 1600, height: 800, channels: 3, background: "#3b6ea5" },
  })
    .png()
    .toBuffer();
  for (const [index, name] of ["Alpha", "Small", "Hidden", "Filler"].entries()) {
    await sql`insert into public.cms_brands (name, slug, is_visible, sort_order)
      values (${label(name)}, ${slug(name)}, ${name !== "Hidden"}, ${900 + index})`;
  }
  brands = await sql`select id, name, slug, logo_url, href, sort_order, is_visible, is_featured
    from public.cms_brands where slug like ${`${prefix}%`} order by sort_order`;
  await addProduct("a-phone", "Alpha", { sort_order: 1 });
  await addProduct("a-gone", "Alpha", { sort_order: 2, stock: 0 });
  await addProduct("a-sale", "Alpha", { sort_order: 3, price: 75, was: 100 });
  await addProduct("a-case", "Alpha", { sort_order: 4 });
  await addProduct("a-cable", "Alpha", { sort_order: 5 });
  await addProduct("s-one", "Small", { sort_order: 6 });
  await addProduct("s-gone", "Small", { sort_order: 7, stock: 0 });
  await addProduct("deal", "Filler", { sort_order: 8, was: 100 });
  for (let index = 0; index < 6; index++) {
    await addProduct(`filler-${index}`, "Filler", {
      sort_order: 20 + index,
      created_at: new Date(),
    });
  }
  const [collection] = await sql`insert into public.store_collections (title, handle)
    values (${label("Travel")}, ${slug("travel")}) returning id`;
  for (const [index, name] of ["a-cable", "s-one", "a-gone", "a-phone"].entries()) {
    await sql`insert into public.store_collection_products (collection_id, product_id, sort_order)
      values (${collection.id}, ${products[name]}, ${index})`;
  }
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
  } finally {
    await sql.end();
  }
});

describe("the ad card on the home page", () => {
  test("it sits between the deals and the new items, and leaves no gap when it is off", async () => {
    let page = await home();
    const plain = await gapBetweenShelves(page);
    assert.equal(await page.locator("[data-ad-card]").count(), 0);
    await close(page);

    await setCards({ chosen: ["a-sale", "a-phone", "a-case"] });
    page = await home();
    assert.deepEqual(await names(page), ["a-sale", "a-phone", "a-case"]);
    const shelves = await page
      .locator('[data-testid="deals-section"], [data-ad-card], [data-testid="new-items"]')
      .evaluateAll((nodes) => nodes.map((node) => node.dataset.testid ?? "card"));
    assert.deepEqual(shelves, ["deals-section", "card", "new-items"]);
    await close(page);

    await sql`update public.cms_ad_cards set is_enabled = false`;
    page = await home();
    assert.equal(await gapBetweenShelves(page), plain);
    await close(page);
  });

  test("the header and the picture open the brand, a product its page, and + fills the bag", async () => {
    await setCards({ chosen: ["a-sale", "a-phone", "a-case"] });
    const page = await home();
    await names(page);
    const links = await card(page)
      .locator("a")
      .evaluateAll((nodes) => [...new Set(nodes.map((node) => node.getAttribute("href")))]);
    assert.deepEqual(links, [
      `/brand/${slug("Alpha")}`,
      ...["a-sale", "a-phone", "a-case"].map((name) => `/product/${slug(name)}`),
    ]);
    const add = card(page).getByRole("button", { name: `Add ${label("a-phone")} to bag` });
    const box = await add.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, "the button is easy to tap");
    // A small + in the corner of the picture: no row of its own, and the product stays in view.
    const stage = card(page).getByTestId("ad-card-product").nth(1).locator("a").first();
    const image = await stage.boundingBox();
    const mark = await add.locator("span").boundingBox();
    assert.ok(mark.width <= 24 && mark.height <= 24, "the + is small");
    // The room to tap may reach a little past the picture; what the customer sees may not.
    const inside = (inner, outer, reach = 0.5) =>
      inner.x >= outer.x - reach &&
      inner.y >= outer.y - reach &&
      inner.x + inner.width <= outer.x + outer.width + reach &&
      inner.y + inner.height <= outer.y + outer.height + reach;
    assert.ok(inside(mark, image), "the + is on the picture");
    assert.ok(mark.x > image.x + image.width / 2, "the + is at the end side");
    assert.ok(mark.y > image.y + image.height / 2, "the + is at the bottom");
    const roomUnderNames = await card(page)
      .getByTestId("ad-card-product")
      .evaluateAll((tiles) => {
        const bottom = (node) => node.getBoundingClientRect().bottom;
        const names = tiles.map((tile) => bottom(tile.querySelector("h3")));
        return Math.max(...tiles.map(bottom)) - Math.max(...names);
      });
    assert.ok(roomUnderNames < 1, "nothing takes room under the names");
    const height = (await card(page).boundingBox()).height;
    await add.click();
    // The + becomes the number in the bag, and stays as small.
    const inBag = (count) =>
      card(page).getByRole("button", { name: `Change ${label("a-phone")} quantity: ${count}` });
    await inBag(1).waitFor();
    const number = await inBag(1).locator("span").boundingBox();
    assert.ok(number.width <= 24 && number.height <= 24, "the number is as small as the +");
    assert.equal(await card(page).getByRole("group").count(), 0, "the picture stays free");
    await snap(page, "ad-card-in-bag");
    // A tap on the number opens the quantity, and it leaves by itself.
    const quantity = card(page).getByRole("group", { name: `${label("a-phone")} quantity 1` });
    await inBag(1).click();
    await quantity.waitFor();
    assert.ok(
      inside(await quantity.boundingBox(), await stage.boundingBox(), 5.5),
      "the quantity stays on its picture",
    );
    assert.equal((await card(page).boundingBox()).height, height, "the card keeps its height");
    await snap(page, "ad-card-quantity");
    await quantity.waitFor({ state: "detached", timeout: 10_000 });
    const step = (name) =>
      card(page).getByRole("button", { name: `${name} ${label("a-phone")} quantity`, exact: true });
    // A keyboard keeps it open, leaves with Escape, and is never lost.
    const focused = (name) =>
      page.waitForFunction((label) => document.activeElement?.ariaLabel === label, name);
    await inBag(1).focus();
    await page.keyboard.press("Enter");
    await focused(`Increase ${label("a-phone")} quantity`);
    await page.keyboard.press("Escape");
    await focused(`Change ${label("a-phone")} quantity: 1`);
    await inBag(1).click();
    await step("Decrease").click();
    await add.waitFor();
    await focused(`Add ${label("a-phone")} to bag`);
    await add.click();
    await inBag(1).click();
    await step("Increase").click();
    await card(page)
      .getByRole("group", { name: `${label("a-phone")} quantity 2` })
      .waitFor();
    await page.waitForFunction(
      (id) =>
        Object.values(localStorage).some((value) => {
          try {
            return JSON.parse(value).state.items.some(
              (item) => item.product.node.id === id && item.quantity === 2,
            );
          } catch {
            return false;
          }
        }),
      products["a-phone"],
    );
    assert.equal(new URL(page.url()).pathname, "/", "adding keeps the customer on the page");
    await close(page);
  });

  test("the badge is the real saving, and a product without one has no badge", async () => {
    await setCards({ chosen: ["a-sale", "a-phone", "a-case"] });
    const page = await home();
    await names(page);
    const tiles = card(page).getByTestId("ad-card-product");
    assert.match(await tiles.nth(0).textContent(), /-25%/);
    assert.equal(await tiles.nth(0).locator("del").textContent(), "$100.00");
    for (const index of [1, 2]) {
      assert.doesNotMatch(await tiles.nth(index).textContent(), /%/);
      assert.equal(await tiles.nth(index).locator("del").count(), 0);
    }
    await close(page);
  });

  test("a sold out or unpublished product is replaced from the same brand", async () => {
    await sql`update public.store_products set status = 'draft' where id = ${products["a-case"]}`;
    try {
      await setCards({ chosen: ["a-gone", "a-sale", "a-case"] });
      const page = await home();
      assert.deepEqual(await names(page), ["a-phone", "a-sale", "a-cable"]);
      await close(page);
    } finally {
      await sql`update public.store_products set status = 'active' where id = ${products["a-case"]}`;
    }
  });

  test("a collection card opens the collection and fills itself from it", async () => {
    await setCards({ link_type: "collection", link: "travel" });
    const page = await home();
    assert.deepEqual(await names(page), ["a-cable", "s-one", "a-phone"]);
    assert.equal(
      await card(page).locator("a").first().getAttribute("href"),
      `/collections/${slug("travel")}`,
    );
    await close(page);
  });

  test("one product in stock is shown at its usual size, and none hides the card", async () => {
    await setCards({ link: "Small" });
    let page = await home();
    assert.deepEqual(await names(page), ["s-one"]);
    const tile = await card(page).getByTestId("ad-card-product").boundingBox();
    assert.ok(tile.width < 130, `the tile is ${tile.width}px wide`);
    await close(page);

    await sql`update public.store_products set status = 'draft' where id = ${products["s-one"]}`;
    try {
      page = await home();
      assert.equal(await page.locator("[data-ad-card]").count(), 0);
      await close(page);
    } finally {
      await sql`update public.store_products set status = 'active' where id = ${products["s-one"]}`;
    }
  });

  test("a card of a hidden brand, or with a broken picture, is not shown", async () => {
    await setCards(
      { link: "Hidden", chosen: ["a-phone"] },
      { chosen: ["a-phone"], image_url: `${BASE_URL}/missing-picture.png` },
    );
    const page = await home({
      before: (next) =>
        next.route("**/missing-picture.png", (route) => route.fulfill({ status: 404 })),
    });
    await page.evaluate(() => document.querySelector("[data-ad-card]")?.scrollIntoView());
    await page.waitForFunction(() => !document.querySelector("[data-ad-card]"));
    await close(page);
  });

  test("the page shows the first two live cards", async () => {
    await setCards({ is_enabled: false }, {}, {}, {});
    const page = await home();
    assert.deepEqual(await page.locator("[data-ad-card] h2").allTextContents(), [
      "Shop the collection 1",
      "Shop the collection 2",
    ]);
    await close(page);
  });

  test("a card that cannot be shown leaves its place to the next one", async () => {
    await sql`update public.store_products set status = 'draft' where id = ${products["s-one"]}`;
    try {
      await setCards(
        { link: "Small" },
        { image_url: `${BASE_URL}/missing-picture.png` },
        {},
        { link_type: "collection", link: "travel" },
      );
      const page = await home({
        before: (next) =>
          next.route("**/missing-picture.png", (route) => route.fulfill({ status: 404 })),
      });
      await card(page).scrollIntoViewIfNeeded();
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll("[data-ad-card] h2")]
            .map((node) => node.textContent.at(-1))
            .join() === "2,3",
      );
      await close(page);
    } finally {
      await sql`update public.store_products set status = 'active' where id = ${products["s-one"]}`;
    }
  });

  test("each place of the dashboard puts the card where its name says", async () => {
    const landmarks = {
      after_hero: '[data-testid="home-hero"]',
      after_categories: '[data-testid="category-section"]',
      after_brands: '[data-testid="top-brands"]',
      after_featured: '[data-testid="best-sellers"]',
      after_deals: '[data-testid="deals-section"]',
      after_new_items: '[data-testid="new-items"]',
      after_brand_sections: '[data-testid="brand-showcases"]',
    };
    assert.deepEqual(Object.keys(landmarks), [...AD_CARD_PLACEMENTS]);
    for (const [index, placement] of AD_CARD_PLACEMENTS.entries()) {
      await setCards({ placement });
      const page = await home();
      await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
      await names(page);
      const found = await page.evaluate((selectors) => {
        const cardNode = document.querySelector("[data-ad-card]");
        const box = cardNode.getBoundingClientRect();
        return selectors.map((selector) => {
          const node = document.querySelector(selector);
          return node && (node.getBoundingClientRect().top < box.top ? "above" : "below");
        });
      }, Object.values(landmarks));
      for (const [place, side] of found.entries()) {
        // A shelf without products is not on the page.
        if (side) assert.equal(side, place <= index ? "above" : "below", `${placement} ${place}`);
      }
      assert.equal(await page.locator("[data-ad-card]").count(), 1);
      await close(page);
    }
  });

  test("a card under the hero arrives with the page, so nothing jumps", async () => {
    await setCards({ placement: "after_hero" });
    const html = await (await fetch(BASE_URL)).text();
    assert.match(html, /data-ad-card=/);
    assert.match(html, /data-ad-card-picture/);

    // The page is sent in English and turns to Arabic in the browser. The card
    // must stay on it all the while.
    const page = await home({
      lang: "ar",
      before: (next) =>
        next.addInitScript(() => {
          let seen = false;
          window.cardLeft = false;
          new MutationObserver(() => {
            const node = document.querySelector("[data-ad-card]");
            const shown = Boolean(node && node.getClientRects().length);
            if (seen && !shown) window.cardLeft = true;
            seen ||= shown;
          }).observe(document, { subtree: true, childList: true, attributes: true });
        }),
    });
    await names(page);
    assert.equal(await page.evaluate(() => window.cardLeft), false);
    await close(page);
  });

  test("two cards can stand in different places", async () => {
    await setCards({ placement: "after_new_items" }, { placement: "after_hero" }, {});
    const page = await home();
    assert.deepEqual(await page.locator("[data-ad-card] h2").allTextContents(), [
      "Shop the collection 1",
      "Shop the collection 0",
    ]);
    await close(page);
  });

  test("a card that ends while the page is open disappears", async () => {
    await setCards({ ends_at: new Date(Date.now() + 60_000) });
    const page = await home({ before: (next) => next.clock.install() });
    await card(page).waitFor();
    await page.clock.fastForward(61_000);
    await page.waitForFunction(() => !document.querySelector("[data-ad-card]"));
    await close(page);
  });

  test("the home page works when the cards cannot be read", async () => {
    await setCards({});
    await sql`revoke select on public.cms_ad_cards from anon`;
    try {
      const page = await home();
      assert.equal(await page.locator("[data-ad-card]").count(), 0);
      await close(page);
    } finally {
      await sql`grant select (id, link_type, link_slug, title_ar, title_en, logo_url, image_url,
        product_ids, sort_order, ends_at, placement) on public.cms_ad_cards to anon`;
    }
  });

  test("every width and both languages keep the card inside the page", async () => {
    const long = "عروض نهاية السنة على كل سماعات وشواحن وبطاريات الماركة لفترة محدودة";
    await setCards({ chosen: ["a-sale", "a-phone", "a-case"], title_ar: long, title_en: null });
    for (const [lang, width] of [
      ["ar", 320],
      ["ar", 390],
      ["en", 768],
      ["ar", 1024],
      ["en", 1440],
    ]) {
      const page = await home({ lang, width, mobile: width < 700 });
      await names(page);
      const where = `${lang} ${width}`;
      assert.equal(await card(page).locator("h2").textContent(), long, where);
      const layout = await card(page).evaluate((node) => {
        const box = (selector) => node.querySelector(selector).getBoundingClientRect();
        const tiles = [...node.querySelectorAll('[data-testid="ad-card-product"]')];
        return {
          overflow: document.documentElement.scrollWidth - innerWidth,
          inside: [...node.querySelectorAll("*")].every((child) => {
            const { left, right, width } = child.getBoundingClientRect();
            const outer = node.getBoundingClientRect();
            return !width || (left >= outer.left - 1 && right <= outer.right + 1);
          }),
          tops: new Set(tiles.map((tile) => Math.round(tile.getBoundingClientRect().top))).size,
          beside: box("[data-ad-card-picture]").bottom > tiles[0].getBoundingClientRect().top,
          addAtEnd: tiles.every((tile) => {
            const middle = (item) => {
              const { left, right } = item.getBoundingClientRect();
              return (left + right) / 2;
            };
            const gap = middle(tile.querySelector("button")) - middle(tile);
            return document.documentElement.dir === "rtl" ? gap < 0 : gap > 0;
          }),
          ratio: box("[data-ad-card-picture]").width / box("[data-ad-card-picture]").height,
        };
      });
      assert.equal(layout.overflow, 0, where);
      assert.ok(layout.inside, where);
      assert.equal(layout.tops, 1, `${where}: the products share one row`);
      assert.ok(layout.addAtEnd, `${where}: the + is at the end side of each picture`);
      assert.equal(layout.beside, width >= 1024, `${where}: the picture is beside the products`);
      if (width < 1024) assert.ok(Math.abs(layout.ratio - 2) < 0.02, where);
      await card(page).scrollIntoViewIfNeeded();
      await snap(page, `ad-card-${lang}-${width}`);
      await close(page);
    }
  });
});
