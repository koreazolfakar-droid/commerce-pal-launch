import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

/** A line that needs attention, or a failed load with its way to try again. */
export function CareNotice({
  tone = "warn",
  role = tone === "bad" ? "alert" : "status",
  children,
  action,
}: {
  tone?: "warn" | "bad";
  role?: "alert" | "status";
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div role={role} className="sc-notice" data-tone={tone === "bad" ? "bad" : undefined}>
      <TriangleAlert aria-hidden="true" />
      <span className="grow">{children}</span>
      {action}
    </div>
  );
}
