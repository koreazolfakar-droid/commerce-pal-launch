import type { ReactNode } from "react";

/**
 * A labelled form control with an optional hint and error. The control inside
 * must use `id`, and point aria-describedby at `${id}-hint` / `${id}-error`.
 */
export function CareFormField({
  id,
  label,
  required = false,
  error,
  hint,
  wide = false,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
      <label htmlFor={id} className="cr-label">
        {label}
        {required ? (
          <span className="cr-required" aria-hidden="true">
            {" "}
            *
          </span>
        ) : null}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="cr-hint">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="cr-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
