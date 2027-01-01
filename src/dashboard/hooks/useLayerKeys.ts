import { useEffect, useRef, type RefObject } from "react";

/**
 * Keys of a menu or panel that lies open, perhaps inside a dialog. Dialogs take Escape
 * and Tab on the document before React sees them, so this listens one step earlier, on
 * the window: Escape closes the menu alone and the dialog under it stays.
 */
export function useLayerKeys(
  open: boolean,
  root: RefObject<HTMLElement | null>,
  onEscape: () => void,
  onTab?: () => void,
) {
  const keys = useRef({ onEscape, onTab });
  keys.current = { onEscape, onTab };
  useEffect(() => {
    if (!open) return;
    const press = (event: KeyboardEvent) => {
      const inside =
        event.target === document.body || root.current?.contains(event.target as Node | null);
      if (!inside) return;
      if (event.key === "Tab") keys.current.onTab?.();
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      keys.current.onEscape();
    };
    window.addEventListener("keydown", press, true);
    return () => window.removeEventListener("keydown", press, true);
  }, [open, root]);
}
