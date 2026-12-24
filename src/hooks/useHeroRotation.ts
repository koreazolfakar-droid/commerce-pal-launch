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
  const [held, setHeld] = useState(false);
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
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(false);
    const onVisibility = () => setTabVisible(!document.hidden);
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || count < 2) return;
    const observer = new IntersectionObserver(
      ([entry]) => setOnScreen(Boolean(entry?.isIntersecting)),
      { threshold: 0.25 },
    );
    observer.observe(stage);
    const timer = window.setTimeout(() => setNeighborsReady(true), NEIGHBOR_DELAY_MS);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [count]);

  const running = playing && !held && onScreen && tabVisible && count > 1;
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      // Never slide in an empty frame: wait for the next artwork to be decoded.
      // A failed image is reported by its own onError, which drops that banner.
      const nextImage = stageRef.current?.querySelector<HTMLImageElement>(
        '.home-hero-layer[data-next="true"] img',
      );
      await nextImage?.decode().catch(() => undefined);
      if (!cancelled) setView({ activeId: nextId, leavingId: activeId, direction: 1 });
    }, HERO_ROTATION_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [running, activeId, nextId]);

  return {
    stageRef,
    activeIndex,
    nextId,
    leavingId: view.leavingId === activeId ? undefined : view.leavingId,
    direction: view.direction,
    neighborsReady,
    playing,
    setPlaying,
    show,
    step,
    holdHandlers: {
      onPointerEnter: (event: PointerEvent) => event.pointerType === "mouse" && setHeld(true),
      onPointerLeave: () => setHeld(false),
      onPointerDown: () => setHeld(true),
      onPointerUp: (event: PointerEvent) => event.pointerType !== "mouse" && setHeld(false),
      onPointerCancel: () => setHeld(false),
      onFocus: (event: FocusEvent) => event.target.matches(":focus-visible") && setHeld(true),
      onBlur: () => setHeld(false),
    },
  };
}
