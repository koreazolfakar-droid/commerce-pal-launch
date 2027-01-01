import { useLanguage } from "@/dashboard/i18n";
import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Redo2, RotateCcw, Undo2 } from "lucide-react";
import { HeroScene } from "@/components/HeroScene";
import { localizedCmsText, type CmsHeroSlide } from "@/lib/cms";
import {
  defaultHeroLayout,
  normalizeHeroVisualConfig,
  type HeroLayout,
  type HeroVisualConfig,
} from "@/lib/heroDesign";
import { Field } from "@/dashboard/components/campaignFormFields";
import { Fold } from "@/dashboard/components/store-content/StoreParts";
import type { DashboardHeroInput } from "@/dashboard/data/hero";

export function HeroVisualEditor({
  form,
  onChange,
  mode,
  language,
  tools,
}: {
  form: DashboardHeroInput;
  onChange: (form: DashboardHeroInput) => void;
  mode: "desktop" | "mobile";
  language: "en" | "ar";
  /** What can be done with the picture itself, right under it. */
  tools?: ReactNode;
}) {
  const { lang } = useLanguage();
  const ar = language === "ar";
  // Editor chrome follows the dashboard language; the preview follows the slide language.
  const uiAr = lang === "ar";
  const [selected, setSelected] = useState<keyof HeroLayout>("content");
  const [cropMode, setCropMode] = useState(false);
  const [history, setHistory] = useState<DashboardHeroInput[]>([]);
  const [future, setFuture] = useState<DashboardHeroInput[]>([]);
  const latest = useRef(form);
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 390, height: 320, canvasHeight: 320 });
  const previewWidth = mode === "mobile" ? 390 : 960;
  useEffect(() => {
    latest.current = form;
  }, [form]);

  useEffect(() => {
    if (!host.current || !scene.current) return;
    const observer = new ResizeObserver(() =>
      setDimensions({
        width: host.current?.clientWidth ?? 390,
        height: scene.current?.offsetHeight ?? 320,
        canvasHeight:
          scene.current?.querySelector<HTMLElement>(".hero-scene-canvas")?.offsetHeight ?? 320,
      }),
    );
    observer.observe(host.current);
    observer.observe(scene.current);
    return () => observer.disconnect();
  }, [mode]);
  const scale = Math.min(1, dimensions.width / previewWidth);
  const checkpoint = () => {
    setHistory((h) => [...h.slice(-29), latest.current]);
    setFuture([]);
  };
  const apply = (next: DashboardHeroInput) => {
    checkpoint();
    onChange(next);
  };
  const config = normalizeHeroVisualConfig(form.visualConfig);
  const layoutKey = mode === "mobile" ? "mobileLayout" : "desktopLayout";
  const layout = config[layoutKey] ?? defaultHeroLayout(config, form.contentAlignment, ar);
  const focusKey: "focalPoint" | "mobileFocalPoint" =
    mode === "mobile" ? "mobileFocalPoint" : "focalPoint";
  const focus = config[focusKey] ?? config.focalPoint ?? { x: 50, y: 50 };
  const updateFocusFromPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const nextFocus = {
      x: Math.max(0, Math.min(100, Math.round(((event.clientX - box.left) / box.width) * 100))),
      y: Math.max(0, Math.min(100, Math.round(((event.clientY - box.top) / box.height) * 100))),
    };
    const live = latest.current;
    const liveConfig = normalizeHeroVisualConfig(live.visualConfig);
    onChange({
      ...live,
      visualConfig: {
        ...liveConfig,
        [focusKey]: nextFocus,
      },
    });
  };
  const updateConfig = (patch: Partial<HeroVisualConfig>) =>
    apply({ ...form, visualConfig: { ...config, ...patch } });
  const slide: CmsHeroSlide = {
    id: "preview",
    title: localizedCmsText(language, form.titleEn, form.titleAr, form.titleEn) ?? null,
    subtitle: localizedCmsText(language, form.subtitleEn, form.subtitleAr, form.subtitleEn) ?? null,
    eyebrow: localizedCmsText(language, form.eyebrowEn, form.eyebrowAr, form.eyebrowEn) ?? null,
    image_url: form.imageUrl,
    mobile_image_url: form.mobileImageUrl || null,
    image_alt_en: form.imageAltEn,
    image_alt_ar: form.imageAltAr,
    mobile_image_alt_en: form.mobileImageAltEn,
    mobile_image_alt_ar: form.mobileImageAltAr,
    button_label:
      localizedCmsText(language, form.buttonLabelEn, form.buttonLabelAr, form.buttonLabelEn) ??
      null,
    target_type: form.targetType,
    target_value: form.targetValue,
    secondary_button_label:
      localizedCmsText(
        language,
        form.secondaryButtonLabelEn,
        form.secondaryButtonLabelAr,
        form.secondaryButtonLabelEn,
      ) ?? null,
    secondary_target_type: form.secondaryTargetType,
    secondary_target_value: form.secondaryTargetValue,
    sort_order: 0,
    content_alignment: form.contentAlignment,
    content_theme: form.contentTheme,
    overlay_opacity: form.overlayOpacity,
    button_style: form.buttonStyle,
    secondary_button_style: form.secondaryButtonStyle,
    visual_config: config,
  };

  const hasPreviewImage =
    mode === "mobile" ? Boolean(form.mobileImageUrl || form.imageUrl) : Boolean(form.imageUrl);

  useEffect(() => {
    if (!hasPreviewImage && cropMode) setCropMode(false);
  }, [cropMode, hasPreviewImage]);

  const word = (en: string, arabic: string) => (uiAr ? arabic : en);
  const focusSlider = (axis: "x" | "y", label: string) => (
    <Field
      label={
        <>
          {label}
          <bdi className="tabular-nums">{focus[axis]}%</bdi>
        </>
      }
    >
      <input
        type="range"
        dir="ltr"
        min="0"
        max="100"
        value={focus[axis]}
        onPointerDown={checkpoint}
        onChange={(event) =>
          onChange({
            ...form,
            visualConfig: {
              ...config,
              [focusKey]: { ...focus, [axis]: Number(event.target.value) },
            },
          })
        }
      />
    </Field>
  );

  return (
    <div className="st-visual" dir={uiAr ? "rtl" : "ltr"}>
      <div
        className="sc-seg st-visual-modes"
        role="group"
        aria-label={word("Edit on the preview", "شو بدك تعدّل بالمعاينة")}
      >
        <button
          type="button"
          aria-pressed={!cropMode}
          onClick={() => setCropMode(false)}
          title={word("Text & buttons", "النص والأزرار")}
        >
          {word("Content", "المحتوى")}
        </button>
        <button
          type="button"
          aria-pressed={cropMode}
          disabled={!hasPreviewImage}
          onClick={() => setCropMode(true)}
          title={word("Adjust image by touch", "ضبط الصورة باللمس")}
        >
          {word("Image", "الصورة")}
        </button>
      </div>

      <div
        ref={host}
        dir={ar ? "rtl" : "ltr"}
        className={`st-scene relative mx-auto w-full overflow-hidden ${
          mode === "desktop" ? "max-w-[360px]" : "max-w-[390px]"
        }`}
        style={{ height: dimensions.height * scale }}
      >
        <div
          ref={scene}
          style={{
            width: previewWidth,
            transform: `scale(${scale})`,
            transformOrigin: ar ? "top right" : "top left",
            marginInline: "auto",
          }}
        >
          {hasPreviewImage ? (
            <HeroScene
              slide={slide}
              language={language}
              editor={{
                mode,
                selected,
                onSelect: setSelected,
                onStart: checkpoint,
                onEnd: () => {},
                onChange: (visualConfig) => onChange({ ...latest.current, visualConfig }),
              }}
            />
          ) : (
            // The words sit over the scaled scene, so they keep their size.
            <div className="aspect-[16/9]" />
          )}
        </div>

        {cropMode && hasPreviewImage ? (
          <div
            className="st-focal absolute inset-0 z-20 touch-none cursor-crosshair"
            style={{ height: dimensions.canvasHeight * scale }}
            tabIndex={0}
            role="group"
            aria-label={word("Move the hero image focal point", "حرّك نقطة تركيز صورة البنر")}
            onPointerDown={(event) => {
              checkpoint();
              event.currentTarget.setPointerCapture(event.pointerId);
              updateFocusFromPointer(event);
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                updateFocusFromPointer(event);
              }
            }}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            onPointerCancel={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
                return;
              }
              event.preventDefault();
              const step = event.shiftKey ? 5 : 1;
              const next = {
                x: Math.max(
                  0,
                  Math.min(
                    100,
                    focus.x +
                      (event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0),
                  ),
                ),
                y: Math.max(
                  0,
                  Math.min(
                    100,
                    focus.y +
                      (event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0),
                  ),
                ),
              };
              updateConfig({ [focusKey]: next });
            }}
          >
            <span
              aria-hidden="true"
              className="st-focal-point"
              style={{ left: `${focus.x}%`, top: `${focus.y}%` }}
            ></span>
          </div>
        ) : null}
        {hasPreviewImage ? null : (
          <p className="st-scene-empty">
            {word(
              "Upload an image for this device to start previewing",
              "ارفع صورة لهالجهاز لتبلّش المعاينة",
            )}
          </p>
        )}
      </div>

      <p className="sc-muted">
        {cropMode
          ? word(
              "Drag directly on the preview to choose the important image area.",
              "اسحب جوّا المعاينة لتحدّد القسم المهم من الصورة.",
            )
          : word(
              "Move text or buttons in the preview, or edit the fields directly below it.",
              "حرّك النص أو الأزرار جوّا المعاينة، أو عدّل الحقول تحتها.",
            )}
      </p>
      {tools}

      {cropMode ? (
        <div className="st-fields">
          {focusSlider("x", word("Horizontal focus", "أفقي"))}
          {focusSlider("y", word("Vertical focus", "عمودي"))}
          <button
            type="button"
            className="sc-btn"
            onClick={() =>
              updateConfig(
                mode === "mobile" ? { mobileFocalPoint: undefined } : { focalPoint: undefined },
              )
            }
          >
            <RotateCcw aria-hidden="true" />
            {word("Reset image focus", "إعادة تركيز الصورة")}
          </button>
        </div>
      ) : (
        <div className="st-fields">
          {(selected === "content"
            ? (["title", "subtitle"] as const)
            : (["buttonLabel", "secondaryButtonLabel"] as const)
          ).map((field) => {
            const key = `${field}${ar ? "Ar" : "En"}` as const;
            const label = {
              title: word("Title", "العنوان"),
              subtitle: word("Subtitle", "النص الوصفي"),
              buttonLabel: word("Button label", "نص الزر"),
              secondaryButtonLabel: word("Second button label", "نص الزر الثاني"),
            }[field];
            return (
              <Field key={key} label={label}>
                <input
                  value={form[key]}
                  dir={ar ? "rtl" : "ltr"}
                  onFocus={checkpoint}
                  onChange={(event) => onChange({ ...form, [key]: event.target.value })}
                />
              </Field>
            );
          })}
        </div>
      )}

      <Fold title={word("Fine controls", "تحكم دقيق")} text={word("Optional", "اختياري")}>
        <div className="st-picks">
          <button
            type="button"
            disabled={!history.length}
            className="sc-btn"
            onClick={() => {
              const previous = history.at(-1);
              if (!previous) return;
              setFuture((f) => [...f, form]);
              setHistory((h) => h.slice(0, -1));
              onChange(previous);
            }}
          >
            <Undo2 aria-hidden="true" />
            {word("Undo", "تراجع")}
          </button>
          <button
            type="button"
            disabled={!future.length}
            className="sc-btn"
            onClick={() => {
              const next = future.at(-1);
              if (!next) return;
              setHistory((h) => [...h, form]);
              setFuture((f) => f.slice(0, -1));
              onChange(next);
            }}
          >
            <Redo2 aria-hidden="true" />
            {word("Redo", "إعادة")}
          </button>
          <button
            type="button"
            className="sc-btn"
            onClick={() => updateConfig({ [layoutKey]: undefined })}
          >
            {word("Reset positions", "إعادة المواضع")}
          </button>
        </div>

        {!cropMode ? (
          <>
            <Field label={word("Button placement", "مكان الأزرار")}>
              <select
                value={config.buttonPlacement ?? "inline"}
                onChange={(event) => {
                  const buttonPlacement = event.target.value as HeroVisualConfig["buttonPlacement"];
                  if (buttonPlacement !== "free") setSelected("content");
                  updateConfig({ buttonPlacement });
                }}
              >
                <option value="inline">{word("With text", "مع النص")}</option>
                <option value="free">{word("Drag inside hero", "حر داخل الصورة")}</option>
                <option value="below">{word("Below hero", "تحت الصورة")}</option>
              </select>
            </Field>
            <Field label={word("Element", "العنصر")}>
              <select
                value={selected}
                onChange={(event) => setSelected(event.target.value as keyof HeroLayout)}
              >
                <option value="content">{word("Text", "النص")}</option>
                {config.buttonPlacement === "free" ? (
                  <option value="buttons">{word("Buttons", "الأزرار")}</option>
                ) : null}
              </select>
            </Field>
            {(["x", "y"] as const).map((axis) => (
              <Field
                key={axis}
                label={
                  <>
                    {axis === "x" ? word("Horizontal", "أفقي") : word("Vertical", "عمودي")}
                    <bdi className="tabular-nums">{layout[selected][axis]}%</bdi>
                  </>
                }
              >
                <input
                  type="range"
                  dir="ltr"
                  min="0"
                  max="100"
                  value={layout[selected][axis]}
                  onPointerDown={checkpoint}
                  onChange={(event) =>
                    onChange({
                      ...form,
                      visualConfig: {
                        ...config,
                        [layoutKey]: {
                          ...layout,
                          [selected]: { ...layout[selected], [axis]: Number(event.target.value) },
                        },
                      },
                    })
                  }
                />
              </Field>
            ))}
          </>
        ) : null}
      </Fold>
    </div>
  );
}
