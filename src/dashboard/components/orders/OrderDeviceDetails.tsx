import { Fragment, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import Pill from "@/dashboard/components/page/Pill";
import { useLanguage } from "@/dashboard/i18n";
import {
  activateDashboardOrderWarranty,
  processDashboardOrderSerial,
  type DashboardOrderDetail,
  type DashboardOrderItem,
  type DashboardOrderSerial,
} from "@/dashboard/data/orders";
import type { InvoiceLineItem } from "@/lib/orderInvoice";

function warrantyLabel(item: DashboardOrderItem, ar: boolean) {
  if (!item.warranty || item.warranty.type === "none") return "";
  const { provider, duration, unit } = item.warranty;
  const units = { days: "يوم", months: "شهر", years: "سنة" };
  return [
    provider,
    duration ? `${duration} ${ar ? units[unit] : unit}` : "",
    item.warrantyExpiry
      ? ar
        ? `تنتهي ${item.warrantyExpiry}`
        : `Expires ${item.warrantyExpiry}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export async function downloadDashboardOrderInvoice(
  order: DashboardOrderDetail,
  language: "en" | "ar",
) {
  const ar = language === "ar";
  const invoiceItems: InvoiceLineItem[] = order.items.flatMap((item) => {
    const warranty = warrantyLabel(item, ar);
    const base = {
      title: item.title,
      variant: item.variantTitle ?? undefined,
      warranty,
      unitPrice: item.unitPrice,
    };
    const sold = item.serials.filter((serial) => serial.soldAt);
    if (!sold.length) return [{ ...base, quantity: item.quantity, lineTotal: item.lineTotal }];
    return sold.map((serial) => ({
      ...base,
      quantity: 1,
      lineTotal: item.unitPrice,
      serialNumber: serial.serialNumber ?? undefined,
      imei: [serial.imei1, serial.imei2].filter(Boolean).join(" / ") || undefined,
    }));
  });
  const { downloadOrderInvoicePdf } = await import("@/lib/orderInvoice");
  await downloadOrderInvoicePdf({
    invoiceNumber: order.publicOrderNumber,
    orderReference: order.publicOrderNumber,
    createdAt: new Date(order.createdAt),
    language,
    currency: order.currency,
    total: order.total,
    subtotal: order.subtotal,
    discount: order.discountTotal,
    deliveryFee: order.shippingTotal,
    customer: {
      name: order.customerName,
      phone: order.customerPhone,
      area: order.city ?? "",
      address: order.deliveryAddress ?? "",
    },
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    items: invoiceItems,
  });
}

function Device({
  serial,
  order,
  onSaved,
  ar,
}: {
  serial: DashboardOrderSerial;
  order: DashboardOrderDetail;
  onSaved: () => Promise<void>;
  ar: boolean;
}) {
  const [identifier, setIdentifier] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const canReturn = Boolean(
    serial.soldAt &&
    !serial.releasedAt &&
    (order.paymentStatus === "refunded" || order.paymentStatus === "partially_refunded") &&
    (order.status === "delivered" || order.status === "done"),
  );
  const canVerifyCancellationReturn =
    order.status === "out_for_delivery" && !serial.releasedAt && !serial.cancellationReturnAt;
  const canVerify =
    !serial.releasedAt &&
    !serial.verifiedAt &&
    ["confirmed", "processing", "ready"].includes(order.status);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lock.current || !identifier.trim()) return;
    lock.current = true;
    setBusy(true);
    try {
      await processDashboardOrderSerial(
        order.id,
        serial.id,
        identifier,
        canReturn || canVerifyCancellationReturn,
      );
      setIdentifier("");
      await onSaved();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Unable to update this device.");
    } finally {
      setBusy(false);
      lock.current = false;
    }
  };

  return (
    <div className="sc-od-device">
      {serial.serialNumber || serial.imei1 || serial.imei2 ? (
        <dl className="sc-od-ids">
          {serial.serialNumber ? (
            <div>
              <dt>S/N</dt>
              <dd dir="ltr">{serial.serialNumber}</dd>
            </div>
          ) : null}
          {serial.imei1 ? (
            <div>
              <dt>IMEI 1</dt>
              <dd dir="ltr">{serial.imei1}</dd>
            </div>
          ) : null}
          {serial.imei2 ? (
            <div>
              <dt>IMEI 2</dt>
              <dd dir="ltr">{serial.imei2}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {serial.releasedAt ? (
        <Pill tone="neutral">
          {serial.releaseReason === "customer_return"
            ? ar
              ? "مرتجع"
              : "Returned"
            : ar
              ? "أُلغي الحجز"
              : "Reservation released"}
        </Pill>
      ) : serial.verifiedAt ? (
        <Pill tone="good">{ar ? "تم التحقق" : "Verified"}</Pill>
      ) : null}
      {!serial.releasedAt && serial.cancellationReturnAt ? (
        <Pill tone="good">
          {ar ? "تم تأكيد استلام الوحدة لإلغاء الطلب" : "Device received for cancellation"}
        </Pill>
      ) : null}
      {canVerify || canReturn || canVerifyCancellationReturn ? (
        <form className="sc-od-inline-form" onSubmit={save}>
          <input
            className="sc-od-input"
            dir={identifier ? "ltr" : undefined}
            maxLength={160}
            autoComplete="off"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            aria-label={ar ? "امسح IMEI أو الرقم التسلسلي" : "Scan IMEI or serial number"}
            placeholder={ar ? "امسح الرقم هنا" : "Scan identifier"}
          />
          <button type="submit" disabled={busy || !identifier.trim()} className="sc-btn is-tall">
            {canVerifyCancellationReturn
              ? ar
                ? "تأكيد الاستلام قبل الإلغاء"
                : "Confirm return for cancellation"
              : canReturn
                ? ar
                  ? "إعادة الوحدة الصالحة إلى المخزون"
                  : "Restock verified return"
                : ar
                  ? "تأكيد الوحدة"
                  : "Verify device"}
          </button>
        </form>
      ) : null}
    </div>
  );
}

export function OrderDeviceDetails({
  item,
  order,
  onSaved,
}: {
  item: DashboardOrderItem;
  order: DashboardOrderDetail;
  onSaved: () => Promise<void>;
}) {
  const { lang } = useLanguage();
  const ar = lang === "ar";
  const [date, setDate] = useState("");
  const [activating, setActivating] = useState(false);
  const warranty = warrantyLabel(item, ar);
  const canActivate =
    item.warranty?.start === "activation" &&
    item.warrantySaleDate &&
    !item.warrantyActivation &&
    (order.status === "delivered" || order.status === "done");
  if (!warranty && !item.serials.length) return null;
  return (
    <div className="sc-od-device-wrap">
      {warranty ? (
        <p>
          <span className="sc-muted">{ar ? "الكفالة" : "Warranty"}</span>{" "}
          {warranty.split(" · ").map((part) => (
            <Fragment key={part}>
              {" · "}
              <bdi>{part}</bdi>
            </Fragment>
          ))}
        </p>
      ) : null}
      {item.warranty?.terms ? (
        <p className="sc-muted whitespace-pre-wrap">
          <bdi>{item.warranty.terms}</bdi>
        </p>
      ) : null}
      {canActivate ? (
        <form
          className="sc-od-inline-form"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!date || activating) return;
            setActivating(true);
            try {
              await activateDashboardOrderWarranty(order.id, item.id, date);
              await onSaved();
            } catch (cause) {
              toast.error(cause instanceof Error ? cause.message : "Unable to activate warranty.");
            } finally {
              setActivating(false);
            }
          }}
        >
          <label className="sc-od-field">
            <span>{ar ? "تاريخ التفعيل" : "Activation date"}</span>
            <input
              type="date"
              min={item.warrantySaleDate ?? undefined}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </label>
          <button type="submit" disabled={activating || !date} className="sc-btn is-tall">
            {ar ? "تفعيل الكفالة" : "Activate warranty"}
          </button>
        </form>
      ) : null}
      {item.serials.map((serial) => (
        <Device key={serial.id} serial={serial} order={order} onSaved={onSaved} ar={ar} />
      ))}
    </div>
  );
}
