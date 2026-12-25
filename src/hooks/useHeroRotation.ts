import { useEffect, useRef, useState, type FocusEvent, type PointerEvent } from "react";

/** How long each published banner stays on screen before the next one. */
export const HERO_ROTATION_MS = 5000;
/** Lets the first banner (the page's largest paint) load before its neighbours. */
const NEIGHBOR_DELAY_MS = 1500;

type Direction = 1 | -1;

/**
 * Rotates the homepage banners. Rotation waits while the visitor is hovering,
 * touching or keyboard-focusing the hero, while it is off screen or the tab is
 * hidden, and never starts by itself when reduced motion is requested.
 */
export function useHeroRotation(slideIds: string[]) {
  const stageRef = useRef<HTMLElement>(null);
  const [view, setView] = useState<{
    activeId?: string;
    leavingId?: string;
    direction: Direction;
  }>({ direction: 1 });
  const [playing, setPlaying] = useState(true);
  const [neighborsReady, setNeighborsReady] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [touching, setTouching] = useState(false);
  const [focused, setFocused] = useState(false);
  const [onScreen, setOnScreen] = useState(true);
  const [tabVisible, setTabVisible] = useState(true);

  const count = slideIds.length;
  // Tracking the id, not the index, keeps the same banner in view when a broken
  // one is dropped or the dashboard reorders them.
  const activeIndex = Math.max(0, view.activeId ? slideIds.indexOf(view.activeId) : 0);
  const activeId = slideIds[activeIndex];
  const nextId = slideIds[(activeIndex + 1) % (count || 1)];

  const show = (index: number, direction: Direction = index > activeIndex ? 1 : -1) => {
    if (index === activeIndex || !slideIds[index]) return;
    setView({ activeId: slideIds[index], leavingId: activeId, direction });
  };
  const step = (direction: Direction) => {
    if (count > 1) show((activeIndex + direction + count) % count, direction);
  };

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const respectMotion = () => {
      if (motion.matches) setPlaying(false);
    };
    respectMotion();
    motion.addEventListener("change", respectMotion);
    const onVisibility = () => setTabVisible(!document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      motion.removeEventListener("change", respectMotion);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || count < 2) return;
    const observer = new IntersectionObserver(
      ([entry]) => setOnScreen(entry.intersectionRatio >= 0.25),
      { threshold: 0.25 },
    );
    observer.observe(stage);
    const timer = window.setTimeout(() => setNeighborsReady(true), NEIGHBOR_DELAY_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [count]);

  const running =
    playing && !hovered && !touching && !focused && onScreen && tabVisible && count > 1;
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let timer: number;
    const advance = async () => {
      // Never slide in an empty frame: wait for the next artwork to be decoded.
      // A failed image is reported by its own onError, which drops that banner.
      const nextImage = stageRef.current?.querySelector<HTMLImageElement>(
        '.home-hero-layer[data-next="true"] img',
      );
      if (!nextImage) {
        timer = window.setTimeout(advance, HERO_ROTATION_MS);
        return;
      }
      try {
        await nextImage.decode();
      } catch {
        // A responsive source change or failed image must not expose a blank frame.
        if (!cancelled) timer = window.setTimeout(advance, HERO_ROTATION_MS);
        return;
      }
      if (!cancelled) setView({ activeId: nextId, leavingId: activeId, direction: 1 });
    };
    timer = window.setTimeout(advance, HERO_ROTATION_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [running, activeId, nextId]);

  return {
    stageRef,
    activeIndex,
    nextId,
    leavingId:
      view.activeId === activeId && view.leavingId && slideIds.includes(view.leavingId)
        ? view.leavingId
        : undefined,
    finishTransition: () => setView((current) => ({ ...current, leavingId: undefined })),
    direction: view.direction,
    neighborsReady,
    playing,
    setPlaying,
    show,
    step,
    holdHandlers: {
      onPointerEnter: (event: PointerEvent) => event.pointerType === "mouse" && setHovered(true),
      onPointerLeave: () => setHovered(false),
      onPointerDown: (event: PointerEvent) => event.pointerType !== "mouse" && setTouching(true),
      onPointerUp: () => setTouching(false),
      onPointerCancel: () => setTouching(false),
      onFocus: (event: FocusEvent) => setFocused(event.target.matches(":focus-visible")),
      onBlur: () => setFocused(false),
    },
  };
}
