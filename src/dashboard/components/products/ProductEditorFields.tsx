import { useId } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { latinNumberInput } from "@/lib/numberInput";
import { productFormExample } from "@/lib/productFormExamples";

export function Panel({
  id,
  title,
  subtitle,
  children,
}: {
  id?: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <details open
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
          ? <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">{lang === "ar" ? "مطلوب" : "Required"}</span>
          : <span className="text-[11px] font-normal text-muted-foreground">{lang === "ar" ? "اختياري" : "Optional"}</span>}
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
        dir={type === "number" ? "ltr" : undefined}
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
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  exampleKey?: string;
  /** Replaces the general example, e.g. with one for the chosen product type. */
  example?: string;
  /** Optional search box rendered between the label and the select. */
  filter?: React.ReactNode;
}) {
  const { t, lang } = useLanguage();
  const selectId = useId();
  const example = exampleText ?? productFormExample(exampleKey ?? "", lang === "ar" ? "ar" : "en");
  return (
    <div className="dashboard-select-field block">
      <label htmlFor={selectId} className="mb-1.5 block text-sm font-semibold text-foreground">
        {t(label)}
      </label>
      {filter}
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
