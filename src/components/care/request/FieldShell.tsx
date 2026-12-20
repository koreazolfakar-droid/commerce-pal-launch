import type { ReactNode } from "react";

import { Label } from "@/components/ui/label";

import { controlId } from "./shared";

/** Label, control, hint and error for one wizard field. */
export function FieldShell({
  field,
  label,
  optionalLabel,
  hint,
  error,
  children,
}: {
  field: string;
  label: string;
  optionalLabel?: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  const id = controlId(field);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="flex flex-wrap items-baseline gap-x-1.5">
        <span>{label}</span>
        {optionalLabel ? (
          <span className="text-xs font-normal text-muted-foreground">({optionalLabel})</span>
        ) : null}
      </Label>
      {children}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
