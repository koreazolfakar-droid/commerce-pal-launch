/** The dashboard's switch: a button with role="switch", its title and description inside. */
export function CareSwitch({
  checked,
  onChange,
  title,
  description,
  state,
  disabled = false,
}: {
  checked: boolean;
  onChange?: (next: boolean) => void;
  /** Already translated. */
  title: string;
  description?: string;
  /** Visible state text such as "On" or "Off", already translated. */
  state?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className="flex w-full items-center justify-between gap-4 rounded-xl border border-border bg-card px-3.5 py-3 text-start transition hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-border"
    >
      <span className="min-w-0">
        <span className="block text-[12px] font-bold text-foreground">{title}</span>
        {description ? (
          <span className="mt-0.5 block text-[11px] leading-4 text-muted-foreground">
            {description}
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {state ? (
          <span className="text-[11px] font-semibold text-muted-foreground">{state}</span>
        ) : null}
        <span
          className={`relative h-6 w-11 rounded-full transition ${checked ? "bg-primary" : "bg-muted"}`}
          aria-hidden="true"
        >
          <span
            className={`absolute top-1 size-4 rounded-full bg-white shadow-sm transition-all ${
              checked ? "end-1" : "start-1"
            }`}
          />
        </span>
      </span>
    </button>
  );
}
