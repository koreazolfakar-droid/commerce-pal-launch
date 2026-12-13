import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Package } from "lucide-react";
import { loadMyOrders } from "@/lib/customerAccount";
import { customerStatusLabel, isPastOrder } from "@/lib/customerOrderStatus";
import type { SupportOrderContext } from "./SupportChatContext";

/** Shared with the purchased-items picker so opening either loads the list once. */
export function useSupportOrderSummaries(viewerId: string, enabled = true) {
  return useQuery({
    queryKey: ["support-my-orders", viewerId],
    queryFn: () => loadMyOrders(100, true),
    enabled: enabled && Boolean(viewerId),
    staleTime: 30_000,
    gcTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

export function supportOrderNumber(order: { publicOrderNumber: string; orderNumber: number }) {
  return order.publicOrderNumber || String(order.orderNumber);
}

/** The newest order still on its way, which is what most customers write about. */
export function useLatestActiveSupportOrder(viewerId: string): SupportOrderContext | null {
  const { data } = useSupportOrderSummaries(viewerId);
  const active = (data ?? []).find((order) => order.orderId && !isPastOrder(order.status));
  return active
    ? { orderId: active.orderId, number: supportOrderNumber(active), status: active.status }
    : null;
}

export function SupportOrderChooser({
  viewerId,
  ar,
  disabled,
  onSelect,
  onCancel,
}: {
  viewerId: string;
  ar: boolean;
  disabled: boolean;
  onSelect: (order: SupportOrderContext) => void;
  onCancel: () => void;
}) {
  const query = useSupportOrderSummaries(viewerId);
  const orders = (query.data ?? []).filter((order) => Boolean(order.orderId)).slice(0, 6);
  const dateFormat = new Intl.DateTimeFormat(ar ? "ar-LB-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "short",
  });
  return (
    <section
      data-testid="support-order-chooser"
      aria-label={ar ? "اختر الطلب" : "Choose the order"}
      className="space-y-2 text-start"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{ar ? "عن أي طلب؟" : "Which order?"}</p>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-9 px-1 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          {ar ? "رجوع" : "Back"}
        </button>
      </div>
      {query.isPending ? (
        <p role="status" className="py-2 text-xs text-muted-foreground">
          {ar ? "جارٍ تحميل طلباتك…" : "Loading your orders…"}
        </p>
      ) : query.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 text-xs text-destructive"
        >
          <span>{ar ? "تعذر تحميل الطلبات" : "Could not load orders"}</span>
          <button type="button" className="min-h-9 underline" onClick={() => void query.refetch()}>
            {ar ? "إعادة المحاولة" : "Retry"}
          </button>
        </div>
      ) : !orders.length ? (
        <p className="py-2 text-xs text-muted-foreground">
          {ar
            ? "لا توجد طلبات في حسابك بعد. اكتب سؤالك أدناه وسيساعدك فريقنا."
            : "You have no orders yet. Type your question below and our team will help."}
        </p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {orders.map((order) => {
            const number = supportOrderNumber(order);
            const past = isPastOrder(order.status);
            return (
              <li key={order.orderId}>
                <button
                  type="button"
                  data-testid="support-order-chooser-item"
                  data-order-id={order.orderId}
                  disabled={disabled}
                  onClick={() => onSelect({ orderId: order.orderId, number, status: order.status })}
                  className="flex min-h-14 w-full items-center gap-3 bg-card px-3 py-2 text-start hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:opacity-50"
                >
                  <Package
                    aria-hidden="true"
                    className={
                      "size-5 shrink-0 " + (past ? "text-muted-foreground" : "text-primary")
                    }
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold tabular-nums">
                      <bdi>#{number}</bdi>
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {customerStatusLabel(order.status, ar)} ·{" "}
                      {dateFormat.format(new Date(order.createdAt))}
                    </span>
                  </span>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
