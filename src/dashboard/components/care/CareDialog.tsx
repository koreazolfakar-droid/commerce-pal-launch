import { X } from "lucide-react";
import { useId, type ReactNode } from "react";

import { useCareText } from "@/dashboard/care/useCareText";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";

/** The dashboard's modal frame: focus trap, Escape to close, scroll lock. */
export function CareDialog({
  title,
  eyebrow,
  onClose,
  children,
  footer,
  size = "md",
}: {
  title: string;
  eyebrow?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
}) {
  const { t } = useCareText();
  const ref = useDashboardModal(onClose, true);
  const titleId = useId();
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/40 p-4 backdrop-blur-sm">
      {/* The width limit sits on a wrapper: the dashboard theme sets its own
          max-inline-size on every [role="dialog"]. */}
      <div className={`w-full ${size === "lg" ? "max-w-2xl" : "max-w-lg"}`}>
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          tabIndex={-1}
          className="max-h-[90dvh] w-full overflow-y-auto rounded-3xl bg-card text-foreground shadow-2xl"
        >
          <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
            <div className="min-w-0">
              {eyebrow ? (
                <div className="text-[10px] font-bold uppercase tracking-[.16em] text-primary">
                  {eyebrow}
                </div>
              ) : null}
              <h2 id={titleId} className="mt-1 break-words text-lg font-bold">
                {title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("Close")}
              className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-4 px-6 py-5">{children}</div>
          {footer ? (
            <div className="flex flex-wrap justify-end gap-2 border-t border-border px-6 py-4">
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
