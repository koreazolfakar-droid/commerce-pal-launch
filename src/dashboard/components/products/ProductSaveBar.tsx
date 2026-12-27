import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/**
 * The save buttons end the product card. When that spot is off screen the same
 * bar floats at the bottom of the view, in the same column, so saving is always
 * one tap away without a second set of buttons.
 */
export default function ProductSaveBar({ children }: { children: ReactNode }) {
  const slotRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [floating, setFloating] = useState<{ left: number; width: number; height: number } | null>(null);

  useEffect(() => {
    const slot = slotRef.current;
    const bar = barRef.current;
    if (!slot || !bar) return;
    let visible = true;
    const measure = () => {
      if (visible) {
        setFloating(null);
        return;
      }
      const box = slot.getBoundingClientRect();
      const next = { left: Math.round(box.left), width: Math.round(box.width), height: bar.offsetHeight };
      setFloating((current) =>
        current && current.left === next.left && current.width === next.width && current.height === next.height
          ? current
          : next);
    };
    // The bottom navigation covers the end of the view below 1024px.
    const wide = window.matchMedia("(min-width: 1024px)");
    let observer: IntersectionObserver;
    const observe = () => {
      observer?.disconnect();
      observer = new IntersectionObserver(([entry]) => {
        visible = entry.intersectionRatio >= 0.9;
        measure();
      }, { rootMargin: wide.matches ? "-68px 0px 0px" : "-68px 0px -72px", threshold: [0, 0.9, 1] });
      observer.observe(slot);
    };
    observe();
    wide.addEventListener("change", observe);
    const resize = new ResizeObserver(measure);
    resize.observe(slot);
    resize.observe(bar);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      resize.disconnect();
      wide.removeEventListener("change", observe);
      window.removeEventListener("resize", measure);
    };
  }, []);

  return (
    <div ref={slotRef} className="pf-savebar-slot" style={floating ? { minHeight: floating.height } : undefined}>
      <div
        ref={barRef}
        className="dashboard-product-footer z-20 pf-savebar"
        data-floating={Boolean(floating)}
        style={floating
          ? ({ "--pf-bar-left": `${floating.left}px`, "--pf-bar-width": `${floating.width}px` } as CSSProperties)
          : undefined}
      >
        {children}
      </div>
    </div>
  );
}
