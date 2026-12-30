import { useEffect, useMemo, useState } from "react";
import { ClipboardCopy, ClipboardPaste, CheckCircle2 } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import {
  exportSpecifications,
  parseSpecificationImport,
  specificationImportPatch,
} from "@/lib/specificationImport";
import {
  validateSpecificationValue,
  type ProductSpecificationTemplate,
  type ProductSpecificationValues,
} from "@/lib/productSpecifications";

export default function ProductSpecificationImportPanel({
  template,
  values,
  onChange,
  onAddCustom,
  openSignal = 0,
}: {
  template: ProductSpecificationTemplate;
  values: ProductSpecificationValues;
  onChange: (key: string, value: string) => void;
  /** Rows whose label matches no field can be kept as the product's own rows. */
  onAddCustom?: (rows: Array<{ name: string; value: string }>) => void;
  /** Each new number opens the paste box from elsewhere on the page. */
  openSignal?: number;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [expanded, setExpanded] = useState(false);
  // Only a new press opens the box; coming back with another category does not.
  const [seenSignal, setSeenSignal] = useState(openSignal);
  if (openSignal !== seenSignal) {
    setSeenSignal(openSignal);
    if (openSignal) setExpanded(true);
  }
  const [source, setSource] = useState("");
  const [overwrite, setOverwrite] = useState(false);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const [showManualCopy, setShowManualCopy] = useState(false);
  const [keepUnmatched, setKeepUnmatched] = useState(true);

  const preview = useMemo(
    () => parseSpecificationImport(source, template),
    [source, template],
  );
  const fields = useMemo(
    () => new Map(template.sections.flatMap((section) => section.fields.map((field) => [field.key, field] as const))),
    [template],
  );
  const validation = useMemo(
    () => new Map(preview.matches.map((match) => [
      match.key,
      validateSpecificationValue(fields.get(match.key)!, match.value),
    ] as const)),
    [preview, fields],
  );
  const selectedPreview = {
    ...preview,
    matches: preview.matches.filter((entry) => !excluded.has(entry.key) && !validation.get(entry.key)),
  };
  const patch = specificationImportPatch(selectedPreview, values, overwrite);
  const eligibleCount = Object.keys(patch).length;
  const invalidCount = [...validation.values()].filter(Boolean).length;
  const conflictingCount = preview.matches.filter((entry) => values[entry.key]?.trim() && values[entry.key]?.trim() !== entry.value).length;
  const exported = exportSpecifications(template, values, ar);
  // Labels that fit no field still carry real facts ("Camera technology:
  // Leica"); they can be added as the product's own rows instead of dropped.
  const unmatchedRows = onAddCustom
    ? preview.skipped.flatMap((entry) =>
        entry.reason === "unmatched" && entry.value ? [{ name: entry.label.slice(0, 100), value: entry.value }] : [])
    : [];
  const customCount = keepUnmatched ? unmatchedRows.length : 0;
  const applyCount = eligibleCount + customCount;

  const apply = () => {
    if (!applyCount) return;
    for (const [key, value] of Object.entries(patch)) onChange(key, value);
    if (customCount && onAddCustom) onAddCustom(unmatchedRows);
    setMessage(ar
      ? "تمت إضافة " + applyCount + " مواصفات للنموذج. راجعها ثم احفظ المنتج."
      : "Applied " + applyCount + " specifications to the form. Review them, then save the product.");
    setSource("");
    setExcluded(new Set());
    setExpanded(false);
    setOverwrite(false);
  };
  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(exported);
      setShowManualCopy(false);
      setMessage(ar ? "تم نسخ المواصفات المكتملة." : "Filled specifications copied.");
    } catch {
      setShowManualCopy(true);
      setMessage(ar
        ? "النسخ التلقائي غير متاح على هذا الجهاز. انسخ النص أدناه يدوياً."
        : "Automatic clipboard access is unavailable. Select and copy the text below.");
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => { setExpanded((open) => !open); setMessage(""); }}
        aria-expanded={expanded}
        aria-controls="spacecall-spec-import-drawer"
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 text-xs font-semibold text-foreground hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <ClipboardPaste className="size-4 text-primary" aria-hidden="true" />
        {ar ? "الصق المواصفات" : "Paste specs"}
      </button>
      <button
        type="button"
        onClick={() => void copy()}
        disabled={!exported}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
      >
        <ClipboardCopy className="size-4" aria-hidden="true" />
        {ar ? "نسخ المعبّأ" : "Copy filled"}
      </button>
      <div id="spacecall-spec-import-drawer" className={message || showManualCopy || expanded ? "basis-full" : "hidden"}>
      {message ? <p role="status" className="mt-2 flex items-center gap-2 text-xs text-foreground"><CheckCircle2 className="size-4 text-primary" aria-hidden="true" />{message}</p> : null}
      {showManualCopy && exported ? (
        <div className="mt-3 space-y-1">
          <label htmlFor="spacecall-spec-copy-text" className="text-xs font-medium text-foreground">
            {ar ? "نسخة نصية قابلة للتحديد" : "Selectable specification text"}
          </label>
          <textarea
            id="spacecall-spec-copy-text"
            readOnly
            rows={5}
            dir="auto"
            value={exported}
            onFocus={(event) => event.currentTarget.select()}
            className="w-full rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground"
          />
        </div>
      ) : null}

      {expanded ? (
        <div className="mt-1 space-y-3 rounded-xl border border-border bg-muted/30 p-3">
          <label className="block text-xs font-semibold text-foreground" htmlFor="spacecall-spec-import">
            {ar ? "المواصفات المراد استيرادها" : "Specifications to import"}
          </label>
          <textarea
            id="spacecall-spec-import"
            dir="auto"
            rows={6}
            maxLength={24_000}
            value={source}
            onChange={(event) => {
              setSource(event.target.value);
              setExcluded(new Set());
              setMessage("");
            }}
            placeholder={ar
              ? "حجم الشاشة: 6.83 inches AMOLED\nالذاكرة العشوائية: 12 GB LPDDR5X\nتقنية الكاميرا: Leica Summilux"
              : "Screen size: 6.83 inches AMOLED\nRAM: 12 GB LPDDR5X\nCamera technology: Leica Summilux"}
            className="w-full resize-y rounded-lg border border-border bg-background p-3 text-xs leading-6 text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          <p className="text-[11px] leading-5 text-muted-foreground">
            {ar
              ? "بيقبل: الاسم: القيمة، الاسم بسطر والقيمة بالسطر اللي بعده أو بمربع نص، جداول Excel وMarkdown. اللي ما إله خانة بينضاف كمواصفة خاصة. راجع القيم قبل الحفظ."
              : "Accepts label: value, a label with its value on the next line or in a text block, and Excel or Markdown tables. Anything without a field becomes your own row. Check the values before saving."}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span aria-live="polite">
              {ar ? "مطابق" : "Matched"}: {preview.matches.length}
              {" · "}
              {ar ? "غير مطابق" : "Skipped"}: {preview.skipped.length}
              {" · "}
              {ar ? "قابل للتطبيق" : "Ready to apply"}: {applyCount}
            </span>
            {conflictingCount > 0 ? (
              <label className="flex cursor-pointer items-center gap-2 text-foreground">
                <input type="checkbox" checked={overwrite} onChange={(event) => setOverwrite(event.target.checked)} />
                {ar ? "السماح باستبدال القيم الموجودة" : "Allow replacing filled values"}
              </label>
            ) : null}
          </div>
          {preview.truncated ? (
            <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
              {ar ? "النص طويل. تتم معالجة أول 160 سطراً أو 24,000 حرف فقط." : "Input exceeds limits; only the first 160 lines or 24,000 characters are processed."}
            </p>
          ) : null}
          {invalidCount > 0 ? (
            <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">
              {ar ? "بعض القيم لا توافق تنسيق الوحدة ولن تُطبق." : "Some values fail the field's unit validation and will not be applied."}
            </p>
          ) : null}

          {preview.matches.length > 0 ? (
            <div className="max-h-72 space-y-2 overflow-y-auto rounded-lg border border-border p-2">
              {preview.matches.map((entry) => {
                const conflict = Boolean(values[entry.key]?.trim() && values[entry.key]?.trim() !== entry.value);
                const changed = values[entry.key]?.trim() !== entry.value;
                const invalid = validation.get(entry.key);
                const selected = !excluded.has(entry.key);
                return (
                  <label key={entry.key} className="flex min-w-0 items-start gap-3 rounded-md bg-muted/40 p-2.5">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={(event) => setExcluded((current) => {
                        const next = new Set(current);
                        if (event.target.checked) next.delete(entry.key);
                        else next.add(entry.key);
                        return next;
                      })}
                      className="mt-1 shrink-0"
                      aria-label={(ar ? "استيراد " : "Import ") + (ar ? entry.labelAr || entry.label : entry.label)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[11px] font-semibold text-foreground">{ar ? entry.labelAr || entry.label : entry.label}</span>
                      {conflict ? <span className="block break-words text-[11px] text-muted-foreground">{ar ? "الحالي: " : "Current: "}{values[entry.key]}</span> : null}
                      <span className="block break-words text-xs text-foreground">{ar ? "الجديد: " : "New: "}{entry.value}</span>
                      {invalid ? <span className="block text-[11px] text-amber-700 dark:text-amber-300">{invalid}</span> :
                        !changed ? <span className="block text-[11px] text-muted-foreground">{ar ? "مطابق للقيمة الحالية" : "Already up to date"}</span> :
                        conflict && !overwrite ? <span className="block text-[11px] text-amber-700 dark:text-amber-300">{ar ? "لن يستبدل إلا بعد تفعيل الخيار" : "Existing value protected"}</span> : null}
                    </span>
                  </label>
                );
              })}
            </div>
          ) : null}

          {unmatchedRows.length > 0 ? (
            <label className="flex items-start gap-3 rounded-md border border-border bg-card p-2.5 text-xs text-foreground">
              <input
                type="checkbox"
                className="mt-0.5 shrink-0"
                checked={keepUnmatched}
                onChange={(event) => setKeepUnmatched(event.target.checked)}
              />
              <span className="min-w-0">
                <span className="block font-semibold">
                  {ar
                    ? `ضيف ${unmatchedRows.length} مواصفة ما إلها خانة كمواصفات خاصة`
                    : `Add ${unmatchedRows.length} rows without a field as your own specs`}
                </span>
                <span className="mt-0.5 block break-words text-muted-foreground">
                  {unmatchedRows.slice(0, 4).map((row) => row.name).join(ar ? "، " : ", ")}
                  {unmatchedRows.length > 4 ? "…" : ""}
                </span>
              </span>
            </label>
          ) : null}
          {preview.skipped.length > 0 ? (
            <details className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
              <summary className="cursor-pointer text-foreground">{ar ? "عرض الأسطر غير المطابقة" : "View unmatched / skipped lines"} ({preview.skipped.length})</summary>
              <ul className="mt-2 max-h-36 list-inside list-disc overflow-y-auto space-y-1">
                {preview.skipped.map((entry) => (
                  <li key={entry.line} className="break-words">
                    {ar ? "سطر " : "Line "}{entry.line}: {entry.label} ({entry.reason})
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="h-10 rounded-lg border border-border px-4 text-xs font-semibold text-foreground"
            >
              {ar ? "إلغاء" : "Cancel"}
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={!applyCount}
              className="h-10 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
            >
              {ar ? "تطبيق " : "Apply "}{applyCount} {ar ? "مواصفات" : "fields"}
            </button>
          </div>
        </div>
      ) : null}
      </div>
    </>
  );
}
