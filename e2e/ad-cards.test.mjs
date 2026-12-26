import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { adCardStatus, adCardTitle, pickAdCardProducts, readySoon } from "../src/lib/adCards.ts";

const NOW = Date.parse("2026-06-15T12:00:00Z");
const PAST = "2026-06-14T12:00:00Z";
const FUTURE = "2026-06-16T12:00:00Z";

describe("the products of a card", () => {
  const shelf = (...ids) =>
    ids.map((id) => ({ id: id.toLowerCase(), stock: id === id.toLowerCase() }));
  // A capital letter is a product that is sold out.
  const pick = (ids, chosen, others) =>
    pickAdCardProducts(ids, shelf(...chosen), shelf(...others), {
      id: (product) => product.id,
      inStock: (product) => product.stock,
    }).map((product) => product.id);

  test("the chosen products keep the order staff gave them", () => {
    assert.deepEqual(pick(["c", "a", "b"], ["a", "b", "c"], ["x"]), ["c", "a", "b"]);
  });

  test("a sold-out or missing product gives its own place to a replacement", () => {
    assert.deepEqual(pick(["a", "b", "c"], ["a", "B", "c"], ["x", "y"]), ["a", "x", "c"]);
    assert.deepEqual(pick(["gone", "b"], ["b"], ["x", "y"]), ["x", "b", "y"]);
  });

  test("a replacement is in stock and never shown twice", () => {
    const others = ["a", "B", "X", "c", "y"];
    assert.deepEqual(pick(["a", "b", "c"], ["a", "B", "c"], others), ["a", "y", "c"]);
    assert.deepEqual(pick(["a", "a"], ["a"], ["a", "x", "y"]), ["a", "x", "y"]);
  });

  test("without a choice the brand or collection fills the card, three at most", () => {
    assert.deepEqual(pick([], [], ["w", "X", "y", "z", "q"]), ["w", "y", "z"]);
  });

  test("fewer products than places leave no hole, and nothing to sell means no products", () => {
    assert.deepEqual(pick(["a", "b", "c"], ["A", "B", "c"], []), ["c"]);
    assert.deepEqual(pick(["a"], ["A"], ["B"]), []);
  });
});

test("a phrase in one language is used for both", () => {
  assert.equal(adCardTitle({ titleAr: "عربي", titleEn: "English" }, "ar"), "عربي");
  assert.equal(adCardTitle({ titleAr: "عربي", titleEn: "English" }, "en"), "English");
  assert.equal(adCardTitle({ titleAr: "", titleEn: "English" }, "ar"), "English");
  assert.equal(adCardTitle({ titleAr: "عربي", titleEn: "" }, "en"), "عربي");
});

test("the dashboard status follows the switch, the dates and the two places on the page", () => {
  const card = (extra = {}) => ({
    isEnabled: true,
    startsAt: null,
    endsAt: null,
    blocked: false,
    ...extra,
  });
  const status = (...cards) => cards.map((_, index) => adCardStatus(cards, index, NOW));
  assert.deepEqual(
    status(
      card({ isEnabled: false, endsAt: PAST }),
      card({ startsAt: FUTURE }),
      card({ endsAt: PAST }),
      card({ startsAt: PAST, endsAt: FUTURE }),
      card(),
      card(),
    ),
    ["off", "scheduled", "expired", "live", "live", "waiting"],
  );
  // A card that customers cannot see does not keep a place from the next one.
  assert.deepEqual(status(card({ blocked: true }), card(), card(), card()), [
    "blocked",
    "live",
    "live",
    "waiting",
  ]);
  assert.deepEqual(status(card({ blocked: true, isEnabled: false })), ["off"]);
});

test("the page does not wait for cards that are late or cannot be read", async () => {
  const later = (ms) => new Promise((resolve) => setTimeout(() => resolve("cards"), ms));
  assert.equal(await readySoon(Promise.resolve("cards"), 0), "cards");
  assert.equal(await readySoon(later(5), 2_000), "cards");
  assert.equal(await readySoon(Promise.reject(new Error("offline")), 2_000), null);
  const started = Date.now();
  assert.equal(await readySoon(later(1_500), 20), null);
  assert.ok(Date.now() - started < 1_000);
});
