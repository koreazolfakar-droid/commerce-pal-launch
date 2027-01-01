/* eslint-disable react-refresh/only-export-components -- small helpers of the same form fields */
import { useEffect, useId, useState, type ReactNode } from "react";

/** `datetime-local` works in the editor's own time zone, the database in UTC. */
export function toLocalInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export function fromLocalInput(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
/** Without a limit browsers accept six digit years, and the time typed next lands in the year. */
export const LAST_DATE = "9999-12-31T23:59";

export function Switch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={hint ? id : undefined}
      onClick={() => onChange(!checked)}
      className="st-setting"
    >
      <span className="grow">
        <span className="sc-strong">{label}</span>
        {hint ? (
          <span id={id} className="sc-sub-line">
            {hint}
          </span>
        ) : null}
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

export function Field({
  label,
  hint,
  wide = false,
  children,
}: {
  label: ReactNode;
  hint?: ReactNode;
  /** The whole width where the fields stand in two columns. */
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="st-field-box" data-wide={wide || undefined}>
      <label className="st-field">
        <span>{label}</span>
        {children}
      </label>
      {hint ? <p className="sc-muted">{hint}</p> : null}
    </div>
  );
}

export function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) return setUrl("");
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}
