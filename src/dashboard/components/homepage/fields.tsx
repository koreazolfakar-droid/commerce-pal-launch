import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "@/dashboard/i18n";

/** A box with a title; what the store does not show yet says so. */
export function Card({
  title,
  note,
  idle = false,
  action,
  children,
}: {
  title: string;
  note?: ReactNode;
  /** The store keeps these settings but does not draw them today. */
  idle?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  const { lang } = useLanguage();
  return (
    <section className="sc-box hp-card">
      <div className="hp-card-head">
        <h2>{title}</h2>
        {action}
      </div>
      <div className="hp-card-body">
        {idle ? (
          <p className="sc-muted">
            {lang === "ar"
              ? "هالإعدادات بتنحفظ مع القسم، بس المتجر ما بيستعملها بعد."
              : "Saved with the section, but the store does not use these yet."}
          </p>
        ) : null}
        {note ? <p className="sc-muted">{note}</p> : null}
        {children}
      </div>
    </section>
  );
}

type ControlProps = { id: string; "aria-describedby"?: string };

/** A name over a field; the hint describes the field and is not part of its name. */
export function FieldRow({
  label,
  hint,
  error,
  wide = false,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  wide?: boolean;
  children: (control: ControlProps) => ReactNode;
}) {
  const id = useId();
  return (
    <div className={`hp-field${wide ? " is-wide" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": hint || error ? `${id}-hint` : undefined })}
      {hint || error ? (
        <small id={`${id}-hint`} role={error ? "alert" : undefined} className={error && "sc-bad"}>
          {error || hint}
        </small>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  wide,
  ltr = false,
  readOnly = false,
  type = "text",
}: {
  label: string;
  value: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  hint?: string;
  error?: string;
  wide?: boolean;
  /** Links and keys run left to right on every page. */
  ltr?: boolean;
  readOnly?: boolean;
  type?: string;
}) {
  return (
    <FieldRow label={label} hint={hint} error={error} wide={wide}>
      {(control) => (
        <input
          {...control}
          type={type}
          dir={ltr ? "ltr" : "auto"}
          value={value}
          readOnly={readOnly}
          aria-invalid={error ? true : undefined}
          placeholder={placeholder}
          onChange={(event) => onChange?.(event.target.value)}
        />
      )}
    </FieldRow>
  );
}

/** A day; a value that is not a day (typed before there was a calendar) stays readable. */
export function DateField({
  value,
  ...field
}: Omit<Parameters<typeof TextField>[0], "type" | "ltr">) {
  const isDay = !value || /^\d{4}-\d{2}-\d{2}$/.test(value);
  return <TextField {...field} value={value} ltr type={isDay ? "date" : "text"} />;
}

/** Holds what is being typed, so clearing the box does not turn it into a 1. */
export function NumberField({
  label,
  value,
  min,
  max,
  fallback,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max?: number;
  fallback: number;
  hint?: string;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => {
    setText((current) => (Number(current) === value && current !== "" ? current : String(value)));
  }, [value]);
  return (
    <FieldRow label={label} hint={hint}>
      {(control) => (
        <input
          {...control}
          type="number"
          inputMode="numeric"
          min={min}
          max={max}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            const next = Number(event.target.value);
            if (event.target.value !== "" && Number.isFinite(next) && next >= min)
              onChange(max === undefined ? next : Math.min(max, next));
          }}
          onBlur={() => {
            if (text === "" || !Number.isFinite(Number(text)) || Number(text) < min) {
              onChange(fallback);
              setText(String(fallback));
            } else setText(String(value));
          }}
        />
      )}
    </FieldRow>
  );
}

/** A native list. A saved value that is not on the list stays chosen and keeps its words. */
export function SelectField({
  label,
  value,
  options,
  onChange,
  hint,
  wide,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  hint?: string;
  wide?: boolean;
}) {
  const known = options.some((option) => option.value === value);
  return (
    <FieldRow label={label} hint={hint} wide={wide}>
      {(control) => (
        <select {...control} value={value} onChange={(event) => onChange(event.target.value)}>
          {known ? null : <option value={value}>{value}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </FieldRow>
  );
}

/** The switch alone, as drawn in the list of sections. */
export function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="hp-switch"
      onClick={() => onChange(!checked)}
    >
      <i aria-hidden="true" />
    </button>
  );
}

/** One setting with its switch; the whole line can be pressed. */
export function SwitchRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description?: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={title}
      aria-describedby={description ? id : undefined}
      className="hp-switch-row"
      onClick={() => onChange(!checked)}
    >
      <span className="grow">
        <span>{title}</span>
        {description ? (
          <span id={id} className="sc-sub-line">
            {description}
          </span>
        ) : null}
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

export function RichTextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const id = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const wrap = (before: string, after = before) => {
    const el = ref.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = value.slice(start, end) || (ar ? "النص" : "your text");
    const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`;
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    });
  };
  const tools: [string, string, () => void][] = [
    ["B", ar ? "خط عريض" : "Bold", () => wrap("**")],
    ["I", ar ? "خط مائل" : "Italic", () => wrap("_")],
    ["H2", ar ? "عنوان" : "Heading", () => wrap("## ", "")],
    [t("List"), t("List"), () => wrap("- ", "")],
    [t("Link"), t("Link"), () => wrap("[", "](https://)")],
  ];
  return (
    <div className="hp-field is-wide">
      <label htmlFor={id}>{label}</label>
      <div className="hp-rich">
        <div className="hp-rich-tools">
          {tools.map(([text, name, act]) => (
            <button key={text} type="button" aria-label={name} title={name} onClick={act}>
              {text}
            </button>
          ))}
        </div>
        <textarea
          id={id}
          ref={ref}
          dir="auto"
          rows={5}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      <small>
        {ar
          ? "المتجر بيعرض النص متل ما هو مكتوب، مع العلامات."
          : "The store shows the text exactly as typed, marks included."}
      </small>
    </div>
  );
}

/** A few ready numbers beside a field that takes any. */
export function NumberChoice({
  label,
  values,
  suffix,
  value,
  disabled,
  onChange,
}: {
  label: string;
  values: number[];
  suffix: string;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <div className="sc-seg hp-numbers" role="group" aria-label={label}>
      {values.map((entry) => (
        <button
          key={entry}
          type="button"
          disabled={disabled}
          aria-pressed={value === entry}
          onClick={() => onChange(entry)}
        >
          {entry}
          {suffix}
        </button>
      ))}
    </div>
  );
}
