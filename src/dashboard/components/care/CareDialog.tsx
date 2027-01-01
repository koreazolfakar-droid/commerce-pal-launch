import type { ReactNode } from "react";

import Dialog from "@/dashboard/components/page/Dialog";

/**
 * The dashboard's dialog for repairs. A press outside never closes it: the
 * forms hold typed text, and a tracking code is shown only once.
 */
export function CareDialog({
  title,
  subtitle,
  busy,
  onClose,
  children,
  footer,
  size = "md",
}: {
  title: string;
  subtitle?: ReactNode;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
}) {
  return (
    <Dialog
      title={title}
      subtitle={subtitle}
      busy={busy}
      typed
      wide={size === "lg"}
      onClose={onClose}
      footer={footer}
    >
      <div className="cr-stack">{children}</div>
    </Dialog>
  );
}
