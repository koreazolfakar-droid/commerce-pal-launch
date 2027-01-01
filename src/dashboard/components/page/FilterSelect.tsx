import { ChevronDown } from "lucide-react";

/**
 * A filter drawn as a button, "Payment: All ▾". The native select lies on top
 * of it, so keyboards, screen readers and phones get their own list.
 */
export default function FilterSelect<T extends string | number>({
  label,
  prefix,
  value,
  options,
  onChange,
  disabled,
}: {
  /** The name of the filter for assistive technology. */
  label: string;
  /** Shown before the chosen value: "Payment: Paid". */
  prefix?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const chosen = options.find((option) => option.value === value) ?? options[0];
  return (
    <label className="sc-filter" data-set={chosen !== options[0] || undefined}>
      <span aria-hidden="true" className="sc-filter-text">
        {prefix ? `${prefix}: ` : ""}
        {chosen?.label}
      </span>
      <ChevronDown aria-hidden="true" />
      <select
        aria-label={label}
        value={value}
        disabled={disabled}
        onChange={(event) => {
          const next = options.find((option) => String(option.value) === event.target.value);
          if (next) onChange(next.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
