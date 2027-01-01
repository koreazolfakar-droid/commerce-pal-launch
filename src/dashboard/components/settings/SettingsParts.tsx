import { AlertCircle, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { useLanguage } from "@/dashboard/i18n";

/** One setting: its name and a short word about it, and what you change beside them. */
export function SettingsRow({
  label,
  hint,
  htmlFor,
  heading = false,
  children,
}: {
  label: string;
  hint?: ReactNode;
  /** The one field the name belongs to. */
  htmlFor?: string;
  /** A row that stands for a whole part of the page. */
  heading?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="sc-set-row" aria-label={label}>
      <div className="sc-set-row-name">
        {htmlFor ? (
          <label htmlFor={htmlFor}>{label}</label>
        ) : heading ? (
          <h2>{label}</h2>
        ) : (
          <h3>{label}</h3>
        )}
        {hint ? <p>{hint}</p> : null}
      </div>
      <div className="sc-set-row-field">{children}</div>
    </section>
  );
}

/** What stands at the end of a form: whether something changed, Undo and Save. */
export function SettingsSaveBar({
  dirty,
  saving,
  disabled = false,
  note,
  undoLabel,
  saveLabel,
  submit = false,
  onUndo,
  onSave,
}: {
  dirty: boolean;
  saving: boolean;
  disabled?: boolean;
  /** Said instead of "Unsaved changes" when something else has to happen first. */
  note?: string;
  undoLabel: string;
  saveLabel: string;
  /** Save is the form's own submit button. */
  submit?: boolean;
  onUndo: () => void;
  onSave?: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return (
    <div
      className={`sc-set-savebar${dirty ? " is-dirty" : ""}`}
      role="region"
      aria-label={dirty ? t("Unsaved changes") : ar ? "حفظ الإعدادات" : "Save settings"}
    >
      <p aria-live="polite" className={note ? "is-important" : undefined}>
        {dirty ? <span className="sc-set-dot" aria-hidden="true" /> : null}
        {note ?? (dirty ? t("Unsaved changes") : ar ? "ما في تعديلات" : "No changes")}
      </p>
      <button
        type="button"
        className="sc-btn"
        disabled={saving || (disabled && !dirty)}
        onClick={onUndo}
      >
        {undoLabel}
      </button>
      <button
        type={submit ? "submit" : "button"}
        className="sc-btn is-primary"
        disabled={saving || disabled}
        onClick={onSave}
      >
        {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {saveLabel}
      </button>
    </div>
  );
}

/** Grey bars in the place of the rows while they load. */
export function SettingsSkeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="sc-set-row" aria-hidden="true">
          <div className="sc-set-row-name">
            <span className="sc-set-skeleton" style={{ width: "45%" }} />
            <span className="sc-set-skeleton is-thin" style={{ width: "75%" }} />
          </div>
          <div className="sc-set-row-field">
            <span className="sc-set-skeleton is-field" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function SettingsError({
  title,
  text,
  onRetry,
}: {
  title: string;
  text: ReactNode;
  onRetry: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="sc-set-empty is-error" role="alert">
      <AlertCircle aria-hidden="true" />
      <strong>{title}</strong>
      <p>{text}</p>
      <button type="button" className="sc-btn" onClick={onRetry}>
        {t("Retry")}
      </button>
    </div>
  );
}
