import { Plus } from "lucide-react";
import type { CSSProperties } from "react";
import { brandPalette, normalizeBrandColor } from "@/lib/brandColor";

const PRESETS = [
  ["Black", "أسود", "#111111"],
  ["Blue", "أزرق", "#2563eb"],
  ["Green", "أخضر", "#15803d"],
  ["Purple", "بنفسجي", "#7c3aed"],
  ["Gold", "ذهبي", "#b45309"],
  ["Red", "أحمر", "#dc2626"],
] as const;

export function BrandColorPicker({
  value,
  onChange,
  arabic,
}: {
  value: string;
  onChange: (value: string) => void;
  arabic: boolean;
}) {
  const palette = brandPalette(value);
  const current = normalizeBrandColor(value);
  const invalid = Boolean(value.trim()) && !current;
  const own = current && !PRESETS.some(([, , color]) => color === current) ? current : "";
  const samples = [
    {
      name: arabic ? "فاتح" : "Light",
      tone: "light",
      color: palette?.light ?? "#2563eb",
      text: palette?.lightText ?? "#ffffff",
    },
    {
      name: arabic ? "داكن" : "Dark",
      tone: "dark",
      color: palette?.dark ?? "#93c5fd",
      text: palette?.darkText ?? "#000000",
    },
  ];

  return (
    <div role="group" aria-label={arabic ? "لون هوية المتجر" : "Store brand color"}>
      <div className="sc-set-colors">
        {PRESETS.map(([en, ar, color]) => (
          <button
            key={color}
            type="button"
            aria-pressed={current === color}
            aria-label={arabic ? ar : en}
            title={arabic ? ar : en}
            onClick={() => onChange(color)}
            className="sc-set-color"
            style={{ "--color": color } as CSSProperties}
          />
        ))}
        <input
          type="text"
          dir="ltr"
          maxLength={7}
          placeholder="#2563EB"
          aria-label="HEX"
          value={value}
          aria-invalid={invalid}
          aria-describedby={invalid ? "settings-color-error" : undefined}
          onChange={(event) => onChange(event.target.value)}
          className="sc-set-input is-hex"
        />
        <label
          className="sc-set-color is-own"
          data-chosen={own ? true : undefined}
          title={arabic ? "اختيار لون" : "Pick a color"}
          style={own ? ({ "--color": own } as CSSProperties) : undefined}
        >
          <Plus aria-hidden="true" />
          <input
            type="color"
            aria-label={arabic ? "اختيار لون" : "Pick a color"}
            value={current ?? "#2563eb"}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
        <button
          type="button"
          className="sc-btn is-ghost"
          disabled={!value}
          onClick={() => onChange("")}
        >
          {arabic ? "استعادة الافتراضي" : "Restore default"}
        </button>
      </div>
      {invalid ? (
        <p id="settings-color-error" role="alert" className="sc-set-help is-bad">
          {arabic ? "أدخل رمز HEX من ست خانات." : "Enter a six-digit HEX color."}
        </p>
      ) : null}
      <div className="sc-set-samples">
        {samples.map((sample) => (
          <div key={sample.tone} className="sc-set-sample" data-tone={sample.tone}>
            <p>{sample.name}</p>
            <span className="sc-set-sample-row">
              <span
                className="sc-set-sample-button"
                style={{ backgroundColor: sample.color, color: sample.text }}
              >
                {arabic ? "أضف إلى السلة" : "Add to cart"}
              </span>
              <span className="sc-set-sample-link" style={{ color: sample.color }}>
                {arabic ? "عرض المنتجات" : "View products"}
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
