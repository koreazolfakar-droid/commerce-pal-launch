import { useSyncExternalStore } from "react";

/** Follows a CSS media query; false while rendering on the server. */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", changed);
      return () => media.removeEventListener("change", changed);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Room for a list with a record's panel beside it. */
export const SIDE_PANEL_QUERY = "(min-width: 1240px)";
