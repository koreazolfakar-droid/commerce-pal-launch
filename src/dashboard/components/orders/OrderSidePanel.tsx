import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { OrderDeliveryLocation } from "@/dashboard/components/orders/OrderDeliveryLocation";
import { downloadDashboardOrderInvoice } from "@/dashboard/components/orders/OrderDeviceDetails";
import { StatusBadge } from "@/dashboard/components/orders/OrderListPresentation";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Thumb from "@/dashboard/components/page/Thumb";
import {
  countPreviousCustomerOrders,
  getDashboardOrder,
  isPosOrder,
  nextOrderStatus,
  ORDER_MUTATION_ERROR_MESSAGES,
  orderMutationErrorMessage,
  orderStatusLabel,
  paymentStatusLabel,
  updateDashboardOrderPaymentStatus,
  updateDashboardOrderStatus,
  type DashboardOrderDetail,
  type DashboardOrderStatus,
} from "@/dashboard/data/orders";
import { useLanguage } from "@/dashboard/i18n";
import { formatDateTime, formatDayMonth, formatMoney, formatTime } from "@/dashboard/lib/format";
import {
  customerNameLabel,
  orderSourceLabel,
  paymentMethodLabel,
} from "@/dashboard/lib/orderLabels";
import { toast } from "@/dashboard/lib/toast";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import {
  ChevronDown,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  MessageCircle,
  Phone,
  ReceiptText,
  RefreshCw,
  ScanBarcode,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const NEXT_STEP: Partial<Record<DashboardOrderStatus, string>> = {
  confirmed: "Confirm order",
  processing: "Start processing",
  ready: "Mark ready",
  out_for_delivery: "Out for delivery",
  delivered: "Mark delivered",
  done: "Mark DONE",
};

/** "3 طلبات قبل" / "3 earlier orders", or nothing for a first order. */
function earlierOrders(count: number | null, ar: boolean) {
  if (!count) return "";
  if (!ar) return `${count} earlier ${count === 1 ? "order" : "orders"}`;
  if (count === 1) return "طلب قبل";
  if (count === 2) return "طلبين قبل";
  return `${count} ${count <= 10 ? "طلبات" : "طلب"} قبل`;
}

/**
 * The chosen order beside the list on wide screens: who ordered, what, the
 * totals, and the next step. Changes go through the same version-checked
 * functions as the order page, where everything else (devices, warranty,
 * delivery fee, refunds) stays.
 */
export default function OrderSidePanel({
  orderId,
  /** Bumped by the list when orders changed on the server. */
  refreshKey,
  onOpenFull,
  onOpenMessages,
  onChanged,
}: {
  orderId: string;
  refreshKey: number;
  onOpenFull: (orderId: string) => void;
  onOpenMessages: (customerId: string) => void;
  onChanged: () => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [order, setOrder] = useState<DashboardOrderDetail | null>(null);
  const [earlier, setEarlier] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState<"cancel" | "paid" | null>(null);
  const requestVersion = useRef(0);
  const currentOrderId = useRef(orderId);
  currentOrderId.current = orderId;
  const savingOrder = useRef<string | null>(null);

  const load = useCallback(async () => {
    // A refresh must not replace the result of a change that is being saved.
    if (savingOrder.current === orderId) return;
    const request = ++requestVersion.current;
    setLoading(true);
    setError("");
    setOrder((current) => (current?.id === orderId ? current : null));
    try {
      const next = await getDashboardOrder(orderId);
      if (request !== requestVersion.current) return;
      setOrder(next);
      if (!next) setError("Order not found.");
      else
        void countPreviousCustomerOrders(next)
          .then((count) => request === requestVersion.current && setEarlier(count))
          .catch(() => undefined);
    } catch (cause) {
      if (request !== requestVersion.current) return;
      setError(cause instanceof Error ? cause.message : "Unable to load order.");
    } finally {
      if (request === requestVersion.current) setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    setEarlier(null);
    setConfirming(null);
  }, [orderId]);
  useEffect(() => {
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load, refreshKey]);

  const save = async (
    change: (current: DashboardOrderDetail) => Promise<DashboardOrderDetail | null>,
    done: string,
    failed: string,
  ) => {
    if (!order || savingOrder.current) return;
    savingOrder.current = order.id;
    requestVersion.current += 1;
    setLoading(false);
    setSaving(true);
    try {
      const next = await change(order);
      toast.success(done);
      onChanged();
      if (currentOrderId.current === order.id) setOrder(next);
    } catch (cause) {
      toast.error(orderMutationErrorMessage(cause, ar ? "ar" : "en", failed));
      savingOrder.current = null;
      // Someone else may have changed the order: show what is saved now.
      if (currentOrderId.current === order.id) void load();
    } finally {
      savingOrder.current = null;
      setSaving(false);
      setConfirming(null);
    }
  };

  const changeStatus = (status: DashboardOrderStatus) =>
    save(
      (current) => updateDashboardOrderStatus(current.id, status, current.version),
      ar
        ? `صارت حالة الطلب \u200e#${order?.publicOrderNumber}: ${t(orderStatusLabel(status))}.`
        : `Order #${order?.publicOrderNumber} marked ${orderStatusLabel(status)}.`,
      "Order status update failed.",
    );
  const markPaid = () =>
    save(
      (current) => updateDashboardOrderPaymentStatus(current.id, "paid", current.version),
      ar ? `صارت حالة الدفع: ${t("Paid")}.` : "Payment status changed to Paid.",
      "Payment status update failed.",
    );

  if (!order) {
    return (
      <aside className="sc-box sc-side" aria-label={t("Order details")} aria-busy={loading}>
        {error ? (
          <div className="sc-side-body" role="alert">
            <p className="sc-side-title">{t("Order could not be loaded.")}</p>
            <p className="sc-muted">{error}</p>
            <button type="button" className="sc-btn mt-3" onClick={() => void load()}>
              <RefreshCw aria-hidden="true" /> {t("Retry")}
            </button>
          </div>
        ) : (
          <div className="sc-side-body" role="status">
            <span className="sr-only">{t("Loading order details…")}</span>
            <div aria-hidden="true" className="animate-pulse space-y-3">
              <div className="h-5 w-40 rounded bg-muted" />
              <div className="h-10 rounded bg-muted" />
              <div className="h-24 rounded bg-muted" />
              <div className="h-10 rounded bg-muted" />
            </div>
          </div>
        )}
      </aside>
    );
  }

  const money = (value: number) => formatMoney(value, order.currency || "USD");
  const next = nextOrderStatus(order.status);
  const needsPayment = next === "done" && order.paymentStatus === "unpaid";
  const posOrder = isPosOrder(order);
  const busy = saving || loading;
  const canCancel = ["new", "confirmed", "processing", "ready", "out_for_delivery"].includes(
    order.status,
  );
  const canInvoice = order.status === "delivered" || order.status === "done";
  const invoiceHint = ar
    ? "الفاتورة بتصير جاهزة بعد توصيل الطلب."
    : "The invoice is ready once the order is delivered.";
  const waitingDevices = order.items.some((item) =>
    item.serials.some((serial) => !serial.verifiedAt && !serial.releasedAt),
  );
  const name = customerNameLabel(order.customerName, lang) || t("Unnamed customer");
  const unpaid = order.paymentStatus === "unpaid";

  return (
    <aside
      className="sc-box sc-side"
      aria-label={
        ar ? `تفاصيل الطلب #${order.publicOrderNumber}` : `Order #${order.publicOrderNumber}`
      }
      aria-busy={busy}
    >
      <div className="sc-side-head">
        <div>
          <h2 className="sc-side-title">
            <bdi dir="ltr">#{order.publicOrderNumber}</bdi>
          </h2>
          <span className="sc-sub-line">
            <time dateTime={order.createdAt} title={formatDateTime(order.createdAt, lang)}>
              {formatDayMonth(order.createdAt, lang)}
              {ar ? "، " : ", "}
              {formatTime(order.createdAt, lang)}
            </time>{" "}
            · {ar ? "من " : ""}
            {orderSourceLabel(order.source, lang)}
          </span>
        </div>
        <StatusBadge status={orderStatusLabel(order.status)} />
      </div>

      <div className="sc-side-body">
        <div className="sc-side-row">
          <span className="sc-avatar" aria-hidden="true">
            {name.trim().charAt(0).toUpperCase() || "#"}
          </span>
          <div className="grow">
            <span className="sc-one-line sc-strong">
              <bdi>{name}</bdi>
            </span>
            <span className="sc-sub-line">
              {order.customerPhone ? <bdi dir="ltr">{order.customerPhone}</bdi> : null}
              {order.customerPhone && earlier ? " · " : null}
              {earlierOrders(earlier, ar)}
            </span>
          </div>
          {order.customerUserId ? (
            <button
              type="button"
              className="sc-btn is-icon"
              aria-label={ar ? "فتح محادثة العميل" : "Open the customer's chat"}
              title={ar ? "فتح محادثة العميل" : "Open the customer's chat"}
              onClick={() => onOpenMessages(order.customerUserId!)}
            >
              <MessageCircle aria-hidden="true" />
            </button>
          ) : order.customerPhone ? (
            <a
              className="sc-btn is-icon"
              href={`tel:${order.customerPhone}`}
              aria-label={t("Call customer")}
              title={t("Call customer")}
            >
              <Phone aria-hidden="true" />
            </a>
          ) : null}
        </div>

        <h3 className="sc-side-label">{t("Products")}</h3>
        {order.items.length ? (
          <ul>
            {order.items.map((item) => (
              <li key={item.id} className="sc-side-row py-1.5">
                <Thumb src={item.imageUrl} size={40} />
                <div className="grow">
                  <span className="sc-one-line sc-strong" dir="auto" title={item.title}>
                    {item.title}
                  </span>
                  <span className="sc-sub-line">
                    {item.quantity} ×{" "}
                    {shownVariantTitle(item.variantTitle) ? <bdi>{item.variantTitle}</bdi> : null}
                    {shownVariantTitle(item.variantTitle) && item.quantity > 1 ? " · " : null}
                    {item.quantity > 1 || !shownVariantTitle(item.variantTitle) ? (
                      <bdi dir="ltr">{money(item.unitPrice)}</bdi>
                    ) : null}
                  </span>
                </div>
                <bdi dir="ltr" className="sc-strong">
                  {money(item.lineTotal)}
                </bdi>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sc-muted">{t("No order items found.")}</p>
        )}

        <div className="sc-sums">
          <div>
            <span>{t("Subtotal")}</span>
            <bdi dir="ltr">{money(order.subtotal)}</bdi>
          </div>
          <div>
            <span>{t("Delivery")}</span>
            <bdi>
              {order.shippingTotal > 0
                ? money(order.shippingTotal)
                : order.deliveryType === "pending"
                  ? ar
                    ? "لسا ما تحدّد"
                    : "Not set yet"
                  : ar
                    ? "مجاني"
                    : "Free"}
            </bdi>
          </div>
          {order.discountTotal > 0 ? (
            <div>
              <span>{t("Discount")}</span>
              <bdi dir="ltr">-{money(order.discountTotal)}</bdi>
            </div>
          ) : null}
          <div className="is-total">
            <span>{ar ? "المجموع" : "Total"}</span>
            <bdi dir="ltr">{money(order.total)}</bdi>
          </div>
        </div>

        <div
          className="sc-notice mt-2.5"
          data-tone={unpaid ? undefined : order.paymentStatus === "paid" ? "good" : "neutral"}
        >
          <CreditCard aria-hidden="true" />
          <span className="grow">
            {t(paymentStatusLabel(order.paymentStatus))} ·{" "}
            {paymentMethodLabel(order.paymentMethod, lang)}
          </span>
          {unpaid && !posOrder && order.status !== "cancelled" ? (
            <button
              type="button"
              className="sc-link"
              disabled={busy}
              onClick={() => setConfirming("paid")}
            >
              {ar ? "سجّل دفعة" : "Record payment"}
            </button>
          ) : null}
        </div>
        {posOrder ? (
          <p className="sc-sub-line mt-1.5">
            {ORDER_MUTATION_ERROR_MESSAGES.pos_order_locked[ar ? "ar" : "en"]}
          </p>
        ) : null}
        {waitingDevices ? (
          <div className="sc-notice mt-2" data-tone="neutral">
            <ScanBarcode aria-hidden="true" />
            <span className="grow">
              {ar ? "بدها فحص IMEI أو الرقم التسلسلي" : "An IMEI or serial number needs checking"}
            </span>
            <button type="button" className="sc-link" onClick={() => onOpenFull(order.id)}>
              {ar ? "افحص" : "Check"}
            </button>
          </div>
        ) : null}
        {needsPayment && !posOrder ? (
          <p className="sc-sub-line mt-2" id="sc-side-done-hint">
            {t("Mark the payment as paid before completing this order.")}
          </p>
        ) : null}

        <div className="sc-side-row mt-3.5 !gap-2">
          {next ? (
            <button
              type="button"
              className="sc-btn is-primary is-tall is-wide"
              disabled={busy || needsPayment}
              aria-describedby={needsPayment && !posOrder ? "sc-side-done-hint" : undefined}
              onClick={() => void changeStatus(next)}
            >
              {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {t(NEXT_STEP[next] ?? orderStatusLabel(next))}
            </button>
          ) : (
            <button
              type="button"
              className="sc-btn is-tall is-wide"
              onClick={() => onOpenFull(order.id)}
            >
              {t("Open full order")}
            </button>
          )}
          <button
            type="button"
            className="sc-btn is-tall"
            data-off={!canInvoice || undefined}
            title={canInvoice ? undefined : invoiceHint}
            onClick={() => {
              if (!canInvoice) {
                toast.info(invoiceHint);
                return;
              }
              void downloadDashboardOrderInvoice(order, ar ? "ar" : "en").catch((cause: unknown) =>
                toast.error(
                  cause instanceof Error
                    ? cause.message
                    : ar
                      ? "تعذّر تنزيل الفاتورة."
                      : "Invoice download failed.",
                ),
              );
            }}
          >
            <ReceiptText aria-hidden="true" />
            {ar ? "فاتورة" : "Invoice"}
          </button>
          <MoreMenu
            up
            label={ar ? "إجراءات أكثر للطلب" : "More order actions"}
            triggerClassName="sc-btn is-tall is-icon"
            items={[
              {
                key: "open",
                label: t("Open full order"),
                icon: ExternalLink,
                onSelect: () => onOpenFull(order.id),
              },
              {
                key: "copy",
                label: t("Copy order #"),
                icon: Copy,
                onSelect: () => {
                  navigator.clipboard
                    .writeText(order.publicOrderNumber)
                    .then(() => toast.success(`Order #${order.publicOrderNumber} copied.`))
                    .catch(() => toast.error("Unable to copy order number."));
                },
              },
              order.customerPhone
                ? {
                    key: "call",
                    label: t("Call customer"),
                    icon: Phone,
                    href: `tel:${order.customerPhone}`,
                  }
                : null,
              canCancel && {
                key: "cancel",
                label: t("Cancel order"),
                icon: X,
                danger: true,
                disabled: busy,
                onSelect: () => setConfirming("cancel"),
              },
            ]}
          />
        </div>

        <details className="sc-fold mt-2">
          <summary>
            {order.notes
              ? ar
                ? "العنوان والملاحظات"
                : "Address and notes"
              : ar
                ? "عنوان التوصيل"
                : "Delivery address"}
            <ChevronDown aria-hidden="true" />
          </summary>
          <p dir="auto">
            {[order.deliveryAddress, order.city].filter(Boolean).join(", ") ||
              t("No delivery address provided.")}
          </p>
          {order.notes ? (
            <p className="sc-muted mt-1 whitespace-pre-wrap" dir="auto">
              {order.notes}
            </p>
          ) : null}
          <div className="mt-2">
            <OrderDeliveryLocation value={order.deliveryLocation} compact />
          </div>
        </details>
      </div>

      <DashboardConfirmDialog
        open={confirming === "cancel"}
        title={ar ? "إلغاء الطلب؟" : "Cancel order?"}
        description={
          ar
            ? `سيتم إلغاء الطلب #${order.publicOrderNumber} وإعادة الكميات المحجوزة إلى المخزون. لا يمكن التراجع عن الإلغاء.`
            : `Cancel order #${order.publicOrderNumber} and return its reserved quantities to stock. This cannot be undone.`
        }
        confirmLabel={t("Cancel order")}
        pendingLabel={ar ? "جارٍ الإلغاء…" : "Cancelling…"}
        destructive
        pending={saving}
        onClose={() => setConfirming(null)}
        onConfirm={() => void changeStatus("cancelled")}
      />
      <DashboardConfirmDialog
        open={confirming === "paid"}
        title={ar ? "تسجيل الدفعة؟" : "Record the payment?"}
        description={
          ar
            ? `رح يتسجّل المبلغ كامل (${money(order.total)}) كمدفوع للطلب #${order.publicOrderNumber}.`
            : `The full amount (${money(order.total)}) of order #${order.publicOrderNumber} will be marked as paid.`
        }
        confirmLabel={ar ? "سجّل الدفعة" : "Record payment"}
        pending={saving}
        onClose={() => setConfirming(null)}
        onConfirm={() => void markPaid()}
      />
    </aside>
  );
}
