import { Filter } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/** The "Filters" button: how many are on, and the fields themselves under it. */
export default function FilterPanel({
  label,
  count,
  compact = false,
  children,
}: {
  label: string;
  count: number;
  /** An icon alone, for the search row on phones. */
  compact?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div
      ref={root}
      className="sc-filter-panel"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={`sc-btn${compact ? " is-icon" : ""}`}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <Filter aria-hidden="true" />
        {compact ? null : <span>{label}</span>}
        {count ? <span className="sc-count">{count}</span> : null}
      </button>
      {open ? (
        <div id={id} role="group" aria-label={label} className="sc-filter-fields">
          {children}
        </div>
      ) : null}
    </div>
  );
}
