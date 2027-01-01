import Dialog from "@/dashboard/components/page/Dialog";
import { useLanguage } from "@/dashboard/i18n";
import { Loader2 } from "lucide-react";
import { useId, type ReactNode } from "react";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";

/** A short form in a dialog: its fields, what went wrong, and one button that sends it. */
export default function FormDialog({
  title,
  subtitle,
  submitLabel,
  danger = false,
  disabled = false,
  busy = false,
  typed,
  error,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  submitLabel: string;
  danger?: boolean;
  disabled?: boolean;
  busy?: boolean;
  /** Something was typed, so a press outside does not close the dialog. */
  typed: boolean;
  error?: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const id = useId();
  return (
    <Dialog
      title={title}
      subtitle={subtitle}
      busy={busy}
      typed={typed}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn" disabled={busy} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={id}
            className={`sc-btn ${danger ? "is-danger" : "is-primary"}`}
            disabled={busy || disabled}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {submitLabel}
          </button>
        </>
      }
    >
      <form
        id={id}
        className="sc-pu-stack"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) onSubmit();
        }}
      >
        {children}
        {error ? (
          <p role="alert" className="sc-notice" data-tone="bad">
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}
