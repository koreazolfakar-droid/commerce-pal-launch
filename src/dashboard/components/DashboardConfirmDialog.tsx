import { useLanguage } from "@/dashboard/i18n";
import { Loader2, X } from "lucide-react";
import { useId } from "react";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { localizeMessage } from "@/dashboard/lib/toast";

type DashboardConfirmDialogProps = {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  pendingLabel?: string;
  pending?: boolean;
  destructive?: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

export default function DashboardConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  pendingLabel = "Working...",
  pending = false,
  destructive = false,
  onClose,
  onConfirm,
}: DashboardConfirmDialogProps) {
  const { t } = useLanguage();
  const dialogRef = useDashboardModal(() => {
    if (!pending) onClose();
  }, open);
  const titleId = useId();
  const descriptionId = useId();

  if (!open) return null;

  // The screens keep these sentences in English; both word lists are tried.
  const words = (text: string) => {
    const translated = t(text);
    return translated === text ? localizeMessage(text) : translated;
  };

  return (
    <div
      className="sc-dialog-back"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="sc-dialog is-confirm"
      >
        <div className="sc-dialog-head">
          <h2 id={titleId}>{words(title)}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label={t("Close confirmation")}
            className="sc-btn is-icon is-ghost"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <p id={descriptionId} className="sc-dialog-body">
          {words(description)}
        </p>
        <div className="sc-dialog-foot">
          <button type="button" onClick={onClose} disabled={pending} className="sc-btn">
            {t("Cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            aria-busy={pending}
            className={`sc-btn ${destructive ? "is-danger" : "is-primary"}`}
          >
            {pending ? <Loader2 aria-hidden="true" className="animate-spin" /> : null}
            {words(pending ? pendingLabel : confirmLabel)}
          </button>
        </div>
      </div>
    </div>
  );
}
