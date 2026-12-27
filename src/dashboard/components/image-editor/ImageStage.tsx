import {
  centreSubject,
  clampOffset,
  colorFilter,
  layout,
  snap,
  zoomAt,
  type EditState,
  type Size,
} from "@/dashboard/lib/imageEditor";
import type { LoadedPicture } from "@/dashboard/lib/imageEditorCanvas";
import { useLanguage } from "@/dashboard/i18n";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

export type View = {
  picture: LoadedPicture;
  /** The picture without its background, when that was asked for. */
  cutout: HTMLCanvasElement | null;
  state: EditState;
  frame: Size;
};

/** The cut-out lives on a canvas; a page can show it only through its own copy. */
function CutoutCopy({ source, style }: { source: HTMLCanvasElement; style: CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d")?.drawImage(source, 0, 0);
  }, [source]);
  return <canvas ref={ref} data-testid="image-layer" style={style} />;
}

function placement({ picture, state, frame }: View): CSSProperties {
  const box = layout(state, picture, frame);
  return {
    position: "absolute",
    // The site limits images to their container, which would squash a zoomed one.
    maxWidth: "none",
    maxHeight: "none",
    width: `${(box.width / frame.width) * 100}%`,
    height: `${(box.height / frame.height) * 100}%`,
    left: `${(box.centerX / frame.width) * 100}%`,
    top: `${(box.centerY / frame.height) * 100}%`,
    transform: `translate(-50%, -50%) rotate(${box.angle}deg) scale(${state.flipX ? -1 : 1}, ${state.flipY ? -1 : 1})`,
    pointerEvents: "none",
  };
}

/** The picture in its frame, exactly as `exportPicture` will draw it, over its fill. */
export function Composition(view: View) {
  const style = { ...placement(view), filter: colorFilter(view.state) };
  return (
    <>
      {view.state.fill ? (
        <div className="absolute inset-0" style={{ background: view.state.fill }} />
      ) : null}
      {view.cutout ? (
        <CutoutCopy source={view.cutout} style={style} />
      ) : (
        <img
          src={view.picture.url}
          alt=""
          draggable={false}
          data-testid="image-layer"
          style={style}
        />
      )}
    </>
  );
}

/** Largest box of the frame's shape that fits the space it is given. */
function fitInside(frame: Size): CSSProperties {
  const ratio = frame.width / frame.height;
  return {
    aspectRatio: `${frame.width} / ${frame.height}`,
    width: `min(100cqw, ${100 * ratio}cqh)`,
  };
}

/** Light in dark mode too: most logos are dark and would vanish on dark squares. */
const CHECKER: CSSProperties = {
  backgroundColor: "#ffffff",
  backgroundImage: "conic-gradient(#e4e7ec 25%, transparent 0 50%, #e4e7ec 0 75%, transparent 0)",
  backgroundSize: "20px 20px",
};

const SNAP_PIXELS = 6;

export function ImageStage({
  view,
  fillsFrame,
  disabled,
  minZoom,
  onChange,
}: {
  view: View;
  fillsFrame: boolean;
  disabled: boolean;
  minZoom: number;
  /** `gesture` is shared by every change of one drag, pinch or scroll. */
  onChange: (next: EditState, gesture: string) => void;
}) {
  const { t } = useLanguage();
  const areaRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ state: EditState; x: number; y: number; spread: number } | null>(null);
  const gesture = useRef({ id: 0, at: 0 });
  const [guides, setGuides] = useState({ x: false, y: false });
  const { picture, frame, state } = view;

  const keepInside = (next: EditState) => clampOffset(next, picture, frame, fillsFrame);

  /** Screen position as % from the frame's centre, the unit offsets use. */
  const locate = (clientX: number, clientY: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * 100 - 50,
      y: ((clientY - rect.top) / rect.height) * 100 - 50,
    };
  };

  /** Centre of the fingers and their distance from each other. */
  const fingers = () => {
    const points = [...pointers.current.values()].slice(0, 2);
    const x = points.reduce((sum, point) => sum + point.x, 0) / points.length;
    const y = points.reduce((sum, point) => sum + point.y, 0) / points.length;
    const spread = points[1]
      ? Math.max(1, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y))
      : 0;
    return { ...locate(x, y), spread };
  };

  // A finger was added or lifted: measure from here on.
  const restart = () => {
    start.current = pointers.current.size ? { state, ...fingers() } : null;
  };

  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!pointers.current.size) gesture.current.id += 1;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    restart();
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId) || !start.current) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const from = start.current;
    const now = fingers();
    let next = from.state;
    if (from.spread && now.spread)
      next = zoomAt(next, next.zoom * (now.spread / from.spread), from, minZoom);
    next = { ...next, x: next.x + now.x - from.x, y: next.y + now.y - from.y };

    if (!from.spread) {
      const rect = frameRef.current?.getBoundingClientRect();
      const subject = centreSubject(next, picture, frame, picture.bounds);
      const x = snap(next.x, [subject.x, 0], (SNAP_PIXELS / (rect?.width || 1)) * 100);
      const y = snap(next.y, [subject.y, 0], (SNAP_PIXELS / (rect?.height || 1)) * 100);
      next = { ...next, x: x.value, y: y.value };
      setGuides({ x: x.snapped, y: y.snapped });
    }
    onChange(keepInside(next), `stage-${gesture.current.id}`);
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.delete(event.pointerId)) return;
    restart();
    setGuides({ x: false, y: false });
  };

  /** Scroll and key repeats have no clear end, so a pause ends the gesture. */
  const repeated = (timeStamp: number) => {
    if (timeStamp - gesture.current.at > 700) gesture.current.id += 1;
    gesture.current.at = timeStamp;
    return `stage-${gesture.current.id}`;
  };

  const pressKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || event.ctrlKey || event.metaKey || event.altKey) return;
    const step = event.shiftKey ? 5 : 1;
    const moves: Record<string, () => EditState> = {
      ArrowLeft: () => ({ ...state, x: state.x - step }),
      ArrowRight: () => ({ ...state, x: state.x + step }),
      ArrowUp: () => ({ ...state, y: state.y - step }),
      ArrowDown: () => ({ ...state, y: state.y + step }),
      "+": () => zoomAt(state, state.zoom * 1.05, { x: 0, y: 0 }, minZoom),
      "=": () => zoomAt(state, state.zoom * 1.05, { x: 0, y: 0 }, minZoom),
      "-": () => zoomAt(state, state.zoom / 1.05, { x: 0, y: 0 }, minZoom),
    };
    const next = moves[event.key]?.();
    if (!next) return;
    event.preventDefault();
    onChange(keepInside(next), repeated(event.timeStamp));
  };

  // React's wheel listener is passive, so it could not stop the page scrolling.
  const wheel = useRef<(event: WheelEvent) => void>(() => undefined);
  wheel.current = (event) => {
    event.preventDefault();
    if (disabled) return;
    const amount = Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015));
    const point = locate(event.clientX, event.clientY);
    onChange(
      keepInside(zoomAt(state, state.zoom * amount, point, minZoom)),
      repeated(event.timeStamp),
    );
  };
  useEffect(() => {
    const area = areaRef.current;
    const listener = (event: WheelEvent) => wheel.current(event);
    area?.addEventListener("wheel", listener, { passive: false });
    return () => area?.removeEventListener("wheel", listener);
  }, []);

  return (
    <div
      ref={areaRef}
      data-testid="image-stage"
      role="application"
      aria-label={t("Picture. Drag or use the arrow keys to move it, plus and minus to zoom.")}
      tabIndex={0}
      dir="ltr"
      onPointerDown={press}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onKeyDown={pressKey}
      className="relative grid size-full cursor-grab touch-none select-none place-items-center overflow-hidden rounded-xl [container-type:size] active:cursor-grabbing"
    >
      <div ref={frameRef} data-testid="image-frame" className="relative" style={fitInside(frame)}>
        {fillsFrame ? (
          // What the crop leaves out, so a wide banner can be placed knowingly.
          <img
            src={picture.url}
            alt=""
            draggable={false}
            className="opacity-25"
            style={placement(view)}
          />
        ) : null}
        <div className="absolute inset-0 overflow-hidden rounded-md" style={CHECKER}>
          <Composition {...view} />
        </div>
        <div className="pointer-events-none absolute inset-0 rounded-md ring-1 ring-foreground/20" />
        {guides.x ? (
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-primary" />
        ) : null}
        {guides.y ? (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-primary" />
        ) : null}
      </div>
    </div>
  );
}

export type ProductPreviewMode = "card" | "mobile" | "desktop";

/** The storefront's own media boxes: shape, padding and corners. */
export const PRODUCT_STOREFRONT_PREVIEWS: Array<{
  id: ProductPreviewMode;
  label: string;
  frame: Size;
  padding: string;
  borderRadius: string;
  bordered: boolean;
}> = [
  {
    id: "card",
    label: "Card",
    frame: { width: 1, height: 1 },
    padding: "5%",
    borderRadius: "0.95rem",
    bordered: false,
  },
  {
    id: "mobile",
    label: "Mobile page",
    frame: { width: 1, height: 0.82 },
    padding: "8px",
    borderRadius: "1.6rem",
    bordered: true,
  },
  {
    id: "desktop",
    label: "Desktop page",
    frame: { width: 1, height: 1 },
    padding: "28px",
    borderRadius: "1.6rem",
    bordered: true,
  },
];

export function StorefrontPreview({ view, mode }: { view: View; mode: ProductPreviewMode }) {
  const profile = PRODUCT_STOREFRONT_PREVIEWS.find((item) => item.id === mode);
  if (!profile) return null;
  return (
    <div
      data-testid="storefront-preview"
      className="grid size-full place-items-center [container-type:size]"
    >
      <div
        data-testid="image-frame"
        className={`grid max-w-[360px] place-items-center overflow-hidden bg-image-stage shadow-sm ${
          profile.bordered ? "border border-border" : ""
        }`}
        style={{
          ...fitInside(profile.frame),
          padding: profile.padding,
          borderRadius: profile.borderRadius,
        }}
      >
        <div
          className="relative h-full w-auto max-w-full overflow-hidden"
          style={{ aspectRatio: `${view.frame.width} / ${view.frame.height}` }}
        >
          <Composition {...view} />
        </div>
      </div>
    </div>
  );
}
