import { Loader2 } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";

import { careErrorMessage } from "@/dashboard/care/messages";
import { useCareText } from "@/dashboard/care/useCareText";
import { CareError } from "@/dashboard/data/care";
import { CareDialog } from "./CareDialog";

export type CareReasonValues = { reason: string; customerMessage: string; internalNote: string };

const field =
  "mt-1 w-full rounded-xl border border-border bg-background px-3 py-2 text-[13px] outline-none focus:border-indigo-400";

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
      onClose={close}
      footer={
        <>
          <button type="button" className="dashboard-button" onClick={close} disabled={busy}>
            {t("Back")}
          </button>
          <button
            type="submit"
            form="care-reason-form"
            disabled={busy}
            className={`dashboard-button ${destructive ? "border-rose-600 bg-rose-600 text-white hover:bg-rose-700" : "dashboard-button-primary"}`}
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {t("Confirm")}
          </button>
        </>
      }
    >
      <form id="care-reason-form" onSubmit={submit} className="space-y-4" noValidate>
        {description ? <p className="text-[13px] text-muted-foreground">{description}</p> : null}
        <label className="block text-[12px] font-semibold">
          {reasonLabel ?? t("Reason")}{" "}
          <span className="font-normal text-muted-foreground">
            {requireReason ? t("(required)") : t("(optional)")}
          </span>
          <textarea
            value={values.reason}
            onChange={set("reason")}
            maxLength={1000}
            rows={3}
            aria-required={requireReason}
            className={field}
          />
        </label>
        {withCustomerFields ? (
          <>
            <label className="block text-[12px] font-semibold">
              {t("Message to the customer (optional)")}
              <textarea
                value={values.customerMessage}
                onChange={set("customerMessage")}
                maxLength={1000}
                rows={2}
                className={field}
              />
              <span className="mt-1 block text-[11px] font-normal text-muted-foreground">
                {t("Shown to the customer and to anyone with the tracking link.")}
              </span>
            </label>
            <label className="block text-[12px] font-semibold">
              {t("Internal note (optional)")}
              <textarea
                value={values.internalNote}
                onChange={set("internalNote")}
                maxLength={4000}
                rows={2}
                className={field}
              />
            </label>
          </>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-xl bg-rose-50 px-3 py-2 text-[12px] font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-200"
          >
            {error}
          </p>
        ) : null}
      </form>
    </CareDialog>
  );
}
