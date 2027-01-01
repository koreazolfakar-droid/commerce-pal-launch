import { RecordCard } from "@/dashboard/components/orders/RecordPage";
import FormDialog from "@/dashboard/components/purchasing/FormDialog";
import { PurchaseInput } from "@/dashboard/components/purchasing/PurchaseField";
import type { ProcurementAttachment, ProcurementEventSummary } from "@/dashboard/data/receiving";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime } from "@/dashboard/lib/format";
import { ChevronDown, FileText, Trash2, Upload } from "lucide-react";
import { useState, type ReactNode } from "react";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";

/** What an order and a receipt show the same way: facts, files, history, a reason. */

const ATTACHMENT_TYPES: Record<string, { en: string; ar: string }> = {
  purchase_order: { en: "Purchase order", ar: "أمر شراء" },
  supplier_invoice: { en: "Supplier invoice", ar: "فاتورة المورّد" },
  packing_list: { en: "Packing list", ar: "قائمة التعبئة" },
  other: { en: "Other", ar: "أخرى" },
};

const EVENTS: Record<string, { en: string; ar: string }> = {
  purchase_order_created: { en: "Order created", ar: "انعمل الأمر" },
  purchase_order_draft_updated: { en: "Draft changed", ar: "تعدّلت المسودة" },
  purchase_order_submitted: { en: "Sent for approval", ar: "انبعت للموافقة" },
  purchase_order_submitted_for_approval: { en: "Sent for approval", ar: "انبعت للموافقة" },
  purchase_order_approved: { en: "Approved", ar: "تمت الموافقة" },
  purchase_order_rejected: { en: "Rejected", ar: "انرفض" },
  purchase_order_reopened: { en: "Reopened as draft", ar: "رجع مسودة" },
  purchase_order_issued: { en: "Issued to the supplier", ar: "صدر للمورّد" },
  purchase_order_cancelled: { en: "Cancelled", ar: "تلغى" },
  purchase_order_closed: { en: "Closed", ar: "تسكّر" },
  receiving_draft_created: { en: "Receiving draft created", ar: "انعملت مسودة استلام" },
  receiving_draft_updated: { en: "Receiving draft changed", ar: "تعدّلت مسودة الاستلام" },
  receiving_serials_updated: { en: "Serials changed", ar: "تعدّلت الأرقام التسلسلية" },
  receiving_gift_added: { en: "Gift added", ar: "انضافت هدية" },
  receiving_gift_removed: { en: "Gift removed", ar: "انشالت هدية" },
  receiving_approved: { en: "Receiving approved", ar: "اعتُمد الاستلام" },
  receiving_voided: { en: "Receiving voided", ar: "تلغى الاستلام" },
};

function humanize(value: string) {
  const text = (value || "event").replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Label and value pairs. */
export function RecordFacts({ facts }: { facts: (readonly [string, ReactNode] | null)[] }) {
  return (
    <dl className="sc-pu-facts">
      {facts.map((fact) =>
        fact ? (
          <div key={fact[0]}>
            <dt>{fact[0]}</dt>
            <dd>{fact[1]}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

export function RecordTimeline({
  title,
  events,
}: {
  title: string;
  events: ProcurementEventSummary[];
}) {
  const { t, lang } = useLanguage();
  return (
    <RecordCard title={title} className="sc-pu-print-off">
      {events.length ? (
        <ol className="sc-od-log sc-pu-log">
          {events.map((event) => (
            <li key={event.id}>
              <span className="grow">
                {EVENTS[event.type]?.[lang === "ar" ? "ar" : "en"] ?? humanize(event.type)}
              </span>
              <time dateTime={event.createdAt}>{formatDateTime(event.createdAt, lang)}</time>
            </li>
          ))}
        </ol>
      ) : (
        <p className="sc-muted">{t("No audit events yet.")}</p>
      )}
    </RecordCard>
  );
}

/** The files kept with a record: choose what it is, upload, open, delete (admins). */
export function RecordDocuments<T extends string>({
  title,
  files,
  types,
  type,
  onTypeChange,
  accept,
  busy,
  onUpload,
  onDelete,
}: {
  title: string;
  files: ProcurementAttachment[];
  types: readonly T[];
  type: T;
  onTypeChange: (type: T) => void;
  accept: string;
  busy: boolean;
  onUpload: (file: File | null) => void;
  /** Left out for staff, who may not delete files. */
  onDelete?: (file: ProcurementAttachment) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const typeName = (value: string) =>
    ATTACHMENT_TYPES[value]?.[ar ? "ar" : "en"] ?? humanize(value);
  return (
    <RecordCard title={title} className="sc-pu-print-off">
      {files.length ? (
        <ul className="sc-pu-files">
          {files.map((file) => (
            <li key={file.id}>
              <FileText aria-hidden="true" />
              <span className="grow">
                <a href={file.url} target="_blank" rel="noreferrer">
                  <bdi>{file.fileName}</bdi>
                </a>
                <span className="sc-sub-line">
                  {typeName(file.attachmentType)}
                  {file.sizeBytes == null ? null : (
                    <>
                      {" · "}
                      <bdi dir="ltr">{Math.ceil(file.sizeBytes / 1024)} KB</bdi>
                    </>
                  )}
                </span>
              </span>
              {onDelete ? (
                <button
                  type="button"
                  className="sc-btn is-icon is-ghost"
                  disabled={busy}
                  aria-label={`${t("Delete")} ${file.fileName}`}
                  title={t("Delete")}
                  onClick={() => onDelete(file)}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="sc-muted">
          {ar
            ? "ما في ملفات بعد. اختار النوع وارفع PDF أو صورة."
            : "No files yet. Choose the type, then upload a PDF or an image."}
        </p>
      )}
      <div className="sc-pu-upload">
        <span className="sc-od-select">
          <select
            className="sc-od-input"
            aria-label={t("Attachment type")}
            disabled={busy}
            value={type}
            onChange={(event) => onTypeChange(event.target.value as T)}
          >
            {types.map((value) => (
              <option key={value} value={value}>
                {typeName(value)}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" />
        </span>
        <label className="sc-btn is-tall" data-disabled={busy || undefined}>
          <Upload aria-hidden="true" />
          {t("Upload file")}
          <input
            type="file"
            className="sr-only"
            accept={accept}
            disabled={busy}
            onChange={(event) => {
              onUpload(event.target.files?.[0] ?? null);
              event.currentTarget.value = "";
            }}
          />
        </label>
      </div>
    </RecordCard>
  );
}

/** Rejecting, cancelling and voiding all need a written reason. */
export function ReasonDialog({
  title,
  confirmLabel,
  busy,
  onClose,
  onConfirm,
}: {
  title: string;
  confirmLabel: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const { lang } = useLanguage();
  const [reason, setReason] = useState("");
  return (
    <FormDialog
      title={title}
      submitLabel={confirmLabel}
      danger
      busy={busy}
      typed={Boolean(reason.trim())}
      disabled={!reason.trim()}
      onClose={onClose}
      onSubmit={() => onConfirm(reason.trim())}
    >
      <PurchaseInput
        label={lang === "ar" ? "السبب" : "Reason"}
        autoFocus
        value={reason}
        maxLength={500}
        dir="auto"
        autoComplete="off"
        onChange={(event) => setReason(event.target.value)}
      />
    </FormDialog>
  );
}
