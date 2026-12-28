import { useId } from "react";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useLanguage } from "@/dashboard/i18n";
import {
  PRODUCT_CONFLICT_LABELS,
  type ProductConflictField,
} from "@/dashboard/lib/productEditorSafety";

/**
 * Shown when the product on the server is no longer the one the editor loaded.
 * It names the changed fields, and nothing is saved or discarded until a choice is made.
 */
export default function ProductConflictDialog({
  fields,
  dirty,
  onClose,
  onLoadLatest,
  onSaveMine,
}: {
  /** Null keeps the dialog closed. */
  fields: ProductConflictField[] | null;
  /** The page holds edits that loading the latest version would discard. */
  dirty: boolean;
  onClose: () => void;
  onLoadLatest: () => void;
  /** Absent when the dialog was not opened by a save. */
  onSaveMine?: () => void;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const dialogRef = useDashboardModal(onClose, fields !== null);
  const titleId = useId();
  const textId = useId();
  if (!fields) return null;
  return (
    <div
      className="fixed inset-0 z-[110] grid place-items-end bg-slate-950/45 sm:place-items-center sm:p-4"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={textId}
        className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-card p-5 text-foreground shadow-2xl sm:rounded-2xl sm:p-6"
      >
        <h2 id={titleId} className="text-lg font-semibold">
          {ar ? "حدا تاني عدّل هالمنتج" : "Someone else changed this product"}
        </h2>
        <div id={textId}>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {ar
              ? "هالخانات تغيّرت من وقت ما فتحت المنتج:"
              : "These fields changed since you opened it:"}
          </p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {fields.map((field) => (
              <li
                key={field}
                className="rounded-full border border-border bg-muted px-3 py-1 text-sm font-medium"
              >
                {PRODUCT_CONFLICT_LABELS[field][ar ? "ar" : "en"]}
              </li>
            ))}
          </ul>
          {dirty ? (
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              {onSaveMine
                ? ar
                  ? "إذا جبت آخر نسخة بتروح تعديلاتك غير المحفوظة. وإذا حفظت نسختك بتحل محل تعديلاته."
                  : "Loading the latest version discards your unsaved changes. Saving yours replaces theirs."
                : ar
                  ? "إذا جبت آخر نسخة بتروح تعديلاتك غير المحفوظة."
                  : "Loading the latest version discards your unsaved changes."}
            </p>
          ) : null}
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="dashboard-button min-h-11 px-4 text-sm font-semibold"
          >
            {ar ? "كمّل التعديل" : "Keep editing"}
          </button>
          {onSaveMine ? (
            <button
              type="button"
              onClick={onSaveMine}
              className="dashboard-button min-h-11 px-4 text-sm font-semibold"
            >
              {ar ? "احفظ نسختي" : "Save my version"}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onLoadLatest}
            className="dashboard-button dashboard-button-primary min-h-11 px-4 text-sm font-semibold"
          >
            {ar ? "جيب آخر نسخة" : "Load latest version"}
          </button>
        </div>
      </div>
    </div>
  );
}
