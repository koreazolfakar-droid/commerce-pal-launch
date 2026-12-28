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
  return (
    <div className="min-w-0">
      <label className="block">
        <span className="mb-1.5 block text-[11px] font-bold text-slate-600">{label}</span>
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
          className="h-11 w-full rounded-xl border border-slate-200 px-3 text-base outline-none focus:border-indigo-400"
        />
      </label>
      {active && suggestions.length ? (
        <div
          className="mt-2 flex flex-wrap gap-1.5"
          role="group"
          aria-label={`${ar ? "قيم مقترحة: " : "Suggested values: "}${label}`}
        >
          {suggestions.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              aria-pressed={value === suggestion}
              onClick={() => onChange(suggestion)}
              className="min-h-9 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground transition hover:border-primary focus-visible:outline-2 focus-visible:outline-primary aria-pressed:border-primary aria-pressed:bg-primary/10"
            >
              <bdi>{suggestion}</bdi>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
