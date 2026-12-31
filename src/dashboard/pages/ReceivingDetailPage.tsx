import { BillingPrintRoot } from "@/dashboard/components/billing/InvoiceDocument";
import { printBillingDocument } from "@/dashboard/components/billing/billingPrint";
import RecordPage, { RecordCard, RecordSkeleton } from "@/dashboard/components/orders/RecordPage";
import {
  ReasonDialog,
  RecordDocuments,
  RecordFacts,
  RecordTimeline,
} from "@/dashboard/components/purchasing/ProcurementRecord";
import { PurchaseInput } from "@/dashboard/components/purchasing/PurchaseField";
import { ReceivingGifts } from "@/dashboard/components/receiving/ReceivingGifts";
import { ReceivingNote } from "@/dashboard/components/receiving/ReceivingNote";
import { ReceiptStatus } from "@/dashboard/components/receiving/ReceivingOverview";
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
  type ReceivingLineSummary,
  type ReceivingSerialDraft,
  type ReceivingSummary,
} from "@/dashboard/data/receiving";
import { loadReceivingGifts, type ReceivingGift } from "@/dashboard/data/receivingTerms";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime, formatMoney } from "@/dashboard/lib/format";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { PROCUREMENT_ATTACHMENT_ACCEPT } from "@/dashboard/lib/procurementAttachments";
import { knownScanError } from "@/dashboard/lib/receivingScan";
import {
  adminReasons,
  effectiveUnitCost,
  expectedFree,
  paidAmount,
  type AdminReason,
} from "@/dashboard/lib/receivingTerms";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import {
  ChevronDown,
  CircleSlash,
  FileText,
  Loader2,
  PackageCheck,
  Plus,
  Printer,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";
import "@/dashboard/styles/receiving.css";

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

const DOCUMENT_TYPES = ["supplier_invoice", "packing_list", "other"] as const;

const employeeOf = (receipt: ReceivingSummary) =>
  receipt.employee === "Authenticated staff" ? "" : receipt.employee;

function lineDraftsOf(receipt: ReceivingSummary): Record<string, ReceivingLineDraft> {
  return Object.fromEntries(
    receipt.items.map((line) => [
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
  );
}

function serialDraftsOf(receipt: ReceivingSummary): Record<string, SerialDraftRow[]> {
  return Object.fromEntries(
    receipt.items.map((line) => [
      line.id,
      line.serials.map((serial) => ({
        key: serial.id,
        serialNumber: serial.serialNumber,
        imei1: serial.imei1,
        imei2: serial.imei2,
        condition: serial.condition,
      })),
    ]),
  );
}

/** The typed values alone, to see whether something waits to be saved. */
const typedValues = (
  lines: Record<string, ReceivingLineDraft>,
  serials: Record<string, SerialDraftRow[]>,
) =>
  JSON.stringify([
    Object.entries(lines).map(([id, line]) => [id, { ...line, freeTyped: false }]),
    Object.entries(serials).map(([id, rows]) => [
      id,
      rows.map((row) => [row.serialNumber, row.imei1, row.imei2, row.condition]),
    ]),
  ]);

export default function ReceivingDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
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
  const [voiding, setVoiding] = useState(false);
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
          setEmployeeLabel(employeeOf(found));
          setReceivingNotes(found.notes ?? "");
          setLineDrafts(lineDraftsOf(found));
          setSerialDrafts(serialDraftsOf(found));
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

  const voidDraft = async (reason: string) => {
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
    setSaving(true);
    try {
      await voidReceiving(receipt.id, receipt.updatedAt, reason);
      if (!mounted.current || activeId.current !== id) return;
      toast.success("Receiving draft voided.");
      setVoiding(false);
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

  const dirty =
    receipt?.status === "draft" &&
    !loading &&
    (invoiceNumber !== receipt.invoiceNumber ||
      employeeLabel !== employeeOf(receipt) ||
      receivingNotes !== (receipt.notes ?? "") ||
      typedValues(lineDrafts, serialDrafts) !==
        typedValues(lineDraftsOf(receipt), serialDraftsOf(receipt)));
  const markSaved = useDashboardUnsavedChanges(dirty);
  const go = (path: string) => {
    if (mutationLock.current || (dirty && !window.confirm(t("Discard unsaved changes?")))) return;
    markSaved();
    navigate(path);
  };
  const backToList = () => go(dashboardListHref("/dashboard/receiving"));

  if (!receipt || receipt.id !== id) {
    return (
      <RecordPage
        title={loading ? t("Receiving") : t("Receiving could not be opened.")}
        onBack={backToList}
        backLabel={t("Back to Receiving")}
        busy={loading}
      >
        {loading ? (
          <RecordSkeleton label={t("Loading…")} />
        ) : (
          <div className="sc-box sc-empty" role="alert">
            <CircleSlash className="size-8" aria-hidden="true" />
            <p className="sc-strong text-foreground">{localizeMessage(error, lang)}</p>
            <div className="sc-pu-row">
              <button type="button" className="sc-btn is-primary" onClick={() => void load()}>
                {t("Retry")}
              </button>
              <button type="button" className="sc-btn" onClick={backToList}>
                {t("Back to Receiving")}
              </button>
            </div>
          </div>
        )}
      </RecordPage>
    );
  }

  const busy = saving || loading;
  const money = (value: number) => formatMoney(value, po?.currency ?? "USD");
  const priceVariance = invoiceTotal - poBaselineTotal;
  const isDraft = receipt.status === "draft";
  const setLine = (lineId: string, part: Partial<ReceivingLineDraft>) =>
    setLineDrafts((current) => ({ ...current, [lineId]: { ...current[lineId], ...part } }));
  const setSerials = (lineId: string, update: (rows: SerialDraftRow[]) => SerialDraftRow[]) =>
    setSerialDrafts((current) => ({ ...current, [lineId]: update(current[lineId] ?? []) }));
  const variance = (value: number) => (
    <span className={value === 0 ? "sc-muted" : "rc-warn"}>
      {value === 0 ? (
        t("Matches PO")
      ) : (
        <>
          <bdi dir="ltr">
            {value > 0 ? "+" : ""}
            {money(value)}
          </bdi>{" "}
          / {ar ? "قطعة" : "unit"}
        </>
      )}
    </span>
  );
  const printNote = () => printBillingDocument("a4");
  const openPo = () => go(`/dashboard/purchase-orders/${receipt.purchaseOrderId}`);
  const printLabel = ar ? "طباعة سند الاستلام" : "Print receiving note";

  /** The count of one line while the receipt is a draft. */
  const draftFields = (line: ReceivingLineSummary) => {
    const draft = lineDrafts[line.id];
    if (!draft) return null;
    const poLine = po?.items.find((item) => item.id === line.purchaseOrderItemId);
    const received = Number(draft.received);
    const damaged = Number(draft.damaged);
    const delivered =
      (Number.isFinite(received) ? received : 0) + (Number.isFinite(damaged) ? damaged : 0);
    const missing = Math.max(0, line.remainingQuantityBefore - delivered);
    const difference = delivered - line.remainingQuantityBefore;
    const typedCost = Number(draft.unitCost);
    const unitCost = Number.isFinite(typedCost) ? typedCost : line.unitCost;
    const count = { type: "number", min: 0, step: 1, inputMode: "numeric" } as const;
    return (
      <>
        <div className="rc-tally-fields is-seven">
          <PurchaseInput
            {...count}
            label={t("Received")}
            value={draft.received}
            onChange={(event) => {
              const units = Number(event.target.value);
              setLine(line.id, {
                received: event.target.value,
                // Free units follow the order until someone types them.
                ...(draft.freeTyped || !poLine
                  ? {}
                  : {
                      free: String(
                        units === line.receivedQuantity
                          ? line.freeQuantity
                          : expectedFree(
                              poLine,
                              line.remainingQuantityBefore,
                              Math.max(0, units || 0),
                            ),
                      ),
                    }),
              });
            }}
          />
          <PurchaseInput
            {...count}
            label={ar ? "منها مجاني" : "Of which free"}
            value={draft.free}
            onChange={(event) => setLine(line.id, { free: event.target.value, freeTyped: true })}
          />
          <PurchaseInput
            {...count}
            label={t("Damaged")}
            value={draft.damaged}
            onChange={(event) => setLine(line.id, { damaged: event.target.value })}
          />
          <PurchaseInput
            {...count}
            label={ar ? "مرفوض" : "Rejected"}
            value={draft.rejected}
            onChange={(event) => setLine(line.id, { rejected: event.target.value })}
          />
          <PurchaseInput
            {...count}
            step="0.01"
            inputMode="decimal"
            label={t("Invoice cost")}
            value={draft.unitCost}
            onChange={(event) => setLine(line.id, { unitCost: event.target.value })}
          />
          <dl>
            <div>
              <dt>{t("Difference")}</dt>
              <dd className={difference > 0 ? "rc-warn" : ""}>
                <bdi dir="ltr">{difference}</bdi>
              </dd>
            </div>
            <div>
              <dt>{t("Missing")}</dt>
              <dd className={missing > 0 ? "sc-bad" : ""}>{missing}</dd>
            </div>
          </dl>
        </div>
        <p className="rc-price">
          {variance(unitCost - (poLine?.unitCost ?? line.unitCost))}
          {Number(draft.free) > 0 && received > 0 ? (
            <span className="sc-muted">
              {ar ? "بعد توزيع المجاني" : "With free units"}{" "}
              <bdi dir="ltr">
                {money(effectiveUnitCost(received, Number(draft.free), unitCost))}
              </bdi>
            </span>
          ) : null}
        </p>
        {Number(draft.rejected) > 0 ? (
          <PurchaseInput
            className="rc-tally-reason"
            label={ar ? "سبب الرفض" : "Why were they rejected?"}
            value={draft.rejectionReason}
            maxLength={500}
            dir="auto"
            onChange={(event) => setLine(line.id, { rejectionReason: event.target.value })}
          />
        ) : null}
        {difference > 0 ? (
          <div className="rc-excess">
            <label className="sc-pu-tick">
              <input
                type="checkbox"
                className="sc-check"
                checked={draft.overageConfirmed}
                onChange={(event) => setLine(line.id, { overageConfirmed: event.target.checked })}
              />
              {t("Confirm excess delivery")}
            </label>
            <input
              className="sc-od-input"
              value={draft.overageReason}
              maxLength={500}
              dir="auto"
              aria-label={t("Reason required for receiving above remaining PO quantity")}
              placeholder={t("Reason required for receiving above remaining PO quantity")}
              onChange={(event) => setLine(line.id, { overageReason: event.target.value })}
            />
          </div>
        ) : null}
      </>
    );
  };

  /** The same line once the receipt is approved or voided. */
  const savedFields = (line: ReceivingLineSummary) => {
    const poLine = po?.items.find((item) => item.id === line.purchaseOrderItemId);
    return (
      <>
        <dl className="rc-result">
          {(
            [
              [t("Received"), line.receivedQuantity, line.receivedQuantity > 0 ? "sc-good" : ""],
              [ar ? "منها مجاني" : "Of which free", line.freeQuantity, ""],
              [t("Damaged"), line.damagedQuantity, line.damagedQuantity > 0 ? "sc-bad" : ""],
              [ar ? "مرفوض" : "Rejected", line.rejectedQuantity, ""],
              [t("Difference"), line.difference, line.difference > 0 ? "rc-warn" : ""],
              [t("Missing"), line.missingQuantity, line.missingQuantity > 0 ? "sc-bad" : ""],
              [t("Invoice cost"), money(line.unitCost), ""],
            ] as const
          ).map(([label, value, tone]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd className={tone}>
                <bdi dir="ltr">{value}</bdi>
              </dd>
            </div>
          ))}
        </dl>
        <p className="rc-price">
          {variance(line.unitCost - (poLine?.unitCost ?? line.unitCost))}
          {line.rejectionReason ? (
            <span className="sc-ink2">
              {ar ? "سبب الرفض" : "Rejected because"}: {line.rejectionReason}
            </span>
          ) : null}
          {line.overageReason ? (
            <span className="sc-ink2">
              {ar ? "سبب الزيادة" : "Excess because"}: {line.overageReason}
            </span>
          ) : null}
        </p>
      </>
    );
  };

  const serialRows = (line: ReceivingLineSummary) => {
    const rows = serialDrafts[line.id] ?? [];
    if (!isDraft && !rows.length) return null;
    const tracked = rows.filter(
      (row) => row.serialNumber?.trim() || row.imei1?.trim() || row.imei2?.trim(),
    ).length;
    return (
      <details className="sc-fold rc-serials" open={rows.length > 0 || undefined}>
        <summary>
          {t("Serial / IMEI tracking")}
          <span className="sc-muted">
            {tracked} {t("of")} {line.deliveredQuantity}
          </span>
          <ChevronDown aria-hidden="true" />
        </summary>
        {rows.map((row) => {
          const text = (
            key: "serialNumber" | "imei1" | "imei2",
            label: string,
            maxLength: number,
          ) => (
            <input
              className="sc-od-input"
              dir="ltr"
              value={row[key] ?? ""}
              readOnly={!isDraft}
              aria-label={label}
              placeholder={label}
              autoComplete="off"
              maxLength={maxLength}
              inputMode={key === "serialNumber" ? undefined : "numeric"}
              onChange={(event) =>
                setSerials(line.id, (current) =>
                  current.map((item) =>
                    item.key === row.key ? { ...item, [key]: event.target.value } : item,
                  ),
                )
              }
            />
          );
          return (
            <div key={row.key} className="rc-serial">
              {text("serialNumber", t("Serial number"), 160)}
              {text("imei1", t("IMEI 1"), 15)}
              {text("imei2", t("IMEI 2"), 15)}
              <span className="sc-od-select">
                <select
                  className="sc-od-input"
                  value={row.condition ?? "usable"}
                  disabled={!isDraft}
                  aria-label={ar ? "الحالة" : "Condition"}
                  onChange={(event) =>
                    setSerials(line.id, (current) =>
                      current.map((item) =>
                        item.key === row.key
                          ? { ...item, condition: event.target.value as "usable" | "damaged" }
                          : item,
                      ),
                    )
                  }
                >
                  <option value="usable">{t("Usable")}</option>
                  <option value="damaged">{t("Damaged")}</option>
                </select>
                <ChevronDown aria-hidden="true" />
              </span>
              {isDraft ? (
                <button
                  type="button"
                  className="sc-btn is-icon is-ghost"
                  aria-label={t("Remove serial")}
                  title={t("Remove serial")}
                  onClick={() =>
                    setSerials(line.id, (current) => current.filter((item) => item.key !== row.key))
                  }
                >
                  <Trash2 aria-hidden="true" />
                </button>
              ) : null}
            </div>
          );
        })}
        {isDraft ? (
          <div className="rc-serial-foot">
            <button
              type="button"
              className="sc-btn"
              onClick={() =>
                setSerials(line.id, (current) => [
                  ...current,
                  {
                    key: crypto.randomUUID(),
                    serialNumber: "",
                    imei1: "",
                    imei2: "",
                    condition: "usable",
                  },
                ])
              }
            >
              <Plus aria-hidden="true" />
              {t("Add serial")}
            </button>
            <button
              type="button"
              className="sc-btn is-ghost"
              disabled={busy}
              onClick={() => void saveSerials(line.id)}
            >
              {t("Save serials")}
            </button>
          </div>
        ) : null}
      </details>
    );
  };

  return (
    <>
      <fieldset disabled={busy} className="min-w-0">
        <RecordPage
          title={
            <>
              {t("Receipt #")} {receipt.receiptNumber}
            </>
          }
          onBack={backToList}
          backLabel={t("Back to Receiving")}
          busy={busy}
          pills={<ReceiptStatus status={receipt.status} />}
          meta={
            <>
              <bdi>{receipt.supplierName}</bdi> · <bdi dir="ltr">{receipt.poNumber}</bdi> ·{" "}
              {t("Invoice")} <bdi dir="ltr">{receipt.invoiceNumber || "—"}</bdi>
            </>
          }
          menuLabel={ar ? "إجراءات الاستلام" : "Receipt actions"}
          menu={
            isDraft
              ? [
                  { key: "po", label: t("Open PO"), icon: FileText, onSelect: openPo },
                  {
                    key: "print",
                    label: printLabel,
                    title: ar ? "بتنطبع آخر نسخة محفوظة" : "Prints the last saved version",
                    icon: Printer,
                    onSelect: printNote,
                  },
                  {
                    key: "void",
                    label: t("Void draft"),
                    icon: CircleSlash,
                    danger: true,
                    disabled: busy,
                    onSelect: () => setVoiding(true),
                  },
                ]
              : []
          }
          actions={
            isDraft ? (
              <>
                <button
                  type="button"
                  className="sc-btn"
                  disabled={busy}
                  onClick={() => void saveReceivingDraft()}
                >
                  {t("Save draft")}
                </button>
                <button
                  type="button"
                  className="sc-btn is-primary"
                  disabled={busy}
                  onClick={() => void approve()}
                >
                  {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                  {t("Approve receiving")}
                </button>
              </>
            ) : (
              <>
                <button type="button" className="sc-btn" onClick={openPo}>
                  <FileText aria-hidden="true" />
                  {t("Open PO")}
                </button>
                <button type="button" className="sc-btn" onClick={printNote}>
                  <Printer aria-hidden="true" />
                  {printLabel}
                </button>
              </>
            )
          }
        >
          {error ? (
            <div role="alert" className="sc-notice">
              <span className="grow break-words">
                {t("Last refresh warning:")} {localizeMessage(error, lang)}
              </span>
              <button type="button" className="sc-link" onClick={() => void load(true)}>
                {t("Retry")}
              </button>
            </div>
          ) : null}
          {adminLimits.length ? (
            <div role="status" data-testid="receiving-admin-limits" className="sc-notice">
              <div className="grow">
                <p>
                  {ar
                    ? "هالاستلام بدّو اعتماد المدير. احفظ المسودة وخبّره."
                    : "An admin must approve this receipt. Save the draft and let them know."}
                </p>
                <ul>
                  {adminLimits.map((line) => (
                    <li key={line.id}>
                      <bdi className="sc-strong">{line.title}</bdi>:{" "}
                      {line.reasons.map((reason) => reasonText[reason]).join(ar ? "، " : ", ")}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}
          {receipt.status === "approved" ? (
            <div className="sc-notice" data-tone="good" role="note">
              <PackageCheck aria-hidden="true" />
              <span className="grow">
                {t("Stock and inventory movements were recorded when this receiving was approved.")}
              </span>
            </div>
          ) : null}

          <div className="sc-od-grid sc-pu-form">
            <div className="sc-od-col">
              {isDraft ? (
                <RecordCard title={t("Draft receiving details")}>
                  <div className="sc-pu-fields is-three">
                    <PurchaseInput
                      label={t("Invoice number")}
                      value={invoiceNumber}
                      dir="ltr"
                      autoComplete="off"
                      onChange={(event) => setInvoiceNumber(event.target.value)}
                    />
                    <PurchaseInput
                      label={t("Receiving employee")}
                      value={employeeLabel}
                      dir="auto"
                      placeholder={t("Optional display name")}
                      onChange={(event) => setEmployeeLabel(event.target.value)}
                    />
                    <PurchaseInput
                      label={t("Notes")}
                      value={receivingNotes}
                      dir="auto"
                      placeholder={t("Optional receiving notes")}
                      onChange={(event) => setReceivingNotes(event.target.value)}
                    />
                  </div>
                </RecordCard>
              ) : null}
              <RecordCard
                title={ar ? "الأصناف المستلمة" : "Received items"}
                aside={<span className="sc-muted">{receipt.items.length}</span>}
                flush
              >
                {receipt.items.length ? (
                  <div className="rc-tally">
                    {receipt.items.map((line) => (
                      <article key={line.id} className="rc-line">
                        <div className="rc-tally-head">
                          <div className="grow">
                            <span className="sc-od-line-title" dir="auto">
                              {line.title}
                            </span>
                            <span className="sc-sub-line">
                              {line.sku ? <bdi dir="ltr">SKU {line.sku}</bdi> : t("No SKU")}
                              {" · "}
                              {t("Expected")} {line.expectedQuantity}
                              {" · "}
                              {t("Remaining before")} {line.remainingQuantityBefore}
                            </span>
                          </div>
                        </div>
                        {isDraft ? draftFields(line) : savedFields(line)}
                        {serialRows(line)}
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="sc-pu-none">
                    {ar ? "ما في أصناف بهالاستلام." : "This receipt has no lines."}
                  </p>
                )}
              </RecordCard>
              <ReceivingGifts
                receivingId={receipt.id}
                gifts={gifts}
                editable={isDraft}
                onChanged={() => void load(true)}
              />
            </div>

            <div className="sc-od-col">
              <RecordCard title={ar ? "مطابقة الفاتورة" : "Invoice matching"}>
                <dl className="sc-pu-facts">
                  <div>
                    <dt>{t("Supplier invoice value")}</dt>
                    <dd>
                      <bdi dir="ltr">{money(invoiceTotal)}</bdi>
                    </dd>
                  </div>
                  <div>
                    <dt>{t("PO baseline for delivered qty")}</dt>
                    <dd>
                      <bdi dir="ltr">{money(poBaselineTotal)}</bdi>
                    </dd>
                  </div>
                  <div className="is-total">
                    <dt>{t("Price variance")}</dt>
                    <dd className={priceVariance === 0 ? "" : "rc-warn"}>
                      <bdi dir="ltr">
                        {priceVariance > 0 ? "+" : ""}
                        {money(priceVariance)}
                      </bdi>
                    </dd>
                  </div>
                </dl>
              </RecordCard>
              <RecordCard title={ar ? "ملخّص الاستلام" : "Receipt summary"}>
                <RecordFacts
                  facts={[
                    [t("Supplier"), <bdi key="supplier">{receipt.supplierName}</bdi>],
                    [
                      t("PO Number"),
                      <bdi key="po" dir="ltr">
                        {receipt.poNumber}
                      </bdi>,
                    ],
                    isDraft
                      ? null
                      : [
                          t("Invoice Number"),
                          <bdi key="invoice" dir="ltr">
                            {receipt.invoiceNumber || "—"}
                          </bdi>,
                        ],
                    isDraft
                      ? null
                      : [
                          t("Receiving Employee"),
                          <bdi key="employee">
                            {employeeOf(receipt) || (ar ? "موظف مسجّل" : "Authenticated staff")}
                          </bdi>,
                        ],
                    [t("Received At"), formatDateTime(receipt.receivedAt, lang)],
                    [
                      t("Approved At"),
                      receipt.approvedAt ? formatDateTime(receipt.approvedAt, lang) : "—",
                    ],
                    [t("Usable Units"), receipt.stockUnits],
                    [t("Damaged Units"), receipt.damagedUnits],
                    !isDraft && receipt.notes
                      ? [t("Notes"), <bdi key="notes">{receipt.notes}</bdi>]
                      : null,
                  ]}
                />
              </RecordCard>
              <RecordDocuments
                title={t("Receiving documents")}
                files={attachments}
                types={DOCUMENT_TYPES}
                type={attachmentType}
                onTypeChange={setAttachmentType}
                accept={PROCUREMENT_ATTACHMENT_ACCEPT}
                busy={busy}
                onUpload={(file) => void uploadAttachment(file)}
                onDelete={isAdmin ? (file) => void removeAttachment(file) : undefined}
              />
              <RecordTimeline title={t("Receiving timeline")} events={events} />
            </div>
          </div>
        </RecordPage>
      </fieldset>
      <BillingPrintRoot>
        <ReceivingNote receipt={receipt} gifts={gifts} lang={lang} />
      </BillingPrintRoot>
      {voiding ? (
        <ReasonDialog
          title={
            ar
              ? `إلغاء مسودة الاستلام ${receipt.receiptNumber}`
              : `Void receiving draft ${receipt.receiptNumber}`
          }
          confirmLabel={t("Void draft")}
          busy={saving}
          onClose={() => setVoiding(false)}
          onConfirm={(reason) => void voidDraft(reason)}
        />
      ) : null}
    </>
  );
}
