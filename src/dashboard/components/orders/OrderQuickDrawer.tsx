import { customerNameLabel, paymentMethodLabel } from "@/dashboard/lib/orderLabels";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import "@/dashboard/styles/order-detail.css";
import { useLanguage } from "@/dashboard/i18n";
import { StatusBadge } from "@/dashboard/components/orders/OrderListPresentation";
import { OrderDeliveryLocation } from "@/dashboard/components/orders/OrderDeliveryLocation";
import Thumb from "@/dashboard/components/page/Thumb";
import { Copy, CreditCard, Phone, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDashboardDialogFocus } from "@/dashboard/hooks/useDashboardDialogFocus";
import { localizeMessage, toast } from "@/dashboard/lib/toast";

import {
  getDashboardOrder,
  orderStatusLabel,
  paymentStatusLabel,
  type DashboardOrderDetail,
} from "@/dashboard/data/orders";
import { formatDateTime, formatMoney } from "@/dashboard/lib/format";

function money(order: DashboardOrderDetail, value: number) {
  return formatMoney(value, order.currency || "USD");
}

export default function OrderQuickDrawer({
  orderId,
  onClose,
  onOpenFull,
}: {
  orderId: string | null;
  onClose: () => void;
  onOpenFull: (orderId: string) => void;
}) {
  const { t, lang } = useLanguage();
  const [order, setOrder] = useState<DashboardOrderDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const drawerRef = useRef<HTMLElement>(null);
  const requestVersion = useRef(0);
  useDashboardDialogFocus(Boolean(orderId), drawerRef, onClose);

  const load = useCallback(async () => {
    if (!orderId) return;
    const version = ++requestVersion.current;
    setOrder(null);
    setLoading(true);
    setError("");
    try {
      const next = await getDashboardOrder(orderId);
      if (version !== requestVersion.current) return;
      if (!next) {
        setOrder(null);
        setError("Order not found.");
        return;
      }
      setOrder(next);
    } catch (cause) {
      if (version !== requestVersion.current) return;
      setOrder(null);
      setError(cause instanceof Error ? cause.message : "Unable to load order.");
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    if (!orderId) {
      setOrder(null);
      setError("");
      return;
    }
    void load();
    return () => {
      requestVersion.current += 1;
    };
  }, [load, orderId]);

  useEffect(() => {
    if (!orderId) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previous;
    };
  }, [onClose, orderId]);

  const unitCount = useMemo(
    () => order?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0,
    [order],
  );

  const copyOrderNumber = async () => {
    if (!order) return;
    try {
      await navigator.clipboard.writeText(String(order.publicOrderNumber));
      toast.success(`Order #${order.publicOrderNumber} copied.`);
    } catch {
      toast.error("Unable to copy order number.");
    }
  };

  if (!orderId) return null;
  const ar = lang === "ar";

  const name = order ? customerNameLabel(order.customerName, lang) || t("Unnamed customer") : "";

  return (
    <div className="sc-page sc-od-quick">
      <button
        type="button"
        aria-label={t("Close order quick view")}
        className="sc-od-quick-back"
        onClick={onClose}
      />

      <aside
        ref={drawerRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-label={
          order
            ? ar
              ? `نظرة سريعة على الطلب #${order.publicOrderNumber}`
              : `Quick view for order #${order.publicOrderNumber}`
            : t("Order quick view")
        }
        className="sc-od-drawer"
      >
        <div className="sc-side-head">
          <div>
            <h2 className="sc-side-title">
              {order ? <bdi dir="ltr">#{order.publicOrderNumber}</bdi> : t("Order quick view")}
            </h2>
            {order ? (
              <span className="sc-sub-line">{formatDateTime(order.createdAt, lang)}</span>
            ) : null}
          </div>
          {order ? <StatusBadge status={orderStatusLabel(order.status)} /> : null}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close quick view")}
            className="sc-btn is-icon is-ghost"
          >
            <X aria-hidden="true" />
          </button>
        </div>

        <div className="sc-side-body">
          {loading && !order ? (
            <div role="status">
              <span className="sr-only">{t("Loading order details…")}</span>
              <div aria-hidden="true" className="animate-pulse space-y-3">
                <div className="h-10 rounded bg-muted" />
                <div className="h-24 rounded bg-muted" />
                <div className="h-24 rounded bg-muted" />
              </div>
            </div>
          ) : error && !order ? (
            <div role="alert">
              <h2 className="sc-side-title">{t("Order could not be loaded.")}</h2>
              <p className="sc-muted">{localizeMessage(error)}</p>
              <button type="button" onClick={() => void load()} className="sc-btn mt-3">
                <RefreshCw aria-hidden="true" />
                {t("Retry")}
              </button>
            </div>
          ) : order ? (
            <>
              <section className="sc-side-row" aria-label={t("Customer")}>
                <span className="sc-avatar" aria-hidden="true">
                  {name.trim().charAt(0).toUpperCase() || "#"}
                </span>
                <div className="grow">
                  <span className="sc-one-line sc-strong">
                    <bdi>{name}</bdi>
                  </span>
                  {order.customerPhone ? (
                    <span className="sc-sub-line">
                      <bdi dir="ltr">{order.customerPhone}</bdi>
                    </span>
                  ) : null}
                  {order.customerEmail ? (
                    <span className="sc-sub-line sc-one-line">
                      <bdi>{order.customerEmail}</bdi>
                    </span>
                  ) : null}
                </div>
                {order.customerPhone ? (
                  <a
                    href={`tel:${order.customerPhone}`}
                    className="sc-btn is-icon"
                    aria-label={t("Call customer")}
                    title={t("Call customer")}
                  >
                    <Phone aria-hidden="true" />
                  </a>
                ) : null}
              </section>

              <section aria-label={t("Items")}>
                <h3 className="sc-side-label">
                  {t("Products")} ·{" "}
                  {ar
                    ? `${order.items.length} ${order.items.length === 1 ? "صنف" : "أصناف"}، ${unitCount} ${unitCount === 1 ? "قطعة" : "قطع"}`
                    : `${order.items.length} line item${order.items.length === 1 ? "" : "s"}, ${unitCount} unit${unitCount === 1 ? "" : "s"}`}
                </h3>
                {order.items.length ? (
                  <ul>
                    {order.items.map((item) => (
                      <li key={item.id} className="sc-side-row py-1.5">
                        <Thumb src={item.imageUrl} size={40} />
                        <div className="grow">
                          <span className="sc-od-line-title" dir="auto">
                            {item.title}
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
                        <div className="text-end">
                          <bdi dir="ltr" className="sc-strong">
                            {money(order, item.lineTotal)}
                          </bdi>
                          {/* Unit price × quantity, so the line total above never reads as the unit price. */}
                          <span className="sc-sub-line">
                            <bdi dir="ltr">
                              {money(order, item.unitPrice)} × {item.quantity}
                            </bdi>
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="sc-muted">{t("No order items found.")}</p>
                )}
              </section>

              <section aria-label={t("Payment")}>
                <div className="sc-sums">
                  <div>
                    <span>{t("Delivery")}</span>
                    <bdi>
                      {order.shippingTotal > 0
                        ? money(order, order.shippingTotal)
                        : order.deliveryType === "free"
                          ? t("Free Delivery")
                          : order.deliveryType === "paid"
                            ? t("Paid Delivery")
                            : ar
                              ? "لسا ما تحدّد"
                              : "Not set yet"}
                    </bdi>
                  </div>
                  <div className="is-total">
                    <span>{ar ? "المجموع" : "Total"}</span>
                    <bdi dir="ltr">{money(order, order.total)}</bdi>
                  </div>
                </div>
                <div
                  className="sc-notice mt-2.5"
                  data-tone={
                    order.paymentStatus === "unpaid"
                      ? undefined
                      : order.paymentStatus === "paid"
                        ? "good"
                        : "neutral"
                  }
                >
                  <CreditCard aria-hidden="true" />
                  <span className="grow">
                    {t(paymentStatusLabel(order.paymentStatus))} ·{" "}
                    {paymentMethodLabel(order.paymentMethod, lang)}
                  </span>
                </div>
              </section>

              {order.notes ? (
                <section aria-label={t("Order note")}>
                  <h3 className="sc-side-label">{t("Order note")}</h3>
                  <p className="sc-od-notes">
                    <bdi>{order.notes}</bdi>
                  </p>
                </section>
              ) : null}

              <section aria-label={t("Delivery")}>
                <h3 className="sc-side-label">{ar ? "عنوان التوصيل" : "Delivery address"}</h3>
                <p>
                  <bdi>
                    {[order.deliveryAddress, order.city].filter(Boolean).join(", ") ||
                      t("No delivery address provided.")}
                  </bdi>
                </p>
                <OrderDeliveryLocation value={order.deliveryLocation} compact />
              </section>
            </>
          ) : null}
        </div>

        <div className="sc-dialog-foot">
          <button
            type="button"
            onClick={() => void copyOrderNumber()}
            disabled={!order}
            className="sc-btn is-tall"
          >
            <Copy aria-hidden="true" />
            {t("Copy order #")}
          </button>
          <button
            type="button"
            onClick={() => order && onOpenFull(order.id)}
            disabled={!order}
            className="sc-btn is-tall is-primary"
          >
            {t("Open full order")}
          </button>
        </div>
      </aside>
    </div>
  );
}
