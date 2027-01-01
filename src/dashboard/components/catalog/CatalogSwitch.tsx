import { useId } from "react";

/** One setting with its switch; it changes at once. */
export default function CatalogSwitch({
  title,
  description,
  checked,
  disabled = false,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={title}
      aria-describedby={id}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="cb-switch"
    >
      <span className="grow">
        <span className="sc-strong">{title}</span>
        <span id={id} className="sc-sub-line">
          {description}
        </span>
      </span>
      <i aria-hidden="true" />
    </button>
  );
}
