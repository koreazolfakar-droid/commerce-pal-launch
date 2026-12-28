import { useId } from "react";

/** A setting that is on or off, with the effect in the store written under it. */
export default function CollectionSwitch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="sc-col-switch-row">
      <div className="min-w-0">
        <label htmlFor={id} className="sc-col-label">
          {label}
        </label>
        <p id={`${id}-hint`} className="sc-col-hint">
          {hint}
        </p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-describedby={`${id}-hint`}
        onClick={() => onChange(!checked)}
        className="sc-col-switch"
      >
        <span aria-hidden="true" />
      </button>
    </div>
  );
}
