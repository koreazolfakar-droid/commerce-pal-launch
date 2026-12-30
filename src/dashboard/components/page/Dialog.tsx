import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useLanguage } from "@/dashboard/i18n";
import { X } from "lucide-react";
import { useId, type ReactNode } from "react";

/** A dialog in the page's own look: a title, a body that scrolls, a foot with buttons. */
export default function Dialog({
  title,
  subtitle,
  busy = false,
  typed = false,
  wide = false,
  closeLabel,
  onClose,
  footer,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  /** While a change is being saved the dialog cannot be closed. */
  busy?: boolean;
  /** Something was typed: a press outside must not throw it away. */
  typed?: boolean;
  wide?: boolean;
  /** The X button's name, where "Close" alone does not say what closes. */
  closeLabel?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const close = () => {
    if (!busy) onClose();
  };
  const ref = useDashboardModal(close);
  const id = useId();
  return (
    <div
      className="sc-dialog-back"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !typed) close();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        aria-busy={busy || undefined}
        tabIndex={-1}
        className={`sc-dialog${wide ? " is-wide" : ""}`}
      >
        <div className="sc-dialog-head">
          <div>
            <h2 id={id}>{title}</h2>
            {subtitle ? <p className="sc-muted">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            className="sc-btn is-icon is-ghost"
            aria-label={closeLabel ?? t("Close")}
            disabled={busy}
            onClick={close}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="sc-dialog-body">{children}</div>
        {footer ? <div className="sc-dialog-foot">{footer}</div> : null}
      </div>
    </div>
  );
}
