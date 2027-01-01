/** A bar for "4 of 6", said to screen readers as a progress bar. */
export default function CatalogProgress({
  value,
  max,
  label,
}: {
  value: number;
  max: number;
  label: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className="cb-progress"
    >
      <i style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </div>
  );
}
