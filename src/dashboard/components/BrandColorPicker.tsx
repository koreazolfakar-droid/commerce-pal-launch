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
  const invalid = Boolean(value.trim()) && !normalizeBrandColor(value);
  const label = arabic ? "لون هوية المتجر" : "Store brand color";

  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 text-foreground">
      <h2 className="text-sm font-semibold">{label}</h2>
      <p className="text-xs text-muted-foreground">
        {arabic
          ? "اختر لون الأزرار والروابط والعناصر النشطة. احفظ الإعدادات لنشره في المتجر."
          : "Choose the color of buttons, links and active elements. Save settings to publish it."}
      </p>
      <div className="flex flex-wrap gap-2">
        {PRESETS.map(([en, ar, color]) => (
          <button
            key={color}
            type="button"
            aria-pressed={normalizeBrandColor(value) === color}
            onClick={() => onChange(color)}
            className="flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-xs aria-pressed:ring-2 aria-pressed:ring-ring"
          >
            <span
              aria-hidden="true"
              className="size-4 rounded-full border border-border"
              style={{ backgroundColor: color }}
            />
            {arabic ? ar : en}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs">
          {arabic ? "اختيار لون" : "Pick a color"}
          <input
            type="color"
            value={normalizeBrandColor(value) ?? "#2563eb"}
            onChange={(event) => onChange(event.target.value)}
            className="h-11 w-16 cursor-pointer rounded-lg border border-border"
          />
        </label>
        <label className="grid gap-1 text-xs">
          HEX
          <input
            type="text"
            dir="ltr"
            maxLength={7}
            placeholder="#2563eb"
            value={value}
            aria-invalid={invalid}
            onChange={(event) => onChange(event.target.value)}
            className="h-11 w-32 rounded-lg border border-border px-3 font-mono"
          />
        </label>
        <button type="button" className="dashboard-button" onClick={() => onChange("")}>
          {arabic ? "استعادة الافتراضي" : "Restore default"}
        </button>
      </div>
      {invalid && (
        <p role="alert" className="text-xs text-destructive">
          {arabic ? "أدخل رمز HEX من ست خانات." : "Enter a six-digit HEX color."}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          { name: arabic ? "فاتح" : "Light", bg: "#f5f5f5", fg: "#171717", color: palette?.light ?? "#2563eb", text: palette?.lightText ?? "#ffffff" },
          { name: arabic ? "داكن" : "Dark", bg: "#373737", fg: "#ffffff", color: palette?.dark ?? "#93c5fd", text: palette?.darkText ?? "#000000" },
        ].map((preview) => (
          <div
            key={preview.name}
            className="space-y-3 rounded-lg border border-border p-3"
            style={{ backgroundColor: preview.bg, color: preview.fg }}
          >
            <p className="text-xs font-medium">{preview.name}</p>
            <span
              className="inline-block rounded-lg px-3 py-2 text-xs font-semibold"
              style={{ backgroundColor: preview.color, color: preview.text }}
            >
              {arabic ? "أضف إلى السلة" : "Add to cart"}
            </span>
            <p className="text-xs font-semibold" style={{ color: preview.color }}>
              {arabic ? "عرض المنتجات" : "View products"}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}
