import { useId, useState } from "react";
import { Search } from "lucide-react";
import { useLanguage } from "@/dashboard/i18n";
import { latinNumberInput } from "@/lib/numberInput";
import { productFormExample } from "@/lib/productFormExamples";

export function Panel({
  id,
  title,
  subtitle,
  children,
  defaultOpen = true,
}: {
  id?: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <details open={defaultOpen}
      id={id}
      data-product-section={id}
      tabIndex={-1}
      className="dashboard-editor-panel min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
    >
      <summary className="dashboard-editor-panel-heading cursor-pointer border-b border-border px-5 py-4">
        <div className="text-sm font-semibold text-foreground">{t(title)}</div>
        {subtitle ? <div className="mt-1 text-xs text-muted-foreground">{t(subtitle)}</div> : null}
      </summary>
      {children}
    </details>
  );
}

export function OptionalPanel({
  id,
  title,
  subtitle,
  children,
  defaultOpen,
}: {
  id: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  defaultOpen: boolean;
}) {
  const { t } = useLanguage();
  return (
    <details
      id={id}
      data-product-section={id}
      tabIndex={-1}
      className="dashboard-editor-panel group min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
      open={defaultOpen}
    >
      <summary className="dashboard-editor-panel-heading cursor-pointer border-b border-border px-5 py-4 text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-primary">
        <span className="min-w-0">
          {t(title)}
          {subtitle ? (
            <span className="ms-2 text-xs font-normal text-muted-foreground">{t(subtitle)}</span>
          ) : null}
        </span>
      </summary>
      {children}
    </details>
  );
}

export function Field({
  label,
  value,
  onChange,
  type = "text",
  disabled = false,
  fieldKey,
  exampleKey,
  example: exampleText,
  error,
  required,
  dir,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  disabled?: boolean;
  fieldKey?: string;
  exampleKey?: string;
  /** Replaces the general example, e.g. with one for the chosen product type. */
  example?: string;
  error?: string;
  /** Overrides the default: title, price and stock are required. */
  required?: boolean;
  /** Codes such as SKU and barcode always read left to right. */
  dir?: "ltr";
}) {
  const { t, lang } = useLanguage();
  const key = exampleKey ?? fieldKey ?? "";
  const isRequired = required ?? ["title", "price", "stock"].includes(fieldKey ?? "");
  const example = exampleText ?? productFormExample(key, lang === "ar" ? "ar" : "en");
  const hintId = key ? `product-example-${key}` : undefined;
  const describedBy = [
    error && fieldKey ? `product-${fieldKey}-error` : "",
    example ? hintId : "",
  ].filter(Boolean).join(" ") || undefined;
  return (
    <label className="block">
      <span className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground">
        {t(label)}
        {(isRequired && !disabled)
          ? <span className="pf-required text-[11px] font-medium text-rose-700 dark:text-rose-300">{lang === "ar" ? "مطلوب" : "Required"}</span>
          : <span className="pf-optional text-[11px] font-normal text-muted-foreground">{lang === "ar" ? "اختياري" : "Optional"}</span>}
      </span>
      <input
        value={value}
        type={type === "number" ? "text" : type}
        aria-label={t(label)}
        disabled={disabled}
        data-product-field={fieldKey}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        placeholder={example ? (lang === "ar" ? "مثال: " : "e.g. ") + example : undefined}
        inputMode={type === "number" ? (fieldKey === "stock" ? "numeric" : "decimal") : undefined}
        autoComplete={type === "number" ? "off" : undefined}
        dir={type === "number" ? "ltr" : dir}
        onChange={(event) =>
          onChange(type === "number" ? latinNumberInput(event.target.value) : event.target.value)
        }
        className={`h-11 w-full rounded-lg border bg-card px-3 text-base text-foreground outline-none focus:border-primary disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground ${error ? "border-rose-500" : "border-border"}`}
      />
      {example ? (
        <span id={hintId} className="dashboard-field-hint mt-1 block text-xs leading-5 text-muted-foreground">
          {lang === "ar" ? "مثال: " : "Example: "}{example}
        </span>
      ) : null}
      {error && fieldKey ? (
        <span
          id={`product-${fieldKey}-error`}
          className="mt-1 block text-xs font-semibold text-rose-700"
        >
          {t(error)}
        </span>
      ) : null}
    </label>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  children,
  exampleKey,
  example: exampleText,
  filter,
  actions,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  exampleKey?: string;
  /** Replaces the general example, e.g. with one for the chosen product type. */
  example?: string;
  /** Optional search box, opened by the search button beside the label. */
  filter?: React.ReactNode;
  /** Small buttons beside the label. */
  actions?: React.ReactNode;
}) {
  const { t, lang } = useLanguage();
  const selectId = useId();
  const [filterOpen, setFilterOpen] = useState(false);
  const example = exampleText ?? productFormExample(exampleKey ?? "", lang === "ar" ? "ar" : "en");
  return (
    <div className="dashboard-select-field block">
      <div className="pf-label-row mb-1.5 flex items-center gap-1">
        <label htmlFor={selectId} className="me-auto block text-sm font-semibold text-foreground">
          {t(label)}
        </label>
        {actions}
        {filter ? (
          <button
            type="button"
            className="pf-label-action"
            aria-expanded={filterOpen}
            aria-controls={`${selectId}-filter`}
            aria-label={`${lang === "ar" ? "ابحث:" : "Search:"} ${t(label)}`}
            onClick={() => {
              setFilterOpen(!filterOpen);
              if (!filterOpen) requestAnimationFrame(() =>
                document.getElementById(`${selectId}-filter`)?.querySelector("input")?.focus());
            }}
          >
            <Search aria-hidden="true" className="size-3.5" />
          </button>
        ) : null}
      </div>
      {filter ? <div id={`${selectId}-filter`} hidden={!filterOpen}>{filter}</div> : null}
      <select
        id={selectId}
        aria-label={t(label)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={exampleKey && example ? `product-example-${exampleKey}` : undefined}
        className="h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground outline-none focus:border-primary"
      >
        {children}
      </select>
      {example ? (
        <span id={`product-example-${exampleKey}`} className="dashboard-field-hint mt-1 block text-xs leading-5 text-muted-foreground">
          {lang === "ar" ? "مثال: " : "Example: "}{example}
        </span>
      ) : null}
    </div>
  );
}
