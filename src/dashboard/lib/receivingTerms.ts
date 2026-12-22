// Money and quantity rules shared by the purchase-order and receiving screens.
// The database applies the same rules; these only preview them.

/** What the supplier is owed for these units. Works in cents to stay exact. */
export function paidAmount(units: number, freeUnits: number, unitCost: number) {
  return ((units - freeUnits) * Math.round(unitCost * 100)) / 100;
}

/** Cost carried by each unit once the paid amount is spread over all of them. */
export function effectiveUnitCost(units: number, freeUnits: number, unitCost: number) {
  if (units <= 0) return unitCost;
  return Math.round((paidAmount(units, freeUnits, unitCost) * 100) / units) / 100;
}

/** Order forms ask for paid and free units; the order stores the total. */
export function orderLineUnits(paidText: string, freeText: string) {
  const paid = Number(paidText.trim() || 0);
  const free = Number(freeText.trim() || 0);
  if (!Number.isSafeInteger(paid) || !Number.isSafeInteger(free) || paid < 0 || free < 0)
    return null;
  return paid + free > 0 ? { expectedQuantity: paid + free, freeQuantity: free } : null;
}

/** Staff may accept a price within 2% of the order, up or down. */
export function priceNeedsAdmin(orderCost: number, cost: number) {
  const order = Math.round(orderCost * 100);
  return Math.abs(Math.round(cost * 100) - order) * 100 > order * 2;
}

export function stockLevelWarning(input: {
  stock: number;
  incoming: number;
  min: number | null;
  max: number | null;
}): "above_max" | "below_min" | null {
  const after = input.stock + input.incoming;
  if (input.max !== null && after > input.max) return "above_max";
  if (input.min !== null && after < input.min) return "below_min";
  return null;
}

/**
 * Free units among the units received now: the paid units are counted first.
 * Assumes earlier receipts followed the order; the database has the final word.
 */
export function expectedFree(
  order: { expectedQuantity: number; freeQuantity: number },
  remainingBefore: number,
  received: number,
) {
  const before = Math.max(0, order.expectedQuantity - remainingBefore);
  const paid = order.expectedQuantity - order.freeQuantity;
  const paidLeft = Math.max(0, paid - before);
  const freeLeft = order.freeQuantity - Math.max(0, before - paid);
  return Math.max(0, Math.min(received, freeLeft, received - paidLeft));
}

export type AdminReason = "price" | "excess" | "free";

/** Why staff cannot approve this line on their own. */
export function adminReasons(line: {
  orderCost: number;
  unitCost: number;
  received: number;
  damaged: number;
  remainingBefore: number;
  free: number;
  expectedFree: number;
}): AdminReason[] {
  const delivered = line.received + line.damaged;
  const reasons: AdminReason[] = [];
  if (delivered > 0 && priceNeedsAdmin(line.orderCost, line.unitCost)) reasons.push("price");
  if (delivered > line.remainingBefore) reasons.push("excess");
  if (line.free !== line.expectedFree) reasons.push("free");
  return reasons;
}

/** Below its minimum an item is filled up to its maximum; without levels, to the general target. */
export function reorderQuantity(input: {
  projected: number;
  min: number | null;
  max: number | null;
  target: number;
}) {
  const { projected, min, max } = input;
  if (min === null) return Math.max(0, Math.min(input.target, max ?? Infinity) - projected);
  if (projected >= min) return 0;
  return Math.max(0, (max ?? min) - projected);
}
