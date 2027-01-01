import {
  customerNameLabel,
  earlierOrders,
  orderSourceLabel,
  paymentMethodLabel,
} from "@/dashboard/lib/orderLabels";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import "@/dashboard/styles/order-detail.css";
import { downloadDashboardOrderInvoice, OrderDeviceDetails } from "@/dashboard/components/orders/OrderDeviceDetails";
import { StatusBadge } from "@/dashboard/components/orders/OrderListPresentation";
import RecordPage, { RecordCard, RecordSkeleton } from "@/dashboard/components/orders/RecordPage";
import Thumb from "@/dashboard/components/page/Thumb";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { formatDateTime, formatDayMonth, formatMoney, formatTime } from "@/dashboard/lib/format";
import { OrderDeliveryLocation } from "@/dashboard/components/orders/OrderDeliveryLocation";
import { useLanguage } from "@/dashboard/i18n";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CreditCard,
  FileDown,
  Loader2,
  Lock,
  MessageCircle,
  Phone,
  RefreshCw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import { Link, useLocation } from "wouter";
import {
  countPreviousCustomerOrders,
  getDashboardOrder,
  isPosOrder,
  nextOrderStatus,
  ORDER_MUTATION_ERROR_MESSAGES,
  orderMutationErrorMessage,
  orderStatusLabel,
  paymentStatusLabel,
  updateDashboardOrderDelivery,
  updateDashboardOrderPaymentStatus,
  updateDashboardOrderStatus,
  type DashboardDeliveryType,
  type DashboardOrderDetail,
  type DashboardOrderStatus,
  type DashboardPaymentStatus,
} from "@/dashboard/data/orders";

const ORDER_FLOW = [
  "new",
  "confirmed",
  "processing",
  "ready",
  "out_for_delivery",
  "delivered",
  "done",
] as const satisfies readonly DashboardOrderStatus[];

/** The seven stages as one strip; phones show them as a bar with the words above it. */
function OrderProgress({ order }: { order: DashboardOrderDetail }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const orderIndex = ORDER_FLOW.indexOf(order.status as (typeof ORDER_FLOW)[number]);
  const next = nextOrderStatus(order.status);
  return (
    <div className="sc-od-progress">
      <p aria-live="polite">
        <strong>{t(orderStatusLabel(order.status))}</strong>{" "}
        {ar
          ? `· المرحلة ${orderIndex + 1} من ${ORDER_FLOW.length}`
          : `· Step ${orderIndex + 1} of ${ORDER_FLOW.length}`}
        {next ? ` ${ar ? "· التالي:" : "· Next:"} ${t(orderStatusLabel(next))}` : null}
      </p>
      <ol aria-label={ar ? "مراحل الطلب" : "Order stages"}>
        {ORDER_FLOW.map((step, stepIndex) => {
          const state =
            stepIndex < orderIndex || (stepIndex === orderIndex && step === "done")
              ? "done"
              : stepIndex === orderIndex
                ? "current"
                : "todo";
          return (
            <li
              key={step}
              data-state={state}
              aria-current={stepIndex === orderIndex ? "step" : undefined}
            >
              {state === "done" ? <Check aria-hidden="true" /> : null}
              <span>
                {t(orderStatusLabel(step))}
                {state === "done" ? (
                  <span className="sr-only">{ar ? " (مكتملة)" : " (completed)"}</span>
                ) : null}
              </span>
              {stepIndex < ORDER_FLOW.length - 1 ? (
                <ChevronRight className="sc-stage-arrow dashboard-directional" aria-hidden="true" />
              ) : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

type OrderEvent = { key: string; at: string; text: string; detail?: string };

/** What is known to have happened to the order, newest first. */
function orderEvents(order: DashboardOrderDetail, ar: boolean): OrderEvent[] {
  const version = `${ar ? "الإصدار" : "Version"} ${order.version}`;
  const changed = Date.parse(order.updatedAt) - Date.parse(order.createdAt) > 1000;
  const source = orderSourceLabel(order.source, ar ? "ar" : "en");
  const events: OrderEvent[] = [
    {
      key: "placed",
      at: order.createdAt,
      text: ar ? "انطلب الطلب" : "Order placed",
      detail: changed ? source : `${source} · ${version}`,
    },
  ];
  if (order.completedAt)
    events.push({
      key: "completed",
      at: order.completedAt,
      text: ar ? "اكتمل الطلب" : "Order completed",
    });
  for (const item of order.items) {
    for (const serial of item.serials) {
      const detail = [item.title, serial.imei1 || serial.serialNumber].filter(Boolean).join(" · ");
      if (serial.verifiedAt)
        events.push({
          key: `${serial.id}-verified`,
          at: serial.verifiedAt,
          text: ar ? "انفحص الجهاز" : "Device verified",
          detail,
        });
      if (serial.cancellationReturnAt)
        events.push({
          key: `${serial.id}-received`,
          at: serial.cancellationReturnAt,
          text: ar ? "رجع الجهاز قبل الإلغاء" : "Device received for cancellation",
          detail,
        });
      if (serial.releasedAt)
        events.push({
          key: `${serial.id}-released`,
          at: serial.releasedAt,
          text:
            serial.releaseReason === "customer_return"
              ? ar
                ? "رجع الجهاز من العميل"
                : "Device returned"
              : ar
                ? "انلغى حجز الجهاز"
                : "Reservation released",
          detail,
        });
    }
  }
  if (changed)
    events.push({
      key: "updated",
      at: order.updatedAt,
      text: ar ? "آخر تعديل" : "Last change",
      detail: version,
    });
  return events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

function paymentStatusOptions(status: DashboardPaymentStatus): DashboardPaymentStatus[] {
  if (status === "unpaid") return ["unpaid", "paid"];
  if (status === "paid") return ["paid", "partially_refunded", "refunded"];
  if (status === "partially_refunded") return ["partially_refunded", "refunded"];
  return ["refunded"];
}

export default function OrderDetailPage({ id }: { id: string }) {
  const { t, lang } = useLanguage();
  const [, navigate] = useLocation();
  const [order, setOrder] = useState<DashboardOrderDetail | null>(null);
  useDashboardRecordLabel(order ? `#${order.publicOrderNumber}` : null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [earlier, setEarlier] = useState<number | null>(null);
  const mutationOrderId = useRef<string | null>(null);
  const mounted = useRef(true);
  const [error, setError] = useState("");
  const [deliveryType, setDeliveryType] =
    useState<Exclude<DashboardDeliveryType, "pending">>("free");
  const [deliveryFee, setDeliveryFee] = useState("0");
  const requestVersion = useRef(0);
  const currentOrderId = useRef(id);
  currentOrderId.current = id;

  const deliveryTyped = useRef(false);
  const load = useCallback(async () => {
    // A refresh must not replace the result of a pending version-checked mutation.
    if (mutationOrderId.current === id) return;
    const request = ++requestVersion.current;
    setLoading(true);
    setOrder((current) => (current?.id === id ? current : null));
    setError("");
    try {
      const next = await getDashboardOrder(id);
      if (request !== requestVersion.current || currentOrderId.current !== id) return;
      setOrder(next);
      // A fee typed but not saved yet survives a refresh of the same order.
      if (next && !deliveryTyped.current) {
        setDeliveryType(next.deliveryType === "paid" ? "paid" : "free");
        setDeliveryFee(String(next.shippingTotal));
      }
    } catch (cause) {
      if (request !== requestVersion.current || currentOrderId.current !== id) return;
      setError(cause instanceof Error ? cause.message : "Unable to load order.");
    } finally {
      if (request === requestVersion.current && currentOrderId.current === id) {
        setLoading(false);
      }
    }
  }, [id]);

  useEffect(() => {
    mounted.current = true;
    deliveryTyped.current = false;
    setCancelOrderId(null);
    void load();
    return () => {
      // Ignore an older order response when navigating or unmounting.
      mounted.current = false;
      requestVersion.current += 1;
    };
  }, [load]);

  // "2 earlier orders" beside the customer; the page works without it.
  const customerUserId = order?.id === id ? order.customerUserId : null;
  const placedAt = order?.id === id ? order.createdAt : "";
  useEffect(() => {
    setEarlier(null);
    setConfirmPaid(false);
    if (!customerUserId) return;
    let current = true;
    void countPreviousCustomerOrders({ id, customerUserId, createdAt: placedAt })
      .then((count) => current && setEarlier(count))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [id, customerUserId, placedAt]);

  const nextStatus = useMemo(
    () => (order?.id === id ? nextOrderStatus(order.status) : null),
    [order, id],
  );

  const changeStatus = async (status: DashboardOrderStatus) => {
    if (!order || saving || loading || mutationOrderId.current) return;
    mutationOrderId.current = order.id;
    const mutationRequest = ++requestVersion.current;
    setLoading(false);
    setSaving(true);
    try {
      const next = await updateDashboardOrderStatus(order.id, status, order.version);
      if (currentOrderId.current !== order.id) return;
      if (!mounted.current) return;
      setOrder(next);
      if (status === "cancelled") setCancelOrderId(null);
      toast.success(
        lang === "ar"
          ? `صارت حالة الطلب \u200e#${order.publicOrderNumber}: ${t(orderStatusLabel(status))}.`
          : `Order #${order.publicOrderNumber} marked ${orderStatusLabel(status)}.`,
      );
    } catch (cause) {
      if (!mounted.current || currentOrderId.current !== order.id) return;
      toast.error(cause instanceof Error ? cause.message : "Order status update failed.");
    } finally {
      mutationOrderId.current = null;
      if (mounted.current) {
        setSaving(false);
        if (currentOrderId.current === order.id) {
          if (requestVersion.current !== mutationRequest) void load();
          else setLoading(false);
        }
      }
    }
  };

  const changePayment = async (status: DashboardPaymentStatus) => {
    if (!order || saving || loading || mutationOrderId.current || status === order.paymentStatus) return;
    mutationOrderId.current = order.id;
    const mutationRequest = ++requestVersion.current;
    setLoading(false);
    setSaving(true);
    try {
      const next = await updateDashboardOrderPaymentStatus(order.id, status, order.version);
      if (currentOrderId.current !== order.id) return;
      if (!mounted.current) return;
      setOrder(next);
      toast.success(
        lang === "ar"
          ? `صارت حالة الدفع: ${t(paymentStatusLabel(status))}.`
          : `Payment status changed to ${paymentStatusLabel(status)}.`,
      );
    } catch (cause) {
      if (!mounted.current || currentOrderId.current !== order.id) return;
      toast.error(
        orderMutationErrorMessage(cause, lang === "ar" ? "ar" : "en", "Payment status update failed."),
      );
    } finally {
      mutationOrderId.current = null;
      if (mounted.current) {
        setSaving(false);
        if (currentOrderId.current === order.id) {
          if (requestVersion.current !== mutationRequest) void load();
          else setLoading(false);
        }
      }
    }
  };

  const changeDelivery = async () => {
    if (!order || saving || loading || mutationOrderId.current) return;
    if (deliveryType === "paid" && !deliveryFee.trim()) {
      toast.error(lang === "ar" ? "أدخل رسوم التوصيل." : "Enter a delivery fee.");
      return;
    }
    const fee = deliveryType === "free" ? 0 : Number(deliveryFee);
    if (!Number.isFinite(fee) || fee < 0 || fee > 10000) {
      toast.error("Delivery fee must be between 0 and 10000.");
      return;
    }

    if (deliveryType === order.deliveryType && fee === order.shippingTotal) return;
    mutationOrderId.current = order.id;
    const mutationRequest = ++requestVersion.current;
    setLoading(false);
    setSaving(true);
    try {
      const next = await updateDashboardOrderDelivery(order.id, deliveryType, fee, order.version);
      if (currentOrderId.current !== order.id) return;
      if (!mounted.current) return;
      setOrder(next);
      if (next) {
        setDeliveryType(next.deliveryType === "paid" ? "paid" : "free");
        setDeliveryFee(String(next.shippingTotal));
      }
      toast.success(deliveryType === "free" ? "Free delivery applied." : "Delivery fee updated.");
    } catch (cause) {
      if (!mounted.current || currentOrderId.current !== order.id) return;
      toast.error(
        orderMutationErrorMessage(cause, lang === "ar" ? "ar" : "en", "Delivery update failed."),
      );
    } finally {
      mutationOrderId.current = null;
      if (mounted.current) {
        setSaving(false);
        if (currentOrderId.current === order.id) {
          if (requestVersion.current !== mutationRequest) void load();
          else setLoading(false);
        }
      }
    }
  };

  const ar = lang === "ar";
  const backToOrders = () => navigate(dashboardListHref("/dashboard/orders"));
  const frame = {
    title: order?.id === id ? <bdi dir="ltr">#{order.publicOrderNumber}</bdi> : null,
    word: ar ? "الطلب" : "Order",
    onBack: backToOrders,
    backLabel: t("Back to orders"),
  };

  if (loading && (!order || order.id !== id)) {
    return (
      <RecordPage {...frame} busy>
        <RecordSkeleton label={t("Loading order details…")} />
      </RecordPage>
    );
  }

  if (error && (!order || order.id !== id)) {
    const notFound = error.includes("not found");
    return (
      <RecordPage {...frame}>
        <div className="sc-box sc-empty" role="alert">
          <div>
            <h2 className="sc-side-title">
              {notFound ? t("Order not found.") : t("Order could not be loaded.")}
            </h2>
            <p>{localizeMessage(error)}</p>
          </div>
          <div className="sc-side-row">
            <button type="button" onClick={backToOrders} className="sc-btn">
              {t("Back to orders")}
            </button>
            <button type="button" onClick={() => void load()} className="sc-btn is-primary">
              <RefreshCw aria-hidden="true" /> {t("Retry")}
            </button>
          </div>
        </div>
      </RecordPage>
    );
  }

  if (!order || order.id !== id) {
    return (
      <RecordPage {...frame}>
        <div className="sc-box sc-empty">
          <div>
            <h2 className="sc-side-title">{t("Order not found.")}</h2>
            <p>
              {ar
                ? "ربما حُذف هذا الطلب أو أن الرابط غير صحيح. ابحث عنه في قائمة الطلبات."
                : "It may have been removed, or the link is wrong. Look it up in the orders list."}
            </p>
          </div>
          <button type="button" onClick={backToOrders} className="sc-btn is-primary">
            {t("Back to orders")}
          </button>
        </div>
      </RecordPage>
    );
  }

  const canCancel = ["new", "confirmed", "processing", "ready", "out_for_delivery"].includes(
    order.status,
  );
  // POS sales change money only through a return on their POS invoice (database guard
  // pos_order_locked), so payment and delivery stay read-only here.
  const posOrder = isPosOrder(order);
  const posLockedNote = ORDER_MUTATION_ERROR_MESSAGES.pos_order_locked[ar ? "ar" : "en"];
  const canEditDelivery =
    !posOrder &&
    order.paymentStatus === "unpaid" &&
    !["delivered", "done", "cancelled"].includes(order.status);
  const canAdvanceStatus = nextStatus !== "done" || order.paymentStatus !== "unpaid";
  const allowedPaymentStatuses = paymentStatusOptions(order.paymentStatus);
  const deliveryChanged = deliveryType !== order.deliveryType ||
    (deliveryType === "free" ? 0 : Number(deliveryFee)) !== order.shippingTotal;
  deliveryTyped.current = deliveryChanged;
  const money = (value: number) => formatMoney(value, order.currency || "USD");
  const canDownloadInvoice = order.status === "delivered" || order.status === "done";
  const unitCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const itemSummary = ar
    ? `${order.items.length} ${order.items.length === 1 ? "صنف" : "أصناف"} · ${unitCount} ${unitCount === 1 ? "قطعة" : "قطع"}`
    : `${order.items.length} line item${order.items.length === 1 ? "" : "s"} · ${unitCount} unit${unitCount === 1 ? "" : "s"}`;
  const busy = saving || loading;
  const unpaid = order.paymentStatus === "unpaid";
  const canRecordPayment = unpaid && !posOrder && order.status !== "cancelled";
  const name = customerNameLabel(order.customerName, lang) || t("Unnamed customer");
  const chatLabel = ar ? "فتح محادثة العميل" : "Open the customer's chat";
  const openChat = () =>
    navigate(`/dashboard/messages?customer=${encodeURIComponent(order.customerUserId ?? "")}`);
  const deliveryTypeText =
    order.deliveryType === "free"
      ? t("Free Delivery")
      : order.deliveryType === "paid"
        ? t("Paid Delivery")
        : ar
          ? "لسا ما تحدّد"
          : "Not set yet";
  const recordPayment = (
    <button
      type="button"
      className="sc-link"
      disabled={busy}
      onClick={() => setConfirmPaid(true)}
    >
      {ar ? "سجّل دفعة" : "Record payment"}
    </button>
  );

  return (
    <RecordPage
      {...frame}
      busy={busy}
      pills={
        <>
          <StatusBadge status={orderStatusLabel(order.status)} />
          <StatusBadge status={paymentStatusLabel(order.paymentStatus)} />
        </>
      }
      meta={
        <time dateTime={order.createdAt} title={formatDateTime(order.createdAt, lang)}>
          {formatDayMonth(order.createdAt, lang)}
          {ar ? "، " : ", "}
          {formatTime(order.createdAt, lang)} · {ar ? "من " : ""}
          {orderSourceLabel(order.source, lang)}
        </time>
      }
      menuLabel={ar ? "إجراءات أكثر للطلب" : "More order actions"}
      menu={[
        {
          key: "refresh",
          label: t("Refresh"),
          icon: RefreshCw,
          disabled: busy,
          onSelect: () => void load(),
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
          onSelect: () => setCancelOrderId(order.id),
        },
      ]}
      actions={
        canDownloadInvoice || nextStatus ? (
          <>
            {canDownloadInvoice ? (
              <button
                type="button"
                className="sc-btn"
                onClick={() =>
                  void downloadDashboardOrderInvoice(order, lang === "ar" ? "ar" : "en").catch(
                    (cause: unknown) =>
                      toast.error(
                        cause instanceof Error
                          ? cause.message
                          : ar
                            ? "تعذّر تنزيل الفاتورة."
                            : "Invoice download failed.",
                      ),
                  )
                }
              >
                <FileDown aria-hidden="true" />
                {ar ? "تنزيل الفاتورة" : "Download invoice"}
              </button>
            ) : null}
            {nextStatus ? (
              <button
                type="button"
                onClick={() => void changeStatus(nextStatus)}
                disabled={saving || loading || !canAdvanceStatus}
                title={
                  !canAdvanceStatus
                    ? t("Mark the payment as paid before completing this order.")
                    : undefined
                }
                aria-describedby={!canAdvanceStatus ? "sc-od-done-hint" : undefined}
                className="sc-btn is-primary"
              >
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {nextStatus === "confirmed"
                  ? t("Confirm order")
                  : nextStatus === "processing"
                    ? t("Start processing")
                    : nextStatus === "ready"
                      ? t("Mark ready")
                      : nextStatus === "out_for_delivery"
                        ? t("Out for delivery")
                        : nextStatus === "delivered"
                          ? t("Mark delivered")
                          : t("Mark DONE")}
              </button>
            ) : null}
          </>
        ) : null
      }
    >
      {order.status === "cancelled" ? (
        <div className="sc-notice" data-tone="bad">
          <X aria-hidden="true" />
          <span className="grow">
            {ar
              ? "أُلغي هذا الطلب وأُعيدت كمياته المحجوزة إلى المخزون."
              : "This order was cancelled and its reserved stock was returned."}
          </span>
        </div>
      ) : (
        <OrderProgress order={order} />
      )}
      {!canAdvanceStatus ? (
        <div className="sc-notice">
          <CreditCard aria-hidden="true" />
          <span className="grow" id="sc-od-done-hint">
            {t("Mark the payment as paid before completing this order.")}
          </span>
          {canRecordPayment ? recordPayment : null}
        </div>
      ) : null}
      {error ? (
        <div className="sc-notice" role="status">
          <span className="grow">
            {t("Last refresh warning:")} {localizeMessage(error)}
          </span>
          <button type="button" className="sc-link" disabled={busy} onClick={() => void load()}>
            {t("Retry")}
          </button>
        </div>
      ) : null}

      <div className="sc-od-grid">
        <RecordCard
          title={t("Products")}
          aside={<span className="sc-muted">{itemSummary}</span>}
          className="is-lines"
          flush
        >
          {order.items.length ? (
            <ul className="sc-od-lines">
              {order.items.map((item) => (
                <li key={item.id}>
                  <div className="sc-od-line">
                    <Thumb src={item.imageUrl} size={48} />
                    <div className="grow">
                      <span className="sc-od-line-title" dir="auto">
                        {item.productId ? (
                          <Link href={`/dashboard/products/${item.productId}`}>{item.title}</Link>
                        ) : (
                          item.title
                        )}
                      </span>
                      {shownVariantTitle(item.variantTitle) || item.sku ? (
                        <span className="sc-sub-line">
                          {shownVariantTitle(item.variantTitle) ? (
                            <bdi>{item.variantTitle}</bdi>
                          ) : null}
                          {shownVariantTitle(item.variantTitle) && item.sku ? " · " : null}
                          {item.sku ? <bdi dir="ltr">SKU {item.sku}</bdi> : null}
                        </span>
                      ) : null}
                    </div>
                    <bdi dir="ltr" className="sc-od-line-unit">
                      {item.quantity} × {money(item.unitPrice)}
                    </bdi>
                    <bdi dir="ltr" className="sc-od-line-total">
                      {money(item.lineTotal)}
                    </bdi>
                  </div>
                  <OrderDeviceDetails item={item} order={order} onSaved={load} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="sc-od-card-body sc-muted">{t("No order items found.")}</p>
          )}
          <div className="sc-od-totals">
            <div className="sc-sums">
              <div>
                <span>{t("Subtotal")}</span>
                <bdi dir="ltr">{money(order.subtotal)}</bdi>
              </div>
              <div>
                <span>{t("Delivery")}</span>
                <bdi>{order.shippingTotal > 0 ? money(order.shippingTotal) : deliveryTypeText}</bdi>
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
          </div>
        </RecordCard>

        <div className="sc-od-col">
          <RecordCard title={t("Customer")}>
            <div className="sc-side-row">
              <span className="sc-avatar" aria-hidden="true">
                {name.trim().charAt(0).toUpperCase() || "#"}
              </span>
              <div className="grow">
                <Link
                  href={`/dashboard/customers?search=${encodeURIComponent(order.customerPhone || order.customerEmail || order.customerName)}`}
                  className="sc-od-name sc-one-line"
                >
                  <bdi>{name}</bdi>
                </Link>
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
                  aria-label={chatLabel}
                  title={chatLabel}
                  onClick={openChat}
                >
                  <MessageCircle aria-hidden="true" />
                </button>
              ) : null}
              {order.customerPhone ? (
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
            {order.customerEmail ? (
              <a
                className="sc-od-email"
                href={`mailto:${order.customerEmail}`}
                title={order.customerEmail}
              >
                <bdi>{order.customerEmail}</bdi>
              </a>
            ) : null}
            <h3 className="sc-side-label">{ar ? "عنوان التوصيل" : "Delivery address"}</h3>
            <address className="sc-od-address">
              {order.deliveryAddress ? (
                <bdi>{order.deliveryAddress}</bdi>
              ) : (
                <span className="sc-muted">{t("No delivery address provided.")}</span>
              )}
              {order.city ? (
                <span className="sc-sub-line">
                  <bdi>{order.city}</bdi>
                </span>
              ) : null}
            </address>
            <OrderDeliveryLocation value={order.deliveryLocation} />
          </RecordCard>

          {order.notes || order.customerReference ? (
            <RecordCard title={t("Notes & reference")}>
              {order.notes ? (
                <p className="sc-od-notes">
                  <bdi>{order.notes}</bdi>
                </p>
              ) : null}
              {order.customerReference ? (
                <p className="sc-muted">
                  {t("Reference:")} <bdi>{order.customerReference}</bdi>
                </p>
              ) : null}
            </RecordCard>
          ) : null}

          <RecordCard title={t("Payment")}>
            <div
              className="sc-notice"
              data-tone={unpaid ? undefined : order.paymentStatus === "paid" ? "good" : "neutral"}
            >
              <CreditCard aria-hidden="true" />
              <span className="grow">
                {t(paymentStatusLabel(order.paymentStatus))} ·{" "}
                {paymentMethodLabel(order.paymentMethod, lang)}
              </span>
              {canRecordPayment ? recordPayment : null}
            </div>
            <label className="sc-od-field">
              <span>{t("Payment status")}</span>
              <span className="sc-od-select">
                <select
                  aria-label={t("Payment status")}
                  value={order.paymentStatus}
                  onChange={(event) =>
                    void changePayment(event.target.value as DashboardPaymentStatus)
                  }
                  disabled={saving || loading || posOrder}
                >
                  {allowedPaymentStatuses.map((value) => (
                    <option key={value} value={value}>
                      {t(paymentStatusLabel(value))}
                    </option>
                  ))}
                </select>
                <ChevronDown aria-hidden="true" />
              </span>
            </label>
            {posOrder ? (
              <div className="sc-od-note">
                <Lock aria-hidden="true" />
                {posLockedNote}
              </div>
            ) : null}
          </RecordCard>

          <RecordCard title={t("Delivery fee")}>
            {canEditDelivery ? (
              <>
                <div className="sc-od-fee">
                  <label className="sc-od-field">
                    <span>{ar ? "النوع" : "Type"}</span>
                    <span className="sc-od-select">
                      <select
                        value={deliveryType}
                        onChange={(event) =>
                          setDeliveryType(
                            event.target.value as Exclude<DashboardDeliveryType, "pending">,
                          )
                        }
                        disabled={saving || loading}
                      >
                        <option value="free">{t("Free Delivery")}</option>
                        <option value="paid">{t("Paid Delivery")}</option>
                      </select>
                      <ChevronDown aria-hidden="true" />
                    </span>
                  </label>
                  <label className="sc-od-field">
                    <span>{t("Fee")}</span>
                    <input
                      type="number"
                      min="0"
                      max="10000"
                      step="0.01"
                      inputMode="decimal"
                      dir="ltr"
                      value={deliveryType === "free" ? "0" : deliveryFee}
                      onChange={(event) => setDeliveryFee(event.target.value)}
                      disabled={saving || loading || deliveryType === "free"}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => void changeDelivery()}
                  disabled={saving || loading || !deliveryChanged}
                  className="sc-btn is-tall mt-2.5 w-full"
                >
                  {t("Save delivery")}
                </button>
                <p className="sc-muted mt-2">
                  {order.deliveryType === "pending"
                    ? ar
                      ? "نوع التوصيل لسا ما تحدّد. "
                      : "Delivery is not set yet. "
                    : null}
                  {ar
                    ? "فيك تعدّل الرسوم لحد ما يندفع الطلب."
                    : "The fee can change until the order is paid."}
                </p>
              </>
            ) : (
              <>
                <div className="sc-sums is-plain">
                  <div>
                    <span>{deliveryTypeText}</span>
                    <bdi dir="ltr">{money(order.shippingTotal)}</bdi>
                  </div>
                </div>
                <div className="sc-od-note">
                  <Lock aria-hidden="true" />
                  {posOrder
                    ? posLockedNote
                    : t(
                        "Delivery pricing locks after payment or when the order reaches a final stage.",
                      )}
                </div>
              </>
            )}
          </RecordCard>
        </div>

        <RecordCard title={ar ? "سجل الطلب" : "Activity"} className="is-log">
          <ol className="sc-od-log">
            {orderEvents(order, ar).map((event) => (
              <li key={event.key}>
                <span className="grow">
                  <span className="sc-strong">{event.text}</span>
                  {event.detail ? (
                    <span className="sc-sub-line">
                      <bdi>{event.detail}</bdi>
                    </span>
                  ) : null}
                </span>
                <time dateTime={event.at}>{formatDateTime(event.at, lang)}</time>
              </li>
            ))}
          </ol>
        </RecordCard>
      </div>

      <DashboardConfirmDialog
        open={cancelOrderId === order.id}
        title={lang === "ar" ? "إلغاء الطلب؟" : "Cancel order?"}
        description={lang === "ar"
          ? `سيتم إلغاء الطلب #${order.publicOrderNumber} وإعادة الكميات المحجوزة إلى المخزون. لا يمكن التراجع عن الإلغاء.`
          : `Cancel order #${order.publicOrderNumber} and return its reserved quantities to stock. This cannot be undone.`}
        confirmLabel={t("Cancel order")}
        pendingLabel={lang === "ar" ? "جارٍ الإلغاء…" : "Cancelling…"}
        destructive
        pending={saving || loading}
        onClose={() => { if (!saving && !loading) setCancelOrderId(null); }}
        onConfirm={() => { if (cancelOrderId === id) void changeStatus("cancelled"); }}
      />
      <DashboardConfirmDialog
        open={confirmPaid && canRecordPayment}
        title={ar ? "تسجيل الدفعة؟" : "Record the payment?"}
        description={
          ar
            ? `رح يتسجّل المبلغ كامل (${money(order.total)}) كمدفوع للطلب #${order.publicOrderNumber}.`
            : `The full amount (${money(order.total)}) of order #${order.publicOrderNumber} will be marked as paid.`
        }
        confirmLabel={ar ? "سجّل الدفعة" : "Record payment"}
        pending={saving}
        onClose={() => setConfirmPaid(false)}
        onConfirm={() => void changePayment("paid").finally(() => setConfirmPaid(false))}
      />
    </RecordPage>
  );
}
