import { Loader2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { careErrorMessage } from "@/dashboard/care/messages";
import { useCareText } from "@/dashboard/care/useCareText";
import { CareError } from "@/dashboard/data/care";
import { CareDialog } from "./CareDialog";

export type CareReasonValues = { reason: string; customerMessage: string; internalNote: string };

/**
 * Confirms an action with a reason and, for status changes, an optional
 * message to the customer and internal note. Errors stay inside the dialog.
 */
export function CareReasonDialog({
  title,
  description,
  requireReason,
  withCustomerFields = false,
  reasonLabel,
  destructive = false,
  onSubmit,
  onClose,
}: {
  title: string;
  description?: string;
  requireReason: boolean;
  withCustomerFields?: boolean;
  /** Already translated, like title and description. */
  reasonLabel?: string;
  destructive?: boolean;
  onSubmit: (values: CareReasonValues) => Promise<void>;
  onClose: () => void;
}) {
  const { t, lang } = useCareText();
  const [values, setValues] = useState<CareReasonValues>({
    reason: "",
    customerMessage: "",
    internalNote: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  const close = () => {
    if (!lock.current) onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (lock.current) return;
    if (requireReason && !values.reason.trim()) {
      setError(careErrorMessage("care_transition_reason_required", lang));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await onSubmit(values);
    } catch (cause) {
      setError(careErrorMessage(cause instanceof CareError ? cause.code : "care_unexpected", lang));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  const set = (key: keyof CareReasonValues) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [key]: event.target.value }));

  return (
    <CareDialog
      title={title}
      busy={busy}
      onClose={close}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" onClick={close} disabled={busy}>
            {t("Back")}
          </button>
          <button
            type="submit"
            form="care-reason-form"
            disabled={busy}
            className={`sc-btn is-tall ${destructive ? "cr-danger" : "is-primary"}`}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {t("Confirm")}
          </button>
        </>
      }
    >
      <form id="care-reason-form" onSubmit={submit} className="cr-stack" noValidate>
        {description ? <p className="sc-muted">{description}</p> : null}
        <label className="cr-label">
          {reasonLabel ?? t("Reason")}{" "}
          <span className="cr-quiet">{requireReason ? t("(required)") : t("(optional)")}</span>
          <textarea
            value={values.reason}
            onChange={set("reason")}
            maxLength={1000}
            rows={3}
            aria-required={requireReason}
            className="cr-input"
          />
        </label>
        {withCustomerFields ? (
          <>
            <label className="cr-label">
              {t("Message to the customer (optional)")}
              <textarea
                value={values.customerMessage}
                onChange={set("customerMessage")}
                maxLength={1000}
                rows={2}
                className="cr-input"
              />
              <span className="cr-hint">
                {t("Shown to the customer and to anyone with the tracking link.")}
              </span>
            </label>
            <label className="cr-label">
              {t("Internal note (optional)")}
              <textarea
                value={values.internalNote}
                onChange={set("internalNote")}
                maxLength={4000}
                rows={2}
                className="cr-input"
              />
            </label>
          </>
        ) : null}
        {error ? (
          <p role="alert" className="sc-notice" data-tone="bad">
            {error}
          </p>
        ) : null}
      </form>
    </CareDialog>
  );
}
