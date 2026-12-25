import "@/dashboard/styles/purchase-orders.css";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { useLanguage } from "@/dashboard/i18n";
import {
  ArrowLeft,
  Check,
  FileText,
  Loader2,
  PackageCheck,
  Pencil,
  ScanLine,
  Printer,
  RefreshCw,
  Send,
  Truck,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";
import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  closePurchaseOrder,
  deleteProcurementAttachment,
  issuePurchaseOrder,
  loadPurchaseOrderDetail,
  rejectPurchaseOrder,
  reopenPurchaseOrder,
  submitPurchaseOrder,
  uploadProcurementAttachment,
  type ProcurementAttachment,
  type ProcurementEventSummary,
  type PurchaseOrderSummary,
  type ReceivingSupplier,
} from "@/dashboard/data/receiving";
import { formatDateTime, formatMoney } from "@/dashboard/lib/format";
import { PROCUREMENT_ATTACHMENT_ACCEPT } from "@/dashboard/lib/procurementAttachments";

function money(value: number, currency = "USD") {
  return formatMoney(value, currency);
}

type PillTone = "neutral" | "info" | "success" | "warning" | "danger";

const PO_STATUS: Record<string, { en: string; ar: string; tone: PillTone }> = {
  draft: { en: "Draft", ar: "مسودة", tone: "neutral" },
  pending_approval: { en: "Pending approval", ar: "بانتظار الموافقة", tone: "warning" },
  approved: { en: "Approved", ar: "موافق عليه", tone: "info" },
  rejected: { en: "Rejected", ar: "مرفوض", tone: "danger" },
  ordered: { en: "Ordered", ar: "تم الطلب", tone: "info" },
  partially_received: { en: "Partially received", ar: "مستلم جزئياً", tone: "warning" },
  received: { en: "Received", ar: "مستلم", tone: "success" },
  closed: { en: "Closed", ar: "مغلق", tone: "neutral" },
  cancelled: { en: "Cancelled", ar: "ملغى", tone: "neutral" },
};

const ATTACHMENT_TYPES: Record<string, { en: string; ar: string }> = {
  purchase_order: { en: "Purchase order", ar: "أمر شراء" },
  supplier_invoice: { en: "Supplier invoice", ar: "فاتورة المورّد" },
  packing_list: { en: "Packing list", ar: "قائمة التعبئة" },
  other: { en: "Other", ar: "أخرى" },
};

function humanize(value: string) {
  const text = (value || "event").replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function StatusBadge({ status }: { status: string }) {
  const { lang } = useLanguage();
  const known = PO_STATUS[status];
  const label = known ? (lang === "ar" ? known.ar : known.en) : humanize(status);
  return (
    <span className="sc-po-pill" data-tone={known?.tone ?? "neutral"}>
      {label}
    </span>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="sc-po-dl-row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function SummaryRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className={strong ? "sc-po-sum-row is-total" : "sc-po-sum-row"}>
      <span>{label}</span>
      <bdi dir="ltr" className="sc-po-num">
        {value}
      </bdi>
    </div>
  );
}

export default function PurchaseOrderDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [po, setPo] = useState<PurchaseOrderSummary | null>(null);
  const [supplier, setSupplier] = useState<ReceivingSupplier | null>(null);
  const [events, setEvents] = useState<ProcurementEventSummary[]>([]);
  const [attachments, setAttachments] = useState<ProcurementAttachment[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [attachmentType, setAttachmentType] = useState<
    "purchase_order" | "supplier_invoice" | "packing_list" | "other"
  >("purchase_order");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const requestVersion = useRef(0);
  const activeId = useRef(id);
  const mutationTarget = useRef<string | null>(null);
  activeId.current = id;

  const load = useCallback(
    async (manual = false, afterMutation = false) => {
      if (mutationTarget.current === id && !afterMutation) return;
      const request = ++requestVersion.current;
      setPo((current) => (current?.id === id ? current : null));
      setError("");
      if (manual) setRefreshing(true);
      else setLoading(true);
      try {
        const detail = await loadPurchaseOrderDetail(id);
        if (request !== requestVersion.current || activeId.current !== id) return;
        setPo(detail.purchaseOrder);
        setSupplier(detail.supplier);
        setEvents(detail.events);
        setAttachments(detail.attachments);
        setIsAdmin(detail.role === "admin");
        setError(detail.purchaseOrder ? "" : "Purchase order was not found.");
        if (manual && detail.purchaseOrder) toast.success("Purchase order refreshed.");
      } catch (cause) {
        if (request !== requestVersion.current || activeId.current !== id) return;
        const message = cause instanceof Error ? cause.message : "Unable to load purchase order.";
        setError(message);
        if (manual) toast.error(message);
      } finally {
        if (request === requestVersion.current && activeId.current === id) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [id],
  );

  useEffect(() => {
    activeId.current = id;
    // Route loads must recover even when returning to an order with a pending mutation.
    void load(false, true);
    return () => {
      requestVersion.current += 1;
      activeId.current = "";
    };
  }, [load]);

  const submit = async () => {
    if (!po || po.id !== id || loading || refreshing || mutationTarget.current || po.status !== "draft") return;
    if (!window.confirm(`Submit PO ${po.poNumber}? Draft lines will become locked for receiving.`))
      return;

    mutationTarget.current = po.id;
    requestVersion.current += 1;
    setRefreshing(false);
    setLoading(false);
    setSaving(true);
    try {
      await submitPurchaseOrder(po.id, po.updatedAt);
      if (activeId.current !== po.id) return;
      toast.success(`PO ${po.poNumber} submitted for approval.`);
      await load(false, true);
    } catch (cause) {
      if (activeId.current !== po.id) return;
      toast.error(cause instanceof Error ? cause.message : "PO submission failed.");
    } finally {
      mutationTarget.current = null;
      if (activeId.current) setSaving(false);
    }
  };

  const runLifecycle = async (
    action: "approve" | "issue" | "reject" | "reopen" | "cancel" | "close",
  ) => {
    if (!po || po.id !== id || loading || refreshing || mutationTarget.current) return;
    mutationTarget.current = po.id;
    requestVersion.current += 1;
    setRefreshing(false);
    setLoading(false);
    setSaving(true);
    try {
      if (action === "approve") {
        await approvePurchaseOrder(po.id, po.updatedAt);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} approved.`);
      } else if (action === "issue") {
        await issuePurchaseOrder(po.id, po.updatedAt);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} issued and ready for receiving.`);
      } else if (action === "reopen") {
        await reopenPurchaseOrder(po.id, po.updatedAt);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} reopened as draft.`);
      } else if (action === "reject") {
        const reason = window.prompt("Reason for rejecting this purchase order?")?.trim();
        if (!reason) return;
        await rejectPurchaseOrder(po.id, po.updatedAt, reason);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} rejected.`);
      } else if (action === "close") {
        await closePurchaseOrder(po.id, po.updatedAt);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} closed.`);
      } else {
        const reason = window.prompt("Reason for cancelling this purchase order?")?.trim();
        if (!reason) return;
        await cancelPurchaseOrder(po.id, po.updatedAt, reason);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} cancelled.`);
      }
      await load(false, true);
    } catch (cause) {
      if (activeId.current !== po.id) return;
      toast.error(cause instanceof Error ? cause.message : "Purchase order action failed.");
    } finally {
      mutationTarget.current = null;
      if (activeId.current) setSaving(false);
    }
  };

  const uploadAttachment = async (file: File | null) => {
    if (!po || po.id !== id || !file || loading || refreshing || mutationTarget.current) return;
    mutationTarget.current = po.id;
    requestVersion.current += 1;
    setRefreshing(false);
    setLoading(false);
    setSaving(true);
    try {
      await uploadProcurementAttachment({
        file,
        purchaseOrderId: po.id,
        attachmentType,
      });
      if (activeId.current !== po.id) return;
      toast.success("Attachment uploaded.");
      await load(false, true);
    } catch (cause) {
      if (activeId.current !== po.id) return;
      toast.error(cause instanceof Error ? cause.message : "Attachment upload failed.");
    } finally {
      mutationTarget.current = null;
      if (activeId.current) setSaving(false);
    }
  };

  const removeAttachment = async (attachment: ProcurementAttachment) => {
    if (!po || po.id !== id || !isAdmin || loading || refreshing || mutationTarget.current) return;
    if (!window.confirm(t("Delete this attachment?"))) return;
    mutationTarget.current = po.id;
    requestVersion.current += 1;
    setRefreshing(false);
    setLoading(false);
    setSaving(true);
    try {
      await deleteProcurementAttachment(attachment);
      if (activeId.current !== po.id) return;
      await load(false, true);
    } catch (cause) {
      if (activeId.current === po.id) toast.error(cause instanceof Error ? cause.message : t("Delete failed."));
    } finally {
      mutationTarget.current = null;
      if (activeId.current) setSaving(false);
    }
  };

  if (loading || (po && po.id !== id)) {
    return (
      <div className="sc-po-page" aria-busy="true">
        <div className="sc-po-state">
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
          <span>{lang === "ar" ? "جارٍ تحميل أمر الشراء…" : "Loading purchase order…"}</span>
        </div>
      </div>
    );
  }

  if (!po) {
    return (
      <div className="sc-po-page">
        <div className="sc-po-state is-error" role="alert">
          <div className="sc-po-state-title">{t("Purchase order could not be opened.")}</div>
          <p className="sc-po-state-text">{error || t("Purchase order was not found.")}</p>
          <div className="sc-po-state-actions">
            <button
              type="button"
              onClick={() => void load()}
              className="sc-po-btn is-primary"
            >
              <RefreshCw className="size-4" aria-hidden="true" />
              {t("Retry")}
            </button>
            <button
              type="button"
              onClick={() => navigate(dashboardListHref("/dashboard/purchase-orders"))}
              className="sc-po-btn"
            >
              {t("Back to Purchase Orders")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const canReceive = po.status === "ordered" || po.status === "partially_received";
  const progress =
    po.expectedUnits > 0
      ? Math.min(100, Math.round((po.receivedUnits / po.expectedUnits) * 100))
      : 0;
  const busy = saving || refreshing;
  const isAr = lang === "ar";
  const dash = "—";

  return (
    <div className="sc-po-page" aria-busy={saving || refreshing}>
      {error && (
        <div role="alert" className="sc-po-notice" data-tone="warning">
          <p>{lang === "ar" ? "تعذّر تحديث أمر الشراء. تظهر آخر بيانات ناجحة." : "Purchase order refresh failed. Showing the last successfully loaded data."}</p>
          <p className="sc-po-notice-detail">{error}</p>
        </div>
      )}

      <header className="sc-po-header">
        <button
          type="button"
          onClick={() => navigate(dashboardListHref("/dashboard/purchase-orders"))}
          className="sc-po-back"
        >
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
          {t("Purchase Orders")}
        </button>

        <div className="sc-po-titlebar">
          <div className="sc-po-titleblock">
            <div className="sc-po-titleline">
              <h1 className="sc-po-title">{po.poNumber}</h1>
              <StatusBadge status={po.status} />
            </div>
            <p className="sc-po-subtitle">
              <bdi>{po.supplierName}</bdi>
              <span aria-hidden="true" className="sc-po-sep" />
              <bdi>{formatDateTime(po.createdAt, lang)}</bdi>
            </p>
            <p className="sc-po-help">
              {t("Purchase order details and ordered items. Receiving remains a separate workflow.")}
            </p>
          </div>

          <div className="sc-po-actions" role="group" aria-label={isAr ? "إجراءات أمر الشراء" : "Purchase order actions"}>
            <div className="sc-po-actions-utility">
              <button type="button" onClick={() => window.print()} className="sc-po-btn is-ghost">
                <Printer className="size-4" aria-hidden="true" />
                {t("Print / PDF")}
              </button>
              <button
                type="button"
                onClick={() => void load(true)}
                disabled={saving || refreshing}
                className="sc-po-btn is-ghost"
              >
                <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
                {t("Refresh")}
              </button>
            </div>

            <div className="sc-po-actions-main">
              {isAdmin && ["draft", "pending_approval", "approved", "ordered"].includes(po.status) ? (
                <button
                  type="button"
                  onClick={() => void runLifecycle("cancel")}
                  disabled={saving || refreshing}
                  className="sc-po-btn is-quiet-danger"
                >
                  {t("Cancel PO")}
                </button>
              ) : null}

              {po.status === "draft" ? (
                <>
                  <button
                    type="button"
                    disabled={saving || refreshing}
                    onClick={() => navigate(`/dashboard/purchase-orders/${po.id}/edit`)}
                    className="sc-po-btn"
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                    {t("Edit PO")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void submit()}
                    disabled={saving || refreshing}
                    className="sc-po-btn is-primary"
                  >
                    <Send className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                    {t("Submit for approval")}
                  </button>
                </>
              ) : null}

              {po.status === "pending_approval" && isAdmin ? (
                <>
                  <button
                    type="button"
                    onClick={() => void runLifecycle("reject")}
                    disabled={saving || refreshing}
                    className="sc-po-btn is-danger"
                  >
                    {t("Reject")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void runLifecycle("approve")}
                    disabled={saving || refreshing}
                    className="sc-po-btn is-primary"
                  >
                    <Check className="size-4" aria-hidden="true" />
                    {t("Approve PO")}
                  </button>
                </>
              ) : null}

              {po.status === "approved" && isAdmin ? (
                <button
                  type="button"
                  onClick={() => void runLifecycle("issue")}
                  disabled={saving || refreshing}
                  className="sc-po-btn is-primary"
                >
                  <Truck className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                  {t("Issue PO")}
                </button>
              ) : null}

              {po.status === "rejected" && isAdmin ? (
                <button
                  type="button"
                  onClick={() => void runLifecycle("reopen")}
                  disabled={saving || refreshing}
                  className="sc-po-btn"
                >
                  {t("Reopen draft")}
                </button>
              ) : null}

              {canReceive ? (
                <button
                  type="button"
                  disabled={saving || refreshing}
                  onClick={() => navigate(`/dashboard/receiving-scan/${po.id}`)}
                  className="sc-po-btn"
                >
                  <ScanLine className="size-4" aria-hidden="true" />
                  {lang === "ar" ? "امسح واستلم" : "Scan & receive"}
                </button>
              ) : null}

              {canReceive ? (
                <button
                  type="button"
                  disabled={saving || refreshing}
                  onClick={() => navigate(`/dashboard/receiving/${po.id}`)}
                  className="sc-po-btn is-primary"
                >
                  <PackageCheck className="size-4" aria-hidden="true" />
                  {t("Receive PO")}
                </button>
              ) : null}

              {isAdmin && po.status === "received" ? (
                <button
                  type="button"
                  onClick={() => void runLifecycle("close")}
                  disabled={saving || refreshing}
                  className="sc-po-btn is-primary"
                >
                  {t("Close PO")}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {po.rejectionReason ? (
        <div className="sc-po-notice" data-tone="danger">
          <p>
            <b>{t("Rejection reason:")}</b> {po.rejectionReason}
          </p>
        </div>
      ) : null}

      {po.cancellationReason ? (
        <div className="sc-po-notice" data-tone="neutral">
          <p>
            <b>{t("Cancellation reason:")}</b> {po.cancellationReason}
          </p>
        </div>
      ) : null}

      <div className="sc-po-layout">
        <div className="sc-po-main">
          <section className="sc-po-card" aria-labelledby="po-items-title">
            <div className="sc-po-card-head">
              <div>
                <h2 id="po-items-title" className="sc-po-card-title">
                  {t("Purchase order items")}
                  <span className="sc-po-count">{po.items.length}</span>
                </h2>
                <p className="sc-po-card-sub">
                  {t("Ordered quantity, received quantity, remaining quantity and unit cost")}
                </p>
              </div>
            </div>

            <div className="sc-po-progress">
              <div className="sc-po-progress-text">
                <span className="sc-po-progress-label">{t("Receiving progress")}</span>
                <span className="sc-po-progress-figures">
                  {isAr ? (
                    <>
                      تم استلام <b className="sc-po-num">{po.receivedUnits}</b> من{" "}
                      <b className="sc-po-num">{po.expectedUnits}</b> وحدة
                      <span aria-hidden="true" className="sc-po-sep" />
                      المتبقي <b className="sc-po-num">{po.remainingUnits}</b>
                    </>
                  ) : (
                    <>
                      <b className="sc-po-num">{po.receivedUnits}</b> of{" "}
                      <b className="sc-po-num">{po.expectedUnits}</b> units received
                      <span aria-hidden="true" className="sc-po-sep" />
                      <b className="sc-po-num">{po.remainingUnits}</b> remaining
                    </>
                  )}
                </span>
              </div>
              <div
                className="sc-po-bar"
                role="progressbar"
                aria-label={t("Receiving progress")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={progress}
              >
                <span style={{ inlineSize: `${progress}%` }} />
              </div>
              <span className="sc-po-progress-pct sc-po-num">{progress}%</span>
            </div>

            <ul className="sc-po-item-cards" aria-label={t("Purchase order items")}>
              {po.items.map((item) => (
                <li key={item.id} className="sc-po-item-card">
                  <div className="sc-po-item-name">{item.title}</div>
                  <div className="sc-po-item-sku">{item.sku || t("No SKU")}</div>
                  <dl className="sc-po-item-qty">
                    <div>
                      <dt>{t("Ordered")}</dt>
                      <dd className="sc-po-num">
                        {item.expectedQuantity}
                        {item.freeQuantity > 0 ? (
                        <span className="sc-po-free">
                          {isAr ? `منها ${item.freeQuantity} مجاني` : `${item.freeQuantity} free`}
                        </span>
                      ) : null}
                      </dd>
                    </div>
                    <div>
                      <dt>{t("Received")}</dt>
                      <dd className="sc-po-num">{item.approvedReceivedQuantity}</dd>
                    </div>
                    <div>
                      <dt>{t("Remaining")}</dt>
                      <dd className="sc-po-num">{item.remainingQuantity}</dd>
                    </div>
                  </dl>
                  <div className="sc-po-item-cost">
                    <span>
                      {t("Unit cost")}{" "}
                      <bdi dir="ltr" className="sc-po-num">
                        {money(item.unitCost, po.currency)}
                      </bdi>
                    </span>
                    <span className="sc-po-num sc-po-strong">
                      {money(item.unitCost * (item.expectedQuantity - item.freeQuantity), po.currency)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>

            <div className="sc-po-table-wrap">
              <table className="sc-po-table">
                <thead>
                  <tr>
                    <th scope="col">{t("Item")}</th>
                    <th scope="col">{t("SKU")}</th>
                    <th scope="col" className="is-num">{t("Ordered qty")}</th>
                    <th scope="col" className="is-num">{t("Received qty")}</th>
                    <th scope="col" className="is-num">{t("Remaining")}</th>
                    <th scope="col" className="is-num">{t("Unit cost")}</th>
                    <th scope="col" className="is-num">{isAr ? "إجمالي السطر" : "Line total"}</th>
                  </tr>
                </thead>
                <tbody>
                  {po.items.map((item) => (
                    <tr key={item.id}>
                      <td className="sc-po-strong">{item.title}</td>
                      <td className="sc-po-muted">{item.sku || dash}</td>
                      <td className="is-num">
                        {item.expectedQuantity}
                        {item.freeQuantity > 0 ? (
                        <span className="sc-po-free">
                          {isAr ? `منها ${item.freeQuantity} مجاني` : `${item.freeQuantity} free`}
                        </span>
                      ) : null}
                      </td>
                      <td className="is-num" data-positive={item.approvedReceivedQuantity > 0 || undefined}>
                        {item.approvedReceivedQuantity}
                      </td>
                      <td className="is-num">{item.remainingQuantity}</td>
                      <td className="is-num">{money(item.unitCost, po.currency)}</td>
                      <td className="is-num sc-po-strong">
                        {money(item.unitCost * (item.expectedQuantity - item.freeQuantity), po.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {!po.items.length ? (
              <p className="sc-po-empty">{isAr ? "لا توجد أصناف في أمر الشراء." : "This purchase order has no items."}</p>
            ) : null}

            <div className="sc-po-summary">
              <div className="sc-po-notes">
                {po.notes ? (
                  <>
                    <div className="sc-po-label">{t("Notes")}</div>
                    <p>{po.notes}</p>
                  </>
                ) : null}
              </div>
              <div className="sc-po-sum">
                <SummaryRow label={t("Subtotal")} value={money(po.subtotal, po.currency)} />
                <SummaryRow
                  label={t("Discount")}
                  value={po.discountAmount > 0 ? `−${money(po.discountAmount, po.currency)}` : money(0, po.currency)}
                />
                <SummaryRow label={t("VAT / Tax")} value={money(po.taxAmount, po.currency)} />
                <SummaryRow label={t("Shipping")} value={money(po.shippingAmount, po.currency)} />
                <SummaryRow label={t("Final total")} value={money(po.grandTotal, po.currency)} strong />
              </div>
            </div>
          </section>

          <section className="sc-po-card" aria-labelledby="po-docs-title">
            <div className="sc-po-card-head is-split">
              <div>
                <h2 id="po-docs-title" className="sc-po-card-title">
                  {t("Documents & attachments")}
                </h2>
                <p className="sc-po-card-sub">{t("PO, supplier invoice and packing-list files.")}</p>
              </div>
              <div className="sc-po-upload">
                <select
                  aria-label={t("Attachment type")}
                  disabled={saving || refreshing}
                  value={attachmentType}
                  onChange={(event) => setAttachmentType(event.target.value as typeof attachmentType)}
                  className="sc-po-select"
                >
                  <option value="purchase_order">{t("Purchase order")}</option>
                  <option value="supplier_invoice">{t("Supplier invoice")}</option>
                  <option value="packing_list">{t("Packing list")}</option>
                  <option value="other">{t("Other")}</option>
                </select>
                <label className="sc-po-btn" data-disabled={busy || undefined}>
                  <Upload className="size-4" aria-hidden="true" />
                  {t("Upload file")}
                  <input
                    type="file"
                    className="sr-only"
                    accept={PROCUREMENT_ATTACHMENT_ACCEPT}
                    disabled={saving || refreshing}
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      void uploadAttachment(file);
                      event.currentTarget.value = "";
                    }}
                  />
                </label>
              </div>
            </div>
            <ul className="sc-po-files">
              {attachments.map((attachment) => (
                <li key={attachment.id} className="sc-po-file">
                  <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <a
                      href={attachment.url}
                      target="_blank"
                      rel="noreferrer"
                      className="sc-po-file-name"
                    >
                      {attachment.fileName}
                    </a>
                    <div className="sc-po-file-meta">
                      {ATTACHMENT_TYPES[attachment.attachmentType]
                        ? ATTACHMENT_TYPES[attachment.attachmentType][isAr ? "ar" : "en"]
                        : humanize(attachment.attachmentType)}
                      {attachment.sizeBytes != null ? (
                        <>
                          <span aria-hidden="true" className="sc-po-sep" />
                          <bdi dir="ltr" className="sc-po-num">{Math.ceil(attachment.sizeBytes / 1024)} KB</bdi>
                        </>
                      ) : null}
                    </div>
                  </div>
                  {isAdmin ? (
                    <button
                      type="button"
                      disabled={saving || refreshing}
                      onClick={() => void removeAttachment(attachment)}
                      className="sc-po-btn is-quiet-danger is-compact"
                    >
                      {t("Delete")}
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            {!attachments.length ? (
              <div className="sc-po-empty">
                {t("No documents uploaded yet.")}{" "}
                <span className="sc-po-muted">
                  {isAr
                    ? "اختر نوع الملف ثم ارفع ملف PDF أو صورة."
                    : "Choose a type, then upload a PDF or an image."}
                </span>
              </div>
            ) : null}
          </section>
        </div>

        <aside className="sc-po-side">
          <section className="sc-po-card" aria-labelledby="po-details-title">
            <div className="sc-po-card-head">
              <h2 id="po-details-title" className="sc-po-card-title">
                {isAr ? "تفاصيل الطلب" : "Order details"}
              </h2>
            </div>
            <dl className="sc-po-dl">
              <DetailRow label={t("Supplier")}>
                <span className="sc-po-strong">{po.supplierName}</span>
                {supplier?.phone ? (
                  <span className="sc-po-dl-extra">
                    <bdi dir="ltr">{supplier.phone}</bdi>
                  </span>
                ) : null}
                {supplier?.email ? (
                  <span className="sc-po-dl-extra">
                    <bdi dir="ltr">{supplier.email}</bdi>
                  </span>
                ) : null}
              </DetailRow>
              <DetailRow label={t("Store / Warehouse")}>{po.locationName}</DetailRow>
              <DetailRow label={t("Currency / FX")}>
                <span className="sc-po-num">
                  {po.currency} <span aria-hidden="true" className="sc-po-sep" /> {po.exchangeRate.toLocaleString()}
                </span>
              </DetailRow>
              <DetailRow label={t("Created date")}>{formatDateTime(po.createdAt, lang)}</DetailRow>
              <DetailRow label={t("Expected delivery")}>
                {po.expectedAt ? formatDateTime(po.expectedAt, lang) : dash}
              </DetailRow>
              <DetailRow label={t("Approved date")}>
                {po.approvedAt ? formatDateTime(po.approvedAt, lang) : dash}
              </DetailRow>
              <DetailRow label={t("Issued date")}>
                {po.orderedAt ? formatDateTime(po.orderedAt, lang) : dash}
              </DetailRow>
            </dl>
          </section>

          <section className="sc-po-card" aria-labelledby="po-timeline-title">
            <div className="sc-po-card-head">
              <div>
                <h2 id="po-timeline-title" className="sc-po-card-title">
                  {t("PO timeline")}
                </h2>
                <p className="sc-po-card-sub">{t("Immutable procurement audit events.")}</p>
              </div>
            </div>
            {events.length ? (
              <ol className="sc-po-timeline">
                {events.map((event) => (
                  <li key={event.id}>
                    <span className="sc-po-timeline-dot" aria-hidden="true" />
                    <div className="sc-po-timeline-title">{humanize(event.type)}</div>
                    <time className="sc-po-timeline-time" dateTime={event.createdAt}>
                      {formatDateTime(event.createdAt, lang)}
                    </time>
                  </li>
                ))}
              </ol>
            ) : (
              <div className="sc-po-empty">{t("No audit events yet.")}</div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
