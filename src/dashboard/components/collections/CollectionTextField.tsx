import { useId, type ReactNode } from "react";
import { useCollectionText } from "./useCollectionText";
import {
  COLLECTION_LIMITS,
  textLength,
  type CollectionTextField as FieldName,
} from "@/dashboard/lib/collectionForm";

/**
 * One text field with its description, a counter against the database limit and
 * its own error. Longer text stays in the field and is reported, never cut.
 */
export default function CollectionTextField({
  name,
  label,
  hint,
  value,
  onChange,
  onBlur,
  error,
  visibleLength,
  multiline = false,
  required = false,
  autoFocus = false,
  dir,
  textLang,
  prefix,
  placeholder,
}: {
  name: FieldName;
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: string;
  /** How much of the text a search result usually shows. */
  visibleLength?: number;
  multiline?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  dir?: "ltr" | "rtl";
  textLang?: "ar" | "en";
  prefix?: string;
  placeholder?: string;
}) {
  const { tr, message } = useCollectionText();
  const id = useId();
  const length = textLength(value);
  const limit = COLLECTION_LIMITS[name];
  const cut = Boolean(visibleLength && length > visibleLength && length <= limit);
  const props = {
    id,
    name,
    value,
    dir: dir ?? ("auto" as const),
    lang: textLang,
    placeholder,
    required,
    autoFocus,
    onBlur,
    "aria-invalid": Boolean(error),
    "aria-describedby": `${id}-count${hint ? ` ${id}-hint` : ""}${error ? ` ${id}-error` : ""}`,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
  };
  return (
    <div className="sc-col-field" data-field={name}>
      <div className="sc-col-field-head">
        <label htmlFor={id} className="sc-col-label">
          {label}
        </label>
        <span id={`${id}-count`} className="sc-col-count" data-over={length > limit}>
          <bdi>
            {length} / {visibleLength && length <= visibleLength ? visibleLength : limit}
          </bdi>
          {visibleLength && length <= visibleLength ? ` ${tr("recommended", "موصى به")}` : null}
        </span>
      </div>
      {multiline ? (
        <textarea {...props} rows={4} className="sc-catalog-input is-area" />
      ) : prefix ? (
        <div className="sc-col-affix" dir="ltr">
          <span aria-hidden="true">{prefix}</span>
          <input {...props} className="sc-catalog-input" />
        </div>
      ) : (
        <input {...props} className="sc-catalog-input" />
      )}
      {error ? (
        <p id={`${id}-error`} role="alert" className="sc-col-error">
          {message(error)}
        </p>
      ) : null}
      {hint || cut ? (
        <p id={`${id}-hint`} className="sc-col-hint">
          {cut
            ? tr(
                `Search results usually show about ${visibleLength} characters and cut the rest.`,
                `تعرض نتائج البحث عادةً نحو ${visibleLength} حرفاً وتقطع الباقي.`,
              )
            : hint}
        </p>
      ) : null}
    </div>
  );
}
