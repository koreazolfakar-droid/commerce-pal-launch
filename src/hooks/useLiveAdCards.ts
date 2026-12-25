import { useCallback, useEffect, useState } from "react";

import { AD_CARDS_ON_PAGE, adCardEnded } from "@/lib/adCards";
import type { HomeAdCard } from "@/lib/adCardsQuery";

/**
 * The first two cards a customer can use, wherever they stand on the page. One
 * that ends, or that reports itself with `block`, leaves its place to the next.
 */
export function useLiveAdCards(cards: HomeAdCard[]) {
  const [now, setNow] = useState(() => Date.now());
  // Kept for this answer of the server only: an edited card gets a new chance.
  const [blocked, setBlocked] = useState({ cards, ids: [] as string[] });
  const blockedIds = blocked.cards === cards ? blocked.ids : [];
  const block = useCallback(
    (id: string) =>
      setBlocked((current) => ({
        cards,
        ids: [...(current.cards === cards ? current.ids : []), id],
      })),
    [cards],
  );
  const live = cards
    .filter((card) => !adCardEnded(card, now) && !blockedIds.includes(card.id))
    .slice(0, AD_CARDS_ON_PAGE);
  const nextEnd = Math.min(
    ...live.flatMap((card) => (card.endsAt ? [Date.parse(card.endsAt)] : [])),
  );

  useEffect(() => {
    if (!Number.isFinite(nextEnd)) return;
    // Browsers fire at once for a delay above 24.8 days.
    const delay = Math.min(Math.max(nextEnd - Date.now(), 0), 2 ** 31 - 1);
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [nextEnd, now]);

  return { live, block };
}
