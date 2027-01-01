import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

import { useLanguage } from "@/lib/i18n";

/**
 * Sideways strip of choices: marks the sides that hold more (`data-more-left`,
 * `data-more-right`, styled by `scroll-strip`) and brings the chosen item to
 * the middle whenever `selected` changes.
 */
export function useScrollStrip<T extends HTMLElement>(selected: string, itemCount: number) {
  // Switching language turns the strip around and changes the width of its items.
  const { language } = useLanguage();
  const router = useRouter({ warn: false });
  const ref = useRef<T>(null);
  const settled = useRef(false);

  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const mark = () => {
      const hidden = strip.scrollWidth - strip.clientWidth;
      // Right-to-left strips start at 0 and count down.
      const rtl = getComputedStyle(strip).direction === "rtl";
      const left = rtl ? hidden + strip.scrollLeft : strip.scrollLeft;
      strip.toggleAttribute("data-more-left", left > 1);
      strip.toggleAttribute("data-more-right", hidden - left > 1);
    };
    mark();
    strip.addEventListener("scroll", mark, { passive: true });
    const observer = new ResizeObserver(mark);
    observer.observe(strip);
    return () => {
      strip.removeEventListener("scroll", mark);
      observer.disconnect();
    };
  }, [itemCount, language]);

  useEffect(() => {
    const center = () => {
      const strip = ref.current;
      const item = strip?.querySelector('[aria-pressed="true"], [aria-current="page"]');
      if (!strip || !item) return;
      const box = strip.getBoundingClientRect();
      const target = item.getBoundingClientRect();
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      // Only the strip moves: scrollIntoView could move the page as well.
      strip.scrollBy({
        left: target.left + target.width / 2 - (box.left + box.width / 2),
        behavior: settled.current && !calm ? "smooth" : "instant",
      });
    };
    center();
    settled.current = true;
    // A choice is a navigation, and the router's scroll restoration then puts
    // the strip back where it was. Once it has, move again.
    const stop = router.subscribe("onRendered", () => {
      stop();
      center();
    });
    return stop;
  }, [selected, itemCount, language, router]);

  return ref;
}
