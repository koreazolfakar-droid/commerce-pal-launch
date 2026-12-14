import {
  BriefcaseBusiness,
  Building2,
  Home,
  Hotel,
  MapPinned,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import type { CustomerAddressType } from "@/lib/customerAccount";
import { cn } from "@/lib/utils";

/** Shared building blocks for the delivery-address sheet so every step looks the same. */

export function StepProgress({ step }: { step: 1 | 2 | 3 }) {
  return (
    <div className="mt-4 grid grid-cols-3 gap-1.5" role="img" aria-label={"Step " + step + " of 3"}>
      {[1, 2, 3].map((item) => (
        <span
          key={item}
          className={cn("h-1 rounded-full", item <= step ? "bg-primary" : "bg-border")}
          aria-hidden="true"
        />
      ))}
    </div>
  );
}

export function SheetHeader({
  title,
  description,
  onBack,
  backLabel,
  BackIcon,
  step,
}: {
  title: ReactNode;
  description?: ReactNode;
  onBack: () => void;
  backLabel: string;
  BackIcon: LucideIcon;
  step?: 1 | 2 | 3;
}) {
  return (
    <div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          className="-ms-2 grid h-11 w-11 shrink-0 place-items-center rounded-lg transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BackIcon className="h-5 w-5" aria-hidden="true" />
        </button>
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold tracking-[-0.01em]">{title}</h2>
          {description ? (
            <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>
          ) : null}
        </div>
      </div>
      {step ? <StepProgress step={step} /> : null}
    </div>
  );
}

export function IconTile({
  Icon,
  tone = "primary",
  className,
}: {
  Icon: LucideIcon;
  tone?: "primary" | "neutral";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "grid h-10 w-10 shrink-0 place-items-center rounded-lg",
        tone === "primary" ? "bg-primary/10 text-primary" : "bg-surface text-foreground",
        className,
      )}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </span>
  );
}

/** Flat bordered card used for every grouped block in the sheet. */
export const cardClass = "rounded-xl border border-border bg-card";

export const rowClass =
  "flex min-h-[4.25rem] w-full items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-70";

export function Field({
  value,
  placeholder,
  onChange,
  inputMode,
  maxLength,
  id,
  label,
  type = "text",
  autoComplete,
  dir,
  invalid = false,
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
  inputMode?: "text" | "tel" | "email";
  maxLength?: number;
  /** With `label` and `id` the field gets a visible label; otherwise the placeholder names it. */
  id?: string;
  label?: string;
  type?: "text" | "tel" | "email";
  autoComplete?: string;
  dir?: "ltr" | "rtl";
  invalid?: boolean;
}) {
  const input = (
    <input
      id={id}
      type={type}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
      aria-label={label ? undefined : placeholder}
      aria-invalid={invalid || undefined}
      inputMode={inputMode}
      maxLength={maxLength}
      autoComplete={autoComplete}
      dir={dir}
      className={cn(
        "h-12 w-full rounded-xl border bg-card px-3.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:ring-2",
        dir === "ltr" && "text-start [unicode-bidi:plaintext]",
        invalid
          ? "border-destructive focus:border-destructive focus:ring-destructive/15"
          : "border-border focus:border-primary/60 focus:ring-ring/30",
      )}
    />
  );
  if (!label || !id) return input;
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-medium text-muted-foreground">
        {label}
      </label>
      {input}
    </div>
  );
}

export function addressTypeIcon(type: CustomerAddressType | null) {
  if (type === "apartment") return Building2;
  if (type === "house_villa") return Home;
  if (type === "compound") return MapPinned;
  if (type === "office") return BriefcaseBusiness;
  if (type === "hotel") return Hotel;
  return MapPinned;
}
