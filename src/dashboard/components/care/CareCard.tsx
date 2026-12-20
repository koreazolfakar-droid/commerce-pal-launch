import { useId, type ReactNode } from "react";

/** A titled panel on the Care repair page. */
export function CareCard({
  title,
  children,
  actions,
  region = false,
  testId,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  region?: boolean;
  testId?: string;
}) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={region ? headingId : undefined}
      data-testid={testId}
      className="dashboard-catalog-panel min-w-0 rounded-2xl border border-border bg-card"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <h2 id={headingId} className="text-[13px] font-bold text-foreground">
          {title}
        </h2>
        {actions}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}
