import { useId, useState } from "react";
import { Check, ChevronDown, Pipette, Search, X } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import ProductImageColorSampler from "./ProductImageColorSampler";
import { explicitProductColorHex, findProductColor, parseProductColorChannels, PRODUCT_COLOR_PRESETS, searchProductColors } from "@/lib/productColorPalette";

const COMMON_COUNT = 12;

export default function ProductColorPicker({
  value,
  onChange,
  imageSources = [],
  imageFile,
}: {
  value: string;
  onChange: (value: string) => void;
  imageSources?: string[];
  imageFile?: File | null;
}) {
  const { lang, t } = useLanguage();
  const ar = lang === "ar";
  const paletteId = useId();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [sampling, setSampling] = useState(false);
  const [channels, setChannels] = useState("");
  const selected = findProductColor(value);
  const selectedHex = explicitProductColorHex(value) ?? selected?.hex;
  const rgb = selectedHex?.slice(1).match(/.{2}/g)?.map((channel) => parseInt(channel, 16)).join(", ");
  const applyHex = (hex: string) => {
    const name = value.replace(/\s*\(#[a-f0-9]{6}\)\s*$|^#[a-f0-9]{6}$/i, "").trim();
    onChange(name ? name.slice(0, 68) + " (" + hex + ")" : hex);
  };
  const results = searchProductColors(query);
  const searching = Boolean(query.trim());
  const visible = searching || expanded ? results : results.slice(0, COMMON_COUNT);
  // Keep an existing uncommon selection visible without changing its saved spelling.
  const colors = !searching && selected && !visible.includes(selected)
    ? [...visible, selected]
    : visible;

  return (
    <div className="dashboard-color-picker min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-foreground">{t("Color")}</span>
        <div className="flex min-w-0 items-center gap-2">
          {value.trim() ? (
            <span
              aria-hidden="true"
              className={`size-6 shrink-0 rounded-full border border-foreground/25 ${selectedHex ? "" : "border-dashed bg-muted"}`}
              style={selectedHex ? { backgroundColor: selectedHex } : undefined}
            />
          ) : null}
          <span className="break-all text-xs font-medium text-foreground" dir="auto">{value.trim() || (ar ? "لم يتم تحديد لون" : "No color selected")}</span>
          {value ? (
            <button type="button" aria-label={ar ? "إزالة اللون" : "Clear color"} onClick={() => onChange("")}
              className="grid size-11 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">
              <X aria-hidden="true" className="size-4" />
            </button>
          ) : null}
        </div>
      </div>
      <button type="button" aria-expanded={sampling} onClick={() => setSampling(current => !current)}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 text-sm font-semibold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary">
        <Pipette aria-hidden="true" className="size-4" />
        {ar ? "نسخ لون من صورة المنتج" : "Pick color from product image"}
      </button>
      {sampling ? <ProductImageColorSampler imageSources={imageSources} imageFile={imageFile}
        onApply={(color) => { onChange(color); setSampling(false); }} onCancel={() => setSampling(false)} /> : null}
      <label className="relative block">
        <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-3.5 size-4 text-muted-foreground" />
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          aria-label={ar ? "بحث في الألوان" : "Search colors"}
          placeholder={ar ? "ابحث مثل: تيتانيوم أو Blue" : "Search e.g. Titanium or Blue"}
          className="h-11 w-full rounded-lg border border-border bg-card ps-9 pe-3 text-base text-foreground outline-none focus:border-primary" />
      </label>
      <div id={paletteId} role="group" aria-label={t("Color")} className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 xl:grid-cols-4">
        {colors.map((color) => {
          const active = selected?.name === color.name;
          const label = ar ? color.ar : color.name;
          return (
            <button key={color.name} type="button" aria-label={`${t("Color")}: ${label}`}
              aria-pressed={active} onClick={() => onChange(color.name)}
              className={`dashboard-color-option flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1.5 text-start text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${active ? "border-primary bg-primary/10 text-foreground" : "border-border bg-card text-foreground hover:border-primary/60 hover:bg-muted/40"}`}>
              <span aria-hidden="true" className="size-5 shrink-0 rounded-full border border-foreground/25 ring-1 ring-foreground/5"
                style={{ backgroundColor: color.hex }} />
              <span className="min-w-0 flex-1 break-words leading-tight">{label}</span>
              {active ? <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" /> : null}
            </button>
          );
        })}
      </div>
      {searching && colors.length === 0 ? (
        <p role="status" className="text-xs text-muted-foreground">{ar ? "لا توجد نتائج. أدخل اسم اللون الرسمي أدناه." : "No matching colors. Enter the official name below."}</p>
      ) : null}
      {!searching ? (
        <button type="button" aria-controls={paletteId} aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}
          className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-border text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary">
          {expanded ? (ar ? "عرض الألوان الشائعة" : "Show common colors") : (ar ? `عرض كل الألوان (${PRODUCT_COLOR_PRESETS.length})` : `Show all colors (${PRODUCT_COLOR_PRESETS.length})`)}
          <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
      ) : null}
      {/* A name or shade that is not in the palette: folded so the palette stays short. */}
      <details className="dashboard-color-custom rounded-lg border border-border" open={Boolean(value.trim()) && !findProductColor(value)}>
        <summary className="flex min-h-11 cursor-pointer items-center px-3 text-xs font-semibold text-foreground">
          {ar ? "لون غير موجود؟ اكتب اسمه أو رقمه" : "Not listed? Type its name or code"}
        </summary>
        <div className="space-y-3 border-t border-border p-3">
        <label className="block text-sm font-semibold text-foreground">
          {ar ? "اسم اللون الرسمي" : "Custom color name"}
          <input type="text" value={value} onChange={(event) => onChange(event.target.value)}
            placeholder={ar ? "مثال: Midnight Blue" : "e.g. Midnight Blue"}
            maxLength={80} dir="auto"
            className="mt-2 h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground outline-none focus:border-primary" />
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid content-start gap-1 text-xs font-medium">
            {ar ? "منتقي اللون" : "Color picker"}
            <input type="color" className="h-10 w-14 rounded-lg border border-border bg-card p-1"
              value={selectedHex || "#000000"} onChange={(event) => applyHex(event.target.value.toUpperCase())} />
          </label>
          <label className="grid min-w-32 flex-1 gap-1 text-xs font-medium">
            HEX / RGB
            <input value={channels} onChange={(event) => setChannels(event.target.value)} dir="ltr" maxLength={23}
              placeholder={selectedHex || "#2255AA / 34, 85, 170"} className="h-10 rounded-lg border border-border bg-card px-2" />
          </label>
          <button type="button" disabled={!parseProductColorChannels(channels)} className="h-10 rounded-lg border border-border px-3 text-xs font-semibold disabled:opacity-50"
            onClick={() => {
              const hex = parseProductColorChannels(channels);
              if (hex) { applyHex(hex); setChannels(""); }
            }}>{ar ? "تطبيق" : "Apply"}</button>
        </div>
        </div>
      </details>
      {rgb ? <p className="text-xs text-muted-foreground" dir="ltr">RGB {rgb}</p> : null}
      <p className="text-xs leading-relaxed text-muted-foreground">
        {ar ? "اختر لوناً أو اكتب الاسم الرسمي كما يظهر على المنتج. الدرجات المعروضة تقريبية." : "Choose a color or enter the official product name. Swatches are approximate."}
      </p>
    </div>
  );
}
