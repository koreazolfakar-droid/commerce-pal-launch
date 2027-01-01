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
      className="cr-switch"
    >
      <span className="grow">
        <span className="cr-switch-title">{title}</span>
        {description ? <span className="sc-sub-line">{description}</span> : null}
      </span>
      {state ? <span className="sc-sub-line">{state}</span> : null}
      <span className="cr-switch-track" aria-hidden="true">
        <span />
      </span>
    </button>
  );
}
