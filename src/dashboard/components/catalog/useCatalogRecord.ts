import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import { useEffect, useRef } from "react";
import { useLocation } from "wouter";

/** Room for the list with the chosen category or brand beside it. */
const BESIDE_QUERY = "(min-width: 1024px)";

/**
 * Which category or brand is open, kept in the address (`?item=`). Beside the
 * list it only changes the panel. Where there is one view at a time (phones and
 * the grid) opening is a step forward, so the browser's Back returns to the list.
 */
export function useCatalogRecord(grid: boolean, exists: (id: string) => boolean) {
  const [item, setItem] = useDashboardQueryState<string>("item", "");
  const [path, navigate] = useLocation();
  const beside = useMediaQuery(BESIDE_QUERY);
  const single = !beside || grid;
  const open = Boolean(item) && exists(item);
  const stepped = useRef(false);
  const listTop = useRef(0);
  const wasOpen = useRef(open);

  const select = (id: string) => {
    if (!id || !single || open) {
      setItem(id);
      return;
    }
    listTop.current = window.scrollY;
    stepped.current = true;
    const params = new URLSearchParams(window.location.search);
    params.set("item", id);
    navigate(`${path}?${params}`);
  };
  const close = () => {
    if (stepped.current) {
      stepped.current = false;
      window.history.back();
    } else setItem("");
  };

  // One view replaces the other: start at its top, and return to the same row.
  const lastItem = useRef(item);
  if (open) lastItem.current = item;
  useEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    if (!single) return;
    if (open) {
      window.scrollTo({ top: 0, behavior: "instant" });
      document.getElementById("catalog-record-name")?.focus({ preventScroll: true });
    } else {
      window.scrollTo({ top: listTop.current, behavior: "instant" });
      document
        .querySelector<HTMLElement>(`[data-catalog-open="${CSS.escape(lastItem.current)}"]`)
        ?.focus({ preventScroll: true });
    }
  }, [open, single]);

  return { item, open, single, select, close };
}
