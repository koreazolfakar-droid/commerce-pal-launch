import {
  PRODUCT_KINDS,
  productKindById,
  visibleProductKindFields,
  type ProductAttributeError,
  type ProductAttributes,
  type ProductKindField,
} from "@/lib/productKinds";

/**
 * The "kind" choice and the fields of that kind, drawn from
 * src/lib/productKinds.ts. Nothing here names a kind or a field: adding one to
 * the config adds it to the form.
 */
export function ProductKindFields({
  kindId,
  values,
  onKindChange,
  onValueChange,
  errors,
  multiVariant,
  ar,
}: {
  kindId: string;
  values: ProductAttributes;
  onKindChange: (kindId: string) => void;
  onValueChange: (key: string, value: string) => void;
  errors: readonly ProductAttributeError[];
  multiVariant: boolean;
  ar: boolean;
}) {
  const kind = productKindById(kindId);
  const fields = visibleProductKindFields(kind.id, { multiVariant });
  const hiddenVariantFields = kind.fields.filter((field) => multiVariant && field.variantOption);
  const errorFor = (key: string) => errors.find((error) => error.key === key);

  return (
    <div className="grid gap-4" data-testid="product-kind-fields" data-kind={kind.id}>
      <div className="dashboard-select-field block">
        <label
          htmlFor="product-kind"
          className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-foreground"
        >
          {ar ? "النوع" : "Kind"}
          <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
            {ar ? "مطلوب" : "Required"}
          </span>
        </label>
        <select
          id="product-kind"
          data-product-field="productKind"
          value={kind.id}
          onChange={(event) => onKindChange(event.target.value)}
          className="h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground outline-none focus:border-primary"
        >
          {PRODUCT_KINDS.map((option) => (
            <option key={option.id} value={option.id}>
              {ar ? option.labelAr : option.label}
            </option>
          ))}
        </select>
        <span className="dashboard-field-hint mt-1 block text-xs leading-5 text-muted-foreground">
          {ar ? kind.hintAr : kind.hint}
        </span>
      </div>

      {fields.length ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {fields.map((field) => (
            <KindField
              key={`${kind.id}-${field.key}`}
              field={field}
              value={values[field.key] ?? ""}
              onChange={(value) => onValueChange(field.key, value)}
              error={errorFor(field.key)}
              ar={ar}
            />
          ))}
        </div>
      ) : null}

      {hiddenVariantFields.length ? (
        <p
          className="text-xs leading-5 text-muted-foreground"
          data-testid="product-kind-variant-note"
        >
          {ar
            ? `${hiddenVariantFields.map((field) => field.labelAr).join(" و")} لكل نسخة من قسم النسخ.`
            : `${hiddenVariantFields.map((field) => field.label).join(" and ")} are set per variant in Variants.`}
        </p>
      ) : null}
    </div>
  );
}

function KindField({
  field,
  value,
  onChange,
  error,
  ar,
}: {
  field: ProductKindField;
  value: string;
  onChange: (value: string) => void;
  error?: ProductAttributeError;
  ar: boolean;
}) {
  const id = `product-attribute-${field.key}`;
  const label = ar ? field.labelAr : field.label;
  const className = `h-11 w-full rounded-lg border bg-card px-3 text-base text-foreground outline-none focus:border-primary ${
    error ? "border-rose-500" : "border-border"
  }`;
  return (
    <div className="block" data-attribute-field={field.key}>
      <label
        htmlFor={id}
        className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-foreground"
      >
        {label}
        {field.required ? (
          <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
            {ar ? "مطلوب" : "Required"}
          </span>
        ) : (
          <span className="text-[11px] font-normal text-muted-foreground">
            {ar ? "اختياري" : "Optional"}
          </span>
        )}
      </label>
      {field.input === "select" ? (
        <select
          id={id}
          data-product-field={`attribute:${field.key}`}
          value={value}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={className}
        >
          <option value="">{ar ? "اختر…" : "Choose…"}</option>
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {ar ? option.labelAr : option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          data-product-field={`attribute:${field.key}`}
          value={value}
          maxLength={field.maxLength ?? 120}
          placeholder={ar ? field.placeholderAr : field.placeholder}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(event) => onChange(event.target.value)}
          className={className}
        />
      )}
      {error ? (
        <span
          id={`${id}-error`}
          className="mt-1 block text-xs font-semibold text-rose-700 dark:text-rose-300"
        >
          {ar ? error.ar : error.en}
        </span>
      ) : null}
    </div>
  );
}
