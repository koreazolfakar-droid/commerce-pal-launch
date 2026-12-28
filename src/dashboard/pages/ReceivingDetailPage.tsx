import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import "@/dashboard/styles/receiving.css";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { formatDateTime } from "@/dashboard/lib/format";
import { ReceiptStatus } from "@/dashboard/components/receiving/ReceivingOverview";
import { BillingPrintRoot } from "@/dashboard/components/billing/InvoiceDocument";
import { printBillingDocument } from "@/dashboard/components/billing/billingPrint";
import { ReceivingGifts } from "@/dashboard/components/receiving/ReceivingGifts";
import { ReceivingNote } from "@/dashboard/components/receiving/ReceivingNote";
import { loadReceivingGifts, type ReceivingGift } from "@/dashboard/data/receivingTerms";
import { knownScanError } from "@/dashboard/lib/receivingScan";
import {
  adminReasons,
  effectiveUnitCost,
  expectedFree,
  paidAmount,
  type AdminReason,
} from "@/dashboard/lib/receivingTerms";
import { useLanguage } from "@/dashboard/i18n";
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  PackageCheck,
  Plus,
  Printer,
  Save,
  Trash2,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import {
  approveReceiving,
  deleteProcurementAttachment,
  loadReceivingDetail,
  replaceReceivingSerials,
  updateReceivingDraft,
  uploadProcurementAttachment,
  voidReceiving,
  type ProcurementAttachment,
  type ProcurementEventSummary,
  type ReceivingPurchaseOrderBaseline,
  type ReceivingSerialDraft,
  type ReceivingSummary,
} from "@/dashboard/data/receiving";
import { PROCUREMENT_ATTACHMENT_ACCEPT } from "@/dashboard/lib/procurementAttachments";

type SerialDraftRow = ReceivingSerialDraft & { key: string };

type ReceivingLineDraft = {
  received: string;
  damaged: string;
  /** Follows the order until someone types it. */
  free: string;
  freeTyped: boolean;
  rejected: string;
  rejectionReason: string;
  unitCost: string;
  overageConfirmed: boolean;
  overageReason: string;
};

function money(value: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
}

export default function ReceivingDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [receipt, setReceipt] = useState<ReceivingSummary | null>(null);
  useDashboardRecordLabel(receipt ? `#${receipt.receiptNumber}` : null);
  const [po, setPo] = useState<ReceivingPurchaseOrderBaseline | null>(null);
  const [events, setEvents] = useState<ProcurementEventSummary[]>([]);
  const [attachments, setAttachments] = useState<ProcurementAttachment[]>([]);
  const [gifts, setGifts] = useState<ReceivingGift[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const mutationLock = useRef(false);
  const requestVersion = useRef(0);
  const mounted = useRef(true);
  const activeId = useRef<string | null>(id);
  activeId.current = id;
  const [error, setError] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [employeeLabel, setEmployeeLabel] = useState("");
  const [receivingNotes, setReceivingNotes] = useState("");
  const [lineDrafts, setLineDrafts] = useState<Record<string, ReceivingLineDraft>>({});
  const [serialDrafts, setSerialDrafts] = useState<Record<string, SerialDraftRow[]>>({});
  const [attachmentType, setAttachmentType] = useState<
    "supplier_invoice" | "packing_list" | "other"
  >("supplier_invoice");

  const load = useCallback(
    async (preserveDrafts = false) => {
      const request = ++requestVersion.current;
      setLoading(true);
      setError("");
      setReceipt((current) => (current?.id === id ? current : null));
      try {
        const [detail, nextGifts] = await Promise.all([
          loadReceivingDetail(id),
          loadReceivingGifts(id),
        ]);
        if (request !== requestVersion.current || !mounted.current || activeId.current !== id)
          return;
        const found = detail.receipt;
        if (!found) throw new Error("Receiving record was not found.");
        setReceipt(found);
        setPo(detail.purchaseOrder);
        setEvents(detail.events);
        setAttachments(detail.attachments);
        setGifts(nextGifts);
        setIsAdmin(detail.role === "admin");
        // Document and serial operations must not discard other unsaved invoice/line edits.
        if (!preserveDrafts) {
          setInvoiceNumber(found.invoiceNumber);
          setEmployeeLabel(found.employee === "Authenticated staff" ? "" : found.employee);
          setReceivingNotes(found.notes ?? "");
          setLineDrafts(
            Object.fromEntries(
              found.items.map((line) => [
                line.id,
                {
                  received: String(line.receivedQuantity),
                  damaged: String(line.damagedQuantity),
                  free: String(line.freeQuantity),
                  freeTyped: false,
                  rejected: String(line.rejectedQuantity),
                  rejectionReason: line.rejectionReason ?? "",
                  unitCost: String(line.unitCost),
                  overageConfirmed: line.overageQuantity > 0,
                  overageReason: line.overageReason ?? "",
                },
              ]),
            ),
          );
          setSerialDrafts(
            Object.fromEntries(
              found.items.map((line) => [
                line.id,
                line.serials.map((serial) => ({
                  key: serial.id,
                  serialNumber: serial.serialNumber,
                  imei1: serial.imei1,
                  imei2: serial.imei2,
                  condition: serial.condition,
                })),
              ]),
            ),
          );
        } else {
          // Free units that follow the order take the number the database settled on.
          setLineDrafts((current) =>
            Object.fromEntries(
              Object.entries(current).map(([lineId, draft]) => {
                const line = found.items.find((item) => item.id === lineId);
                return line && !draft.freeTyped && Number(draft.received) === line.receivedQuantity
                  ? [lineId, { ...draft, free: String(line.freeQuantity) }]
                  : [lineId, draft];
              }),
            ),
          );
        }
        setError("");
      } catch (cause) {
        if (request !== requestVersion.current || !mounted.current || activeId.current !== id)
          return;
        setError(cause instanceof Error ? cause.message : "Unable to load receiving record.");
      } finally {
        if (request === requestVersion.current && mounted.current && activeId.current === id)
          setLoading(false);
      }
    },
    [id],
  );

  useEffect(() => {
    mounted.current = true;
    activeId.current = id;
    void load();
    return () => {
      mounted.current = false;
      activeId.current = null;
      requestVersion.current += 1;
    };
  }, [id, load]);

  // A draft shows the numbers being typed, so the total can be checked against the paper invoice.
  const [invoiceTotal, poBaselineTotal] = useMemo(() => {
    if (!receipt) return [0, 0];
    const amount = (value: string, saved: number) => {
      const typed = Number(value);
      return value.trim() && Number.isFinite(typed) && typed >= 0 ? typed : saved;
    };
    return receipt.items.reduce(
      ([invoice, baseline], line) => {
        const draft = receipt.status === "draft" ? lineDrafts[line.id] : undefined;
        const units = draft
          ? amount(draft.received, line.receivedQuantity) +
            amount(draft.damaged, line.damagedQuantity)
          : line.deliveredQuantity;
        const free = draft ? amount(draft.free, line.freeQuantity) : line.freeQuantity;
        const cost = draft ? amount(draft.unitCost, line.unitCost) : line.unitCost;
        const orderCost =
          po?.items.find((item) => item.id === line.purchaseOrderItemId)?.unitCost ?? cost;
        return [
          invoice + paidAmount(units, free, cost),
          baseline + paidAmount(units, free, orderCost),
        ];
      },
      [0, 0],
    );
  }, [lineDrafts, po, receipt]);

  const reasonText: Record<AdminReason, string> =
    lang === "ar"
      ? {
          price: "فرق السعر أكثر من 2%",
          excess: "كمية أكثر من المطلوب",
          free: "المجاني مختلف عن الطلب",
        }
      : {
          price: "price differs by more than 2%",
          excess: "more units than ordered",
          free: "free units differ from the order",
        };
  // Preview only: the database checks the same limits when the receipt is approved.
  const adminLimits =
    receipt?.status !== "draft" || isAdmin
      ? []
      : receipt.items.flatMap((line) => {
          const draft = lineDrafts[line.id];
          const poLine = po?.items.find((item) => item.id === line.purchaseOrderItemId);
          if (!draft || !poLine) return [];
          const received = Number(draft.received);
          const reasons = adminReasons({
            orderCost: poLine.unitCost,
            unitCost: Number(draft.unitCost),
            received,
            damaged: Number(draft.damaged),
            remainingBefore: line.remainingQuantityBefore,
            free: Number(draft.free),
            expectedFree: expectedFree(poLine, line.remainingQuantityBefore, received),
          });
          return reasons.length ? [{ id: line.id, title: line.title, reasons }] : [];
        });

  const failureMessage = (cause: unknown, fallback: string) =>
    knownScanError(cause, lang === "ar") ?? (cause instanceof Error ? cause.message : fallback);

  const buildReceivingDraftLines = () => {
    if (!receipt) throw new Error("Receiving record is not loaded.");

    return receipt.items.map((line) => {
      const draft = lineDrafts[line.id];
      if (!draft) throw new Error(`${line.title}: receiving draft data is missing.`);

      const receivedQuantity = Number(draft.received);
      const damagedQuantity = Number(draft.damaged);
      const unitCost = Number(draft.unitCost);
      const rejectedQuantity = Number(draft.rejected);
      const freeQuantity = Number(draft.free);

      if (
        !draft.received.trim() ||
        !Number.isSafeInteger(receivedQuantity) ||
        receivedQuantity < 0
      ) {
        throw new Error(`${line.title}: received quantity must be a non-negative whole number.`);
      }
      if (!draft.damaged.trim() || !Number.isSafeInteger(damagedQuantity) || damagedQuantity < 0) {
        throw new Error(`${line.title}: damaged quantity must be a non-negative whole number.`);
      }
      if (!Number.isSafeInteger(rejectedQuantity) || rejectedQuantity < 0) {
        throw new Error(
          lang === "ar"
            ? `${line.title}: الكمية المرفوضة يجب أن تكون عدداً صحيحاً.`
            : `${line.title}: rejected quantity must be a non-negative whole number.`,
        );
      }
      if (rejectedQuantity > 0 && !draft.rejectionReason.trim()) {
        throw new Error(
          lang === "ar"
            ? `${line.title}: اكتب سبب الرفض.`
            : `${line.title}: write why the units were rejected.`,
        );
      }
      if (
        !Number.isSafeInteger(freeQuantity) ||
        freeQuantity < 0 ||
        freeQuantity > receivedQuantity
      ) {
        throw new Error(
          lang === "ar"
            ? `${line.title}: القطع المجانية يجب ألا تتجاوز المستلمة.`
            : `${line.title}: free units cannot be more than the received units.`,
        );
      }
      if (receivedQuantity + damagedQuantity + rejectedQuantity <= 0) {
        throw new Error(
          lang === "ar"
            ? `${line.title}: اكتب كمية مستلمة أو تالفة أو مرفوضة.`
            : `${line.title}: enter at least one received, damaged or rejected unit.`,
        );
      }
      if (!draft.unitCost.trim() || !Number.isFinite(unitCost) || unitCost < 0) {
        throw new Error(`${line.title}: unit cost must be zero or greater.`);
      }

      const delivered = receivedQuantity + damagedQuantity;
      if (
        delivered > line.remainingQuantityBefore &&
        (!draft.overageConfirmed || !draft.overageReason.trim())
      ) {
        throw new Error(`${line.title}: excess delivery requires confirmation and a reason.`);
      }

      return {
        receivingItemId: line.id,
        receivedQuantity,
        damagedQuantity,
        // An untouched line keeps its saved free units; a changed one follows the order.
        freeQuantity:
          draft.freeTyped || receivedQuantity === line.receivedQuantity ? freeQuantity : undefined,
        rejectedQuantity,
        rejectionReason: draft.rejectionReason,
        unitCost,
        overageConfirmed: delivered > line.remainingQuantityBefore ? draft.overageConfirmed : false,
        overageReason: delivered > line.remainingQuantityBefore ? draft.overageReason : undefined,
      };
    });
  };

  const persistReceivingDraft = async (reloadAfter = true) => {
    if (!receipt || receipt.id !== id || receipt.status !== "draft")
      throw new Error("Receiving draft is not loaded.");
    if (!invoiceNumber.trim()) throw new Error("Invoice number is required.");

    const lines = buildReceivingDraftLines();
    const nextUpdatedAt = await updateReceivingDraft({
      receivingId: receipt.id,
      expectedUpdatedAt: receipt.updatedAt,
      invoiceNumber,
      employeeLabel,
      notes: receivingNotes,
      lines,
    });

    if (!mounted.current || activeId.current !== id) return null;
    if (typeof nextUpdatedAt === "string") {
      setReceipt((current) =>
        current?.id === id ? { ...current, updatedAt: nextUpdatedAt } : current,
      );
    }
    if (reloadAfter) {
      await load(true);
      return null;
    }
    return typeof nextUpdatedAt === "string" ? nextUpdatedAt : receipt.updatedAt;
  };

  const saveReceivingDraft = async () => {
    if (
      !receipt ||
      receipt.id !== id ||
      receipt.status !== "draft" ||
      saving ||
      loading ||
      mutationLock.current
    )
      return;
    mutationLock.current = true;
    try {
      setSaving(true);
      await persistReceivingDraft(true);
      if (!mounted.current || activeId.current !== id) return;
      toast.success("Receiving draft updated.");
    } catch (cause) {
      if (!mounted.current || activeId.current !== id) return;
      toast.error(failureMessage(cause, "Updating receiving draft failed."));
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const saveSerials = async (lineId: string) => {
    if (
      !receipt ||
      receipt.id !== id ||
      receipt.status !== "draft" ||
      saving ||
      loading ||
      mutationLock.current
    )
      return;
    if (!receipt.items.some((line) => line.id === lineId)) return;
    mutationLock.current = true;
    setSaving(true);
    try {
      await replaceReceivingSerials(lineId, serialDrafts[lineId] ?? []);
      if (!mounted.current || activeId.current !== id) return;
      toast.success("Serial / IMEI data saved.");
      await load(true);
    } catch (cause) {
      if (!mounted.current || activeId.current !== id) return;
      toast.error(cause instanceof Error ? cause.message : "Saving serials failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const approve = async () => {
    if (
      !receipt ||
      receipt.id !== id ||
      receipt.status !== "draft" ||
      saving ||
      loading ||
      mutationLock.current
    )
      return;
    if (
      !window.confirm(
        localizeMessage(
          `Approve receiving #${receipt.receiptNumber}? Latest draft fields and serials will be saved first, then stock will update.`,
        ),
      )
    )
      return;
    mutationLock.current = true;
    setSaving(true);
    try {
      let expectedUpdatedAt = receipt.updatedAt;
      if (receipt.status === "draft") {
        expectedUpdatedAt = (await persistReceivingDraft(false)) ?? expectedUpdatedAt;
        if (!mounted.current || activeId.current !== id) return;
        for (const line of receipt.items) {
          await replaceReceivingSerials(line.id, serialDrafts[line.id] ?? []);
          if (!mounted.current || activeId.current !== id) return;
        }
      }
      if (!mounted.current || activeId.current !== id) return;
      await approveReceiving(receipt.id, expectedUpdatedAt);
      if (!mounted.current || activeId.current !== id) return;
      toast.success("Receiving approved and stock updated.");
      await load();
    } catch (cause) {
      if (!mounted.current || activeId.current !== id) return;
      toast.error(failureMessage(cause, "Approval failed."));
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const voidDraft = async () => {
    if (
      !receipt ||
      receipt.id !== id ||
      receipt.status !== "draft" ||
      saving ||
      loading ||
      mutationLock.current
    )
      return;
    const reason = window.prompt("Reason for voiding this receiving draft?")?.trim();
    if (!reason) return;
    mutationLock.current = true;
    setSaving(true);
    try {
      await voidReceiving(receipt.id, receipt.updatedAt, reason);
      if (!mounted.current || activeId.current !== id) return;
      toast.success("Receiving draft voided.");
      await load();
    } catch (cause) {
      if (!mounted.current || activeId.current !== id) return;
      toast.error(cause instanceof Error ? cause.message : "Void failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const uploadAttachment = async (file: File | null) => {
    if (!receipt || receipt.id !== id || !file || saving || loading || mutationLock.current) return;
    mutationLock.current = true;
    setSaving(true);
    try {
      await uploadProcurementAttachment({
        file,
        receivingId: receipt.id,
        attachmentType,
      });
      if (!mounted.current || activeId.current !== id) return;
      toast.success("Receiving document uploaded.");
      await load(true);
    } catch (cause) {
      if (!mounted.current || activeId.current !== id) return;
      toast.error(cause instanceof Error ? cause.message : "Upload failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const removeAttachment = async (attachment: ProcurementAttachment) => {
    if (!receipt || receipt.id !== id || !isAdmin || saving || loading || mutationLock.current)
      return;
    if (!window.confirm(t("Delete this attachment?"))) return;
    mutationLock.current = true;
    setSaving(true);
    try {
      await deleteProcurementAttachment(attachment);
      if (!mounted.current || activeId.current !== id) return;
      await load(true);
    } catch (cause) {
      if (!mounted.current || activeId.current !== id) return;
      toast.error(cause instanceof Error ? cause.message : "Delete failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  if (loading) {
    return (
      <div role="status" aria-label={t("Loading…")} className="rc-skeleton">
        <div className="rc-skeleton-bar h-16 max-w-md" />
        <div className="rc-detail-grid">
          <div className="rc-skeleton-bar h-96" />
          <div className="rc-skeleton-bar h-72" />
        </div>
      </div>
    );
  }

  if (error || !receipt || receipt.id !== id) {
    return (
      <div role="alert" className="rc-alert">
        <div className="rc-alert-title">{t("Receiving could not be opened.")}</div>
        <div className="rc-alert-text">{error}</div>
        <div className="rc-form-actions">
          <button
            type="button"
            onClick={() => void load(receipt?.id === id)}
            className="dashboard-button dashboard-button-primary"
          >
            {t("Retry")}
          </button>
          <button
            type="button"
            onClick={() => navigate(dashboardListHref("/dashboard/receiving"))}
            className="dashboard-button"
          >
            {t("Back to Receiving")}
          </button>
        </div>
      </div>
    );
  }

  const currency = po?.currency ?? "USD";
  const priceVariance = invoiceTotal - poBaselineTotal;
  const isDraft = receipt.status === "draft";
  const variance = (value: number) =>
    value === 0
      ? t("Matches PO")
      : `${value > 0 ? "+" : ""}${money(value, currency)} / ${lang === "ar" ? "قطعة" : "unit"}`;

  return (
    <fieldset
      disabled={saving || loading}
      aria-busy={saving || loading}
      className="rc-page min-w-0"
    >
      {saving ? (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          {lang === "ar"
            ? "جارٍ حفظ الاستلام… انتظر اكتمال العملية."
            : "Saving receiving… Wait for the operation to complete."}
        </p>
      ) : null}
      <header className="rc-detail-head">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => navigate(dashboardListHref("/dashboard/receiving"))}
            className="rc-back"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" /> {t("Receiving")}
          </button>
          <div className="rc-detail-title">
            <h1>
              {t("Receipt #")} {receipt.receiptNumber}
            </h1>
            <ReceiptStatus status={receipt.status} />
          </div>
          <div className="rc-detail-meta">
            <span>
              {t("Invoice")} <bdi>{receipt.invoiceNumber || "—"}</bdi>
            </span>
            <span>
              {lang === "ar" ? "أمر الشراء" : t("PO")} <bdi>{receipt.poNumber}</bdi>
            </span>
            <bdi>{receipt.supplierName}</bdi>
          </div>
        </div>

        <div className="rc-detail-actions">
          <button
            type="button"
            onClick={() => navigate(`/dashboard/purchase-orders/${receipt.purchaseOrderId}`)}
            className="dashboard-button"
          >
            <FileText className="size-3.5" aria-hidden="true" /> {t("Open PO")}
          </button>
          <button
            type="button"
            onClick={() => printBillingDocument("a4")}
            title={
              isDraft
                ? lang === "ar"
                  ? "تُطبع آخر نسخة محفوظة"
                  : "Prints the last saved version"
                : undefined
            }
            className="dashboard-button"
          >
            <Printer className="size-3.5" aria-hidden="true" />
            {lang === "ar" ? "طباعة سند الاستلام" : "Print receiving note"}
          </button>
          {isDraft ? (
            <>
              <button
                type="button"
                onClick={() => void voidDraft()}
                disabled={saving}
                className="dashboard-button rc-danger"
              >
                <XCircle className="size-3.5" aria-hidden="true" /> {t("Void draft")}
              </button>
              <button
                type="button"
                onClick={() => void saveReceivingDraft()}
                disabled={saving}
                className="dashboard-button"
              >
                <Save className="size-3.5" aria-hidden="true" /> {t("Save draft")}
              </button>
              <button
                type="button"
                onClick={() => void approve()}
                disabled={saving}
                className="dashboard-button dashboard-button-primary"
              >
                <CheckCircle2 className="size-3.5" aria-hidden="true" /> {t("Approve receiving")}
              </button>
            </>
          ) : null}
        </div>
      </header>

      {adminLimits.length ? (
        <div role="status" data-testid="receiving-admin-limits" className="rc-limits">
          <p>
            {lang === "ar"
              ? "هذا الاستلام يحتاج اعتماد المدير. احفظ المسودة وأبلغه."
              : "An admin must approve this receipt. Save the draft and let them know."}
          </p>
          <ul>
            {adminLimits.map((line) => (
              <li key={line.id}>
                <b>{line.title}</b>:{" "}
                {line.reasons.map((reason) => reasonText[reason]).join(lang === "ar" ? "، " : ", ")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {receipt.status === "approved" ? (
        <div className="rc-banner" role="note">
          <PackageCheck aria-hidden="true" />
          {t("Stock and inventory movements were recorded when this receiving was approved.")}
        </div>
      ) : null}

      <div className="rc-detail-grid">
        <div className="rc-stack">
          {isDraft ? (
            <section className="rc-card" aria-labelledby="rc-draft-title">
              <div className="rc-card-head">
                <div>
                  <h2 id="rc-draft-title" className="rc-card-title">
                    {t("Draft receiving details")}
                  </h2>
                  <div className="rc-card-sub">
                    {t("Update invoice, employee, notes and receiving quantities before approval.")}
                  </div>
                </div>
              </div>
              <div className="rc-card-body rc-fields">
                <label className="rc-field">
                  <span className="rc-label">{t("Invoice number")}</span>
                  <input
                    value={invoiceNumber}
                    onChange={(event) => setInvoiceNumber(event.target.value)}
                    className="rc-input"
                  />
                </label>
                <label className="rc-field">
                  <span className="rc-label">{t("Receiving employee")}</span>
                  <input
                    value={employeeLabel}
                    onChange={(event) => setEmployeeLabel(event.target.value)}
                    placeholder={t("Optional display name")}
                    className="rc-input"
                  />
                </label>
                <label className="rc-field">
                  <span className="rc-label">{t("Notes")}</span>
                  <input
                    value={receivingNotes}
                    onChange={(event) => setReceivingNotes(event.target.value)}
                    placeholder={t("Optional receiving notes")}
                    className="rc-input"
                  />
                </label>
              </div>
            </section>
          ) : null}

          <section className="rc-card" aria-labelledby="rc-lines-title">
            <div className="rc-card-head">
              <div>
                <h2 id="rc-lines-title" className="rc-card-title">
                  {t("Receiving lines & invoice matching")}{" "}
                  <span className="rc-count">{receipt.items.length}</span>
                </h2>
                <div className="rc-card-sub">
                  {t("PO cost vs invoice cost, quantity variance and serial / IMEI tracking.")}
                </div>
              </div>
            </div>
            {!receipt.items.length ? (
              <div className="rc-empty">
                <div className="rc-empty-text">
                  {lang === "ar" ? "ما في بنود بهالاستلام." : "This receipt has no lines."}
                </div>
              </div>
            ) : null}
            <div>
              {receipt.items.map((line) => {
                const poLine = po?.items.find((item) => item.id === line.purchaseOrderItemId);
                const rowPriceVariance = line.unitCost - (poLine?.unitCost ?? line.unitCost);
                const rows = serialDrafts[line.id] ?? [];
                const trackedCount = rows.filter(
                  (row) => row.serialNumber?.trim() || row.imei1?.trim() || row.imei2?.trim(),
                ).length;
                return (
                  <article key={line.id} className="rc-line">
                    <div className="rc-line-title">{line.title}</div>
                    <div className="rc-line-sku">{line.sku || t("No SKU")}</div>

                    {isDraft ? (
                      (() => {
                        const draft = lineDrafts[line.id];
                        const received = Number(draft?.received ?? 0);
                        const damaged = Number(draft?.damaged ?? 0);
                        const delivered =
                          (Number.isFinite(received) ? received : 0) +
                          (Number.isFinite(damaged) ? damaged : 0);
                        const missing = Math.max(0, line.remainingQuantityBefore - delivered);
                        const difference = delivered - line.remainingQuantityBefore;
                        const unitCost = Number(draft?.unitCost ?? line.unitCost);
                        const draftPriceVariance =
                          (Number.isFinite(unitCost) ? unitCost : line.unitCost) -
                          (poLine?.unitCost ?? line.unitCost);
                        const requiresOverage = delivered > line.remainingQuantityBefore;

                        return (
                          <>
                            <div className="rc-metrics">
                              <div>
                                <span className="rc-metric-label">{t("Expected")}</span>
                                <span className="rc-metric-value">{line.expectedQuantity}</span>
                              </div>
                              <div>
                                <span className="rc-metric-label">{t("Remaining before")}</span>
                                <span className="rc-metric-value">
                                  {line.remainingQuantityBefore}
                                </span>
                              </div>
                              <label>
                                <span className="rc-metric-label">{t("Received")}</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  inputMode="numeric"
                                  value={draft?.received ?? ""}
                                  onChange={(event) =>
                                    setLineDrafts((current) => ({
                                      ...current,
                                      [line.id]: {
                                        ...current[line.id],
                                        received: event.target.value,
                                        free:
                                          current[line.id].freeTyped || !poLine
                                            ? current[line.id].free
                                            : String(
                                                Number(event.target.value) === line.receivedQuantity
                                                  ? line.freeQuantity
                                                  : expectedFree(
                                                      poLine,
                                                      line.remainingQuantityBefore,
                                                      Math.max(0, Number(event.target.value) || 0),
                                                    ),
                                              ),
                                      },
                                    }))
                                  }
                                  className="rc-input"
                                />
                              </label>
                              <label>
                                <span className="rc-metric-label">
                                  {lang === "ar" ? "منها مجاني" : "Of which free"}
                                </span>
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  inputMode="numeric"
                                  value={draft?.free ?? ""}
                                  onChange={(event) =>
                                    setLineDrafts((current) => ({
                                      ...current,
                                      [line.id]: {
                                        ...current[line.id],
                                        free: event.target.value,
                                        freeTyped: true,
                                      },
                                    }))
                                  }
                                  className="rc-input"
                                />
                              </label>
                              <label>
                                <span className="rc-metric-label">{t("Damaged")}</span>
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  inputMode="numeric"
                                  value={draft?.damaged ?? ""}
                                  onChange={(event) =>
                                    setLineDrafts((current) => ({
                                      ...current,
                                      [line.id]: {
                                        ...current[line.id],
                                        damaged: event.target.value,
                                      },
                                    }))
                                  }
                                  className="rc-input"
                                />
                              </label>
                              <label>
                                <span className="rc-metric-label">
                                  {lang === "ar" ? "مرفوض" : "Rejected"}
                                </span>
                                <input
                                  type="number"
                                  min={0}
                                  step={1}
                                  inputMode="numeric"
                                  value={draft?.rejected ?? ""}
                                  onChange={(event) =>
                                    setLineDrafts((current) => ({
                                      ...current,
                                      [line.id]: {
                                        ...current[line.id],
                                        rejected: event.target.value,
                                      },
                                    }))
                                  }
                                  className="rc-input"
                                />
                              </label>
                              <div>
                                <span className="rc-metric-label">{t("Missing")}</span>
                                <span className={`rc-metric-value ${missing > 0 ? "rc-loss" : ""}`}>
                                  {missing}
                                </span>
                              </div>
                              <div>
                                <span className="rc-metric-label">{t("Difference")}</span>
                                <span
                                  className={`rc-metric-value ${difference > 0 ? "rc-variance is-off" : ""}`}
                                >
                                  <bdi dir="ltr">{difference}</bdi>
                                </span>
                              </div>
                              <label>
                                <span className="rc-metric-label">{t("Invoice cost")}</span>
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  inputMode="decimal"
                                  value={draft?.unitCost ?? ""}
                                  onChange={(event) =>
                                    setLineDrafts((current) => ({
                                      ...current,
                                      [line.id]: {
                                        ...current[line.id],
                                        unitCost: event.target.value,
                                      },
                                    }))
                                  }
                                  className="rc-input"
                                />
                                <span
                                  className={`rc-variance ${draftPriceVariance === 0 ? "is-match" : "is-off"}`}
                                >
                                  {variance(draftPriceVariance)}
                                </span>
                                {Number(draft?.free) > 0 &&
                                received > 0 &&
                                Number.isFinite(unitCost) ? (
                                  <span className="rc-effective">
                                    {lang === "ar" ? "بعد توزيع المجاني" : "With free units"}{" "}
                                    <bdi>
                                      {money(
                                        effectiveUnitCost(received, Number(draft?.free), unitCost),
                                        currency,
                                      )}
                                    </bdi>
                                  </span>
                                ) : null}
                              </label>
                            </div>

                            {Number(draft?.rejected) > 0 ? (
                              <label className="rc-field rc-reject">
                                <span className="rc-label">
                                  {lang === "ar" ? "سبب الرفض" : "Why were they rejected?"}
                                </span>
                                <input
                                  value={draft?.rejectionReason ?? ""}
                                  maxLength={500}
                                  onChange={(event) =>
                                    setLineDrafts((current) => ({
                                      ...current,
                                      [line.id]: {
                                        ...current[line.id],
                                        rejectionReason: event.target.value,
                                      },
                                    }))
                                  }
                                  className="rc-input"
                                />
                              </label>
                            ) : null}

                            {requiresOverage ? (
                              <div className="rc-overage">
                                <label>
                                  <input
                                    type="checkbox"
                                    checked={draft?.overageConfirmed ?? false}
                                    onChange={(event) =>
                                      setLineDrafts((current) => ({
                                        ...current,
                                        [line.id]: {
                                          ...current[line.id],
                                          overageConfirmed: event.target.checked,
                                        },
                                      }))
                                    }
                                  />
                                  {t("Confirm excess delivery")}
                                </label>
                                <input
                                  value={draft?.overageReason ?? ""}
                                  maxLength={500}
                                  aria-label={t(
                                    "Reason required for receiving above remaining PO quantity",
                                  )}
                                  onChange={(event) =>
                                    setLineDrafts((current) => ({
                                      ...current,
                                      [line.id]: {
                                        ...current[line.id],
                                        overageReason: event.target.value,
                                      },
                                    }))
                                  }
                                  placeholder={t(
                                    "Reason required for receiving above remaining PO quantity",
                                  )}
                                  className="rc-input"
                                />
                              </div>
                            ) : null}
                          </>
                        );
                      })()
                    ) : (
                      <dl className="rc-metrics">
                        {[
                          ["Expected", line.expectedQuantity],
                          ["Remaining before", line.remainingQuantityBefore],
                          ["Received", line.receivedQuantity],
                          [lang === "ar" ? "منها مجاني" : "Of which free", line.freeQuantity],
                          ["Damaged", line.damagedQuantity],
                          [lang === "ar" ? "مرفوض" : "Rejected", line.rejectedQuantity],
                          ["Missing", line.missingQuantity],
                          ["Difference", line.difference],
                        ].map(([label, value]) => (
                          <div key={label}>
                            <dt>{t(String(label))}</dt>
                            <dd>
                              <bdi dir="ltr">{value}</bdi>
                            </dd>
                          </div>
                        ))}
                        <div>
                          <dt>{t("Invoice cost")}</dt>
                          <dd>{money(line.unitCost, currency)}</dd>
                          <dd
                            className={`rc-variance ${rowPriceVariance === 0 ? "is-match" : "is-off"}`}
                          >
                            {variance(rowPriceVariance)}
                          </dd>
                        </div>
                      </dl>
                    )}
                    {!isDraft && line.rejectionReason ? (
                      <p className="rc-reject-note">
                        {lang === "ar" ? "سبب الرفض" : "Rejected because"}: {line.rejectionReason}
                      </p>
                    ) : null}

                    <div className="rc-serials">
                      <div className="rc-serials-head">
                        <div>
                          <div className="rc-serials-title">{t("Serial / IMEI tracking")}</div>
                          <div className="rc-card-sub rc-num">
                            {trackedCount} {t("identifier row(s) · physical delivered qty")}{" "}
                            {line.deliveredQuantity}
                          </div>
                        </div>
                        {isDraft ? (
                          <button
                            type="button"
                            onClick={() =>
                              setSerialDrafts((current) => ({
                                ...current,
                                [line.id]: [
                                  ...(current[line.id] ?? []),
                                  {
                                    key: crypto.randomUUID(),
                                    serialNumber: "",
                                    imei1: "",
                                    imei2: "",
                                    condition: "usable",
                                  },
                                ],
                              }))
                            }
                            className="dashboard-button"
                          >
                            <Plus className="size-3.5" aria-hidden="true" /> {t("Add serial")}
                          </button>
                        ) : null}
                      </div>

                      <div className="rc-serials-body">
                        {rows.map((row) => (
                          <div key={row.key} className="rc-serial-row">
                            <input
                              value={row.serialNumber ?? ""}
                              readOnly={!isDraft}
                              onChange={(e) =>
                                setSerialDrafts((current) => ({
                                  ...current,
                                  [line.id]: (current[line.id] ?? []).map((item) =>
                                    item.key === row.key
                                      ? { ...item, serialNumber: e.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              aria-label={t("Serial number")}
                              autoComplete="off"
                              maxLength={160}
                              placeholder={t("Serial number")}
                              className="rc-input"
                            />
                            <input
                              value={row.imei1 ?? ""}
                              readOnly={!isDraft}
                              onChange={(e) =>
                                setSerialDrafts((current) => ({
                                  ...current,
                                  [line.id]: (current[line.id] ?? []).map((item) =>
                                    item.key === row.key
                                      ? { ...item, imei1: e.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              aria-label={t("IMEI 1")}
                              inputMode="numeric"
                              autoComplete="off"
                              maxLength={15}
                              placeholder={t("IMEI 1")}
                              className="rc-input"
                            />
                            <input
                              value={row.imei2 ?? ""}
                              readOnly={!isDraft}
                              onChange={(e) =>
                                setSerialDrafts((current) => ({
                                  ...current,
                                  [line.id]: (current[line.id] ?? []).map((item) =>
                                    item.key === row.key
                                      ? { ...item, imei2: e.target.value }
                                      : item,
                                  ),
                                }))
                              }
                              aria-label={t("IMEI 2")}
                              inputMode="numeric"
                              autoComplete="off"
                              maxLength={15}
                              placeholder={t("IMEI 2")}
                              className="rc-input"
                            />
                            <select
                              value={row.condition ?? "usable"}
                              disabled={!isDraft}
                              aria-label={lang === "ar" ? "الحالة" : "Condition"}
                              onChange={(e) =>
                                setSerialDrafts((current) => ({
                                  ...current,
                                  [line.id]: (current[line.id] ?? []).map((item) =>
                                    item.key === row.key
                                      ? {
                                          ...item,
                                          condition: e.target.value as "usable" | "damaged",
                                        }
                                      : item,
                                  ),
                                }))
                              }
                              className="rc-input"
                            >
                              <option value="usable">{t("Usable")}</option>
                              <option value="damaged">{t("Damaged")}</option>
                            </select>
                            {isDraft ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setSerialDrafts((current) => ({
                                    ...current,
                                    [line.id]: (current[line.id] ?? []).filter(
                                      (item) => item.key !== row.key,
                                    ),
                                  }))
                                }
                                className="rc-icon-button"
                                aria-label={t("Remove serial")}
                              >
                                <Trash2 className="size-3.5" />
                              </button>
                            ) : (
                              <span />
                            )}
                          </div>
                        ))}
                        {!rows.length ? (
                          <div className="rc-card-sub">
                            {t("No serial / IMEI data recorded for this line.")}
                          </div>
                        ) : null}
                      </div>

                      {isDraft ? (
                        <div className="rc-serials-foot">
                          <button
                            type="button"
                            onClick={() => void saveSerials(line.id)}
                            disabled={saving}
                            className="dashboard-button"
                          >
                            <Save className="size-3.5" aria-hidden="true" /> {t("Save serials")}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <ReceivingGifts
            receivingId={receipt.id}
            gifts={gifts}
            editable={isDraft}
            onChanged={() => void load(true)}
          />
        </div>

        <aside className="rc-stack">
          <section className="rc-card" aria-labelledby="rc-summary-title">
            <div className="rc-card-head">
              <h2 id="rc-summary-title" className="rc-card-title">
                {lang === "ar" ? "ملخّص الاستلام" : "Receipt summary"}
              </h2>
            </div>
            <dl className="rc-dl">
              {[
                ["Supplier", receipt.supplierName],
                ["PO Number", receipt.poNumber],
                ["Invoice Number", receipt.invoiceNumber],
                ["Receiving Employee", receipt.employee],
                ["Received At", formatDateTime(receipt.receivedAt, lang)],
                [
                  "Approved At",
                  receipt.approvedAt ? formatDateTime(receipt.approvedAt, lang) : "—",
                ],
                ["Usable Units", String(receipt.stockUnits)],
                ["Damaged Units", String(receipt.damagedUnits)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{t(String(label))}</dt>
                  <dd>{value || "—"}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="rc-card" aria-labelledby="rc-matching-title">
            <div className="rc-card-head">
              <h2 id="rc-matching-title" className="rc-card-title">
                {lang === "ar" ? "مطابقة الفاتورة" : "Invoice matching"}
              </h2>
            </div>
            <dl className="rc-dl">
              <div>
                <dt>{t("Supplier invoice value")}</dt>
                <dd>{money(invoiceTotal, currency)}</dd>
              </div>
              <div>
                <dt>{t("PO baseline for delivered qty")}</dt>
                <dd>{money(poBaselineTotal, currency)}</dd>
              </div>
              <div className="is-total">
                <dt>{t("Price variance")}</dt>
                <dd className={`rc-variance ${priceVariance === 0 ? "is-match" : "is-off"}`}>
                  {priceVariance >= 0 ? "+" : ""}
                  {money(priceVariance, currency)}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rc-card" aria-labelledby="rc-docs-title">
            <div className="rc-card-head">
              <div>
                <h2 id="rc-docs-title" className="rc-card-title">
                  {t("Receiving documents")}
                </h2>
                <div className="rc-card-sub">
                  {t("Supplier invoice and packing-list attachments.")}
                </div>
              </div>
            </div>
            <div className="rc-upload">
              <select
                value={attachmentType}
                onChange={(e) => setAttachmentType(e.target.value as typeof attachmentType)}
                aria-label={lang === "ar" ? "نوع المستند" : "Document type"}
                className="rc-input"
              >
                <option value="supplier_invoice">{t("Supplier invoice")}</option>
                <option value="packing_list">{t("Packing list")}</option>
                <option value="other">{t("Other")}</option>
              </select>
              <label className="dashboard-button rc-upload-button">
                {t("Upload")}
                <input
                  type="file"
                  accept={PROCUREMENT_ATTACHMENT_ACCEPT}
                  disabled={saving}
                  aria-label={t("Upload")}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    void uploadAttachment(file);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
            <ul className="rc-docs">
              {attachments.map((attachment: ProcurementAttachment) => (
                <li key={attachment.id}>
                  <a href={attachment.url} target="_blank" rel="noreferrer" className="rc-link">
                    {attachment.fileName}
                  </a>
                  {isAdmin ? (
                    <button
                      type="button"
                      onClick={() => void removeAttachment(attachment)}
                      disabled={saving || loading}
                      className="rc-text-button is-danger"
                    >
                      {t("Delete")}
                    </button>
                  ) : null}
                </li>
              ))}
              {!attachments.length ? (
                <li className="rc-card-sub">{t("No receiving documents yet.")}</li>
              ) : null}
            </ul>
          </section>

          <section className="rc-card" aria-labelledby="rc-timeline-title">
            <div className="rc-card-head">
              <div>
                <h2 id="rc-timeline-title" className="rc-card-title">
                  {t("Receiving timeline")}
                </h2>
                <div className="rc-card-sub">{t("Draft, approval and void events.")}</div>
              </div>
            </div>
            {events.length ? (
              <ol className="rc-timeline">
                {events.map((event) => (
                  <li key={event.id}>
                    <div className="rc-timeline-type">{t(event.type.replaceAll("_", " "))}</div>
                    <div className="rc-timeline-time">{formatDateTime(event.createdAt, lang)}</div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="rc-empty">
                <div className="rc-empty-text">{t("No events yet.")}</div>
              </div>
            )}
          </section>
        </aside>
      </div>
      <BillingPrintRoot>
        <ReceivingNote receipt={receipt} gifts={gifts} lang={lang === "ar" ? "ar" : "en"} />
      </BillingPrintRoot>
    </fieldset>
  );
}
