import assert from "node:assert/strict";
import test from "node:test";
import {
  adminReasons,
  effectiveUnitCost,
  expectedFree,
  orderLineUnits,
  paidAmount,
  priceNeedsAdmin,
  reorderQuantity,
  stockLevelWarning,
} from "../src/dashboard/lib/receivingTerms.ts";

test("only paid units are owed, and free units lower the cost of every unit", () => {
  assert.equal(paidAmount(12, 2, 20), 200);
  assert.equal(paidAmount(3, 0, 0.1), 0.3);
  assert.equal(effectiveUnitCost(12, 2, 20), 16.67);
  assert.equal(effectiveUnitCost(0, 0, 20), 20);
});

test("an order line is typed as paid and free units and saved as a total", () => {
  assert.deepEqual(orderLineUnits("10", "2"), { expectedQuantity: 12, freeQuantity: 2 });
  assert.deepEqual(orderLineUnits("10", ""), { expectedQuantity: 10, freeQuantity: 0 });
  assert.deepEqual(orderLineUnits("0", "3"), { expectedQuantity: 3, freeQuantity: 3 });
  for (const [paid, free] of [
    ["0", "0"],
    ["", ""],
    ["1.5", "0"],
    ["5", "-1"],
    ["x", "1"],
  ])
    assert.equal(orderLineUnits(paid, free), null, `${paid}/${free}`);
});

test("the 2% limit matches the database at the edges, in both directions", () => {
  for (const [cost, expected] of [
    [12.24, false],
    [11.76, false],
    [12.25, true],
    [11.75, true],
    [12, false],
  ])
    assert.equal(priceNeedsAdmin(12, cost), expected, String(cost));
  assert.equal(priceNeedsAdmin(0, 0.01), true);
});

test("stock levels warn above the maximum and below the minimum after receiving", () => {
  assert.equal(stockLevelWarning({ stock: 8, incoming: 5, min: 5, max: 12 }), "above_max");
  assert.equal(stockLevelWarning({ stock: 8, incoming: 4, min: 5, max: 12 }), null);
  assert.equal(stockLevelWarning({ stock: 1, incoming: 2, min: 5, max: null }), "below_min");
  assert.equal(stockLevelWarning({ stock: 1, incoming: 2, min: null, max: null }), null);
});

test("free units arrive after the paid ones, across several receipts", () => {
  const order = { expectedQuantity: 12, freeQuantity: 2 };
  assert.equal(expectedFree(order, 12, 12), 2);
  assert.equal(expectedFree(order, 12, 10), 0);
  assert.equal(expectedFree(order, 12, 11), 1);
  assert.equal(expectedFree(order, 4, 4), 2);
  assert.equal(expectedFree(order, 1, 1), 1);
  assert.equal(expectedFree(order, 12, 20), 2);
  assert.equal(expectedFree({ expectedQuantity: 5, freeQuantity: 0 }, 5, 5), 0);
});

test("a line that staff may not approve says why", () => {
  const line = {
    orderCost: 100,
    unitCost: 100,
    received: 5,
    damaged: 0,
    remainingBefore: 5,
    free: 1,
    expectedFree: 1,
  };
  assert.deepEqual(adminReasons(line), []);
  assert.deepEqual(adminReasons({ ...line, unitCost: 97 }), ["price"]);
  assert.deepEqual(adminReasons({ ...line, received: 6 }), ["excess"]);
  assert.deepEqual(adminReasons({ ...line, free: 0 }), ["free"]);
  // Only rejected units arrived: nothing is bought, so no price to check.
  assert.deepEqual(
    adminReasons({ ...line, unitCost: 1, received: 0, free: 0, expectedFree: 0 }),
    [],
  );
});

test("reorder uses the item's own levels, else the general target", () => {
  const q = (projected, min, max) => reorderQuantity({ projected, min, max, target: 10 });
  assert.equal(q(4, null, null), 6);
  assert.equal(q(4, 5, 20), 16);
  assert.equal(q(5, 5, 20), 0);
  assert.equal(q(4, 5, null), 1);
  assert.equal(q(4, null, 8), 4);
});
