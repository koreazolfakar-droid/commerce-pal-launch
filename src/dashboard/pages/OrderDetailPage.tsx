import {
  customerNameLabel,
  orderSourceLabel,
  paymentMethodLabel,
} from "@/dashboard/lib/orderLabels";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import { useDashboardRecordLabel } from "@/dashboard/lib/recordLabel";
import "@/dashboard/styles/order-detail.css";
import { downloadDashboardOrderInvoice, OrderDeviceDetails } from "@/dashboard/components/orders/OrderDeviceDetails";
import { StatusBadge } from "@/dashboard/components/orders/OrderListPresentation";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import { formatDateTime, formatMoney } from "@/dashboard/lib/format";
import { OrderDeliveryLocation } from "@/dashboard/components/orders/OrderDeliveryLocation";
import { useLanguage } from "@/dashboard/i18n";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  FileDown,
  Info,
  Loader2,
  Lock,
  Package,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import { Link, useLocation } from "wouter";
import {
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

function Card({
  title,
  subtitle,
  aside,
  children,
  labelledBy,
}: {
  title: string;
  subtitle?: React.ReactNode;
  aside?: React.ReactNode;
  children: React.ReactNode;
  labelledBy: string;
}) {
  return (
    <section className="sc-od-card" aria-labelledby={labelledBy}>
      <div className="sc-od-card-head">
        <div className="min-w-0">
          <h2 id={labelledBy} className="sc-od-card-title">
            {title}
          </h2>
          {subtitle ? <p className="sc-od-card-sub">{subtitle}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

function OrderProgress({ order }: { order: DashboardOrderDetail }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const cancelled = order.status === "cancelled";
  const orderIndex = ORDER_FLOW.indexOf(order.status as (typeof ORDER_FLOW)[number]);
  const next = nextOrderStatus(order.status);
  return (
    <>
      <p className="sc-od-progress-text" aria-live="polite">
        {cancelled ? (
          <strong>{t(orderStatusLabel(order.status))}</strong>
        ) : (
          <>
            <strong>{t(orderStatusLabel(order.status))}</strong>{" "}
            <span className="sc-od-num">
              {ar
                ? `· المرحلة ${orderIndex + 1} من ${ORDER_FLOW.length}`
                : `· Step ${orderIndex + 1} of ${ORDER_FLOW.length}`}
            </span>
            {next ? (
              <>
                {" "}
                {ar ? "· التالي:" : "· Next:"} {t(orderStatusLabel(next))}
              </>
            ) : null}
          </>
        )}
      </p>
      <ol
        className="sc-od-steps"
        data-cancelled={cancelled ? "true" : undefined}
        aria-label={ar ? "مراحل الطلب" : "Order stages"}
      >
        {ORDER_FLOW.map((step, stepIndex) => {
          const state = cancelled
            ? "todo"
            : stepIndex < orderIndex
              ? "done"
              : stepIndex === orderIndex
                ? "current"
                : "todo";
          return (
            <li
              key={step}
              className="sc-od-step"
              data-state={state}
              aria-current={state === "current" ? "step" : undefined}
            >
              <span className="sc-od-dot" aria-hidden="true">
                {state === "done" ? <Check strokeWidth={3} /> : null}
              </span>
              <span className="sc-od-step-label">
                {t(orderStatusLabel(step))}
                {state === "done" ? (
                  <span className="sr-only">{ar ? " (مكتملة)" : " (completed)"}</span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
    </>
  );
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
  const mutationOrderId = useRef<string | null>(null);
  const mounted = useRef(true);
  const [error, setError] = useState("");
  const [deliveryType, setDeliveryType] =
    useState<Exclude<DashboardDeliveryType, "pending">>("free");
  const [deliveryFee, setDeliveryFee] = useState("0");
  const requestVersion = useRef(0);
  const currentOrderId = useRef(id);
  currentOrderId.current = id;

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
      if (next) {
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
    setCancelOrderId(null);
    void load();
    return () => {
      // Ignore an older order response when navigating or unmounting.
      mounted.current = false;
      requestVersion.current += 1;
    };
  }, [load]);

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

  if (loading && (!order || order.id !== id)) {
    return (
      <div className="sc-od" role="status" aria-busy="true">
        <span className="sr-only">{t("Loading order details…")}</span>
        <div className="sc-od-header" aria-hidden="true">
          <div className="sc-od-heading">
            <div className="sc-od-skel size-10" />
            <div className="grid gap-2 pt-1">
              <div className="sc-od-skel h-6 w-48" />
              <div className="sc-od-skel h-4 w-64 max-w-[60vw]" />
            </div>
          </div>
          <div className="flex gap-2">
            <div className="sc-od-skel h-10 w-24" />
            <div className="sc-od-skel h-10 w-32" />
          </div>
        </div>
        <div className="sc-od-grid" aria-hidden="true">
          <div className="sc-od-col">
            <div className="sc-od-card grid gap-3 p-4">
              <div className="sc-od-skel h-4 w-28" />
              <div className="sc-od-skel h-5 w-full" />
            </div>
            <div className="sc-od-card grid gap-3 p-4">
              <div className="sc-od-skel h-4 w-20" />
              <div className="flex items-center gap-3">
                <div className="sc-od-skel size-12" />
                <div className="grid flex-1 gap-2">
                  <div className="sc-od-skel h-4 w-3/5" />
                  <div className="sc-od-skel h-3 w-2/5" />
                </div>
              </div>
            </div>
            <div className="sc-od-card grid gap-3 p-4">
              <div className="sc-od-skel h-4 w-24" />
              <div className="sc-od-skel h-4 w-full" />
              <div className="sc-od-skel h-4 w-full" />
            </div>
          </div>
          <div className="sc-od-col">
            <div className="sc-od-card grid gap-3 p-4">
              <div className="sc-od-skel h-4 w-24" />
              <div className="sc-od-skel h-4 w-40" />
            </div>
            <div className="sc-od-card grid gap-3 p-4">
              <div className="sc-od-skel h-4 w-20" />
              <div className="sc-od-skel h-16 w-full" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error && (!order || order.id !== id)) {
    const notFound = error.includes("not found");
    return (
      <div className="sc-od">
        <div className="sc-od-card" role="alert">
          <div className="sc-od-state">
            <h2>{notFound ? t("Order not found.") : t("Order could not be loaded.")}</h2>
            <p>{error}</p>
            <div className="sc-od-actions">
              <button type="button" onClick={backToOrders} className="sc-od-btn">
                <ArrowLeft className="rtl:-scale-x-100" /> {t("Back to orders")}
              </button>
              <button type="button" onClick={() => void load()} className="sc-od-btn is-primary">
                <RefreshCw /> {t("Retry")}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!order || order.id !== id) {
    return (
      <div className="sc-od">
        <div className="sc-od-card">
          <div className="sc-od-state">
            <h2>{t("Order not found.")}</h2>
            <p>
              {ar
                ? "ربما حُذف هذا الطلب أو أن الرابط غير صحيح. ابحث عنه في قائمة الطلبات."
                : "It may have been removed, or the link is wrong. Look it up in the orders list."}
            </p>
            <div className="sc-od-actions">
              <button type="button" onClick={backToOrders} className="sc-od-btn is-primary">
                <ArrowLeft className="rtl:-scale-x-100" /> {t("Back to orders")}
              </button>
            </div>
          </div>
        </div>
      </div>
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
  const money = (value: number) => formatMoney(value, order.currency || "USD");
  const canDownloadInvoice = order.status === "delivered" || order.status === "done";
  const unitCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const itemSummary = ar
    ? `${order.items.length} ${order.items.length === 1 ? "صنف" : "أصناف"} · ${unitCount} ${unitCount === 1 ? "قطعة" : "قطع"}`
    : `${order.items.length} line item${order.items.length === 1 ? "" : "s"} · ${unitCount} unit${unitCount === 1 ? "" : "s"}`;

  return (
    <div className="sc-od">
      <header className="sc-od-header">
        <div className="sc-od-heading">
          <button
            type="button"
            onClick={backToOrders}
            className="sc-od-back"
            aria-label={t("Back to orders")}
            title={t("Back to orders")}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
          </button>
          <div className="min-w-0">
            <div className="sc-od-title-row">
              <h1 className="sc-od-title">
                {ar ? "الطلب " : "Order "}
                <bdi dir="ltr">#{order.publicOrderNumber}</bdi>
              </h1>
              <StatusBadge status={orderStatusLabel(order.status)} />
              <StatusBadge status={paymentStatusLabel(order.paymentStatus)} />
            </div>
            <p className="sc-od-meta">
              {t("Placed")}{" "}
              <span className="sc-od-num">{formatDateTime(order.createdAt, lang)}</span> {t("by")}{" "}
              <strong>
                <bdi>{customerNameLabel(order.customerName, lang)}</bdi>
              </strong>
            </p>
          </div>
        </div>

        <div className="sc-od-actions is-page">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading || saving}
            className="sc-od-btn"
          >
            <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
            {t("Refresh")}
          </button>
          {canDownloadInvoice ? (
            <button
              type="button"
              className="sc-od-btn"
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
              {lang === "ar" ? "تنزيل الفاتورة" : "Download invoice"}
            </button>
          ) : null}
          {canCancel ? (
            <button
              type="button"
              onClick={() => setCancelOrderId(order.id)}
              disabled={saving || loading}
              className="sc-od-btn is-danger"
            >
              <X aria-hidden="true" /> {t("Cancel order")}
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
              className="sc-od-btn is-primary"
            >
              {saving ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : nextStatus === "delivered" ? (
                <Check aria-hidden="true" />
              ) : (
                <Send className="rtl:-scale-x-100" aria-hidden="true" />
              )}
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
        </div>
      </header>

      <div className="sc-od-grid">
        <div className="sc-od-col">
          <Card labelledBy="sc-od-progress" title={t("Order status")}>
            <div className="sc-od-card-body">
              <OrderProgress order={order} />
              {order.status === "cancelled" ? (
                <div className="sc-od-note is-danger">
                  <X aria-hidden="true" />
                  {ar
                    ? "أُلغي هذا الطلب وأُعيدت كمياته المحجوزة إلى المخزون."
                    : "This order was cancelled and its reserved stock was returned."}
                </div>
              ) : !canAdvanceStatus ? (
                <div className="sc-od-note is-warning" id="sc-od-done-hint">
                  <AlertTriangle aria-hidden="true" />
                  {t("Mark the payment as paid before completing this order.")}
                </div>
              ) : null}
            </div>
          </Card>

          <Card labelledBy="sc-od-items" title={t("Order items")} subtitle={itemSummary}>
            {order.items.length ? (
              <ul className="sc-od-items mt-3">
                {order.items.map((item) => (
                  <li key={item.id} className="sc-od-item">
                    <div className="sc-od-item-row">
                      <div className="sc-od-thumb">
                        {item.imageUrl ? (
                          <img src={item.imageUrl} alt="" loading="lazy" />
                        ) : (
                          <Package className="size-5" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="sc-od-item-title">
                          {item.productId ? (
                            <Link href={`/dashboard/products/${item.productId}`}>{item.title}</Link>
                          ) : (
                            item.title
                          )}
                        </div>
                        {shownVariantTitle(item.variantTitle) || item.sku ? (
                          <div className="sc-od-item-meta">
                            {shownVariantTitle(item.variantTitle) ? (
                              <span>{item.variantTitle}</span>
                            ) : null}
                            {item.sku ? <bdi dir="ltr">SKU {item.sku}</bdi> : null}
                          </div>
                        ) : null}
                      </div>
                      <div className="sc-od-item-price">
                        <div className="sc-od-item-total">{money(item.lineTotal)}</div>
                        <div className="sc-od-item-unit">
                          <bdi dir="ltr">
                            {money(item.unitPrice)} × {item.quantity}
                          </bdi>
                        </div>
                      </div>
                    </div>
                    <div className="sc-od-item-extra">
                      <OrderDeviceDetails item={item} order={order} onSaved={load} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="sc-od-state">
                <p>{t("No order items found.")}</p>
              </div>
            )}
          </Card>

          <Card labelledBy="sc-od-payment" title={t("Payment")}>
            <div className="sc-od-card-body">
              <dl className="sc-od-rows">
                <div>
                  <dt>{t("Subtotal")}</dt>
                  <dd>{money(order.subtotal)}</dd>
                </div>
                <div>
                  <dt>{t("Shipping")}</dt>
                  <dd>
                    {order.deliveryType === "free" && order.shippingTotal === 0 ? (
                      <span className="sc-od-muted">{t("Free Delivery")} · </span>
                    ) : null}
                    <bdi dir="ltr">{money(order.shippingTotal)}</bdi>
                  </dd>
                </div>
                {order.discountTotal > 0 ? (
                  <div className="is-discount">
                    <dt>{t("Discount")}</dt>
                    <dd>-{money(order.discountTotal)}</dd>
                  </div>
                ) : null}
                <div className="is-total">
                  <dt>{t("Total")}</dt>
                  <dd>{money(order.total)}</dd>
                </div>
              </dl>
            </div>
            <div className="sc-od-section">
              <div className="sc-od-payment-row">
                <div className="sc-od-field">
                  <span>{ar ? "طريقة الدفع" : "Payment method"}</span>
                  <div className="sc-od-static">
                    {paymentMethodLabel(order.paymentMethod, lang)}
                  </div>
                </div>
                <label className="sc-od-field">
                  <span>{t("Payment status")}</span>
                  <select
                    aria-label={t("Payment status")}
                    value={order.paymentStatus}
                    onChange={(event) =>
                      void changePayment(event.target.value as DashboardPaymentStatus)
                    }
                    disabled={saving || loading || posOrder}
                    className="sc-od-input"
                  >
                    {allowedPaymentStatuses.map((value) => (
                      <option key={value} value={value}>
                        {t(paymentStatusLabel(value))}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {posOrder ? (
                <div className="sc-od-note">
                  <Lock aria-hidden="true" />
                  {posLockedNote}
                </div>
              ) : null}
            </div>
          </Card>
        </div>

        <div className="sc-od-col">
          <Card labelledBy="sc-od-customer" title={t("Customer")}>
            <div className="sc-od-card-body">
              <div className="sc-od-contact">
                <Link
                  href={`/dashboard/customers?search=${encodeURIComponent(order.customerPhone || order.customerEmail || order.customerName)}`}
                  className="sc-od-link sc-od-name"
                >
                  <bdi>{customerNameLabel(order.customerName, lang)}</bdi>
                </Link>
                {order.customerPhone ? (
                  <a href={`tel:${order.customerPhone}`} className="sc-od-num">
                    <bdi dir="ltr">{order.customerPhone}</bdi>
                  </a>
                ) : null}
                {order.customerEmail ? (
                  <a
                    href={`mailto:${order.customerEmail}`}
                    className="sc-od-truncate"
                    title={order.customerEmail}
                  >
                    {order.customerEmail}
                  </a>
                ) : null}
              </div>
            </div>
          </Card>

          <Card labelledBy="sc-od-delivery" title={t("Delivery")}>
            <div className="sc-od-card-body grid gap-3">
              <address className="sc-od-address">
                {order.deliveryAddress || (
                  <span className="sc-od-muted">{t("No delivery address provided.")}</span>
                )}
                {order.city ? (
                  <>
                    <br />
                    <span className="sc-od-muted">{order.city}</span>
                  </>
                ) : null}
              </address>

              <OrderDeliveryLocation value={order.deliveryLocation} />
            </div>

            <div className="sc-od-section">
              <h3 className="sc-od-section-label">{t("Delivery fee")}</h3>
              <div className="sc-od-fee-form">
                <label className="sc-od-field">
                  <span>{ar ? "النوع" : "Type"}</span>
                  <select
                    value={deliveryType}
                    onChange={(event) =>
                      setDeliveryType(
                        event.target.value as Exclude<DashboardDeliveryType, "pending">,
                      )
                    }
                    disabled={!canEditDelivery || saving || loading}
                    className="sc-od-input"
                  >
                    <option value="free">{t("Free Delivery")}</option>
                    <option value="paid">{t("Paid Delivery")}</option>
                  </select>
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
                    disabled={!canEditDelivery || saving || loading || deliveryType === "free"}
                    className="sc-od-input"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => void changeDelivery()}
                  disabled={!canEditDelivery || saving || loading || !deliveryChanged}
                  className="sc-od-btn"
                >
                  {t("Save delivery")}
                </button>
              </div>

              {!canEditDelivery ? (
                <div className="sc-od-note">
                  <Lock aria-hidden="true" />
                  {posOrder
                    ? posLockedNote
                    : t(
                        "Delivery pricing locks after payment or when the order reaches a final stage.",
                      )}
                </div>
              ) : (
                <div className="sc-od-note">
                  <Info aria-hidden="true" />
                  {t("Server-controlled fee. Changes are version-checked and audited.")}
                </div>
              )}
            </div>
          </Card>

          {order.notes || order.customerReference ? (
            <Card labelledBy="sc-od-notes" title={t("Notes & reference")}>
              <div className="sc-od-card-body grid gap-2">
                {order.customerReference ? (
                  <dl className="sc-od-rows">
                    <div>
                      <dt>{t("Reference:")}</dt>
                      <dd>
                        <bdi>{order.customerReference}</bdi>
                      </dd>
                    </div>
                  </dl>
                ) : null}
                {order.notes ? <p className="sc-od-notes">{order.notes}</p> : null}
              </div>
            </Card>
          ) : null}

          <Card labelledBy="sc-od-info" title={ar ? "معلومات الطلب" : "Order info"}>
            <div className="sc-od-card-body">
              <dl className="sc-od-rows">
                <div>
                  <dt>{ar ? "المصدر" : "Source"}</dt>
                  <dd>{orderSourceLabel(order.source, lang)}</dd>
                </div>
                <div>
                  <dt>{ar ? "الإصدار" : "Version"}</dt>
                  <dd>{order.version}</dd>
                </div>
              </dl>
            </div>
          </Card>
        </div>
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

      {error ? (
        <div className="sc-od-note is-warning" role="status">
          <AlertTriangle aria-hidden="true" />
          <span>
            {t("Last refresh warning:")} {error}
          </span>
        </div>
      ) : null}
    </div>
  );
}
