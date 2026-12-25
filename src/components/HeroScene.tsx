import {
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import type { CmsHeroSlide } from "@/lib/cms";
import {
  defaultHeroLayout,
  moveHeroPoint,
  normalizeHeroVisualConfig,
  type HeroLayout,
  type HeroVisualConfig,
} from "@/lib/heroDesign";
import "./hero-scene.css";

type Part = keyof HeroLayout;
type Editor = {
  mode: "desktop" | "mobile";
  selected: Part;
  onSelect: (part: Part) => void;
  onChange: (config: HeroVisualConfig) => void;
  onStart: () => void;
  onEnd: () => void;
};
function href(type: string | undefined, value: string | null | undefined) {
  if (!value) return undefined;
  if (type === "product") return `/product/${encodeURIComponent(value)}`;
  if (type === "collection") return `/collections/${encodeURIComponent(value)}`;
  if (type === "url" && (/^\/(?!\/)/.test(value) || /^https?:\/\//i.test(value))) return value;
  return undefined;
}
function heroButtons(slide: CmsHeroSlide) {
  return [
    {
      label: slide.button_label,
      url: href(slide.target_type, slide.target_value),
      style: slide.button_style,
      blank: slide.open_in_new_tab,
    },
    {
      label: slide.secondary_button_label,
      url: href(slide.secondary_target_type, slide.secondary_target_value),
      style: slide.secondary_button_style,
      blank: slide.secondary_open_in_new_tab,
    },
  ].filter((button) => button.label && button.url);
}

function HeroButtons({
  buttons,
  nonInteractive,
}: {
  buttons: ReturnType<typeof heroButtons>;
  nonInteractive: boolean;
}) {
  return (
    <div className="hero-scene-buttons-row">
      {buttons.map((button, i) =>
        nonInteractive ? (
          <span key={i} className="hero-scene-button" data-style={button.style}>
            {button.label}
          </span>
        ) : (
          <a
            key={i}
            className="hero-scene-button"
            data-style={button.style}
            href={button.url}
            target={button.blank ? "_blank" : undefined}
            rel={button.blank ? "noopener noreferrer" : undefined}
          >
            {button.label}
          </a>
        ),
      )}
    </div>
  );
}

// Measure all below-image button rows in one grid, without loading any extra artwork.
export function HeroBelowActions({
  slides,
  activeId,
}: {
  slides: CmsHeroSlide[];
  activeId: string;
}) {
  return (
    <div className="grid">
      {slides.map((slide) => {
        if (slide.visual_config?.buttonPlacement !== "below") return null;
        const buttons = heroButtons(slide);
        if (!buttons.length) return null;
        const hidden = slide.id !== activeId;
        return (
          <div
            key={slide.id}
            className="hero-scene hero-scene-below col-start-1 row-start-1"
            aria-hidden={hidden || undefined}
            inert={hidden}
            data-align={slide.content_alignment}
            data-radius={slide.visual_config.buttonRadius}
          >
            <HeroButtons buttons={buttons} nonInteractive={hidden} />
          </div>
        );
      })}
    </div>
  );
}

export function HeroScene({
  slide,
  language,
  editor,
  onImageError,
  separateActions = false,
  priority = false,
}: {
  slide: CmsHeroSlide;
  language: "ar" | "en";
  editor?: Editor;
  onImageError?: (url: string) => void;
  separateActions?: boolean;
  priority?: boolean;
}) {
  const config = normalizeHeroVisualConfig(slide.visual_config);
  const fallback = defaultHeroLayout(config, slide.content_alignment, language === "ar");
  const desktop = config.desktopLayout ?? fallback,
    mobile = config.mobileLayout ?? fallback;
  const current = editor?.mode === "mobile" ? mobile : desktop;
  const drag = useRef<{
    id: number;
    part: Part;
    x: number;
    y: number;
    width: number;
    height: number;
    config: HeroVisualConfig;
    layout: HeroLayout;
  } | null>(null);
  const placement = config.buttonPlacement ?? "inline";
  const free = placement === "free" || Boolean(config.desktopLayout || config.mobileLayout);
  const mobileImage = slide.mobile_image_url || slide.image_url;
  const imageRef = useRef<HTMLImageElement>(null);
  const mobileViewport = useMediaQuery("(max-width: 639px)");
  const useMobileImage =
    Boolean(slide.mobile_image_url) && (editor ? editor.mode === "mobile" : mobileViewport);
  const alt =
    (useMobileImage &&
      (language === "ar" ? slide.mobile_image_alt_ar : slide.mobile_image_alt_en)) ||
    (language === "ar" ? slide.image_alt_ar : slide.image_alt_en) ||
    slide.title ||
    "Space Call";

  const reportFailure = useCallback(
    (image: HTMLImageElement) => {
      const url =
        image.currentSrc && image.currentSrc !== image.src ? mobileImage : slide.image_url;
      onImageError?.(url);
    },
    [mobileImage, slide.image_url, onImageError],
  );

  // An SSR image may already have failed before React attaches event handlers.
  useEffect(() => {
    const image = imageRef.current;
    if (image?.complete && !image.naturalWidth && image.currentSrc) {
      reportFailure(image);
    }
  }, [reportFailure]);
  const desktopFocus = config.focalPoint ?? { x: 50, y: 50 };
  const mobileFocus = config.mobileFocalPoint ?? desktopFocus;
  const ar = language === "ar";
  const patch = (part: Part, next: HeroLayout[Part], base = config, oldLayout = current) =>
    editor?.onChange({
      ...base,
      [editor.mode === "mobile" ? "mobileLayout" : "desktopLayout"]: {
        ...oldLayout,
        [part]: next,
      },
    });
  const down = (event: PointerEvent<HTMLDivElement>, part: Part) => {
    if (!editor || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    editor.onSelect(part);
    editor.onStart();
    const el = event.currentTarget,
      parent = el.parentElement!;
    const box = el.getBoundingClientRect(),
      canvas = parent.getBoundingClientRect();
    drag.current = {
      id: event.pointerId,
      part,
      x: event.clientX,
      y: event.clientY,
      width: canvas.width - box.width,
      height: canvas.height - box.height,
      config,
      layout: {
        ...current,
        [part]: {
          x:
            canvas.width > box.width
              ? ((box.left - canvas.left) / (canvas.width - box.width)) * 100
              : 0,
          y:
            canvas.height > box.height
              ? ((box.top - canvas.top) / (canvas.height - box.height)) * 100
              : 0,
        },
      },
    };
    el.setPointerCapture(event.pointerId);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== event.pointerId) return;
    patch(
      d.part,
      moveHeroPoint(d.layout[d.part], event.clientX - d.x, event.clientY - d.y, d.width, d.height),
      d.config,
      d.layout,
    );
  };
  const end = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    editor?.onEnd();
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const positioned = (part: Part, children: ReactNode) => {
    const positionStyle = {
      "--hero-x": `${desktop[part].x}%`,
      "--hero-y": `${desktop[part].y}%`,
      "--hero-mx": `${mobile[part].x}%`,
      "--hero-my": `${mobile[part].y}%`,
      "--hero-tx": `${-desktop[part].x}%`,
      "--hero-ty": `${-desktop[part].y}%`,
      "--hero-mtx": `${-mobile[part].x}%`,
      "--hero-mty": `${-mobile[part].y}%`,
    } as CSSProperties;
    return (
      <div
        data-hero-part={part}
        data-selected={editor?.selected === part || undefined}
        className={`hero-scene-part hero-scene-${part}`}
        style={positionStyle}
        tabIndex={editor ? 0 : undefined}
        role={editor ? "group" : undefined}
        aria-label={
          editor
            ? ar
              ? part === "content"
                ? "تحريك النص"
                : "تحريك الأزرار"
              : `Move ${part}`
            : undefined
        }
        onPointerDown={editor ? (e) => down(e, part) : undefined}
        onPointerMove={editor ? move : undefined}
        onPointerUp={editor ? end : undefined}
        onPointerCancel={editor ? end : undefined}
        onKeyDown={
          editor
            ? (e) => {
                if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
                e.preventDefault();
                editor.onStart();
                const step = e.shiftKey ? 10 : 1;
                patch(
                  part,
                  moveHeroPoint(
                    current[part],
                    e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0,
                    e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0,
                    100,
                    100,
                  ),
                );
                editor.onEnd();
              }
            : undefined
        }
      >
        {children}
      </div>
    );
  };
  const buttons = heroButtons(slide);
  const hasInlineContent = Boolean(
    slide.eyebrow ||
    slide.title ||
    slide.subtitle ||
    (placement === "inline" && buttons.length > 0),
  );
  // Merchant artwork often includes its own printed CTA. Make that image
  // actionable even when there is no separately configured text/button.
  const artworkOnly = !slide.title && !slide.subtitle && !slide.eyebrow && buttons.length === 0;
  const artworkHref =
    artworkOnly && !editor
      ? href(slide.target_type, slide.target_value) ||
        (!slide.target_value && (!slide.target_type || slide.target_type === "none")
          ? "/shop"
          : undefined)
      : undefined;
  const buttonNodes = <HeroButtons buttons={buttons} nonInteractive={Boolean(editor)} />;
  return (
    <div
      className="hero-scene"
      data-editor={editor ? "true" : undefined}
      data-mode={editor?.mode}
      data-mobile-crop={Boolean(config.mobileFocalPoint) || undefined}
      data-artwork-only={(artworkOnly && !config.focalPoint) || undefined}
      data-size={config.titleSize}
      data-width={config.contentWidth}
      data-radius={config.buttonRadius}
      data-theme={slide.content_theme ?? "light"}
      data-align={slide.content_alignment ?? "start"}
      data-vertical={config.vertical}
      data-free={free || undefined}
      dir={ar ? "rtl" : "ltr"}
    >
      <div className="hero-scene-canvas" data-testid="home-hero-media">
        {artworkHref ? (
          <a
            href={artworkHref}
            aria-label={alt === "Space Call" ? (ar ? "تصفّح المنتجات" : "Shop products") : alt}
            className="absolute inset-0 z-[4] rounded-[inherit] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-primary"
            target={slide.open_in_new_tab ? "_blank" : undefined}
            rel={slide.open_in_new_tab ? "noopener noreferrer" : undefined}
          />
        ) : null}
        <picture className="hero-scene-artwork">
          {!editor ? <source media="(max-width: 639px)" srcSet={mobileImage} /> : null}
          <img
            src={editor?.mode === "mobile" ? mobileImage : slide.image_url}
            ref={imageRef}
            alt={alt}
            draggable={false}
            onError={(event) => reportFailure(event.currentTarget)}
            loading="eager"
            fetchPriority={priority ? "high" : "auto"}
            decoding="async"
            style={
              {
                "--hero-focus-x": `${desktopFocus.x}%`,
                "--hero-focus-y": `${desktopFocus.y}%`,
                "--hero-mobile-focus-x": `${mobileFocus.x}%`,
                "--hero-mobile-focus-y": `${mobileFocus.y}%`,
              } as CSSProperties
            }
          />
        </picture>
        <div
          className="hero-scene-shade"
          style={{
            opacity: Math.max(0, Math.min(90, slide.overlay_opacity ?? 20)) / 100,
          }}
        />
        <div className="hero-scene-safe" data-testid="home-hero-content">
          {hasInlineContent ? (
            positioned(
              "content",
              <div className="hero-scene-copy">
                {slide.eyebrow ? <div className="hero-scene-eyebrow">{slide.eyebrow}</div> : null}
                {slide.title ? <h2>{slide.title}</h2> : null}
                {slide.subtitle ? <p>{slide.subtitle}</p> : null}
                {placement === "inline" && buttons.length > 0 ? buttonNodes : null}
              </div>,
            )
          ) : editor ? (
            <span className="hero-scene-editor-empty">
              {ar ? "لا يوجد نص بعد" : "No content yet"}
            </span>
          ) : null}
          {placement === "free" && buttons.length > 0 ? positioned("buttons", buttonNodes) : null}
        </div>
      </div>
      {!separateActions && placement === "below" && buttons.length > 0 ? (
        <div className="hero-scene-below">{buttonNodes}</div>
      ) : null}
    </div>
  );
}
