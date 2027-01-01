import { useLanguage } from "@/dashboard/i18n";
import {
  STRAIGHTEN_MAX,
  ZOOM_MAX,
  type EditState,
  type FlatBackground,
  type Rgb,
} from "@/dashboard/lib/imageEditor";
import {
  ChevronDown,
  FlipHorizontal2,
  FlipVertical2,
  Minus,
  Plus,
  RotateCcwSquare,
  RotateCwSquare,
  WandSparkles,
} from "lucide-react";
import { useId, useState, type CSSProperties, type ReactNode } from "react";

/** Changes one or more values; `tag` groups one slider pull into one undo step. */
type Edit = (patch: Partial<EditState>, tag?: string) => void;

export type SizeEdit = (
  patch: Partial<Pick<EditState, "zoom" | "fit" | "padding">>,
  tag?: string,
) => void;

function Slider({
  label,
  value,
  display,
  physical = false,
  ...range
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  /** Left and right mean the screen's sides, so Arabic must not mirror it. */
  physical?: boolean;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  const { onChange, ...limits } = range;
  return (
    <label className="te-slider">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label}
        dir={physical ? "ltr" : undefined}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="te-range"
        style={
          {
            "--at": `${((value - limits.min) / (limits.max - limits.min)) * 100}%`,
          } as CSSProperties
        }
        {...limits}
      />
      <output dir="ltr">{display}</output>
    </label>
  );
}

function Toggle({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="te-row"
    >
      <span>{label}</span>
      <i aria-hidden="true" className="te-switch" />
    </button>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const { t } = useLanguage();
  // What is being typed, so "-" or an empty box is not overwritten mid-way.
  const [draft, setDraft] = useState<string | null>(null);
  const shown = String(Math.round(value * 10) / 10);
  const set = (next: number) => onChange(Math.min(max, Math.max(min, next)));
  return (
    <div className="te-row">
      <span>{label}</span>
      <div dir="ltr" className="te-number">
        <button
          type="button"
          aria-label={`${t("Less")}: ${label}`}
          onClick={() => set(Math.round(value) - 1)}
        >
          <Minus aria-hidden="true" />
        </button>
        <input
          type="number"
          aria-label={label}
          value={draft ?? shown}
          onFocus={(event) => event.target.select()}
          onChange={(event) => {
            setDraft(event.target.value);
            if (event.target.value !== "" && Number.isFinite(event.target.valueAsNumber))
              set(event.target.valueAsNumber);
          }}
          onBlur={() => setDraft(null)}
        />
        <button
          type="button"
          aria-label={`${t("More")}: ${label}`}
          onClick={() => set(Math.round(value) + 1)}
        >
          <Plus aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="te-choice sc-seg">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function FineTuning({ children }: { children: ReactNode }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="te-row te-more"
      >
        {t("Fine tuning")}
        <ChevronDown aria-hidden="true" />
      </button>
      <div id={id} hidden={!open} className="space-y-1.5 pb-1">
        {children}
      </div>
    </div>
  );
}

export function SizeTool({
  state,
  onMove,
  onSize,
  fillsFrame,
  minZoom,
  output,
  onArrange,
}: {
  state: EditState;
  onMove: Edit;
  onSize: SizeEdit;
  fillsFrame: boolean;
  minZoom: number;
  output: string;
  onArrange: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div>
      <div className="flex gap-2">
        <button type="button" onClick={onArrange} className="te-button flex-1">
          <WandSparkles aria-hidden="true" />
          {t("Auto arrange")}
        </button>
        {fillsFrame ? null : (
          <Choice
            label={t("Fit mode")}
            value={state.fit}
            options={[
              { id: "contain", label: t("Fit") },
              { id: "cover", label: t("Fill") },
            ]}
            onChange={(fit) => onSize({ fit })}
          />
        )}
      </div>
      <Slider
        label={t("Zoom")}
        value={state.zoom}
        min={minZoom}
        max={ZOOM_MAX}
        step={0.01}
        display={`${Math.round(state.zoom * 100)}%`}
        onChange={(zoom) => onSize({ zoom }, "zoom")}
      />
      <FineTuning>
        <NumberField
          label={t("Horizontal")}
          value={state.x}
          min={-1000}
          max={1000}
          onChange={(x) => onMove({ x }, "x")}
        />
        <NumberField
          label={t("Vertical")}
          value={state.y}
          min={-1000}
          max={1000}
          onChange={(y) => onMove({ y }, "y")}
        />
        {fillsFrame ? null : (
          <NumberField
            label={t("Padding")}
            value={state.padding}
            min={0}
            max={30}
            onChange={(padding) => onSize({ padding }, "padding")}
          />
        )}
        <p className="sc-muted pt-1">
          {t("Saved size:")} <span dir="ltr">{output}</span>
        </p>
      </FineTuning>
    </div>
  );
}

export function RotateTool({
  state,
  onTurn,
  onStraighten,
  onMirror,
}: {
  state: EditState;
  onTurn: (quarters: 1 | -1) => void;
  onStraighten: (degrees: number) => void;
  onMirror: (axis: "x" | "y") => void;
}) {
  const { t } = useLanguage();
  const actions = [
    { label: "Turn left", icon: RotateCcwSquare, run: () => onTurn(-1) },
    { label: "Turn right", icon: RotateCwSquare, run: () => onTurn(1) },
    { label: "Mirror left to right", icon: FlipHorizontal2, run: () => onMirror("x") },
    { label: "Mirror top to bottom", icon: FlipVertical2, run: () => onMirror("y") },
  ];
  return (
    <div>
      <div dir="ltr" className="grid grid-cols-4 gap-2">
        {actions.map(({ label, icon: Icon, run }) => (
          <button
            key={label}
            type="button"
            onClick={run}
            aria-label={t(label)}
            title={t(label)}
            className="te-button"
          >
            <Icon aria-hidden="true" />
          </button>
        ))}
      </div>
      <Slider
        label={t("Straighten")}
        physical
        value={state.straighten}
        min={-STRAIGHTEN_MAX}
        max={STRAIGHTEN_MAX}
        step={0.5}
        display={`${state.straighten}°`}
        onChange={onStraighten}
      />
    </div>
  );
}

const hex = (color: Rgb) =>
  `#${color.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

function Swatch({
  label,
  selected,
  color,
  onClick,
}: {
  label: string;
  selected: boolean;
  color: string | null;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={onClick}
      className="te-swatch"
    >
      <span
        className={`te-dot ${selected ? "is-chosen" : ""}`}
        style={
          color
            ? { background: color }
            : {
                background:
                  "linear-gradient(135deg, transparent 47%, #dc2626 47% 53%, transparent 53%)",
              }
        }
      />
    </button>
  );
}

export function BackgroundTool({
  state,
  edit,
  background,
  opaque,
}: {
  state: EditState;
  edit: Edit;
  background: FlatBackground;
  /** This place cannot show transparency, so the picture always needs a fill. */
  opaque: boolean;
}) {
  const { t } = useLanguage();
  const flat = background.kind === "flat";
  const own = flat ? hex(background.color) : null;
  const presets = [
    ...(opaque ? [] : [{ label: t("No colour"), color: null }]),
    { label: t("White"), color: "#ffffff" },
    ...(own && own !== "#ffffff" ? [{ label: t("The picture's own colour"), color: own }] : []),
  ];
  const custom = !presets.some((preset) => preset.color === state.fill);
  return (
    <div>
      <Toggle
        label={t("Remove background")}
        checked={state.removeBackground}
        disabled={!flat}
        onChange={(removeBackground) => edit({ removeBackground })}
      />
      {flat ? null : (
        <p className="sc-muted pb-2">
          {background.kind === "transparent"
            ? t("This picture already has a transparent background.")
            : t(
                "This background isn't one colour, so it can't be removed cleanly. White and single-colour backgrounds work.",
              )}
        </p>
      )}
      {state.removeBackground ? (
        <>
          <Slider
            label={t("Strength")}
            value={state.tolerance}
            min={6}
            max={126}
            step={2}
            display={`${Math.round(((state.tolerance - 6) / 120) * 100)}%`}
            onChange={(tolerance) => edit({ tolerance }, "tolerance")}
          />
          <Toggle
            label={t("Clear gaps inside too")}
            checked={state.clearGaps}
            onChange={(clearGaps) => edit({ clearGaps })}
          />
        </>
      ) : null}
      <div className="te-row">
        <span>{t("Colour behind")}</span>
        <div className="flex items-center">
          {presets.map((preset) => (
            <Swatch
              key={preset.color ?? "none"}
              label={preset.label}
              color={preset.color}
              selected={state.fill === preset.color}
              onClick={() => edit({ fill: preset.color })}
            />
          ))}
          <label title={t("Pick a colour")} className="te-swatch">
            <span
              className={`te-dot ${custom ? "is-chosen" : ""}`}
              style={{
                background: custom
                  ? (state.fill ?? undefined)
                  : "conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #3b82f6, #d946ef, #ef4444)",
              }}
            />
            <input
              type="color"
              aria-label={t("Pick a colour")}
              value={state.fill ?? "#ffffff"}
              onChange={(event) => edit({ fill: event.target.value }, "fill")}
              className="te-swatch-input"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

export function ColourTool({ state, edit }: { state: EditState; edit: Edit }) {
  const { t } = useLanguage();
  const sliders = [
    { key: "brightness", label: "Brightness", limit: 60 },
    { key: "contrast", label: "Contrast", limit: 60 },
    { key: "saturation", label: "Saturation", limit: 100 },
  ] as const;
  return (
    <div>
      {sliders.map(({ key, label, limit }) => (
        <Slider
          key={key}
          label={t(label)}
          value={state[key]}
          min={-limit}
          max={limit}
          step={1}
          display={state[key] > 0 ? `+${state[key]}` : String(state[key])}
          onChange={(value) => edit({ [key]: value }, key)}
        />
      ))}
    </div>
  );
}
