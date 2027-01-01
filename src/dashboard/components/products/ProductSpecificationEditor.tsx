import { useEffect, useState } from "react";
import { ChevronDown, Loader2, Plus } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import AiAssistPanel from "@/dashboard/components/ai/AiAssistPanel";
import ProductSpecificationImportPanel from "@/dashboard/components/products/ProductSpecificationImportPanel";
import { specificationFieldSuggestions } from "@/lib/specificationPresets";
import { specificationFieldExample } from "@/lib/productFormExamples";
import {
  nextMissingSpecificationKey,
  visibleSpecificationSections,
  type SpecificationFieldView,
} from "@/lib/specificationEntryView";
import {
  aiSpecificationFieldKey,
  specificationKeyFromAiField,
  validateSpecificationValue,
  type ProductSpecificationField,
  type ProductSpecificationTemplate,
  type ProductSpecificationValues,
} from "@/lib/productSpecifications";

function aiField(field: ProductSpecificationField, section?: string, sectionAr?: string) {
  return {
    key: aiSpecificationFieldKey(field.key),
    label: field.label,
    labelAr: field.labelAr,
    section,
    sectionAr,
    unit: field.unit,
    description: [
      "Exact factual product specification for this category field.",
      field.unit ? `Expected unit or format: ${field.unit}.` : "",
      "Return only the value, not the field label. Do not infer uncertain values.",
    ]
      .filter(Boolean)
      .join(" "),
    review: true,
    maxLength: 500,
  };
}

export default function ProductSpecificationEditor({
  template,
  values,
  query,
  aiContext,
  aiGeneratedKeys,
  reviewFocusRequest,
  onChange,
  onAiApply,
  productTypeId,
  onAddCustom,
  moreFields,
  pasteSignal = 0,
}: {
  template: ProductSpecificationTemplate;
  values: ProductSpecificationValues;
  query: string;
  aiContext?: Record<string, unknown>;
  aiGeneratedKeys: ReadonlySet<string>;
  reviewFocusRequest?: { key: string; nonce: number } | null;
  onChange: (key: string, value: string) => void;
  onAiApply: (values: Record<string, string>) => void;
  /** Picks examples that fit the product, e.g. 55 inches for a TV screen. */
  productTypeId?: string | null;
  /** Pasted rows that match no field can become the product's own rows. */
  onAddCustom?: (rows: Array<{ name: string; value: string }>) => void;
  /** Ready-made fields this category does not have yet, with how to add them. */
  moreFields?: {
    count: number;
    preview: string[];
    busy: boolean;
    disabled?: boolean;
    onAdd: () => void;
  } | null;
  /** Opens the box for pasting a specification sheet. */
  pasteSignal?: number;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [showScopedAi, setShowScopedAi] = useState(false);
  const [specSearch, setSpecSearch] = useState("");
  const [fieldView, setFieldView] = useState<SpecificationFieldView>("all");
  const [editedVisibleKeys, setEditedVisibleKeys] = useState<Set<string>>(new Set());
  const [activeFieldKey, setActiveFieldKey] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Set<string>>(
    () => new Set(template.sections[0]?.fields[0]?.key ? [template.sections[0].fields[0].key] : []),
  );
  const fields = template.sections.flatMap((section) => section.fields);
  const sectionIdForField = (key: string) =>
    template.sections.find((section) => section.fields.some((field) => field.key === key))?.fields[0]?.key ?? "";
  const allSectionIds = template.sections
    .map((section) => section.fields[0]?.key)
    .filter((key): key is string => Boolean(key));
  const nextMissingKey = nextMissingSpecificationKey(template, values);
  const invalidFields = fields.filter((field) => validateSpecificationValue(field, values[field.key] ?? ""));
  const focusField = (key: string) => {
    const sectionKey = sectionIdForField(key);
    if (sectionKey) setOpenSections((current) => new Set([...current, sectionKey]));
    setFieldView("all");
    setEditedVisibleKeys(new Set());
    setSpecSearch("");
    setFocusTarget(key);
  };
  useEffect(() => {
    if (!reviewFocusRequest?.key) return;
    const key = reviewFocusRequest.key;
    const sectionKey = template.sections.find((section) =>
      section.fields.some((field) => field.key === key),
    )?.fields[0]?.key;
    if (!sectionKey) return;
    setOpenSections((current) => new Set([...current, sectionKey]));
    setFieldView("all");
    setSpecSearch("");
    setEditedVisibleKeys(new Set());
    setFocusTarget(key);
  }, [reviewFocusRequest, template]);

  useEffect(() => {
    if (!focusTarget) return;
    const element = document.getElementById("spacecall-spec-field-" + focusTarget);
    if (!(element instanceof HTMLInputElement)) return;
    element.focus();
    element.scrollIntoView({ block: "center", behavior: "smooth" });
    setFocusTarget(null);
  }, [focusTarget, fieldView, specSearch]);
  const selectView = (mode: SpecificationFieldView) => {
    setEditedVisibleKeys(new Set());
    setFieldView(mode);
    if (mode !== "all") setOpenSections(new Set(allSectionIds));
  };
  const completedCount = fields.filter((field) => Boolean(values[field.key]?.trim())).length;
  const completionPercent = fields.length ? Math.round(100 * completedCount / fields.length) : 0;
  const visibleSections = visibleSpecificationSections(
    template, values, fieldView, specSearch, editedVisibleKeys,
  );
  if (!fields.length) {
    return (
      <div className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
        {ar
          ? "اختر تصنيفًا يحتوي على قالب مواصفات لإدارة المواصفات المنظمة."
          : "Select a category with a specification template to manage structured product specifications."}
      </div>
    );
  }

  const currentData = Object.fromEntries(
    fields.map((field) => [aiSpecificationFieldKey(field.key), values[field.key] ?? ""]),
  );
  const context = {
    ...aiContext,
    specKeys: fields.map((field) => field.key),
  };
  const textButton =
    "min-h-9 rounded-lg px-2.5 text-xs font-semibold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:text-muted-foreground";

  return (
    <div className="dashboard-spec-editor">
      {/* One header: what this is, how full it is, and the tools that fill it. */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-foreground">
            {ar ? "مواصفات مرتبطة بالتصنيف" : "Category-aware specifications"}
          </div>
          <p className="mt-1 max-w-xl text-xs leading-5 text-muted-foreground">
            {ar
              ? "اكتب كل قيمة متل ما بدك ياها تبيّن بالمتجر، بلا قيود. الأمثلة الرمادية للتوضيح بس وما بتنحفظ."
              : "Write each value the way it should read in the store, with no format rules. Grey examples only guide you and are never saved."}
          </p>
        </div>
        <span
          className="shrink-0 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground"
          aria-hidden="true"
        >
          {completedCount}/{fields.length}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={ar ? "اكتمال المواصفات" : "Specification completion"}
        aria-valuenow={completedCount}
        aria-valuemin={0}
        aria-valuemax={fields.length}
        aria-valuetext={`${completedCount}/${fields.length} · ${completionPercent}%`}
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${completionPercent}%` }} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="spec-editor-tools">
        <ProductSpecificationImportPanel
          template={template}
          values={values}
          onChange={onChange}
          onAddCustom={onAddCustom}
          openSignal={pasteSignal}
        />
        <AiAssistPanel
          entity="product"
          query={query}
          currentData={currentData}
          fields={template.sections.flatMap((section) =>
            section.fields.map((field) => aiField(field, section.title, section.titleAr))
          )}
          context={context}
          onApply={onAiApply}
          triggerLabel={ar ? "تعبئة المواصفات بالذكاء الاصطناعي" : "AI Fill Specifications"}
          showSeoAction={false}
          compact
        />
      </div>

      {moreFields && moreFields.count > 0 ? (
        <div className="dashboard-spec-more mt-3" data-testid="spec-more-fields">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">
              {ar
                ? `في ${moreFields.count} حقل زيادة جاهز لهالنوع`
                : `${moreFields.count} more ready-made fields for this type`}
            </p>
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
              {moreFields.preview.join(ar ? "، " : ", ")}
              {moreFields.count > moreFields.preview.length ? "…" : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={moreFields.onAdd}
            disabled={moreFields.busy || moreFields.disabled}
            aria-busy={moreFields.busy}
            className="dashboard-spec-more-button"
          >
            {moreFields.busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="size-4" aria-hidden="true" />
            )}
            {ar ? `ضيف ${moreFields.count} حقل` : `Add ${moreFields.count} fields`}
          </button>
        </div>
      ) : null}

      {fields.length > 6 ? (
        <div className="mt-4 space-y-2">
          <input
            type="search"
            value={specSearch}
            onChange={(event) => {
              setSpecSearch(event.target.value);
              if (event.target.value.trim()) setOpenSections(new Set(allSectionIds));
            }}
            placeholder={ar ? "ابحث عن مواصفة..." : "Find a specification..."}
            aria-label={ar ? "البحث في حقول المواصفات" : "Search specification fields"}
            className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="dashboard-spec-filter" role="group" aria-label={ar ? "تصفية حقول المواصفات" : "Filter specification fields"}>
              {([
                ["all", ar ? "الكل" : "All"],
                ["missing", ar ? "الناقصة" : "Missing"],
                ["filled", ar ? "المعبّأة" : "Filled"],
              ] as const).map(([mode, label]) => (
                <button
                  type="button"
                  key={mode}
                  aria-pressed={fieldView === mode}
                  onClick={() => selectView(mode)}
                  className="dashboard-spec-filter-option"
                >
                  {label}
                  {mode === "missing" ? " (" + (fields.length - completedCount) + ")" :
                    mode === "filled" ? " (" + completedCount + ")" : ""}
                </button>
              ))}
            </div>
            <span className="flex-1" />
            {invalidFields.length > 0 ? (
              <button
                type="button"
                onClick={() => focusField(invalidFields[0].key)}
                className="min-h-9 rounded-lg border border-amber-400 px-2.5 text-xs font-semibold text-amber-800 dark:text-amber-300"
              >
                {ar ? "راجع الأخطاء" : "Review errors"} ({invalidFields.length})
              </button>
            ) : null}
            <button
              type="button"
              disabled={!nextMissingKey}
              onClick={() => nextMissingKey && focusField(nextMissingKey)}
              className={textButton}
            >
              {ar ? "انتقل للحقل الناقص" : "Next missing field"}
            </button>
            <button
              type="button"
              onClick={() =>
                setOpenSections(
                  openSections.size >= allSectionIds.length ? new Set() : new Set(allSectionIds),
                )
              }
              className={textButton}
            >
              {openSections.size >= allSectionIds.length
                ? ar ? "إغلاق الكل" : "Collapse all"
                : ar ? "فتح الكل" : "Expand all"}
            </button>
          </div>
        </div>
      ) : null}

      <div className="mt-3 space-y-2">
        {visibleSections.map((section) => {
          const sectionKey = sectionIdForField(section.fields[0].key);
          const originalSection = template.sections.find((item) => item.fields[0]?.key === sectionKey);
          const total = originalSection?.fields.length ?? section.fields.length;
          const completed = originalSection?.fields.filter((field) => values[field.key]?.trim()).length ?? 0;
          const errors = originalSection?.fields.filter((field) => validateSpecificationValue(field, values[field.key] ?? "")).length ?? 0;
          const expanded = openSections.has(sectionKey);
          return (
            <section
              key={sectionKey}
              id={"spacecall-spec-section-" + sectionKey}
              className="dashboard-spec-section min-w-0 scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card"
            >
              <button type="button" aria-expanded={expanded} aria-controls={"spacecall-spec-section-fields-" + sectionKey}
                onClick={() => setOpenSections((current) => {
                  const next = new Set(current);
                  if (next.has(sectionKey)) next.delete(sectionKey);
                  else next.add(sectionKey);
                  return next;
                })}
                className="flex min-h-12 w-full items-center justify-between gap-3 px-3.5 py-2.5 text-start hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-primary">
                <span className="min-w-0 text-sm font-semibold text-foreground">
                  {ar ? section.titleAr || section.title : section.title}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {errors ? <span className="text-xs text-amber-700 dark:text-amber-300">
                    {ar ? "تحتاج تصحيح" : "Needs review"}: {errors}
                  </span> : null}
                  <span
                    className={"text-xs tabular-nums " + (completed === total ? "font-semibold text-emerald-700 dark:text-emerald-300" : "text-muted-foreground")}
                    aria-label={(ar ? "المعبّأة" : "Filled") + `: ${completed}/${total}`}
                  >
                    {completed}/{total}
                  </span>
                  <ChevronDown aria-hidden="true" className={`size-4 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`} />
                </span>
              </button>
              <div id={"spacecall-spec-section-fields-" + sectionKey}
                className={expanded ? "grid gap-3 border-t border-border px-3.5 pb-4 pt-3 sm:grid-cols-2" : "hidden"}>
                {section.fields.map((field) => {
                  const generated = aiGeneratedKeys.has(field.key);
                  const issue = validateSpecificationValue(field, values[field.key] ?? "");
                  const suggestions = specificationFieldSuggestions(field.key, productTypeId);
                  const example = specificationFieldExample(field, ar ? "ar" : "en", productTypeId);
                  const numericExample = /^\d+(?:[.,]\d+)?$/u.test(example);
                  const exampleWithUnit = numericExample && field.unit &&
                    field.unit.toLowerCase() !== "bluetooth"
                    ? `${example} ${field.unit}` : example;
                  const hintId = `spec-example-${field.key}`;
                  return (
                    <div
                      key={field.key}
                      className="min-w-0"
                      onBlur={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget)) {
                          setActiveFieldKey((current) => current === field.key ? null : current);
                        }
                      }}
                    >
                    <label htmlFor={"spacecall-spec-field-" + field.key} className="block min-w-0">
                      <span className="mb-1 flex min-h-5 items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {ar ? field.labelAr || field.label : field.label}
                        </span>
                        {generated ? (
                          <span className="inline-flex items-center rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                            {ar ? "AI · مراجعة" : "AI · review"}
                          </span>
                        ) : null}
                      </span>
                      <input
                        id={"spacecall-spec-field-" + field.key}
                        aria-label={ar ? field.labelAr || field.label : field.label}
                        aria-invalid={Boolean(issue)}
                        aria-describedby={hintId}
                        list={suggestions.length ? `spec-suggestions-${field.key}` : undefined}
                        maxLength={500}
                        dir="auto"
                        autoComplete="off"
                        value={values[field.key] ?? ""}
                        onFocus={() => setActiveFieldKey(field.key)}
                        onChange={(event) => {
                          setEditedVisibleKeys((current) => new Set(current).add(field.key));
                          onChange(field.key, event.target.value);
                        }}
                        placeholder={(ar ? "مثال: " : "e.g. ") + exampleWithUnit}
                        className={
                          "h-11 w-full rounded-lg border bg-card px-3 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 placeholder:text-muted-foreground/80 " +
                          (generated ? "border-amber-400 dark:border-amber-600" : "border-border")
                        }
                      />
                      {/* Read by screen readers; the placeholder shows the same example on screen. */}
                      <span id={hintId} className="sr-only">
                        {ar ? "مثال: " : "Example: "}{exampleWithUnit}
                      </span>
                      {issue ? (
                        <span role="alert" className="mt-1 block text-xs text-amber-700 dark:text-amber-300">
                          {issue}
                        </span>
                      ) : null}
                    </label>
                    {suggestions.length > 0 ? (
                      <>
                        <datalist id={`spec-suggestions-${field.key}`}>
                          {suggestions.map((suggestion) => (
                            <option key={suggestion} value={suggestion} />
                          ))}
                        </datalist>
                        {activeFieldKey === field.key ? (
                          <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={ar ? "قيم مقترحة للحقل" : "Suggested values for field"}>
                            {suggestions.slice(0, 5).map((suggestion) => (
                              <button
                                key={suggestion}
                                type="button"
                                onClick={() => {
                                  setEditedVisibleKeys((current) => new Set(current).add(field.key));
                                  onChange(field.key, suggestion);
                                }}
                                aria-pressed={values[field.key] === suggestion}
                                className="min-h-8 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition hover:border-primary focus-visible:outline-2 focus-visible:outline-primary aria-pressed:border-primary aria-pressed:bg-primary/10"
                              >
                                {suggestion}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </>
                    ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
        {visibleSections.length === 0 ? (
          <div className="space-y-3 rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
            <p>{ar ? "لا توجد حقول ضمن التصفية الحالية." : "No fields match the current filter."}</p>
            <button
              type="button"
              onClick={() => {
                setSpecSearch("");
                selectView("all");
              }}
              className="h-9 rounded-lg border border-primary/30 px-3 font-semibold text-foreground"
            >
              {ar ? "عرض جميع الحقول" : "Show all fields"}
            </button>
          </div>
        ) : null}
      </div>

      <details className="mt-3 rounded-lg" onToggle={(event) => setShowScopedAi(event.currentTarget.open)}>
        <summary className="cursor-pointer rounded-lg px-1 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
          {ar ? "خيارات AI متقدمة للأقسام والحقول" : "Advanced AI tools for sections and individual fields"}
        </summary>
        {showScopedAi ? (
          <div className="space-y-4 rounded-lg border border-border p-3">
            {template.sections.map((section) => (
              <div key={section.title} className="space-y-2">
                <p className="text-xs font-semibold text-muted-foreground">{ar ? section.titleAr || section.title : section.title}</p>
                <AiAssistPanel
                  entity="product"
                  query={query}
                  currentData={Object.fromEntries(section.fields.map((field) => [
                    aiSpecificationFieldKey(field.key), values[field.key] ?? "",
                  ]))}
                  fields={section.fields.map((field) => aiField(field, section.title, section.titleAr))}
                  context={{ ...aiContext, specKeys: section.fields.map((field) => field.key) }}
                  onApply={onAiApply}
                  triggerLabel={ar ? "AI للقسم" : "AI Section"}
                  showSeoAction={false}
                  compact
                />
                <div className="flex flex-wrap gap-2">
                  {section.fields.map((field) => (
                    <AiAssistPanel
                      key={field.key}
                      entity="product"
                      query={query}
                      currentData={{ [aiSpecificationFieldKey(field.key)]: values[field.key] ?? "" }}
                      fields={[aiField(field, section.title, section.titleAr)]}
                      context={{ ...aiContext, specKeys: [field.key] }}
                      onApply={onAiApply}
                      triggerLabel={ar ? field.labelAr || field.label : field.label}
                      showSeoAction={false}
                      compact
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </details>
    </div>
  );
}

export function extractSpecificationAiPatch(values: Record<string, string>) {
  const result: ProductSpecificationValues = {};
  for (const [field, value] of Object.entries(values)) {
    const key = specificationKeyFromAiField(field);
    if (key) result[key] = value;
  }
  return result;
}
