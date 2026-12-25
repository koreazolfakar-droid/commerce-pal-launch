import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  bannerProductState,
  moveSectionBanner,
  orderHomeSections,
  sectionBannerStatus,
  sectionBannerView,
  soldOutLast,
} from "../src/lib/sectionBanners.ts";

const NOW = Date.parse("2026-06-15T12:00:00Z");
const PAST = "2026-06-14T12:00:00Z";
const FUTURE = "2026-06-16T12:00:00Z";
const stock = (stock_quantity, extra = {}) => ({
  track_inventory: true,
  allow_backorder: false,
  stock_quantity,
  ...extra,
});
const banner = (extra = {}) => ({
  isEnabled: true,
  startsAt: null,
  endsAt: null,
  productId: "product",
  hideWhenOutOfStock: true,
  ...extra,
});

describe("availability of the linked product", () => {
  test("a published product follows the storefront stock rules", () => {
    const state = (row) => bannerProductState({ status: "active", variants: [], ...row });
    assert.equal(state(stock(3)), "available");
    assert.equal(state(stock(0)), "sold_out");
    assert.equal(state(stock(0, { allow_backorder: true })), "available");
    assert.equal(state(stock(0, { track_inventory: false })), "available");
  });

  test("active variants decide when the product has them", () => {
    const state = (stockQuantity, ...variants) =>
      bannerProductState({ status: "active", ...stock(stockQuantity), variants });
    assert.equal(
      state(0, stock(0, { is_active: true }), stock(2, { is_active: true })),
      "available",
    );
    assert.equal(
      state(9, stock(0, { is_active: true }), stock(5, { is_active: false })),
      "sold_out",
    );
    assert.equal(
      state(9, stock(0, { is_active: false })),
      "available",
      "inactive variants are ignored",
    );
  });

  test("a draft, archived or missing product is unpublished whatever its stock", () => {
    for (const status of ["draft", "archived"]) {
      assert.equal(bannerProductState({ status, ...stock(9), variants: [] }), "unpublished");
    }
    assert.equal(bannerProductState(null), "unpublished");
  });
});

describe("status shown in the dashboard", () => {
  const status = (extra, product = "available") => sectionBannerStatus(banner(extra), product, NOW);

  test("the switch and the dates decide first", () => {
    assert.equal(status({}), "live");
    assert.equal(status({ isEnabled: false, startsAt: FUTURE }), "off");
    assert.equal(status({ startsAt: FUTURE }), "scheduled");
    assert.equal(status({ startsAt: PAST, endsAt: FUTURE }), "live");
    assert.equal(status({ endsAt: PAST }, "sold_out"), "expired");
  });

  test("an unavailable product matters only when it hides the image", () => {
    assert.equal(status({}, "sold_out"), "product_sold_out");
    assert.equal(status({}, "unpublished"), "product_unpublished");
    assert.equal(status({ hideWhenOutOfStock: false }, "sold_out"), "live");
    assert.equal(status({ hideWhenOutOfStock: false }, "unpublished"), "live");
    assert.equal(status({ productId: null }, "unpublished"), "live");
  });
});

describe("what the storefront shows", () => {
  const view = (extra, product) => sectionBannerView(banner(extra), product, NOW);

  test("the image opens the product, or the section when no product is set", () => {
    assert.deepEqual(view({}, "available"), { visible: true, opensProduct: true });
    assert.deepEqual(view({ productId: null }, "unpublished"), {
      visible: true,
      opensProduct: false,
    });
  });

  test("a sold-out product hides the image only when the option is on", () => {
    assert.equal(view({}, "sold_out").visible, false);
    assert.deepEqual(view({ hideWhenOutOfStock: false }, "sold_out"), {
      visible: true,
      opensProduct: true,
    });
  });

  test("an unpublished product is never linked", () => {
    assert.deepEqual(view({}, "unpublished"), { visible: false, opensProduct: false });
    assert.deepEqual(view({ hideWhenOutOfStock: false }, "unpublished"), {
      visible: true,
      opensProduct: false,
    });
  });

  test("a banner that ends while the page is open disappears", () => {
    assert.equal(view({ endsAt: PAST }, "available").visible, false);
    assert.equal(view({ endsAt: FUTURE }, "available").visible, true);
  });
});

describe("order", () => {
  test("sections with a visible banner come first and the rest keep their order", () => {
    const sections = ["apple", "xiaomi", "tablet", "sony"].map((slug) => ({ slug }));
    const order = new Map([
      ["sony", 0],
      ["xiaomi", 4],
    ]);
    const sorted = orderHomeSections(sections, (section) => order.get(section.slug) ?? null);
    assert.deepEqual(
      sorted.map((section) => section.slug),
      ["sony", "xiaomi", "apple", "tablet"],
    );
  });

  test("moving a banner in a filtered list keeps the hidden ones in place", () => {
    assert.deepEqual(moveSectionBanner(["a", "b", "c", "d"], "a", "c"), ["b", "c", "a", "d"]);
    assert.deepEqual(moveSectionBanner(["a", "b", "c", "d"], "d", "b"), ["a", "d", "b", "c"]);
    assert.deepEqual(moveSectionBanner(["a", "b"], "a", "missing"), ["a", "b"]);
    assert.deepEqual(moveSectionBanner(["a", "b"], "a", "a"), ["a", "b"]);
  });

  test("sold-out products go last without changing the order of the others", () => {
    const products = [
      { id: 1, inStock: false },
      { id: 2, inStock: true },
      { id: 3, inStock: false },
      { id: 4, inStock: true },
    ];
    assert.deepEqual(
      soldOutLast(products, (product) => product.inStock).map((product) => product.id),
      [2, 4, 1, 3],
    );
  });
});
