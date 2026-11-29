import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Package, ChevronRight } from "lucide-react";
import { ProductImage } from "@/components/ProductImage";
import { loadMyOrderItems, loadMyOrders, type CustomerOrderItem } from "@/lib/customerAccount";

export type PurchasedSelection = { item: CustomerOrderItem; orderNumber: string };

export function PurchasedItemPreview({ selection, ar }: { selection: PurchasedSelection; ar: boolean }) {
  const { item, orderNumber } = selection;
  return <div className="flex min-w-0 items-center gap-2.5 text-start">
    {item.imageUrl ? <ProductImage url={item.imageUrl} alt="" size={96} className="size-12 shrink-0 rounded-lg bg-muted"/> : <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-muted"><Package aria-hidden="true" className="size-5 text-muted-foreground"/></span>}
    <div className="min-w-0 flex-1">
      <p dir="auto" className="break-words text-sm font-semibold">{item.title}</p>
      <p dir="auto" className="break-words text-xs text-muted-foreground">{item.variantTitle && !/^default( title)?$/i.test(item.variantTitle) ? item.variantTitle + " · " : ""}{ar ? "طلب" : "Order"} <bdi>#{orderNumber}</bdi></p>
    </div>
  </div>;
}

export function SupportPurchasedPicker({ viewerId, ar, disabled, onSelect }: { viewerId: string; ar: boolean; disabled: boolean; onSelect: (value: PurchasedSelection) => void }) {
  const [chosenOrder, setChosenOrder] = useState("");
  const ordersQuery = useQuery({
    queryKey: ["support-my-orders", viewerId],
    queryFn: () => loadMyOrders(100),
    gcTime: 0, retry: false,
  });
  const orders = (ordersQuery.data ?? []).filter(order => order.status !== "cancelled");
  const order = orders.find(candidate => candidate.orderId === chosenOrder) ?? orders[0];
  const orderNumber = order ? order.publicOrderNumber || String(order.orderNumber) : "";
  const itemsQuery = useQuery({
    queryKey: ["support-my-order-items", viewerId, order?.orderId],
    queryFn: () => loadMyOrderItems(order!.orderId),
    enabled: Boolean(order?.orderId),
    gcTime: 0, retry: false,
  });
  const error = ordersQuery.isError || itemsQuery.isError;
  return <section data-testid="support-purchased-picker" aria-label={ar ? "منتجات طلباتي" : "My ordered products"} className="space-y-2 rounded-xl border border-border bg-background p-2.5">
    {ordersQuery.isPending ? <p role="status" className="text-xs text-muted-foreground">{ar ? "جارٍ تحميل طلباتك…" : "Loading your orders…"}</p> : error ? <div role="alert" className="flex items-center justify-between gap-2 text-xs text-destructive"><span>{ar ? "تعذر تحميل الطلبات" : "Could not load orders"}</span><button type="button" className="min-h-9 underline" onClick={() => void (ordersQuery.isError ? ordersQuery.refetch() : itemsQuery.refetch())}>{ar ? "إعادة المحاولة" : "Retry"}</button></div> : !order ? <p className="text-xs text-muted-foreground">{ar ? "لا توجد طلبات مرتبطة بحسابك بعد." : "You have no orders linked to your account yet."}</p> : <>
      <label className="block text-xs font-medium text-muted-foreground">{ar ? "اختر طلباً" : "Choose an order"}
        <select data-testid="support-purchased-order" value={order.orderId} onChange={event => setChosenOrder(event.target.value)} className="mt-1 block min-h-10 w-full rounded-lg border border-input bg-card px-2 text-sm text-foreground">
          {orders.map(candidate => <option key={candidate.orderId} value={candidate.orderId}>#{candidate.publicOrderNumber || candidate.orderNumber} · {new Date(candidate.createdAt).toLocaleDateString(ar ? "ar-LB" : "en-GB")}</option>)}
        </select>
      </label>
      <div className="max-h-40 space-y-1 overflow-y-auto overscroll-contain">
        {itemsQuery.isPending ? <p role="status" className="text-xs text-muted-foreground">{ar ? "جارٍ تحميل المنتجات…" : "Loading products…"}</p> : !itemsQuery.data?.length ? <p className="text-xs text-muted-foreground">{ar ? "لا توجد منتجات في هذا الطلب." : "No items in this order."}</p> : itemsQuery.data.map(item => <button key={item.itemId} data-testid="support-purchased-item" type="button" disabled={disabled} onClick={() => onSelect({ item, orderNumber })} className="flex w-full items-center gap-2 rounded-lg border border-border bg-card p-2 text-start hover:border-primary focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"><div className="min-w-0 flex-1"><PurchasedItemPreview selection={{ item, orderNumber }} ar={ar}/></div><ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground rtl:rotate-180"/></button>)}
      </div>
    </>}
  </section>;
}
