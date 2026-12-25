import { Link } from "@tanstack/react-router";

import { HeroBelowActions, HeroScene } from "@/components/HeroScene";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type CSSProperties } from "react";

import { TrustBenefitsRail } from "@/components/TrustBenefitsRail";
import { localizeHeroSlide, type CmsHeroState } from "@/lib/cms";
import { useHeroRotation } from "@/hooks/useHeroRotation";
import { useLanguage } from "@/lib/i18n";

export function HomeHero({
  heroState,
  showBenefits = true,
}: {
  heroState?: CmsHeroState;
  showBenefits?: boolean;
}) {
  const { t, language } = useLanguage();
  const [failedImages, setFailedImages] = useState<string[]>([]);
  const onImageError = useCallback((url: string) => {
    setFailedImages((current) => (current.includes(url) ? current : [...current, url]));
  }, []);
  const resolvedHeroState = heroState ?? { status: "loading" as const, slides: [] };
  const cmsHeroSlides = resolvedHeroState.slides;
  const localizedCmsSlides = useMemo(
    () =>
      cmsHeroSlides
        .filter((slide) => Boolean(slide.image_url))
        .flatMap((slide) => {
          const localized = localizeHeroSlide(slide, language);
          const mobile = slide.mobile_image_url;
          if (!failedImages.includes(slide.image_url)) {
            return mobile && failedImages.includes(mobile)
              ? [{ ...localized, mobile_image_url: null }]
              : [localized];
          }
          if (!mobile || failedImages.includes(mobile)) return [];
          return [
            {
              ...localized,
              image_url: mobile,
              image_alt_en: slide.mobile_image_alt_en || slide.image_alt_en,
              image_alt_ar: slide.mobile_image_alt_ar || slide.image_alt_ar,
            },
          ];
        }),
    [cmsHeroSlides, failedImages, language],
  );

  const renderedSlides = localizedCmsSlides;
  const slideCount = renderedSlides.length;
  const heroStatus =
    resolvedHeroState.status === "success" && renderedSlides.length === 0
      ? "error"
      : resolvedHeroState.status;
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
    finishTransition,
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
  const heroSource = cmsSlide ? "supabase-cms" : heroStatus;

  return (
    <>
      <section
        ref={stageRef}
        aria-label={t("featuredTechnology")}
        {...holdHandlers}
        onTouchStart={(event) => {
          const touch = event.touches[0];
          swipe.current =
            touch &&
            event.touches.length === 1 &&
            !(event.target as Element).closest(".hero-controls")
              ? { x: touch.clientX, y: touch.clientY }
              : null;
        }}
        onTouchCancel={() => {
          swipe.current = null;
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
        data-hero-state={heroStatus}
        data-hero-id={cmsSlide?.id}
        data-hero-handle={cmsSlide ? `cms:${cmsSlide.id}` : "none"}
        className={`${cmsSlide ? "relative isolate grid w-full min-w-0 max-w-full overflow-hidden" : "relative isolate h-[clamp(15rem,62vw,20rem)] w-full max-w-full min-w-0 overflow-hidden rounded-lg border border-hero-border bg-hero text-hero-foreground sm:h-[22rem] md:h-[24rem] lg:h-[28rem] xl:h-[30rem]"}`}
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
                  onAnimationEnd={state === "entering" ? finishTransition : undefined}
                  className="home-hero-layer"
                  data-state={state}
                  data-next={(!active && slide.id === nextId) || undefined}
                  inert={!active}
                  aria-hidden={!active || undefined}
                >
                  <HeroScene
                    slide={slide}
                    language={language}
                    separateActions
                    priority={active}
                    onImageError={onImageError}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div
            data-testid="home-hero-state-panel"
            data-hero-state={heroStatus}
            aria-busy={heroStatus === "loading" || undefined}
            className="absolute inset-0 z-[1] flex flex-col items-start justify-end gap-4 bg-hero p-5 text-hero-foreground sm:p-8"
          >
            <p
              className="max-w-md text-xl font-semibold leading-snug sm:text-3xl"
              role={
                heroStatus === "error" ? "alert" : heroStatus === "loading" ? "status" : undefined
              }
            >
              {t("heroFallbackTitle")}
            </p>
            {heroStatus !== "loading" ? (
              <Link
                to="/shop"
                className="inline-flex min-h-11 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                {t("browseProducts")}
              </Link>
            ) : null}
          </div>
        )}

        {slideCount > 1 && (
          <div
            data-testid="home-hero-dots"
            className="pointer-events-none relative z-20 col-start-1 row-start-1 flex min-w-0 self-end justify-center"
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
        {cmsSlide && <HeroBelowActions slides={renderedSlides} activeId={cmsSlide.id} />}
      </section>

      {showBenefits ? (
        <div className="mt-3 sm:mt-4">
          <TrustBenefitsRail />
        </div>
      ) : null}
    </>
  );
}
