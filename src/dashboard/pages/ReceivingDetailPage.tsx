import { dashboardListHref } from "@/dashboard/lib/listContext";
import { useLanguage } from "@/dashboard/i18n";
import {
  ArrowLeft,
  CheckCircle2,
  FileText,
  Loader2,
  PackageCheck,
  Plus,
  Save,
  Trash2,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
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

type SerialDraftRow = ReceivingSerialDraft & { key: string };

type ReceivingLineDraft = {
  received: string;
  damaged: string;
  unitCost: string;
  overageConfirmed: boolean;
  overageReason: string;
};

function money(value: number, currency = "USD") {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
}

function statusClass(status: string) {
  if (status === "approved") return "bg-emerald-50 text-emerald-700";
  if (status === "voided") return "bg-slate-100 text-slate-600";
  return "bg-amber-50 text-amber-700";
}

export default function ReceivingDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [receipt, setReceipt] = useState<ReceivingSummary | null>(null);
  const [po, setPo] = useState<ReceivingPurchaseOrderBaseline | null>(null);
  const [events, setEvents] = useState<ProcurementEventSummary[]>([]);
  const [attachments, setAttachments] = useState<ProcurementAttachment[]>([]);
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

  const load = useCallback(async (preserveDrafts = false) => {
    const request = ++requestVersion.current;
    setLoading(true);
    setError("");
    setReceipt((current) => current?.id === id ? current : null);
    try {
      const detail = await loadReceivingDetail(id);
      if (request !== requestVersion.current || !mounted.current || activeId.current !== id) return;
      const found = detail.receipt;
      if (!found) throw new Error("Receiving record was not found.");
      setReceipt(found);
      setPo(detail.purchaseOrder);
      setEvents(detail.events);
      setAttachments(detail.attachments);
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
      }
      setError("");
    } catch (cause) {
      if (request !== requestVersion.current || !mounted.current || activeId.current !== id) return;
      setError(cause instanceof Error ? cause.message : "Unable to load receiving record.");
    } finally {
      if (request === requestVersion.current && mounted.current && activeId.current === id) setLoading(false);
    }
  }, [id]);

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

  const invoiceTotal = useMemo(
    () =>
      receipt?.items.reduce((sum, line) => sum + line.deliveredQuantity * line.unitCost, 0) ?? 0,
    [receipt],
  );

  const poBaselineTotal = useMemo(() => {
    if (!receipt || !po) return 0;
    return receipt.items.reduce((sum, line) => {
      const poLine = po.items.find((item) => item.id === line.purchaseOrderItemId);
      return sum + line.deliveredQuantity * (poLine?.unitCost ?? line.unitCost);
    }, 0);
  }, [po, receipt]);

  const buildReceivingDraftLines = () => {
    if (!receipt) throw new Error("Receiving record is not loaded.");

    return receipt.items.map((line) => {
      const draft = lineDrafts[line.id];
      if (!draft) throw new Error(`${line.title}: receiving draft data is missing.`);

      const receivedQuantity = Number(draft.received);
      const damagedQuantity = Number(draft.damaged);
      const unitCost = Number(draft.unitCost);

      if (!draft.received.trim() || !Number.isSafeInteger(receivedQuantity) || receivedQuantity < 0) {
        throw new Error(`${line.title}: received quantity must be a non-negative whole number.`);
      }
      if (!draft.damaged.trim() || !Number.isSafeInteger(damagedQuantity) || damagedQuantity < 0) {
        throw new Error(`${line.title}: damaged quantity must be a non-negative whole number.`);
      }
      if (receivedQuantity + damagedQuantity <= 0) {
        throw new Error(`${line.title}: enter at least one received or damaged unit.`);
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
        unitCost,
        overageConfirmed: delivered > line.remainingQuantityBefore ? draft.overageConfirmed : false,
        overageReason: delivered > line.remainingQuantityBefore ? draft.overageReason : undefined,
      };
    });
  };

  const persistReceivingDraft = async (reloadAfter = true) => {
    if (!receipt || receipt.id !== id || receipt.status !== "draft") throw new Error("Receiving draft is not loaded.");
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
      setReceipt((current) => current?.id === id ? { ...current, updatedAt: nextUpdatedAt } : current);
    }
    if (reloadAfter) {
      await load(true);
      return null;
    }
    return typeof nextUpdatedAt === "string" ? nextUpdatedAt : receipt.updatedAt;
  };

  const saveReceivingDraft = async () => {
    if (!receipt || receipt.id !== id || receipt.status !== "draft" || saving || loading || mutationLock.current) return;
    mutationLock.current = true;
    try {
      setSaving(true);
      await persistReceivingDraft(true);
      if (!mounted.current || activeId.current !== id) return;
      toast.success("Receiving draft updated.");
    } catch (cause) {
      if (!mounted.current || activeId.current !== id) return;
      toast.error(cause instanceof Error ? cause.message : "Updating receiving draft failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const saveSerials = async (lineId: string) => {
    if (!receipt || receipt.id !== id || receipt.status !== "draft" || saving || loading || mutationLock.current) return;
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
    if (!receipt || receipt.id !== id || receipt.status !== "draft" || saving || loading || mutationLock.current) return;
    if (
      !window.confirm(
        `Approve receiving #${receipt.receiptNumber}? Latest draft fields and serials will be saved first, then stock will update.`,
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
      toast.error(cause instanceof Error ? cause.message : "Approval failed.");
    } finally {
      mutationLock.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const voidDraft = async () => {
    if (!receipt || receipt.id !== id || receipt.status !== "draft" || saving || loading || mutationLock.current) return;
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
    if (!receipt || receipt.id !== id || !isAdmin || saving || loading || mutationLock.current) return;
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
      <div role="status" aria-label={t("Loading…")} className="grid min-h-[440px] place-items-center rounded-2xl border border-border bg-card">
        <Loader2 className="size-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (error || !receipt || receipt.id !== id) {
    return (
      <div role="alert" className="rounded-2xl border border-rose-100 bg-rose-50 p-6 dark:border-rose-900 dark:bg-rose-950/30">
        <div className="text-sm font-bold text-rose-700">{t("Receiving could not be opened.")}</div>
        <div className="mt-1 text-xs text-rose-600">{error}</div>
        <button
          type="button"
          onClick={() => void load(receipt?.id === id)}
          className="mt-4 me-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          {t("Retry")}
        </button>
        <button
          onClick={() => navigate(dashboardListHref("/dashboard/receiving"))}
          className="mt-4 rounded-xl bg-[#14203a] px-4 py-2 text-[11px] font-bold text-white"
        >
          {t("Back to Receiving")}
        </button>
      </div>
    );
  }

  const currency = po?.currency ?? "USD";
  const priceVariance = invoiceTotal - poBaselineTotal;

  return (
    <fieldset disabled={saving || loading} aria-busy={saving || loading} className="min-w-0">
      {saving ? <p role="status" className="mb-3 text-sm text-muted-foreground">{lang === "ar" ? "جارٍ حفظ الاستلام… انتظر اكتمال العملية." : "Saving receiving… Wait for the operation to complete."}</p> : null}
      <div className="mb-6 flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <button
            onClick={() => navigate(dashboardListHref("/dashboard/receiving"))}
            className="mb-3 inline-flex items-center gap-2 text-[11px] font-bold text-slate-500"
          >
            <ArrowLeft className="size-3.5" /> {t("Receiving")}
          </button>
          <div className="text-[10px] font-bold uppercase tracking-[.18em] text-indigo-600">
            {t("Commerce / Receiving")}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <h1 className="text-[30px] font-bold tracking-[-.05em] text-[#14203a]">
              {t("Receipt #")} {receipt.receiptNumber}
            </h1>
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${statusClass(receipt.status)}`}
            >
              {receipt.status}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {t("Invoice")} {receipt.invoiceNumber} {t("· PO")} {receipt.poNumber} ·{" "}
            {receipt.supplierName}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => navigate(`/dashboard/purchase-orders/${receipt.purchaseOrderId}`)}
            className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-[11px] font-bold text-slate-700"
          >
            {t("Open PO")}
          </button>
          {receipt.status === "draft" ? (
            <>
              <button
                onClick={() => void voidDraft()}
                disabled={saving}
                className="flex h-10 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 text-[11px] font-bold text-rose-700 disabled:opacity-50"
              >
                <XCircle className="size-3.5" /> {t("Void draft")}
              </button>
              <button
                onClick={() => void saveReceivingDraft()}
                disabled={saving}
                className="flex h-10 items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 text-[11px] font-bold text-indigo-700 disabled:opacity-50"
              >
                <Save className="size-3.5" /> {t("Save draft")}
              </button>
              <button
                onClick={() => void approve()}
                disabled={saving}
                className="flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-[11px] font-bold text-white disabled:opacity-50"
              >
                <CheckCircle2 className="size-3.5" /> {t("Approve receiving")}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {receipt.status === "draft" ? (
        <div className="mb-5 rounded-2xl border border-indigo-100 bg-white p-4 shadow-[0_8px_24px_rgba(33,47,82,.04)] sm:p-5">
          <div className="mb-4">
            <div className="text-[14px] font-bold text-[#14203a]">
              {t("Draft receiving details")}
            </div>
            <div className="mt-1 text-[10px] text-slate-400">
              {t("Update invoice, employee, notes and receiving quantities before approval.")}
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <label>
              <div className="mb-1.5 text-[9px] font-bold uppercase tracking-[.08em] text-slate-400">
                {t("Invoice number")}
              </div>
              <input
                value={invoiceNumber}
                onChange={(event) => setInvoiceNumber(event.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
              />
            </label>
            <label>
              <div className="mb-1.5 text-[9px] font-bold uppercase tracking-[.08em] text-slate-400">
                {t("Receiving employee")}
              </div>
              <input
                value={employeeLabel}
                onChange={(event) => setEmployeeLabel(event.target.value)}
                placeholder={t("Optional display name")}
                className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
              />
            </label>
            <label>
              <div className="mb-1.5 text-[9px] font-bold uppercase tracking-[.08em] text-slate-400">
                {t("Notes")}
              </div>
              <input
                value={receivingNotes}
                onChange={(event) => setReceivingNotes(event.target.value)}
                placeholder={t("Optional receiving notes")}
                className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
              />
            </label>
          </div>
        </div>
      ) : null}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Supplier", receipt.supplierName],
          ["PO Number", receipt.poNumber],
          ["Invoice Number", receipt.invoiceNumber],
          ["Receiving Employee", receipt.employee],
          ["Received At", new Date(receipt.receivedAt).toLocaleString()],
          ["Approved At", receipt.approvedAt ? new Date(receipt.approvedAt).toLocaleString() : "—"],
          ["Usable Units", String(receipt.stockUnits)],
          ["Damaged Units", String(receipt.damagedUnits)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-3">
            <div className="text-[9px] font-bold uppercase tracking-[.08em] text-slate-400">
              {t(String(label))}
            </div>
            <div className="mt-1 text-[12px] font-semibold text-slate-700">{value}</div>
          </div>
        ))}
      </div>

      <div className="mb-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[10px] font-bold uppercase tracking-[.08em] text-slate-400">
            {t("Supplier invoice value")}
          </div>
          <div className="mt-2 text-xl font-bold text-[#14203a]">
            {money(invoiceTotal, currency)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="text-[10px] font-bold uppercase tracking-[.08em] text-slate-400">
            {t("PO baseline for delivered qty")}
          </div>
          <div className="mt-2 text-xl font-bold text-[#14203a]">
            {money(poBaselineTotal, currency)}
          </div>
        </div>
        <div
          className={`rounded-2xl border p-4 ${priceVariance === 0 ? "border-emerald-100 bg-emerald-50/50" : "border-amber-100 bg-amber-50/50"}`}
        >
          <div className="text-[10px] font-bold uppercase tracking-[.08em] text-slate-400">
            {t("Price variance")}
          </div>
          <div
            className={`mt-2 text-xl font-bold ${priceVariance === 0 ? "text-emerald-700" : "text-amber-700"}`}
          >
            {priceVariance >= 0 ? "+" : ""}
            {money(priceVariance, currency)}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-100 p-4">
          <div className="text-[14px] font-bold text-[#14203a]">
            {t("Receiving lines & invoice matching")}
          </div>
          <div className="mt-1 text-[10px] text-slate-400">
            {t("PO cost vs invoice cost, quantity variance and serial / IMEI tracking.")}
          </div>
        </div>
        <div className="divide-y divide-slate-100">
          {receipt.items.map((line) => {
            const poLine = po?.items.find((item) => item.id === line.purchaseOrderItemId);
            const rowPriceVariance = line.unitCost - (poLine?.unitCost ?? line.unitCost);
            const rows = serialDrafts[line.id] ?? [];
            const trackedCount = rows.filter(
              (row) => row.serialNumber?.trim() || row.imei1?.trim() || row.imei2?.trim(),
            ).length;
            return (
              <div key={line.id} className="p-4">
                {receipt.status === "draft" ? (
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
                      <div>
                        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1.35fr_repeat(7,minmax(90px,.6fr))] xl:items-start">
                          <div>
                            <div className="text-[12px] font-bold text-slate-800">{line.title}</div>
                            <div className="mt-1 font-mono text-[9px] text-slate-400">
                              {line.sku || t("No SKU")}
                            </div>
                          </div>
                          <div>
                            <div className="text-[8px] font-bold uppercase text-slate-400">
                              {t("Expected")}
                            </div>
                            <div className="mt-1 text-[11px] font-bold text-slate-700">
                              {line.expectedQuantity}
                            </div>
                          </div>
                          <div>
                            <div className="text-[8px] font-bold uppercase text-slate-400">
                              {t("Remaining before")}
                            </div>
                            <div className="mt-1 text-[11px] font-bold text-indigo-600">
                              {line.remainingQuantityBefore}
                            </div>
                          </div>
                          <label>
                            <div className="text-[8px] font-bold uppercase text-slate-400">
                              {t("Received")}
                            </div>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={draft?.received ?? ""}
                              onChange={(event) =>
                                setLineDrafts((current) => ({
                                  ...current,
                                  [line.id]: { ...current[line.id], received: event.target.value },
                                }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-[11px]"
                            />
                          </label>
                          <label>
                            <div className="text-[8px] font-bold uppercase text-slate-400">
                              {t("Damaged")}
                            </div>
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={draft?.damaged ?? ""}
                              onChange={(event) =>
                                setLineDrafts((current) => ({
                                  ...current,
                                  [line.id]: { ...current[line.id], damaged: event.target.value },
                                }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-[11px]"
                            />
                          </label>
                          <div>
                            <div className="text-[8px] font-bold uppercase text-slate-400">
                              {t("Missing")}
                            </div>
                            <div className="mt-1 text-[11px] font-bold text-rose-600">
                              {missing}
                            </div>
                          </div>
                          <div>
                            <div className="text-[8px] font-bold uppercase text-slate-400">
                              {t("Difference")}
                            </div>
                            <div
                              className={`mt-1 text-[11px] font-bold ${difference > 0 ? "text-amber-600" : "text-slate-700"}`}
                            >
                              {difference}
                            </div>
                          </div>
                          <label>
                            <div className="text-[8px] font-bold uppercase text-slate-400">
                              {t("Invoice cost")}
                            </div>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={draft?.unitCost ?? ""}
                              onChange={(event) =>
                                setLineDrafts((current) => ({
                                  ...current,
                                  [line.id]: { ...current[line.id], unitCost: event.target.value },
                                }))
                              }
                              className="mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-[11px]"
                            />
                            <div
                              className={`mt-1 text-[9px] font-bold ${draftPriceVariance === 0 ? "text-emerald-600" : "text-amber-600"}`}
                            >
                              {draftPriceVariance === 0
                                ? t("Matches PO")
                                : `${draftPriceVariance > 0 ? "+" : ""}${money(draftPriceVariance, currency)} / unit`}
                            </div>
                          </label>
                        </div>

                        {requiresOverage ? (
                          <div className="mt-3 grid gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 md:grid-cols-[auto_1fr] md:items-center">
                            <label className="flex items-center gap-2 text-[10px] font-bold text-amber-800">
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
                              className="h-9 rounded-lg border border-amber-200 bg-white px-3 text-[10px]"
                            />
                          </div>
                        ) : null}
                      </div>
                    );
                  })()
                ) : (
                  <div className="grid gap-3 lg:grid-cols-[1.3fr_repeat(7,minmax(80px,.55fr))] lg:items-start">
                    <div>
                      <div className="text-[12px] font-bold text-slate-800">{line.title}</div>
                      <div className="mt-1 font-mono text-[9px] text-slate-400">
                        {line.sku || t("No SKU")}
                      </div>
                    </div>
                    {[
                      ["Expected", line.expectedQuantity],
                      ["Remaining before", line.remainingQuantityBefore],
                      ["Received", line.receivedQuantity],
                      ["Damaged", line.damagedQuantity],
                      ["Missing", line.missingQuantity],
                      ["Difference", line.difference],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <div className="text-[8px] font-bold uppercase text-slate-400">
                          {t(String(label))}
                        </div>
                        <div className="mt-1 text-[11px] font-bold text-slate-700">{value}</div>
                      </div>
                    ))}
                    <div>
                      <div className="text-[8px] font-bold uppercase text-slate-400">
                        {t("Invoice cost")}
                      </div>
                      <div className="mt-1 text-[11px] font-bold text-slate-700">
                        {money(line.unitCost, currency)}
                      </div>
                      <div
                        className={`mt-1 text-[9px] font-bold ${rowPriceVariance === 0 ? "text-emerald-600" : "text-amber-600"}`}
                      >
                        {rowPriceVariance === 0
                          ? t("Matches PO")
                          : `${rowPriceVariance > 0 ? "+" : ""}${money(rowPriceVariance, currency)} / unit`}
                      </div>
                    </div>
                  </div>
                )}

                <div className="mt-4 rounded-xl border border-slate-100 bg-slate-50/60 p-3">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[10px] font-bold text-slate-700">
                        {t("Serial / IMEI tracking")}
                      </div>
                      <div className="mt-1 text-[9px] text-slate-400">
                        {trackedCount} {t("identifier row(s) · physical delivered qty")}{" "}
                        {line.deliveredQuantity}
                      </div>
                    </div>
                    {receipt.status === "draft" ? (
                      <button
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
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-bold text-slate-600"
                      >
                        <Plus className="size-3" /> {t("Add serial")}
                      </button>
                    ) : null}
                  </div>

                  <div className="space-y-2">
                    {rows.map((row) => (
                      <div
                        key={row.key}
                        className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_120px_36px]"
                      >
                        <input
                          value={row.serialNumber ?? ""}
                          readOnly={receipt.status !== "draft"}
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
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-[10px]"
                        />
                        <input
                          value={row.imei1 ?? ""}
                          readOnly={receipt.status !== "draft"}
                          onChange={(e) =>
                            setSerialDrafts((current) => ({
                              ...current,
                              [line.id]: (current[line.id] ?? []).map((item) =>
                                item.key === row.key ? { ...item, imei1: e.target.value } : item,
                              ),
                            }))
                          }
                          aria-label={t("IMEI 1")}
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={15}
                          placeholder={t("IMEI 1")}
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-[10px]"
                        />
                        <input
                          value={row.imei2 ?? ""}
                          readOnly={receipt.status !== "draft"}
                          onChange={(e) =>
                            setSerialDrafts((current) => ({
                              ...current,
                              [line.id]: (current[line.id] ?? []).map((item) =>
                                item.key === row.key ? { ...item, imei2: e.target.value } : item,
                              ),
                            }))
                          }
                          aria-label={t("IMEI 2")}
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={15}
                          placeholder={t("IMEI 2")}
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-[10px]"
                        />
                        <select
                          value={row.condition ?? "usable"}
                          disabled={receipt.status !== "draft"}
                          onChange={(e) =>
                            setSerialDrafts((current) => ({
                              ...current,
                              [line.id]: (current[line.id] ?? []).map((item) =>
                                item.key === row.key
                                  ? { ...item, condition: e.target.value as "usable" | "damaged" }
                                  : item,
                              ),
                            }))
                          }
                          className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-[10px]"
                        >
                          <option value="usable">{t("Usable")}</option>
                          <option value="damaged">{t("Damaged")}</option>
                        </select>
                        {receipt.status === "draft" ? (
                          <button
                            onClick={() =>
                              setSerialDrafts((current) => ({
                                ...current,
                                [line.id]: (current[line.id] ?? []).filter(
                                  (item) => item.key !== row.key,
                                ),
                              }))
                            }
                            className="grid size-9 place-items-center rounded-lg text-rose-500 hover:bg-rose-50"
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
                      <div className="text-[9px] text-slate-400">
                        {t("No serial / IMEI data recorded for this line.")}
                      </div>
                    ) : null}
                  </div>

                  {receipt.status === "draft" ? (
                    <div className="mt-3 flex justify-end">
                      <button
                        onClick={() => void saveSerials(line.id)}
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#14203a] px-3 py-2 text-[10px] font-bold text-white disabled:opacity-50"
                      >
                        <Save className="size-3" /> {t("Save serials")}
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[1.2fr_.8fr]">
        <div className="rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2 text-[14px] font-bold text-[#14203a]">
                <FileText className="size-4" /> {t("Receiving documents")}
              </div>
              <div className="mt-1 text-[10px] text-slate-400">
                {t("Supplier invoice and packing-list attachments.")}
              </div>
            </div>
            <div className="flex gap-2">
              <select
                value={attachmentType}
                onChange={(e) => setAttachmentType(e.target.value as typeof attachmentType)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-[10px]"
              >
                <option value="supplier_invoice">{t("Supplier invoice")}</option>
                <option value="packing_list">{t("Packing list")}</option>
                <option value="other">{t("Other")}</option>
              </select>
              <label className="cursor-pointer rounded-lg bg-[#14203a] px-3 py-2 text-[10px] font-bold text-white">
                {t("Upload")}
                <input
                  type="file"
                  accept="application/pdf,image/*"
                  className="hidden"
                  disabled={saving}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    void uploadAttachment(file);
                    e.currentTarget.value = "";
                  }}
                />
              </label>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {attachments.map((attachment: ProcurementAttachment) => (
              <div key={attachment.id} className="flex items-center justify-between gap-3 p-4">
                <a
                  href={attachment.url}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  {attachment.fileName}
                </a>
                {isAdmin ? (
                  <button
                    onClick={() => void removeAttachment(attachment)}
                    disabled={saving || loading}
                    className="text-[10px] font-bold text-rose-600"
                  >
                    {t("Delete")}
                  </button>
                ) : null}
              </div>
            ))}
            {!attachments.length ? (
              <div className="p-6 text-center text-[10px] text-slate-400">
                {t("No receiving documents yet.")}
              </div>
            ) : null}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white">
          <div className="border-b border-slate-100 p-4">
            <div className="text-[14px] font-bold text-[#14203a]">{t("Receiving timeline")}</div>
            <div className="mt-1 text-[10px] text-slate-400">
              {t("Draft, approval and void events.")}
            </div>
          </div>
          <div className="space-y-4 p-4">
            {events.map((event) => (
              <div key={event.id} className="relative ps-5">
                <span className="absolute start-0 top-1 size-2 rounded-full bg-indigo-500" />
                <div className="text-[10px] font-bold text-slate-700">
                  {event.type.replaceAll("_", " ")}
                </div>
                <div className="mt-1 text-[9px] text-slate-400">
                  {new Date(event.createdAt).toLocaleString()}
                </div>
              </div>
            ))}
            {!events.length ? (
              <div className="py-6 text-center text-[10px] text-slate-400">
                {t("No events yet.")}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {receipt.status === "approved" ? (
        <div className="mt-5 flex items-center gap-2 rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-[11px] font-semibold text-emerald-700">
          <PackageCheck className="size-4" />
          {t("Stock and inventory movements were recorded when this receiving was approved.")}
        </div>
      ) : null}
    </fieldset>
  );
}
