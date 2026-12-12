import { warmSearchIndex } from "@/lib/storefrontData";

/**
 * Called as soon as a shopper reaches for a search field (pointer down or
 * focus), before the click opens the search dialog: the dialog's code and the
 * catalogue it searches start loading a few hundred milliseconds earlier.
 * Both loads are deduplicated, so calling this repeatedly is cheap.
 */
export function warmSearch() {
  if (typeof window === "undefined") return;
  void import("@/components/SearchOverlay").catch(() => undefined);
  void warmSearchIndex().catch(() => undefined);
}
