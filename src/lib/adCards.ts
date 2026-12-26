/**
 * Rules for the ad cards of the home page. The storefront and the dashboard
 * share this file so that a status shown to staff matches what a customer sees.
 */
export type AdCardLinkType = "brand" | "collection";

export type AdCardStatus = "off" | "scheduled" | "expired" | "blocked" | "live" | "waiting";

/** The page shows the first two live cards; more would push the products away. */
export const AD_CARDS_ON_PAGE = 2;
export const AD_CARD_PRODUCTS = 3;

/** The places a card can take, from the top of the home page to its end. */
export const AD_CARD_PLACEMENTS = [
  "after_hero",
  "after_categories",
  "after_brands",
  "after_featured",
  "after_deals",
  "after_new_items",
  "after_brand_sections",
] as const;
export type AdCardPlacement = (typeof AD_CARD_PLACEMENTS)[number];

type AdCardState = {
  isEnabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  /** Customers cannot see it: its page is hidden, or it has nothing to sell. */
  blocked: boolean;
};

export const adCardEnded = (card: { endsAt: string | null }, now = Date.now()) =>
  card.endsAt !== null && Date.parse(card.endsAt) <= now;

function ownStatus(card: AdCardState, now: number): Exclude<AdCardStatus, "waiting"> {
  if (!card.isEnabled) return "off";
  if (card.startsAt !== null && Date.parse(card.startsAt) > now) return "scheduled";
  if (adCardEnded(card, now)) return "expired";
  return card.blocked ? "blocked" : "live";
}

/** `cards` is the complete list in its order: a live card can wait behind earlier ones. */
export function adCardStatus(cards: AdCardState[], index: number, now = Date.now()): AdCardStatus {
  const status = ownStatus(cards[index]!, now);
  if (status !== "live") return status;
  const ahead = cards.slice(0, index).filter((card) => ownStatus(card, now) === "live").length;
  return ahead < AD_CARDS_ON_PAGE ? "live" : "waiting";
}

export function adCardTitle(card: { titleAr: string; titleEn: string }, language: string) {
  return language === "ar" ? card.titleAr || card.titleEn : card.titleEn || card.titleAr;
}

/**
 * The products a customer meets: the chosen ones in their places, and an
 * in-stock product of the same brand or collection wherever one cannot be sold.
 */
export function pickAdCardProducts<T>(
  chosenIds: string[],
  chosen: T[],
  others: T[],
  { id, inStock }: { id: (product: T) => string; inStock: (product: T) => boolean },
): T[] {
  const sellable = new Map(chosen.filter(inStock).map((product) => [id(product), product]));
  const spare = others.filter(
    (product) =>
      inStock(product) && !(sellable.has(id(product)) && chosenIds.includes(id(product))),
  );
  const ids = [...new Set(chosenIds)];
  return Array.from({ length: AD_CARD_PRODUCTS }, (_, place) => ids[place]).flatMap((chosenId) => {
    const product = (chosenId && sellable.get(chosenId)) || spare.shift();
    return product ? [product] : [];
  });
}

/** What `read` answers within `graceMs` from now, otherwise null: it is not worth a longer wait. */
export function readySoon<T>(read: Promise<T>, graceMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), graceMs);
    read.then(resolve, () => resolve(null)).finally(() => clearTimeout(timer));
  });
}
