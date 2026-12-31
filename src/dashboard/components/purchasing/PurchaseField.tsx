import { ChevronDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

/** A labelled text or number field; `hint` stands under it. */
export function PurchaseInput({
  label,
  hint,
  className = "",
  ...input
}: { label: ReactNode; hint?: ReactNode; className?: string } & Omit<
  ComponentProps<"input">,
  "className"
>) {
  return (
    <label className={`sc-od-field ${className}`}>
      <span>{label}</span>
      <input {...input} />
      {hint}
    </label>
  );
}

/** A labelled native select with the page's own arrow. */
export function PurchaseSelect({
  label,
  hint,
  className = "",
  children,
  ...select
}: { label: ReactNode; hint?: ReactNode; className?: string } & Omit<
  ComponentProps<"select">,
  "className"
>) {
  return (
    <label className={`sc-od-field ${className}`}>
      <span>{label}</span>
      <span className="sc-od-select">
        <select {...select}>{children}</select>
        <ChevronDown aria-hidden="true" />
      </span>
      {hint}
    </label>
  );
}

/** A labelled field for a sentence or two. */
export function PurchaseTextarea({
  label,
  ...textarea
}: { label: ReactNode } & Omit<ComponentProps<"textarea">, "className">) {
  return (
    <label className="sc-od-field">
      <span>{label}</span>
      <textarea dir="auto" rows={2} maxLength={500} {...textarea} />
    </label>
  );
}
