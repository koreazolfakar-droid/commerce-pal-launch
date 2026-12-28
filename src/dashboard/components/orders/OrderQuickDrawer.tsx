import { customerNameLabel, paymentMethodLabel } from "@/dashboard/lib/orderLabels";
import { shownVariantTitle } from "@/dashboard/lib/variantTitle";
import "@/dashboard/styles/order-detail.css";
import { useLanguage } from "@/dashboard/i18n";
import { StatusBadge } from "@/dashboard/components/orders/OrderListPresentation";
import { OrderDeliveryLocation } from "@/dashboard/components/orders/OrderDeliveryLocation";
import { ArrowRight, Copy, Loader2, Package, Phone, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDashboardDialogFocus } from "@/dashboard/hooks/useDashboardDialogFocus";
import { toast } from "@/dashboard/lib/toast";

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

  return (
    <div className="sc-od fixed inset-0 z-[95]">
      <button
        type="button"
        aria-label={t("Close order quick view")}
        className="absolute inset-0 bg-slate-950/35"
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
        className="sc-od-drawer absolute inset-y-0 end-0 flex w-full max-w-[560px] flex-col"
      >
        <div className="sc-od-drawer-head">
          <div className="min-w-0">
            <div className="sc-od-title-row">
              <h2 className="sc-od-drawer-title">
                {order ? (
                  <>
                    {ar ? "الطلب " : "Order "}
                    <bdi dir="ltr">#{order.publicOrderNumber}</bdi>
                  </>
                ) : (
                  t("Loading order")
                )}
              </h2>
              {order ? <StatusBadge status={orderStatusLabel(order.status)} /> : null}
            </div>
            <p className="sc-od-meta">
              {order ? (
                <span className="sc-od-num">{formatDateTime(order.createdAt, lang)}</span>
              ) : (
                t("Order quick view")
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close quick view")}
            className="sc-od-back"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <div className="sc-od-drawer-body min-h-0 flex-1 overflow-y-auto">
          {loading && !order ? (
            <div className="grid min-h-[320px] place-items-center" role="status">
              <div className="sc-od-muted flex items-center gap-2 text-[13px]">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                {t("Loading order details…")}
              </div>
            </div>
          ) : error && !order ? (
            <div className="sc-od-state" role="alert">
              <h2>{t("Order could not be loaded.")}</h2>
              <p>{error}</p>
              <div className="sc-od-actions">
                <button type="button" onClick={() => void load()} className="sc-od-btn">
                  <RefreshCw aria-hidden="true" />
                  {t("Retry")}
                </button>
              </div>
            </div>
          ) : order ? (
            <>
              <section className="sc-od-section" aria-label={t("Customer")}>
                <h3 className="sc-od-section-label">{t("Customer")}</h3>
                <div className="flex items-start justify-between gap-3">
                  <div className="sc-od-contact">
                    <span className="sc-od-name font-medium">
                      <bdi>{customerNameLabel(order.customerName, lang)}</bdi>
                    </span>
                    {order.customerPhone ? (
                      <span className="sc-od-num">
                        <bdi dir="ltr">{order.customerPhone}</bdi>
                      </span>
                    ) : null}
                    {order.customerEmail ? (
                      <span className="sc-od-muted sc-od-truncate">{order.customerEmail}</span>
                    ) : null}
                  </div>
                  {order.customerPhone ? (
                    <a
                      href={`tel:${order.customerPhone}`}
                      className="sc-od-btn shrink-0"
                      aria-label={t("Call customer")}
                    >
                      <Phone aria-hidden="true" />
                      <span className="max-sm:sr-only">{t("Call customer")}</span>
                    </a>
                  ) : null}
                </div>
              </section>

              <section className="sc-od-section" aria-label={t("Delivery")}>
                <h3 className="sc-od-section-label">{t("Delivery")}</h3>
                <p className="sc-od-address mb-3">
                  {[order.deliveryAddress, order.city].filter(Boolean).join(", ") ||
                    t("No delivery address provided.")}
                </p>
                <OrderDeliveryLocation value={order.deliveryLocation} compact />
              </section>

              <section className="sc-od-section" aria-label={t("Items")}>
                <h3 className="sc-od-section-label">
                  {t("Items")}{" "}
                  <span className="sc-od-num">
                    ·{" "}
                    {ar
                      ? `${order.items.length} ${order.items.length === 1 ? "صنف" : "أصناف"}، ${unitCount} ${unitCount === 1 ? "قطعة" : "قطع"}`
                      : `${order.items.length} line item${order.items.length === 1 ? "" : "s"}, ${unitCount} unit${unitCount === 1 ? "" : "s"}`}
                  </span>
                </h3>

                {order.items.length ? (
                  <ul className="sc-od-items">
                    {order.items.map((item) => (
                      <li key={item.id} className="sc-od-item">
                        <div className="sc-od-item-row">
                          <div className="sc-od-thumb">
                            {item.imageUrl ? (
                              <img src={item.imageUrl} alt="" loading="lazy" />
                            ) : (
                              <Package className="size-4" aria-hidden="true" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="sc-od-item-title line-clamp-2">{item.title}</div>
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
                            <div className="sc-od-item-total">{money(order, item.lineTotal)}</div>
                            <div className="sc-od-item-unit">
                              {/* Unit price × quantity, so the line total above never reads as the unit price. */}
                              <bdi dir="ltr">
                                {money(order, item.unitPrice)} × {item.quantity}
                              </bdi>
                            </div>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="sc-od-muted m-0 text-[13px]">{t("No order items found.")}</p>
                )}
              </section>

              <section className="sc-od-section" aria-label={t("Payment")}>
                <h3 className="sc-od-section-label">{t("Payment")}</h3>
                <dl className="sc-od-rows">
                  <div>
                    <dt>{t("Payment status")}</dt>
                    <dd>
                      <StatusBadge status={paymentStatusLabel(order.paymentStatus)} />
                    </dd>
                  </div>
                  <div>
                    <dt>{ar ? "طريقة الدفع" : "Payment method"}</dt>
                    <dd>{paymentMethodLabel(order.paymentMethod, lang)}</dd>
                  </div>
                  <div>
                    <dt>{t("Delivery fee")}</dt>
                    <dd>
                      <span className="sc-od-muted">
                        {order.deliveryType === "free"
                          ? t("Free Delivery")
                          : order.deliveryType === "paid"
                            ? t("Paid Delivery")
                            : ar
                              ? "لم تُحدَّد بعد"
                              : "Not set yet"}{" "}
                        ·{" "}
                      </span>
                      <bdi dir="ltr">{money(order, order.shippingTotal)}</bdi>
                    </dd>
                  </div>
                  <div className="is-total">
                    <dt>{t("Order total")}</dt>
                    <dd>{money(order, order.total)}</dd>
                  </div>
                </dl>
              </section>

              {order.notes ? (
                <section className="sc-od-section" aria-label={t("Order note")}>
                  <h3 className="sc-od-section-label">{t("Order note")}</h3>
                  <p className="sc-od-notes">{order.notes}</p>
                </section>
              ) : null}
            </>
          ) : null}
        </div>

        <div className="sc-od-drawer-foot">
          <button
            type="button"
            onClick={() => void copyOrderNumber()}
            disabled={!order}
            className="sc-od-btn"
          >
            <Copy aria-hidden="true" />
            {t("Copy order #")}
          </button>
          <button
            type="button"
            onClick={() => order && onOpenFull(order.id)}
            disabled={!order}
            className="sc-od-btn is-primary"
          >
            {t("Open full order")}
            <ArrowRight className="rtl:-scale-x-100" aria-hidden="true" />
          </button>
        </div>
      </aside>
    </div>
  );
}
