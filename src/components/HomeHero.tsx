import { Link } from "@tanstack/react-router";

import { HeroScene } from "@/components/HeroScene";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { TrustBenefitsRail } from "@/components/TrustBenefitsRail";
import { localizeHeroSlide, type CmsHeroSlide } from "@/lib/cms";
import { CRITICAL_HERO_DESKTOP_URL, CRITICAL_HERO_MOBILE_URL } from "@/lib/criticalHero";
import { useHeroRotation } from "@/hooks/useHeroRotation";
import { useLanguage } from "@/lib/i18n";

export function HomeHero({
  cmsHeroSlides = [],
  showBenefits = true,
}: {
  cmsHeroSlides?: CmsHeroSlide[];
  showBenefits?: boolean;
}) {
  const { t, language } = useLanguage();
  const [failedCmsSlideIds, setFailedCmsSlideIds] = useState<string[]>([]);
  const [placeholderFailed, setPlaceholderFailed] = useState(false);
  const placeholderRef = useRef<HTMLImageElement>(null);

  // An image that already failed during server render never fires onError after hydration.
  useEffect(() => {
    const img = placeholderRef.current;
    if (img && img.complete && img.naturalWidth === 0) setPlaceholderFailed(true);
  }, []);
  const localizedCmsSlides = useMemo(
    () =>
      cmsHeroSlides
        .filter((slide) => Boolean(slide.image_url) && !failedCmsSlideIds.includes(slide.id))
        .map((slide) => localizeHeroSlide(slide, language)),
    [cmsHeroSlides, failedCmsSlideIds, language],
  );

  const renderedSlides = localizedCmsSlides;
  const slideCount = renderedSlides.length;
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const {
    stageRef,
    activeIndex,
    nextId,
    leavingId,
    direction,
    neighborsReady,
    playing,
    setPlaying,
    show,
    step,
    holdHandlers,
  } = useHeroRotation(renderedSlides.map((slide) => slide.id));
  const rtl = language === "ar";

  const cmsSlide = renderedSlides[activeIndex];
  // Only the visible banner and its two neighbours are mounted, and the
  // neighbours wait until the first banner has had the network to itself.
  const mountedSlides = renderedSlides.filter((slide, index) => {
    if (index === activeIndex || slide.id === leavingId) return true;
    const distance = Math.abs(index - activeIndex);
    return neighborsReady && (distance === 1 || distance === slideCount - 1);
  });
  const heroSource = localizedCmsSlides.length ? "supabase-cms" : "placeholder";

  return (
    <>
      <section
        ref={stageRef}
        aria-label={t("featuredTechnology")}
        {...holdHandlers}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          if (touch) swipe.current = { x: touch.clientX, y: touch.clientY };
        }}
        onTouchEnd={(event) => {
          const start = swipe.current;
          const touch = event.changedTouches[0];
          swipe.current = null;
          if (!start || !touch || slideCount < 2) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            // The next banner waits at the end of the reading direction.
            step((rtl ? dx > 0 : dx < 0) ? 1 : -1);
          }
        }}
        data-testid="home-hero"
        data-hero-source={heroSource}
        data-hero-id={cmsSlide?.id}
        data-hero-handle={cmsSlide ? `cms:${cmsSlide.id}` : "none"}
        className={`${cmsSlide ? "relative isolate w-full min-w-0 max-w-full overflow-hidden" : "relative isolate h-[clamp(15rem,62vw,20rem)] w-full max-w-full min-w-0 overflow-hidden rounded-lg border border-hero-border bg-hero text-hero-foreground sm:h-[22rem] md:h-[24rem] lg:h-[28rem] xl:h-[30rem]"}`}
      >
        {cmsSlide ? (
          <div
            className="home-hero-stage"
            data-multiple={slideCount > 1 || undefined}
            style={{ "--hero-shift": `${direction * (rtl ? -100 : 100)}%` } as CSSProperties}
          >
            {mountedSlides.map((slide) => {
              const active = slide.id === cmsSlide.id;
              const state = active
                ? leavingId
                  ? "entering"
                  : "active"
                : slide.id === leavingId
                  ? "leaving"
                  : "idle";
              return (
                <div
                  key={slide.id}
                  className="home-hero-layer"
                  data-state={state}
                  data-next={(!active && slide.id === nextId) || undefined}
                  inert={!active}
                  aria-hidden={!active || undefined}
                >
                  <HeroScene
                    slide={slide}
                    language={language}
                    priority={slide.id === renderedSlides[0]?.id}
                    onImageError={() =>
                      setFailedCmsSlideIds((current) =>
                        current.includes(slide.id) ? current : [...current, slide.id],
                      )
                    }
                  />
                </div>
              );
            })}
          </div>
        ) : placeholderFailed ? (
          // The stored hero image is unavailable: show a plain branded panel
          // instead of a broken-image icon on a dark box.
          <div
            data-testid="home-hero-fallback"
            className="absolute inset-0 z-[1] flex flex-col items-start justify-end gap-4 p-5 sm:p-8"
          >
            <p className="max-w-md text-xl font-semibold leading-snug sm:text-3xl">
              {t("heroFallbackTitle")}
            </p>
            <Link
              to="/shop"
              className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              {t("browseProducts")}
            </Link>
          </div>
        ) : (
          <picture
            data-testid="home-hero-media"
            aria-hidden="true"
            className="absolute inset-0 z-[1] block overflow-hidden bg-hero"
          >
            <source media="(max-width: 639px)" srcSet={CRITICAL_HERO_MOBILE_URL} />
            <img
              src={CRITICAL_HERO_DESKTOP_URL}
              alt=""
              loading="eager"
              fetchPriority="high"
              decoding="async"
              ref={placeholderRef}
              onError={() => setPlaceholderFailed(true)}
              className="h-full w-full object-cover"
            />
          </picture>
        )}

        {slideCount > 1 && (
          <div
            data-testid="home-hero-dots"
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center"
            role="group"
            aria-label={rtl ? "شرائح الهيرو" : "Hero slides"}
          >
            {/* Same quiet marker as the bottom navigation: short 2px bars, no pill or blur. */}
            <div className="hero-controls pointer-events-auto flex max-w-[calc(100%-6rem)] items-center">
              <button
                type="button"
                className="grid size-11 shrink-0 place-items-center rounded-full text-lg text-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white max-sm:hidden"
                aria-label={rtl ? "الشريحة السابقة" : "Previous slide"}
                onClick={() => step(-1)}
              >
                <ChevronLeft
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                  strokeWidth={1.9}
                />
              </button>
              <div className="flex min-w-0 flex-1 items-center overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
                {renderedSlides.map((slide, index) => (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => show(index)}
                    aria-label={
                      rtl ? `عرض صورة الهيرو ${index + 1}` : `Show hero image ${index + 1}`
                    }
                    aria-current={index === activeIndex ? "true" : undefined}
                    className="grid h-11 w-6 shrink-0 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
                  >
                    <span aria-hidden="true" className="hero-controls-bar" />
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="grid size-11 shrink-0 place-items-center rounded-full text-lg text-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white max-sm:hidden"
                aria-label={rtl ? "الشريحة التالية" : "Next slide"}
                onClick={() => step(1)}
              >
                <ChevronRight
                  aria-hidden="true"
                  className="size-4 rtl:rotate-180"
                  strokeWidth={1.9}
                />
              </button>
            </div>
            <button
              type="button"
              className="hero-controls pointer-events-auto absolute bottom-0 end-0 grid size-11 place-items-center rounded-full text-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
              aria-label={
                playing
                  ? rtl
                    ? "إيقاف التقليب التلقائي"
                    : "Pause slideshow"
                  : rtl
                    ? "تشغيل التقليب التلقائي"
                    : "Play slideshow"
              }
              onClick={() => setPlaying(!playing)}
            >
              {playing ? (
                <Pause aria-hidden="true" className="size-2.5 fill-current stroke-none" />
              ) : (
                <Play aria-hidden="true" className="size-2.5 fill-current stroke-none" />
              )}
            </button>
          </div>
        )}
      </section>

      {showBenefits ? (
        <div className="mt-3 sm:mt-4">
          <TrustBenefitsRail />
        </div>
      ) : null}
    </>
  );
}
