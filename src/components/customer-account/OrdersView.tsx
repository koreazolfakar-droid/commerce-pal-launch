import { Loader2, MapPinned, ShoppingBag, type LucideIcon } from "lucide-react";

import { RowIcon, SheetHeader, rowClass } from "@/components/customer-account/address-ui";
import type { CustomerOrderItem, CustomerOrderSummary } from "@/lib/customerAccount";
import { customerStatusLabel } from "@/lib/customerOrderStatus";

export type OrdersCopy = {
  myOrders: string;
  previous: string;
  orderNumber: string;
  items: string;
  viewOnMap: string;
  loadingOrders: string;
  ordersEmpty: string;
};

export function OrdersView({
  copy,
  ar,
  BackIcon,
  NextIcon,
  orders,
  ordersLoading,
  expandedOrderId,
  orderItems,
  pending,
  error,
  onBack,
  onToggle,
}: {
  copy: OrdersCopy;
  ar: boolean;
  BackIcon: LucideIcon;
  NextIcon: LucideIcon;
  orders: CustomerOrderSummary[];
  ordersLoading: boolean;
  expandedOrderId: string;
  orderItems: Record<string, CustomerOrderItem[]>;
  pending: string;
  error: string;
  onBack: () => void;
  onToggle: (order: CustomerOrderSummary) => void | Promise<void>;
}) {
  return (
    <div className="max-h-[92dvh] overflow-y-auto p-5 pt-3 sm:p-7">
      <SheetHeader
        title={copy.myOrders}
        description={
          ar
            ? "الطلبات المرتبطة برقم الهاتف أو البريد الموثّق في حسابك."
            : "Orders linked to your verified account phone or email."
        }
        onBack={onBack}
        backLabel={copy.previous}
        BackIcon={BackIcon}
      />

      <div className="mt-5 space-y-3">
        {ordersLoading ? (
          <div className="grid place-items-center py-12 text-muted-foreground">
            <Loader2 className="mb-3 h-5 w-5 animate-spin" aria-hidden="true" />
            <span className="text-[13px]">{copy.loadingOrders}</span>
          </div>
        ) : orders.length ? (
          orders.map((order) => {
            const expanded = expandedOrderId === order.orderId;
            const items = orderItems[order.orderId] || [];
            const location = order.deliveryLocation;
            const latitude = typeof location?.latitude === "number" ? location.latitude : null;
            const longitude = typeof location?.longitude === "number" ? location.longitude : null;
            const mapHref =
              latitude !== null && longitude !== null
                ? "https://www.google.com/maps?q=" + latitude + "," + longitude
                : "";
            return (
              <div
                key={order.orderId}
                className="overflow-hidden rounded-xl border border-border bg-card"
              >
                <button type="button" onClick={() => void onToggle(order)} className={rowClass}>
                  <RowIcon Icon={ShoppingBag} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate text-[15px] font-medium">
                        {copy.orderNumber} #{order.publicOrderNumber}
                      </span>
                      <span className="shrink-0 text-[15px] font-medium tabular-nums">
                        {new Intl.NumberFormat(ar ? "ar-LB" : "en-US", {
                          style: "currency",
                          currency: order.currency || "USD",
                        }).format(order.total)}
                      </span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
                      <span>
                        {order.createdAt
                          ? new Intl.DateTimeFormat(ar ? "ar-LB" : "en-GB", {
                              dateStyle: "medium",
                            }).format(new Date(order.createdAt))
                          : ""}
                      </span>
                      <span aria-hidden="true">•</span>
                      <span className="text-foreground">
                        {customerStatusLabel(order.status, ar)}
                      </span>
                    </span>
                  </span>
                  {pending === "order:" + order.orderId ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <NextIcon
                      className={
                        "h-5 w-5 text-muted-foreground transition-transform " +
                        (expanded ? "rotate-90" : "")
                      }
                      aria-hidden="true"
                    />
                  )}
                </button>

                {expanded ? (
                  <div className="border-t border-border px-4 pb-4 pt-3">
                    {items.length ? (
                      <div className="space-y-2">
                        {items.map((item) => (
                          <div
                            key={item.itemId}
                            className="flex items-start justify-between gap-3 text-sm"
                          >
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{item.title}</span>
                              <span className="text-[13px] text-muted-foreground">
                                {item.variantTitle ? item.variantTitle + " · " : ""}×{item.quantity}
                              </span>
                            </span>
                            <span className="shrink-0 font-medium tabular-nums">
                              {new Intl.NumberFormat(ar ? "ar-LB" : "en-US", {
                                style: "currency",
                                currency: order.currency || "USD",
                              }).format(item.lineTotal)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : pending !== "order:" + order.orderId ? (
                      <p className="text-[13px] text-muted-foreground">{copy.items}</p>
                    ) : null}

                    <div className="mt-3 rounded-lg bg-surface px-3 py-2.5 text-[13px] leading-snug text-muted-foreground">
                      {[order.city, order.deliveryAddress].filter(Boolean).join(" — ")}
                    </div>

                    {mapHref ? (
                      <a
                        href={mapHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex min-h-11 items-center gap-2 text-[13px] font-medium text-primary hover:underline"
                      >
                        <MapPinned className="h-4 w-4" aria-hidden="true" />
                        {copy.viewOnMap}
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        ) : (
          <div className="rounded-xl border border-border bg-card px-4 py-5 text-center text-[13px] text-muted-foreground">
            {copy.ordersEmpty}
          </div>
        )}
      </div>

      {error ? (
        <p
          role="status"
          className="mt-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
