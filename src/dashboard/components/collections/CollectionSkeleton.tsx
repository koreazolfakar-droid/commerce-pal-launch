/** Rows that stand for a list while it loads. */
export default function CollectionSkeleton({ label, rows = 4 }: { label?: string; rows?: number }) {
  return (
    <div
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className="sc-col-skeleton"
    >
      {Array.from({ length: rows }, (_, row) => (
        <div key={row}>
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}
