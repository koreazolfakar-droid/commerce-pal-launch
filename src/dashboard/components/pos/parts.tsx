import type { ReactNode } from "react";

export type PosLang = "en" | "ar";

/** A label above its field, as in the other pages' dialogs. */
export function PosField({
  label,
  hint,
  suffix,
  children,
}: {
  label: string;
  hint?: ReactNode;
  suffix?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid content-start gap-1.5">
      <label className="grid gap-1.5">
        <span className="sc-pos-label">{label}</span>
        {/* An amount is typed left to right in both languages; its currency keeps the other end. */}
        <span className="sc-field" dir={suffix ? "ltr" : undefined}>
          {children}
          {suffix ? (
            <span className="sc-muted" aria-hidden="true">
              {suffix}
            </span>
          ) : null}
        </span>
      </label>
      {hint}
    </div>
  );
}

/** One choice of a few, side by side. */
export function PosSegments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="sc-pos-segments">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
