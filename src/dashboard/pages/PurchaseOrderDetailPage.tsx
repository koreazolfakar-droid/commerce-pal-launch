import RecordPage, { RecordCard, RecordSkeleton } from "@/dashboard/components/orders/RecordPage";
import {
  ReasonDialog,
  RecordDocuments,
  RecordFacts,
  RecordTimeline,
} from "@/dashboard/components/purchasing/ProcurementRecord";
import PurchaseOrderStatus from "@/dashboard/components/purchasing/PurchaseOrderStatus";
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
import { useLanguage } from "@/dashboard/i18n";
import { formatDate, formatDateTime, formatMoney } from "@/dashboard/lib/format";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { PROCUREMENT_ATTACHMENT_ACCEPT } from "@/dashboard/lib/procurementAttachments";
import { purchaseOrderStatusLabel } from "@/dashboard/lib/purchaseOrderStatus";
import { isPurchaseOrderOverdue, purchaseOrderProgress } from "@/dashboard/lib/receivingWorkspace";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import {
  Check,
  ChevronRight,
  CircleSlash,
  Loader2,
  Pencil,
  Phone,
  Printer,
  RefreshCw,
  ScanLine,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import "@/dashboard/styles/order-detail.css";
import "@/dashboard/styles/purchase-orders.css";

const STEPS = [
  "draft",
  "pending_approval",
  "approved",
  "ordered",
  "partially_received",
  "received",
] as const;
const DOCUMENT_TYPES = ["purchase_order", "supplier_invoice", "packing_list", "other"] as const;

/** Where the order stands; one that was refused or cancelled has left this path. */
function OrderSteps({ status }: { status: string }) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const at = STEPS.indexOf(status as (typeof STEPS)[number]);
  if (at < 0) return null;
  return (
    <div className="sc-od-progress sc-pu-steps">
      <p aria-live="polite">
        <strong>{purchaseOrderStatusLabel(status, lang)}</strong>{" "}
        {ar ? `· المرحلة ${at + 1} من ${STEPS.length}` : `· Step ${at + 1} of ${STEPS.length}`}
      </p>
      <ol aria-label={ar ? "مراحل أمر الشراء" : "Purchase order stages"}>
        {STEPS.map((step, index) => {
          const done = index < at || (index === at && step === "received");
          return (
            <li
              key={step}
              data-state={done ? "done" : index === at ? "current" : "todo"}
              aria-current={index === at ? "step" : undefined}
            >
              {done ? <Check aria-hidden="true" /> : null}
              <span>
                {purchaseOrderStatusLabel(step, lang)}
                {done ? <span className="sr-only">{ar ? " (مكتملة)" : " (completed)"}</span> : null}
              </span>
              {index < STEPS.length - 1 ? (
                <ChevronRight className="sc-stage-arrow dashboard-directional" aria-hidden="true" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Purchase order details and ordered items, with the one step that comes next. */
export default function PurchaseOrderDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [, navigate] = useLocation();
  const [po, setPo] = useState<PurchaseOrderSummary | null>(null);
  useDashboardRecordLabel(po?.poNumber);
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
  /** Rejecting and cancelling ask for the reason first. */
  const [asking, setAsking] = useState<"reject" | "cancel" | null>(null);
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
    if (
      !po ||
      po.id !== id ||
      loading ||
      refreshing ||
      mutationTarget.current ||
      po.status !== "draft"
    )
      return;
    if (
      !window.confirm(
        localizeMessage(`Submit PO ${po.poNumber}? Draft lines will become locked for receiving.`),
      )
    )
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
    reason = "",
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
        await rejectPurchaseOrder(po.id, po.updatedAt, reason);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} rejected.`);
      } else if (action === "close") {
        await closePurchaseOrder(po.id, po.updatedAt);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} closed.`);
      } else {
        await cancelPurchaseOrder(po.id, po.updatedAt, reason);
        if (activeId.current !== po.id) return;
        toast.success(`PO ${po.poNumber} cancelled.`);
      }
      setAsking(null);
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
      if (activeId.current === po.id)
        toast.error(cause instanceof Error ? cause.message : t("Delete failed."));
    } finally {
      mutationTarget.current = null;
      if (activeId.current) setSaving(false);
    }
  };

  const backToList = () => navigate(dashboardListHref("/dashboard/purchase-orders"));

  if (!po || po.id !== id) {
    const waiting = loading || Boolean(po);
    return (
      <RecordPage
        title={waiting ? t("Purchase order") : t("Purchase order could not be opened.")}
        onBack={backToList}
        backLabel={t("Back to Purchase Orders")}
        busy={waiting}
      >
        {waiting ? (
          <RecordSkeleton label={ar ? "جارٍ تحميل أمر الشراء…" : "Loading purchase order…"} />
        ) : (
          <div className="sc-box sc-empty" role="alert">
            <CircleSlash className="size-8" aria-hidden="true" />
            <p className="sc-strong text-foreground">
              {localizeMessage(error || "Purchase order was not found.", lang)}
            </p>
            <div className="sc-pu-row">
              <button type="button" className="sc-btn is-primary" onClick={() => void load()}>
                {t("Retry")}
              </button>
              <button type="button" className="sc-btn" onClick={backToList}>
                {t("Back to Purchase Orders")}
              </button>
            </div>
          </div>
        )}
      </RecordPage>
    );
  }

  const busy = saving || refreshing || loading;
  const money = (value: number) => formatMoney(value, po.currency);
  const canReceive = po.status === "ordered" || po.status === "partially_received";
  const overdue = isPurchaseOrderOverdue(po);
  /** The one next step, for whoever may take it. */
  const next =
    po.status === "draft"
      ? { label: t("Submit for approval"), run: () => void submit() }
      : po.status === "pending_approval" && isAdmin
        ? { label: t("Approve PO"), run: () => void runLifecycle("approve") }
        : po.status === "approved" && isAdmin
          ? { label: t("Issue PO"), run: () => void runLifecycle("issue") }
          : canReceive
            ? { label: t("Receive PO"), run: () => navigate(`/dashboard/receiving/${po.id}`) }
            : po.status === "received" && isAdmin
              ? { label: t("Close PO"), run: () => void runLifecycle("close") }
              : po.status === "rejected" && isAdmin
                ? { label: t("Reopen draft"), run: () => void runLifecycle("reopen") }
                : null;
  const waitsForAdmin =
    !isAdmin && (po.status === "pending_approval" || po.status === "approved")
      ? ar
        ? po.status === "approved"
          ? "الأمر موافق عليه. المدير بيصدره للمورّد."
          : "الأمر ناطر موافقة المدير."
        : po.status === "approved"
          ? "This order is approved. An admin issues it to the supplier."
          : "This order waits for an admin to approve it."
      : "";

  return (
    <>
      <RecordPage
        title={<bdi dir="ltr">{po.poNumber}</bdi>}
        onBack={backToList}
        backLabel={t("Back to Purchase Orders")}
        busy={busy}
        pills={<PurchaseOrderStatus status={po.status} />}
        meta={
          <>
            <bdi>{po.supplierName}</bdi> · {formatDateTime(po.createdAt, lang)}
          </>
        }
        menuLabel={ar ? "إجراءات أمر الشراء" : "Purchase order actions"}
        menu={[
          {
            key: "print",
            label: t("Print / PDF"),
            icon: Printer,
            onSelect: () => window.print(),
          },
          {
            key: "refresh",
            label: t("Refresh"),
            icon: RefreshCw,
            disabled: busy,
            onSelect: () => void load(true),
          },
          isAdmin &&
            ["draft", "pending_approval", "approved", "ordered"].includes(po.status) && {
              key: "cancel",
              label: t("Cancel PO"),
              icon: CircleSlash,
              danger: true,
              disabled: busy,
              onSelect: () => setAsking("cancel"),
            },
        ]}
        actions={
          next ? (
            <>
              {po.status === "draft" ? (
                <button
                  type="button"
                  className="sc-btn"
                  disabled={busy}
                  onClick={() => navigate(`/dashboard/purchase-orders/${po.id}/edit`)}
                >
                  <Pencil aria-hidden="true" />
                  {t("Edit PO")}
                </button>
              ) : null}
              {po.status === "pending_approval" ? (
                <button
                  type="button"
                  className="sc-btn is-danger"
                  disabled={busy}
                  onClick={() => setAsking("reject")}
                >
                  {t("Reject")}
                </button>
              ) : null}
              {canReceive ? (
                <button
                  type="button"
                  className="sc-btn"
                  disabled={busy}
                  onClick={() => navigate(`/dashboard/receiving-scan/${po.id}`)}
                >
                  <ScanLine aria-hidden="true" />
                  {ar ? "امسح واستلم" : "Scan & receive"}
                </button>
              ) : null}
              <button
                type="button"
                className="sc-btn is-primary"
                disabled={busy}
                onClick={next.run}
              >
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {next.label}
              </button>
            </>
          ) : null
        }
      >
        <OrderSteps status={po.status} />
        {error ? (
          <div role="alert" className="sc-notice">
            <span className="grow break-words">
              {ar
                ? "تعذّر تحديث أمر الشراء. تظهر آخر بيانات ناجحة."
                : "Purchase order refresh failed. Showing the last successfully loaded data."}{" "}
              {localizeMessage(error, lang)}
            </span>
            <button
              type="button"
              className="sc-link"
              disabled={busy}
              onClick={() => void load(true)}
            >
              {t("Retry")}
            </button>
          </div>
        ) : null}
        {po.rejectionReason ? (
          <div className="sc-notice" data-tone="bad">
            <span className="grow">
              {t("Rejection reason:")} <bdi>{po.rejectionReason}</bdi>
            </span>
          </div>
        ) : null}
        {po.cancellationReason ? (
          <div className="sc-notice" data-tone="neutral">
            <span className="grow">
              {t("Cancellation reason:")} <bdi>{po.cancellationReason}</bdi>
            </span>
          </div>
        ) : null}
        {waitsForAdmin ? (
          <div className="sc-notice" data-tone="neutral">
            <span className="grow">{waitsForAdmin}</span>
          </div>
        ) : null}

        <div className="sc-od-grid">
          <div className="sc-od-col">
            <RecordCard
              title={t("Purchase order items")}
              aside={
                <span
                  className="sc-pu-progress"
                  role="progressbar"
                  aria-label={t("Receiving progress")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={purchaseOrderProgress(po)}
                  title={`${t("Remaining")}: ${po.remainingUnits}`}
                >
                  <span className="sc-bar">
                    <i style={{ inlineSize: `${purchaseOrderProgress(po)}%` }} />
                  </span>
                  <span>
                    {t("Received")} {po.receivedUnits} {t("of")} {po.expectedUnits}
                  </span>
                </span>
              }
              flush
            >
              {po.items.length ? (
                <ul className="sc-od-lines sc-pu-items">
                  {po.items.map((item) => (
                    <li key={item.id}>
                      <div className="grow">
                        <span className="sc-od-line-title" dir="auto">
                          {item.title}
                        </span>
                        <span className="sc-sub-line">
                          {item.sku ? <bdi dir="ltr">SKU {item.sku}</bdi> : t("No SKU")}
                        </span>
                      </div>
                      <dl>
                        <div>
                          <dt>{t("Ordered")}</dt>
                          <dd>
                            <bdi>{item.expectedQuantity}</bdi>
                            {item.freeQuantity > 0 ? (
                              <small dir="auto">
                                {ar ? `${item.freeQuantity} مجاني` : `${item.freeQuantity} free`}
                              </small>
                            ) : null}
                          </dd>
                        </div>
                        <div>
                          <dt>{t("Received")}</dt>
                          <dd className={item.approvedReceivedQuantity > 0 ? "sc-good" : ""}>
                            {item.approvedReceivedQuantity}
                          </dd>
                        </div>
                        <div>
                          <dt>{t("Remaining")}</dt>
                          <dd>{item.remainingQuantity}</dd>
                        </div>
                      </dl>
                      <span className="sc-pu-item-cost">
                        <bdi dir="ltr" className="sc-strong">
                          {money(item.unitCost * (item.expectedQuantity - item.freeQuantity))}
                        </bdi>
                        <bdi dir="ltr" className="sc-sub-line">
                          {item.expectedQuantity - item.freeQuantity} × {money(item.unitCost)}
                        </bdi>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="sc-pu-none">
                  {ar ? "ما في أصناف بأمر الشراء." : "This purchase order has no items."}
                </p>
              )}
              <div className="sc-od-totals">
                <div className="sc-sums">
                  <div>
                    <span>{t("Subtotal")}</span>
                    <bdi dir="ltr">{money(po.subtotal)}</bdi>
                  </div>
                  {po.discountAmount > 0 ? (
                    <div>
                      <span>{t("Discount")}</span>
                      <bdi dir="ltr">−{money(po.discountAmount)}</bdi>
                    </div>
                  ) : null}
                  {po.taxAmount > 0 ? (
                    <div>
                      <span>{t("VAT / Tax")}</span>
                      <bdi dir="ltr">{money(po.taxAmount)}</bdi>
                    </div>
                  ) : null}
                  {po.shippingAmount > 0 ? (
                    <div>
                      <span>{t("Shipping")}</span>
                      <bdi dir="ltr">{money(po.shippingAmount)}</bdi>
                    </div>
                  ) : null}
                  <div className="is-total">
                    <span>{t("Final total")}</span>
                    <bdi dir="ltr">{money(po.grandTotal)}</bdi>
                  </div>
                </div>
              </div>
            </RecordCard>
            {po.notes ? (
              <RecordCard title={t("Notes")}>
                <p className="sc-od-notes">
                  <bdi>{po.notes}</bdi>
                </p>
              </RecordCard>
            ) : null}
            <RecordDocuments
              title={t("Documents & attachments")}
              files={attachments}
              types={DOCUMENT_TYPES}
              type={attachmentType}
              onTypeChange={setAttachmentType}
              accept={PROCUREMENT_ATTACHMENT_ACCEPT}
              busy={busy}
              onUpload={(file) => void uploadAttachment(file)}
              onDelete={isAdmin ? (file) => void removeAttachment(file) : undefined}
            />
          </div>

          <div className="sc-od-col">
            <RecordCard title={t("Supplier")}>
              <div className="sc-side-row">
                <span className="sc-avatar" aria-hidden="true">
                  {po.supplierName.trim().charAt(0).toUpperCase() || "#"}
                </span>
                <div className="grow">
                  <bdi className="sc-strong sc-one-line">{po.supplierName}</bdi>
                  {supplier?.phone ? (
                    <span className="sc-sub-line">
                      <bdi dir="ltr">{supplier.phone}</bdi>
                    </span>
                  ) : null}
                </div>
                {supplier?.phone ? (
                  <a
                    className="sc-btn is-icon sc-pu-print-off"
                    href={`tel:${supplier.phone}`}
                    aria-label={ar ? "اتصل بالمورّد" : "Call supplier"}
                    title={ar ? "اتصل بالمورّد" : "Call supplier"}
                  >
                    <Phone aria-hidden="true" />
                  </a>
                ) : null}
              </div>
              {supplier?.email ? (
                <a className="sc-od-email" href={`mailto:${supplier.email}`} title={supplier.email}>
                  <bdi>{supplier.email}</bdi>
                </a>
              ) : null}
            </RecordCard>
            <RecordCard title={ar ? "تفاصيل الأمر" : "Order details"}>
              <RecordFacts
                facts={[
                  [
                    t("Expected delivery"),
                    <span key="expected" className={overdue ? "sc-bad" : undefined}>
                      {po.expectedAt ? formatDateTime(po.expectedAt, lang) : "—"}
                      {overdue ? ` · ${t("Overdue")}` : ""}
                    </span>,
                  ],
                  [t("Store / Warehouse"), <bdi key="place">{po.locationName}</bdi>],
                  [
                    t("Currency / FX"),
                    <bdi key="fx" dir="ltr">
                      {po.currency} · {po.exchangeRate.toLocaleString("en-US")}
                    </bdi>,
                  ],
                  [t("Created date"), formatDate(po.createdAt, lang)],
                  [t("Approved date"), po.approvedAt ? formatDate(po.approvedAt, lang) : "—"],
                  [t("Issued date"), po.orderedAt ? formatDate(po.orderedAt, lang) : "—"],
                ]}
              />
            </RecordCard>
            <RecordTimeline title={t("PO timeline")} events={events} />
          </div>
        </div>
      </RecordPage>
      {asking ? (
        <ReasonDialog
          title={
            asking === "reject"
              ? ar
                ? `رفض ${po.poNumber}`
                : `Reject ${po.poNumber}`
              : ar
                ? `إلغاء ${po.poNumber}`
                : `Cancel ${po.poNumber}`
          }
          confirmLabel={t(asking === "reject" ? "Reject" : "Cancel PO")}
          busy={saving}
          onClose={() => setAsking(null)}
          onConfirm={(reason) => void runLifecycle(asking, reason)}
        />
      ) : null}
    </>
  );
}
