import {
  BackgroundTool,
  Choice,
  ColourTool,
  RotateTool,
  SizeTool,
  type SizeEdit,
} from "@/dashboard/components/image-editor/EditorTools";
import {
  ImageStage,
  PRODUCT_STOREFRONT_PREVIEWS,
  StorefrontPreview,
  type ProductPreviewMode,
  type View,
} from "@/dashboard/components/image-editor/ImageStage";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useLanguage } from "@/dashboard/i18n";
import {
  autoArrange,
  change,
  clampOffset,
  mirror,
  NEUTRAL_EDIT,
  redo,
  resize,
  rotate,
  startHistory,
  undo,
  ZOOM_MIN,
  type EditHistory,
  type EditState,
  type Size,
} from "@/dashboard/lib/imageEditor";
import {
  cutOut,
  exportPicture,
  loadPicture,
  type LoadedPicture,
} from "@/dashboard/lib/imageEditorCanvas";
import {
  Check,
  Contrast,
  Eraser,
  Loader2,
  Redo2,
  RotateCwSquare,
  Scaling,
  Store,
  Undo2,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export type SmartImagePreset =
  | "logo"
  | "square"
  | "cover"
  | "hero-desktop"
  | "hero-mobile"
  | "section-banner-desktop"
  | "section-banner-mobile"
  | "ad-card"
  | "free";

type EditorOptions = {
  title?: string;
  preset?: SmartImagePreset;
  transparent?: boolean;
  defaultFit?: "contain" | "cover";
  outputFormat?: "png" | "webp";
  previewContext?: "product";
};

type EditorRequest = {
  id: number;
  source: File | string;
  options: EditorOptions;
  resolve: (file: File | null) => void;
};

const PRESET_SIZE: Record<Exclude<SmartImagePreset, "free">, [number, number]> = {
  logo: [1200, 1200],
  square: [1400, 1400],
  cover: [1920, 1080],
  "hero-desktop": [1920, 1080],
  "hero-mobile": [1080, 608],
  "section-banner-desktop": [2400, 320],
  "section-banner-mobile": [1200, 300],
  "ad-card": [1600, 800],
};

function sourceName(source: File | string) {
  if (source instanceof File) return source.name || "image";
  try {
    return new URL(source).pathname.split("/").pop() || "image";
  } catch {
    return "image";
  }
}

function outputName(source: File | string, outputFormat: "png" | "webp") {
  const base = sourceName(source)
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[^a-z0-9._-]+/gi, "-");
  return `${base || "image"}-adjusted.${outputFormat}`;
}

/** Size of the saved file. A free picture keeps its own shape, also when turned. */
function frameSize(preset: SmartImagePreset, image: Size, quarter: number): Size {
  if (preset !== "free") {
    const [width, height] = PRESET_SIZE[preset];
    return { width, height };
  }
  const scale = Math.min(1, 1920 / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  return quarter % 2 ? { width: height, height: width } : { width, height };
}

const TOOLS = [
  { id: "size", label: "Size", icon: Scaling },
  { id: "rotate", label: "Rotate", icon: RotateCwSquare },
  { id: "background", label: "Background", icon: Eraser },
  { id: "colours", label: "Colours", icon: Contrast },
] as const;
const STORE_TOOL = { id: "store", label: "In store", icon: Store } as const;
type ToolId = (typeof TOOLS)[number]["id"] | "store";

const ICON_BUTTON =
  "grid size-11 shrink-0 place-items-center rounded-lg text-foreground transition-colors hover:bg-muted disabled:opacity-35";
const TEXT_BUTTON =
  "h-11 shrink-0 rounded-lg px-3 text-[13px] font-semibold transition-colors disabled:opacity-35";

function SmartImageEditorDialog({
  request,
  onDone,
}: {
  request: EditorRequest;
  onDone: (file: File | null) => void;
}) {
  const { t } = useLanguage();
  const { options, source } = request;
  const preset = options.preset ?? "square";
  const isHeroPreset = preset === "hero-desktop" || preset === "hero-mobile";
  const isSectionBanner = preset.startsWith("section-banner-") || preset === "ad-card";
  // These always fill their frame: no empty strip, whatever is done to them.
  const fillsFrame = isHeroPreset || isSectionBanner;
  const minZoom = fillsFrame ? 1 : ZOOM_MIN;
  const opaque = !(options.transparent ?? true);
  const outputFormat = options.outputFormat ?? "png";
  const isProduct = options.previewContext === "product";
  const initialFit = options.defaultFit ?? (preset === "cover" || fillsFrame ? "cover" : "contain");
  // The storefront adds its own spacing around products, so none is baked in.
  const initialPadding = preset === "logo" ? 10 : preset === "square" && !isProduct ? 5 : 0;

  const [picture, setPicture] = useState<LoadedPicture | null>(null);
  const [history, setHistory] = useState<EditHistory | null>(null);
  const [opened, setOpened] = useState<EditState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [tool, setTool] = useState<ToolId>("size");
  const [comparing, setComparing] = useState(false);
  const [storeMode, setStoreMode] = useState<ProductPreviewMode>("card");
  const gesture = useRef({ id: 0, at: 0 });
  const dialogRef = useDashboardModal(() => {
    if (!saving) onDone(null);
  });

  const frameFor = useCallback(
    (image: Size, quarter: number) => frameSize(preset, image, quarter),
    [preset],
  );

  useEffect(() => {
    let cancelled = false;
    let url = "";
    setPicture(null);
    setHistory(null);
    setError("");
    loadPicture(source)
      .then((loaded) => {
        url = loaded.url;
        if (cancelled) return URL.revokeObjectURL(url);
        const plain: EditState = {
          ...NEUTRAL_EDIT,
          fit: initialFit,
          padding: initialPadding,
          fill: opaque ? "#ffffff" : null,
        };
        // Banner artwork is composed on purpose: open it whole, without the
        // automatic zoom towards the detected subject.
        const first = isSectionBanner
          ? plain
          : autoArrange(plain, loaded, frameFor(loaded, 0), loaded.bounds, fillsFrame);
        setPicture(loaded);
        setOpened(first);
        setHistory(startHistory(first));
      })
      .catch((cause) => {
        if (!cancelled)
          setError(cause instanceof Error ? cause.message : "Could not open this image.");
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [fillsFrame, frameFor, initialFit, initialPadding, isSectionBanner, opaque, source]);

  const state = history?.present ?? null;

  /* ---- background: worked out once per setting, shared by preview and save */

  const cutoutCache = useRef<{ key: string; canvas: HTMLCanvasElement | null } | null>(null);
  const [cutout, setCutout] = useState<HTMLCanvasElement | null>(null);
  const [cutting, setCutting] = useState(false);
  const removing = Boolean(state?.removeBackground);
  const tolerance = state?.tolerance ?? 0;
  const clearGaps = Boolean(state?.clearGaps);

  const getCutout = useCallback(() => {
    if (!picture || !removing) return null;
    const key = `${picture.url}|${tolerance}|${clearGaps}`;
    if (cutoutCache.current?.key !== key)
      cutoutCache.current = { key, canvas: cutOut(picture, tolerance, clearGaps) };
    return cutoutCache.current.canvas;
  }, [clearGaps, picture, removing, tolerance]);

  useEffect(() => {
    if (!removing) {
      setCutout(null);
      setCutting(false);
      return;
    }
    // Let the slider settle and the spinner paint before the heavy work.
    setCutting(true);
    const timer = window.setTimeout(() => {
      try {
        setCutout(getCutout());
      } catch {
        setError("Could not remove the background.");
      }
      setCutting(false);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [getCutout, removing]);

  /* ---- editing */

  const apply = (next: EditState, tag?: string) => {
    if (!picture || saving) return;
    const inside = clampOffset(next, picture, frameFor(picture, next.quarter), fillsFrame);
    const step = tag ?? `once-${(gesture.current.id += 1)}`;
    setComparing(false);
    setHistory((current) => (current ? change(current, inside, step) : current));
  };
  const edit = (patch: Partial<EditState>, tag?: string) => {
    if (state) apply({ ...state, ...patch }, tag && `${tag}-${gesture.current.id}`);
  };
  const scaleTo: SizeEdit = (patch, tag) => {
    if (state && picture)
      apply(
        resize(state, patch, picture, frameFor(picture, state.quarter)),
        tag && `${tag}-${gesture.current.id}`,
      );
  };
  const turnTo = (to: { quarter?: number; straighten?: number }, tag?: string) => {
    if (state && picture)
      apply(
        rotate(state, picture, (quarter) => frameFor(picture, quarter), to),
        tag && `${tag}-${gesture.current.id}`,
      );
  };
  const arrange = () => {
    if (!state || !picture) return;
    const frame = frameFor(picture, state.quarter);
    apply(autoArrange(state, picture, frame, picture.bounds, fillsFrame));
  };
  const step = (move: typeof undo) => {
    if (saving) return;
    setComparing(false);
    setHistory((current) => (current ? move(current) : current));
  };

  // One press of a slider is one gesture; keys belong together until a pause.
  const startGesture = () => {
    gesture.current.id += 1;
  };
  const onKeyDownCapture = (event: KeyboardEvent) => {
    if (event.timeStamp - gesture.current.at > 700) startGesture();
    gesture.current.at = event.timeStamp;
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== "z" && key !== "y") return;
    event.preventDefault();
    step(key === "y" || event.shiftKey ? redo : undo);
  };

  const save = async () => {
    if (!picture || !state || saving) return;
    setSaving(true);
    setError("");
    try {
      const type = outputFormat === "webp" ? "image/webp" : "image/png";
      const blob = await exportPicture({
        picture,
        cutout: getCutout(),
        state,
        frame: frameFor(picture, state.quarter),
        type,
      });
      onDone(new File([blob], outputName(source, outputFormat), { type }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the edited image.");
      setSaving(false);
    }
  };

  /* ---- screen */

  const view = useMemo<View | null>(() => {
    if (!picture || !state) return null;
    if (comparing) {
      const original: EditState = {
        ...NEUTRAL_EDIT,
        fit: fillsFrame ? "cover" : "contain",
        fill: opaque ? "#ffffff" : null,
      };
      return { picture, cutout: null, state: original, frame: frameFor(picture, 0) };
    }
    return {
      picture,
      cutout: state.removeBackground ? cutout : null,
      state,
      frame: frameFor(picture, state.quarter),
    };
  }, [comparing, cutout, fillsFrame, frameFor, opaque, picture, state]);

  const ready = Boolean(view);
  const tools = isProduct ? [...TOOLS, STORE_TOOL] : TOOLS;

  // The host page's own rules reach in here (gaps between form blocks, a width
  // limit on phone dialogs); `!` keeps the editor on the full screen.
  return (
    <div className="fixed inset-0 z-[140] m-0! grid place-items-center bg-slate-950/65 md:p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t(options.title ?? "Adjust image")}
        tabIndex={-1}
        onPointerDownCapture={startGesture}
        onKeyDownCapture={onKeyDownCapture}
        className="flex h-[100dvh] w-full flex-col overflow-hidden bg-card text-foreground outline-none max-md:max-w-none! md:h-[min(720px,calc(100dvh-2rem))] md:max-w-5xl md:rounded-2xl md:shadow-2xl"
      >
        <header className="flex shrink-0 items-center gap-1 border-b border-border px-2 pt-[env(safe-area-inset-top)] md:px-3">
          <button
            type="button"
            onClick={() => onDone(null)}
            disabled={saving}
            className={ICON_BUTTON}
            aria-label={t("Close image editor")}
          >
            <X className="size-5" aria-hidden="true" />
          </button>
          <h2 className="min-w-0 flex-1 truncate py-3.5 text-[15px] font-semibold">
            {t(options.title ?? "Adjust image")}
          </h2>
          {/* Undo points back in time, which is to the left in both languages. */}
          <div dir="ltr" className="flex">
            <button
              type="button"
              onClick={() => step(undo)}
              disabled={!history?.past.length || saving}
              className={ICON_BUTTON}
              aria-label={t("Undo")}
              title={t("Undo")}
            >
              <Undo2 className="size-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => step(redo)}
              disabled={!history?.future.length || saving}
              className={ICON_BUTTON}
              aria-label={t("Redo")}
              title={t("Redo")}
            >
              <Redo2 className="size-5" aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
            <div className="relative min-h-0 flex-1 p-3 pb-0 md:p-6 md:pb-2">
              {view && tool === "store" ? (
                <StorefrontPreview view={view} mode={storeMode} />
              ) : view ? (
                <ImageStage
                  view={view}
                  fillsFrame={fillsFrame}
                  disabled={saving || comparing}
                  minZoom={minZoom}
                  onChange={apply}
                />
              ) : null}
              {(!ready && !error) || cutting ? (
                <div className="pointer-events-none absolute inset-0 grid place-items-center">
                  <span className="grid size-11 place-items-center rounded-full bg-card shadow-md">
                    <Loader2
                      className="size-5 animate-spin text-primary"
                      aria-label={t("Loading…")}
                    />
                  </span>
                </div>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center justify-between gap-2 px-2 py-1 md:px-4 md:pb-3">
              <button
                type="button"
                aria-pressed={comparing}
                onClick={() => setComparing(!comparing)}
                disabled={!ready || saving}
                className={`${TEXT_BUTTON} ${comparing ? "bg-primary text-primary-foreground" : "border border-border bg-card text-foreground hover:bg-muted"}`}
              >
                {t("Before")}
              </button>
              <p className="min-w-0 text-center text-xs leading-4 text-muted-foreground">
                {comparing
                  ? t("The picture before your edits")
                  : tool === "store"
                    ? t("How customers will see it")
                    : t("Drag to move, pinch or scroll to zoom")}
              </p>
              <button
                type="button"
                onClick={() => opened && apply(opened)}
                disabled={!history?.past.length || saving}
                className={`${TEXT_BUTTON} text-foreground hover:bg-muted`}
              >
                {t("Reset")}
              </button>
            </div>
          </div>

          <div className="flex max-h-[60%] shrink-0 flex-col border-t border-border md:max-h-none md:w-[340px] md:border-s md:border-t-0">
            <div
              role="group"
              aria-label={t("Editing tools")}
              className="order-2 flex shrink-0 border-t border-border px-1 md:order-none md:border-b md:border-t-0"
            >
              {tools.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={tool === id}
                  aria-label={t(label)}
                  onClick={() => {
                    setTool(id);
                    setComparing(false);
                  }}
                  className={`flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-xs font-semibold transition-colors ${
                    tool === id ? "text-primary" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="size-5" aria-hidden="true" />
                  <span className="max-w-full truncate">{t(label)}</span>
                </button>
              ))}
            </div>

            <div className="min-h-[9.5rem] overflow-y-auto overscroll-contain px-4 py-2.5 md:min-h-0 md:flex-1 md:py-4 [@media(max-height:480px)]:min-h-0">
              {state && picture ? (
                <fieldset disabled={saving} className="contents">
                  {tool === "size" ? (
                    <SizeTool
                      state={state}
                      onMove={edit}
                      onSize={scaleTo}
                      fillsFrame={fillsFrame}
                      minZoom={minZoom}
                      onArrange={arrange}
                      output={(({ width, height }) =>
                        `${width}×${height} ${outputFormat === "webp" ? "WebP" : "PNG"}`)(
                        frameFor(picture, state.quarter),
                      )}
                    />
                  ) : tool === "rotate" ? (
                    <RotateTool
                      state={state}
                      onTurn={(quarters) => turnTo({ quarter: state.quarter + quarters })}
                      onStraighten={(straighten) => turnTo({ straighten }, "straighten")}
                      onMirror={(axis) => apply(mirror(state, axis))}
                    />
                  ) : tool === "background" ? (
                    <BackgroundTool
                      state={state}
                      edit={edit}
                      background={picture.background}
                      opaque={opaque}
                    />
                  ) : tool === "colours" ? (
                    <ColourTool state={state} edit={edit} />
                  ) : (
                    <Choice
                      label={t("In store")}
                      value={storeMode}
                      options={PRODUCT_STOREFRONT_PREVIEWS.map(({ id, label }) => ({
                        id,
                        label: t(label),
                      }))}
                      onChange={setStoreMode}
                    />
                  )}
                </fieldset>
              ) : null}
            </div>

            <div className="order-3 shrink-0 border-t border-border p-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:p-4">
              {error ? (
                <p role="alert" className="pb-2 text-[13px] font-medium text-destructive">
                  {t(error)}
                </p>
              ) : null}
              <button
                type="button"
                data-testid="image-save"
                onClick={() => void save()}
                disabled={!ready || saving}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="size-4" aria-hidden="true" />
                )}
                {fillsFrame ? t("Use this crop") : t("Save adjustment")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function useSmartImageEditor() {
  const [request, setRequest] = useState<EditorRequest | null>(null);
  const nextId = useRef(0);

  const edit = useCallback((source: File | string, options: EditorOptions = {}) => {
    return new Promise<File | null>((resolve) => {
      nextId.current += 1;
      setRequest({ id: nextId.current, source, options, resolve });
    });
  }, []);

  const finish = useCallback((file: File | null) => {
    setRequest((current) => {
      current?.resolve(file);
      return null;
    });
  }, []);

  const dialog: ReactNode = request ? (
    // A new picture starts from scratch, also when several are waiting.
    <SmartImageEditorDialog key={request.id} request={request} onDone={finish} />
  ) : null;

  return {
    editFile: (file: File, options?: EditorOptions) => edit(file, options),
    editUrl: (url: string, options?: EditorOptions) => edit(url, options),
    dialog,
    isEditing: Boolean(request),
  };
}

export default SmartImageEditorDialog;
