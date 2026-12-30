import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { Loader2, X } from "lucide-react";
import { useState, type ReactNode } from "react";

/**
 * The add and edit form of a category or a brand: its name on top, sections in
 * two columns, the save buttons always in view. Closing with something typed asks.
 */
export default function CatalogFormDialog({
  label,
  title,
  mark,
  tools,
  closeLabel,
  dirty,
  saving,
  /** Another window (the picture editor) lies over the form and has the keyboard. */
  covered = false,
  saveLabel,
  savingLabel,
  overlay,
  side,
  children,
  onClose,
  onSave,
}: {
  label: string;
  title: string;
  mark: ReactNode;
  tools?: ReactNode;
  closeLabel: string;
  dirty: boolean;
  saving: boolean;
  covered?: boolean;
  saveLabel: string;
  savingLabel: string;
  overlay?: ReactNode;
  side: ReactNode;
  children: ReactNode;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t, lang } = useLanguage();
  const [asking, setAsking] = useState(false);
  const markSaved = useDashboardUnsavedChanges(dirty);
  const close = () => {
    markSaved();
    onClose();
  };
  const requestClose = () => {
    if (saving) return;
    if (dirty) setAsking(true);
    else close();
  };
  const ref = useDashboardModal(requestClose, !covered);
  return (
    <div
      className="sc-dialog-back"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      {overlay}
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-busy={saving || undefined}
        tabIndex={-1}
        className="sc-dialog cb-form cb-form-dialog"
      >
        <div className="cb-form-head">
          {mark}
          <div className="grow">
            <p className="sc-muted">{label}</p>
            <h2 className="sc-one-line">
              <bdi>{title}</bdi>
            </h2>
          </div>
          {tools}
          <button
            type="button"
            className="sc-btn is-icon is-ghost"
            aria-label={closeLabel}
            disabled={saving}
            onClick={requestClose}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="cb-form-body">
          <div className="cb-form-main">{children}</div>
          <div className="cb-form-side">{side}</div>
        </div>
        <div className="sc-dialog-foot">
          <button type="button" className="sc-btn is-tall" disabled={saving} onClick={requestClose}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="sc-btn is-tall is-primary"
            disabled={saving}
            onClick={onSave}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {saving ? savingLabel : saveLabel}
          </button>
        </div>
      </div>
      <DashboardConfirmDialog
        open={asking}
        title="Discard unsaved changes?"
        description={
          lang === "ar"
            ? "اللي غيّرتو هون بعدو ما انحفظ."
            : "What you changed here is not saved yet."
        }
        confirmLabel="Discard changes"
        destructive
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          close();
        }}
      />
    </div>
  );
}

/** One titled part of the form. */
export function FormSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="cb-form-section">
      <div className="cb-form-section-head">
        <h3>{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function FormField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  min,
  rows,
  dir,
  hint,
  required = false,
  invalid = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "number" | "url";
  min?: number;
  /** More than one line of text. */
  rows?: number;
  dir?: "ltr" | "rtl" | "auto";
  hint?: string;
  required?: boolean;
  invalid?: boolean;
}) {
  const shared = {
    value,
    dir,
    placeholder,
    "aria-required": required || undefined,
    "aria-invalid": invalid || undefined,
  };
  return (
    <label className="cb-field">
      <span>
        {label}
        {required ? (
          <b aria-hidden="true" className="sc-bad">
            {" "}
            *
          </b>
        ) : null}
      </span>
      {rows ? (
        <textarea {...shared} rows={rows} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <input
          {...shared}
          type={type}
          min={min}
          inputMode={type === "number" ? "numeric" : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      {hint ? <small className="sc-muted">{hint}</small> : null}
    </label>
  );
}
