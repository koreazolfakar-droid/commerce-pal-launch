import { useLanguage } from "@/dashboard/i18n";

/**
 * One option of a variant, with values to tap. The suggestions stay open until
 * another option takes the focus: closing them on blur would move the Save
 * button away from under the finger that is pressing it.
 */
export function VariantOptionInput({
  label,
  value,
  suggestions,
  active,
  onActivate,
  onChange,
}: {
  label: string;
  value: string;
  suggestions: readonly string[];
  active: boolean;
  onActivate: () => void;
  onChange: (value: string) => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const open = active && suggestions.length > 0;
  return (
    <div className="pv-option" data-open={open || undefined}>
      <label className="pv-field">
        <span>{label}</span>
        <input
          value={value}
          // An empty field follows the page, so the Arabic example reads right to left.
          dir={value ? "auto" : undefined}
          maxLength={160}
          autoComplete="off"
          placeholder={
            suggestions.length ? `${ar ? "مثال: " : "e.g. "}${suggestions[0]}` : undefined
          }
          onFocus={onActivate}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {open ? (
        <div
          className="pv-suggestions"
          role="group"
          aria-label={`${ar ? "قيم مقترحة: " : "Suggested values: "}${label}`}
        >
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              aria-pressed={value === suggestion}
              onClick={() => onChange(suggestion)}
            >
              <bdi>{suggestion}</bdi>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
