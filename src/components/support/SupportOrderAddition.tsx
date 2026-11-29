import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, LockKeyhole, Minus, Plus, Search, ShoppingBag } from "lucide-react";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { formatPrice } from "@/lib/productPricing";
import type { SupportProductContext } from "@/lib/supportChat";

type Addition = {
  id: string; order_id: string; public_order_number: string; title: string;
  variant_title: string | null; currency: string; unit_price: number; quantity: number;
  previous_total: number; status: "pending" | "approved" | "rejected" | "expired"; new_total: number | null;
  order_status?: string; payment_status?: string;
};
type EligibleOrder = {order_id:string;public_order_number:string;currency:string;total:number;created_at:string};
const price = (value: number, currency: string) => formatPrice(String(value), currency);
const additionKey = (viewerId: string, customerId: string) => ["support-order-additions", viewerId, customerId];
async function additionRpc(customerId: string, action: "list" | "orders" | "request" | "approve" | "reject", params: Record<string, unknown> = {}) {
  const { data, error } = await looseSupabase.rpc("support_order_additions", { p_customer_id: customerId, p_action: action, ...params });
  if (error) throw new Error(error.message);
  return data;
}
function useRefreshAdditions(viewerId: string, customerId: string) {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({queryKey: additionKey(viewerId, customerId)}),
      client.invalidateQueries({queryKey: ["support-chat", viewerId]}),
      client.invalidateQueries({queryKey: ["support-inbox", viewerId]}),
      client.invalidateQueries({queryKey: ["support-my-orders", viewerId]}),
      client.invalidateQueries({queryKey: ["support-addition-eligible-orders", viewerId]}),
      client.invalidateQueries({queryKey: ["my-orders"]}),
      client.invalidateQueries({queryKey: ["dashboard-orders"]}),
    ]);
  };
}
export function SupportAddItemComposer({ product, viewerId, ar, disabled, onDone }: {product: SupportProductContext; viewerId: string; ar: boolean; disabled: boolean; onDone: () => void}) {
  const [orderId, setOrderId] = useState("");
  const [qty, setQty] = useState(1);
  const [orderSearch, setOrderSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState(false);
  const requestId = useRef<string | null>(null);
  const lock = useRef(false);
  const refresh = useRefreshAdditions(viewerId, viewerId);
  const orders = useQuery({ queryKey: ["support-addition-eligible-orders", viewerId], queryFn: async () => (await additionRpc(viewerId, "orders")) as EligibleOrder[], enabled: opened && Boolean(viewerId), staleTime: 0, gcTime: 0, retry: false, refetchInterval: opened ? 5000 : false, refetchOnWindowFocus: "always" });
  const eligible = (orders.data ?? []).filter(o => o.currency === product.currency);
  const selected = eligible.find(o => o.order_id === orderId);
  const visibleOrders = eligible.filter(o => o.public_order_number.includes(orderSearch.trim().replace(/^#/, "")));
  const validQty = Number.isInteger(qty) && qty >= 1 && qty <= 20;
  function changeQuantity(value: number) {setQty(Math.min(20, Math.max(1, value))); requestId.current = null; setError("");}
  async function submit() {
    if (lock.current || disabled || orders.isError || !selected || !product.variant_id || !product.available || !Number.isInteger(qty) || qty < 1 || qty > 20) return;
    lock.current = true; setBusy(true); setError("");
    requestId.current ??= crypto.randomUUID();
    try {
      await additionRpc(viewerId, "request", {p_id: requestId.current, p_order_id: selected.order_id, p_variant_id: product.variant_id, p_quantity: qty, p_expected_price: product.price, p_expected_total: selected.total});
      await refresh();
      onDone();
    } catch { setError(ar ? "تعذر إرسال الطلب. تحقق من السعر وتوفر المنتج وحالة الطلب ثم حاول مجدداً." : "Could not request addition. Check price, stock and order status, then try again."); }
    finally {lock.current = false; setBusy(false);}
  }
  if (!product.variant_id || !product.available) return null;
  return <div className="space-y-2">
    <button type="button" data-testid="support-add-item-toggle" disabled={disabled || busy} aria-expanded={opened} onClick={() => setOpened(value => !value)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground focus-visible:ring-2 focus-visible:ring-ring"><Plus className="size-4" aria-hidden="true"/>{ar ? "إضافة إلى طلبية" : "Add item to order"}<ChevronDown className={"size-4 transition-transform "+(opened?"rotate-180":"")} aria-hidden="true"/></button>
    {opened && <div className="space-y-2 rounded-xl border border-border bg-card p-2">
      <p className="text-xs text-muted-foreground">{ar ? "اختر طلبية جديدة غير مدفوعة. لا يمكن تعديل الطلبية بعد تسليمها. لن يتغير الحساب إلا بعد موافقة الدعم." : "Choose a new unpaid order. Delivered orders cannot be changed. Your total changes only after staff approval."}</p>
      {eligible.length>3 && !selected && <label className="flex items-center gap-2 rounded-lg border border-input bg-background px-2"><Search className="size-4 text-muted-foreground" aria-hidden="true"/><input value={orderSearch} onChange={e=>setOrderSearch(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")e.preventDefault();}} placeholder={ar?"رقم الطلب…":"Order number…"} aria-label={ar?"بحث عن طلب":"Search orders"} className="min-h-10 min-w-0 flex-1 bg-transparent text-base outline-none"/></label>}
      {orders.isPending ? <p role="status" className="text-xs">{ar ? "جارٍ تحميل الطلبات…" : "Loading orders…"}</p> : orders.isError ? <button type="button" onClick={() => void orders.refetch()} className="text-xs text-destructive underline">{ar ? "تعذر التحميل. إعادة المحاولة" : "Could not load orders. Retry"}</button> : !eligible.length ? <p className="flex items-center gap-2 rounded-lg bg-muted/50 p-3 text-xs"><LockKeyhole className="size-4 shrink-0 text-muted-foreground" aria-hidden="true"/>{ar ? "لا توجد طلبيات قابلة للإضافة. الطلبات المسلّمة أو المؤكدة أو المدفوعة مقفلة." : "No eligible orders. Delivered, confirmed or paid orders are locked for additions."}</p> : selected ? <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 p-2 text-xs"><div className="min-w-0"><p className="flex items-center gap-1 font-semibold"><Check className="size-4 text-primary"/><bdi>#{selected.public_order_number}</bdi></p><p className="text-muted-foreground">{price(selected.total,selected.currency)}</p></div><button type="button" disabled={busy||disabled} onClick={()=>{setOrderId("");setOrderSearch("");requestId.current=null;setError("");}} className="min-h-10 shrink-0 px-2 font-medium text-primary">{ar?"تغيير":"Change"}</button></div> : <div className="max-h-36 space-y-1 overflow-y-auto overscroll-contain">{!visibleOrders.length&&<p className="p-2 text-xs text-muted-foreground">{ar?"لا نتائج":"No matching orders"}</p>}{visibleOrders.map(order => <button key={order.order_id} type="button" disabled={busy || disabled} aria-pressed={orderId === order.order_id} data-testid="support-add-item-order" onClick={() => {setOrderId(order.order_id); requestId.current = null; setError("");}} className={"flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-2 text-xs " + (orderId === order.order_id ? "border-primary bg-primary/10" : "border-border")}><span className="min-w-0 text-start"><bdi className="block font-semibold">#{order.public_order_number}</bdi><span className="block text-muted-foreground">{new Date(order.created_at).toLocaleDateString(ar?"ar-LB":"en-GB")}</span></span><bdi className="shrink-0 font-medium">{price(order.total,order.currency)}</bdi></button>)}</div>}
      <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">{ar?"الكمية":"Quantity"}</span><div className="flex items-center rounded-xl border border-border bg-background"><button type="button" disabled={busy||disabled||qty<=1} onClick={()=>changeQuantity(qty-1)} aria-label={ar?"تقليل الكمية":"Decrease quantity"} className="grid size-11 place-items-center disabled:opacity-40"><Minus className="size-4"/></button><output className="min-w-8 text-center text-sm font-semibold tabular-nums">{qty}</output><button type="button" disabled={busy||disabled||qty>=20} onClick={()=>changeQuantity(qty+1)} aria-label={ar?"زيادة الكمية":"Increase quantity"} className="grid size-11 place-items-center disabled:opacity-40"><Plus className="size-4"/></button></div></div>
      {selected && validQty && <dl className="space-y-2 rounded-xl bg-muted/40 p-3 text-xs"><div className="flex justify-between gap-2"><dt className="text-muted-foreground">{ar?"المجموع الحالي":"Current total"}</dt><dd><bdi>{price(selected.total,product.currency)}</bdi></dd></div><div className="flex justify-between gap-2"><dt className="text-muted-foreground">{ar?"الإضافة":"Additional item"} × {qty}</dt><dd><bdi>{price(qty*product.price,product.currency)}</bdi></dd></div><div className="flex items-center justify-between gap-2 border-t border-border pt-2"><dt className="font-semibold">{ar?"المجموع المتوقع":"Estimated new total"}</dt><dd className="text-lg font-semibold text-primary"><bdi>{price(selected.total + qty * product.price,product.currency)}</bdi></dd></div></dl>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <button type="button" data-testid="support-add-item-request" disabled={disabled || busy || orders.isError || !selected || !Number.isInteger(qty) || qty<1 || qty>20} onClick={() => void submit()} className="min-h-10 w-full rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busy ? (ar ? "جارٍ الإرسال…" : "Sending…") : (ar ? "طلب موافقة الدعم" : "Request addition")}</button>
    </div>}
  </div>;
}
export function SupportOrderAdditionCards({customerId,viewerId,staff,ar,canSend}: {customerId:string;viewerId:string;staff:boolean;ar:boolean;canSend:boolean}) {
  const [confirm, setConfirm] = useState<{id:string;action:"approve"|"reject"}|null>(null);
  const [showHistory,setShowHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const refresh = useRefreshAdditions(viewerId, customerId);
  const query = useQuery({queryKey:additionKey(viewerId,customerId),queryFn:async () => (await additionRpc(customerId,"list")) as Addition[],enabled:Boolean(viewerId && customerId),refetchInterval:q=>q.state.status==="error"?15_000:5_000,gcTime:0,retry:false});
  async function decide() {
    if (!confirm || lock.current || !staff || !canSend || query.isError || !query.data?.some(row=>row.id===confirm.id && row.status==="pending" && row.order_status==="new" && row.payment_status==="unpaid")) return;
    lock.current=true;setBusy(true);setError("");
    try {await additionRpc(customerId,confirm.action,{p_id:confirm.id});setConfirm(null);await refresh();}
    catch {setError(ar ? "تعذر تنفيذ الإجراء. قد يكون الطلب أو السعر أو المخزون تغيّر. اطلب طلب إضافة جديداً أو ارفض الطلب الحالي." : "Could not complete action. The order, price or stock may have changed. Request a new addition or reject this one.");}
    finally {lock.current=false;setBusy(false);}
  }
  if (!query.data?.length) return null;
  const pending = query.data.filter(row=>row.status==="pending");
  const expired = query.data.filter(row=>row.status==="expired");
  const history = query.data.filter(row=>row.status!=="pending");
  const visible = [...pending,...(showHistory?history.slice(0,20):expired.slice(0,1))];
  return <section data-testid="support-order-additions" className="space-y-2 py-2" aria-label={ar ? "طلبات إضافة المنتجات" : "Order addition requests"}>
    {history.length>0 && <button type="button" aria-expanded={showHistory} onClick={()=>setShowHistory(value=>!value)} className="mx-auto flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-muted-foreground">{ar?"سجل طلبات الإضافة":"Addition history"} · {history.length}<ChevronDown className={"size-4 "+(showHistory?"rotate-180":"")}/></button>}
    {visible.map(row => <div key={row.id} data-testid="support-order-addition-card" className="mx-auto w-full max-w-sm space-y-2.5 rounded-xl border border-border bg-card p-3 text-sm shadow-sm">
      <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-xs font-semibold"><ShoppingBag className="size-4 text-primary" aria-hidden="true"/>{ar ? "إضافة إلى الطلب" : "Add item"} · <bdi>#{row.public_order_number}</bdi></span><span className={"shrink-0 rounded-full px-2 py-1 text-[11px] font-medium " + (row.status==="approved"?"bg-emerald-500/10 text-emerald-700 dark:text-emerald-300":row.status==="rejected"?"bg-destructive/10 text-destructive":row.status==="expired"?"bg-muted text-muted-foreground":"bg-amber-500/10 text-amber-800 dark:text-amber-300")}>{row.status==="approved"?(ar?"تمت الإضافة":"Added"):row.status==="rejected"?(ar?"مرفوض":"Declined"):row.status==="expired"?(ar?"غير قابل للإضافة":"Locked"):(ar?"بانتظار الموافقة":"Pending approval")}</span></div>
      <p className="break-words font-medium" dir="auto">{row.title}</p>{row.variant_title && !/^default( title)?$/i.test(row.variant_title) && <p className="text-xs text-muted-foreground" dir="auto">{row.variant_title}</p>}
      <p className="text-xs text-muted-foreground"><bdi>{price(row.unit_price,row.currency)}</bdi> × {row.quantity}</p>
      <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/40 p-2.5 text-xs"><span>{ar?"الحساب السابق":"Previous total"} <bdi className="mt-1 block text-sm font-medium">{price(row.previous_total,row.currency)}</bdi></span><span className="font-semibold">{ar?"الحساب الجديد":"New total"} <bdi className="mt-1 block text-lg font-semibold text-primary">{price(row.new_total ?? row.previous_total + row.unit_price*row.quantity,row.currency)}</bdi>{row.status!=="approved" && <span className="block font-normal text-muted-foreground">{ar?"تقديري":"Proposed"}</span>}</span></div>
      {row.status==="expired" && <p data-testid="support-addition-locked" className="flex items-start gap-1.5 rounded-lg bg-muted/50 p-2 text-xs text-muted-foreground"><LockKeyhole className="size-4 shrink-0" aria-hidden="true"/>{["delivered","done"].includes(row.order_status??"")?(ar?"تم تسليم الطلبية. لا يمكن تعديلها أو إضافة منتجات إليها.":"Order delivered. Items and totals are locked."):(ar?"تغيّرت حالة الطلبية أو حسابها. لا يمكن الموافقة على طلب الإضافة القديم.":"Order status or total changed. This addition can no longer be approved.")}</p>}
      {staff && canSend && row.status==="pending" && row.order_status==="new" && row.payment_status==="unpaid" && !query.isError && <div className="flex gap-2"><button type="button" disabled={busy} data-testid="support-add-item-approve" onClick={()=>{setError("");setConfirm({id:row.id,action:"approve"});}} className="min-h-10 flex-1 rounded-lg bg-primary px-2 text-xs font-semibold text-primary-foreground">{ar?"موافقة وإضافة":"Approve & add"}</button><button type="button" disabled={busy} onClick={()=>{setError("");setConfirm({id:row.id,action:"reject"});}} className="min-h-10 rounded-lg border border-border px-3 text-xs">{ar?"رفض":"Decline"}</button></div>}
      {confirm?.id===row.id && row.status==="pending" && row.order_status==="new" && row.payment_status==="unpaid" && !query.isError && <div className="space-y-2 border-t border-border pt-2"><p className="text-xs">{confirm.action==="approve"?(ar?"تأكيد إضافة المنتج وتعديل إجمالي الطلب؟":"Confirm adding the item and updating the order total?"):(ar?"رفض طلب الإضافة؟":"Decline this addition?")}</p>{error && <p role="alert" className="text-xs text-destructive">{error}</p>}<div className="flex gap-2"><button type="button" disabled={busy||!canSend} data-testid="support-add-item-confirm" onClick={()=>void decide()} className="min-h-10 rounded-lg bg-primary px-3 text-xs text-primary-foreground">{busy?(ar?"جارٍ التنفيذ…":"Working…"):(ar?"تأكيد":"Confirm")}</button><button type="button" disabled={busy} onClick={()=>setConfirm(null)} className="min-h-10 rounded-lg border border-border px-3 text-xs">{ar?"إلغاء":"Cancel"}</button></div></div>}
    </div>)}
  </section>;
}
