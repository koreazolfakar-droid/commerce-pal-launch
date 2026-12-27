/**
 * How the orders list search box narrows the list.
 *
 * Staff type a local phone number (70396180, 03 123456) far more often than an
 * internal order number, and phones are stored with the country code
 * (+96170396180). A long run of digits is therefore searched as a phone too,
 * while a short one (an order number like 38) stays an exact match.
 */
export type OrderSearchFilter =
  | { kind: "none" }
  | { kind: "orderNumber"; value: number }
  | { kind: "publicNumber"; value: string }
  | { kind: "orderNumberOrPhone"; orderNumber: number | null; phoneDigits: string }
  | { kind: "text"; value: string };

/** Fewer digits than this is an order number, never a phone. */
const PHONE_MIN_DIGITS = 6;
/** Largest value the integer order_number column can hold. */
const MAX_ORDER_NUMBER = 2_147_483_647;

export function orderSearchFilter(raw: string): OrderSearchFilter {
  const search = raw.trim();
  if (!search) return { kind: "none" };
  if (/^\d{5}-\d{5}$/.test(search)) return { kind: "publicNumber", value: search };

  const compact = search.replace(/[\s()-]/g, "");
  if (/^\+?\d+$/.test(compact)) {
    const digits = compact.replace(/^\+/, "");
    if (digits.length < PHONE_MIN_DIGITS && !compact.startsWith("+")) {
      return { kind: "orderNumber", value: Number(digits) };
    }
    // A local number written with its trunk 0 (03 123456) is stored without it.
    const phoneDigits = digits.replace(/^0+/, "") || digits;
    const asNumber = Number(phoneDigits);
    return {
      kind: "orderNumberOrPhone",
      orderNumber:
        !compact.startsWith("+") && Number.isSafeInteger(asNumber) && asNumber <= MAX_ORDER_NUMBER
          ? asNumber
          : null,
      phoneDigits,
    };
  }

  const value = search
    .replace(/[%_,()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return value ? { kind: "text", value } : { kind: "none" };
}
