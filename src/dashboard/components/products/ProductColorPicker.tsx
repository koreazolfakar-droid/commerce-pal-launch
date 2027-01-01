import "@/dashboard/styles/product-variants.css";
import { useId, useState } from "react";
import { Check, ChevronDown, Pipette, Search, X } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import ProductImageColorSampler from "./ProductImageColorSampler";
import { explicitProductColorHex, findProductColor, parseProductColorChannels, PRODUCT_COLOR_PRESETS, searchProductColors } from "@/lib/productColorPalette";

const COMMON_COUNT = 12;

/**
 * Colour as one compact block: the chosen colour on the label line, a row of
 * round swatches (names on hover and for screen readers), one field for the
 * official name, and the rarer tools (all colours, photo, hex) one tap away.
 */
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
  const nameId = useId();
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
  const searching = expanded && Boolean(query.trim());
  const visible = searching || expanded ? results : results.slice(0, COMMON_COUNT);
  // Keep an existing uncommon selection visible without changing its saved spelling.
  const colors = !searching && selected && !visible.includes(selected)
    ? [...visible, selected]
    : visible;
  const selectedLabel = selected ? (ar ? selected.ar : selected.name) : value.trim();

  return (
    <div className="dashboard-color-picker min-w-0 space-y-3">
      <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
        <span className="dashboard-color-label">{t("Color")}</span>
        {value.trim() ? (
          <span className="dashboard-color-chosen">
            <span
              aria-hidden="true"
              className={`size-4 shrink-0 rounded-full border border-foreground/25 ${selectedHex ? "" : "border-dashed bg-muted"}`}
              style={selectedHex ? { backgroundColor: selectedHex } : undefined}
            />
            <span className="min-w-0 truncate" dir="auto">{selectedLabel}</span>
            <button type="button" aria-label={ar ? "إزالة اللون" : "Clear color"} onClick={() => onChange("")}
              className="dashboard-color-clear">
              <X aria-hidden="true" className="size-3.5" />
            </button>
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">{ar ? "لم يتم تحديد لون" : "No color selected"}</span>
        )}
      </div>

      {expanded ? (
        <label className="sc-search block">
          <Search aria-hidden="true" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
            aria-label={ar ? "بحث في الألوان" : "Search colors"}
            placeholder={ar ? "ابحث مثل: تيتانيوم أو Blue" : "Search e.g. Titanium or Blue"} />
        </label>
      ) : null}

      <div id={paletteId} role="group" aria-label={t("Color")} className="dashboard-color-swatches">
        {colors.map((color) => {
          const active = selected?.name === color.name;
          const label = ar ? color.ar : color.name;
          return (
            <button key={color.name} type="button" aria-label={`${t("Color")}: ${label}`} title={label}
              aria-pressed={active} onClick={() => onChange(color.name)}
              className="dashboard-color-swatch">
              <span aria-hidden="true" className="dashboard-color-swatch-dot" style={{ backgroundColor: color.hex }}>
                {active ? <Check className="size-4" /> : null}
              </span>
            </button>
          );
        })}
      </div>
      {searching && colors.length === 0 ? (
        <p role="status" className="text-xs text-muted-foreground">{ar ? "لا توجد نتائج. اكتب اسم اللون الرسمي تحت." : "No matching colors. Type the official name below."}</p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <button type="button" aria-controls={paletteId} aria-expanded={expanded}
          onClick={() => { setExpanded((current) => !current); setQuery(""); }}
          className="sc-btn">
          {expanded ? (ar ? "الألوان الشائعة" : "Common colors") : (ar ? `كل الألوان (${PRODUCT_COLOR_PRESETS.length})` : `All colors (${PRODUCT_COLOR_PRESETS.length})`)}
          <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>
        <button type="button" aria-expanded={sampling} onClick={() => setSampling(current => !current)} className="sc-btn">
          <Pipette aria-hidden="true" className="size-4 text-primary" />
          {ar ? "من صورة المنتج" : "From product image"}
        </button>
      </div>
      {sampling ? <ProductImageColorSampler imageSources={imageSources} imageFile={imageFile}
        onApply={(color) => { onChange(color); setSampling(false); }} onCancel={() => setSampling(false)} /> : null}

      <div className="dashboard-color-name-row">
      <div>
        <label htmlFor={nameId} className="mb-1.5 block">
          {ar ? "اسم اللون الرسمي" : "Custom color name"}
          <span className="ms-1 text-muted-foreground">{ar ? "(اختياري)" : "(optional)"}</span>
        </label>
        <input id={nameId} type="text" value={value} onChange={(event) => onChange(event.target.value)}
          placeholder={ar ? "مثال: Deep Blue" : "e.g. Deep Blue"}
          maxLength={80} dir="auto" />
      </div>

      {/* Exact shade by code: rarely needed, so folded. */}
      <details className="dashboard-color-custom rounded-lg">
        <summary className="flex min-h-9 cursor-pointer items-center text-xs font-medium text-muted-foreground hover:text-foreground">
          {ar ? "درجة دقيقة (HEX / RGB)" : "Exact shade (HEX / RGB)"}
        </summary>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="grid content-start gap-1 text-xs font-medium">
            {ar ? "منتقي اللون" : "Color picker"}
            <input type="color" className="h-10 w-14 rounded-lg border border-border bg-card p-1"
              value={selectedHex || "#000000"} onChange={(event) => applyHex(event.target.value.toUpperCase())} />
          </label>
          <label className="grid min-w-32 flex-1 gap-1 text-xs font-medium">
            HEX / RGB
            <input value={channels} onChange={(event) => setChannels(event.target.value)} dir="ltr" maxLength={23}
              placeholder={selectedHex || "#2255AA / 34, 85, 170"} />
          </label>
          <button type="button" disabled={!parseProductColorChannels(channels)} className="sc-btn is-tall"
            onClick={() => {
              const hex = parseProductColorChannels(channels);
              if (hex) { applyHex(hex); setChannels(""); }
            }}>{ar ? "تطبيق" : "Apply"}</button>
        </div>
        {rgb ? <p className="mt-2 text-xs text-muted-foreground" dir="ltr">RGB {rgb}</p> : null}
      </details>
      </div>
    </div>
  );
}
