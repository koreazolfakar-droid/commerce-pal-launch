import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShoppingBag } from "lucide-react";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { formatPrice } from "@/lib/productPricing";
import { fetchProductByHandle } from "@/lib/storefrontData";
import { supportProductPreview, type SupportProductContext } from "@/lib/supportChat";

export type SupportOrderAddition = {
  id: string; order_id: string; public_order_number: string; title: string; variant_id: string;
  variant_title: string | null; currency: string; unit_price: number; quantity: number;
  request_message_id?: string | null; decision_message_id?: string | null;
  previous_total: number; status: "pending" | "approved" | "rejected"; new_total: number | null;
};
type EligibleOrder = {order_id:string;public_order_number:string;currency:string;total:number;created_at:string;status?:"new"|"confirmed"};
const price = (value: number, currency: string) => formatPrice(String(value), currency);
const additionKey = (viewerId: string, customerId: string) => ["support-order-additions", viewerId, customerId];
async function additionRpc(customerId: string, action: "list" | "orders" | "request" | "approve" | "reject", params: Record<string, unknown> = {}) {
  const { data, error } = await looseSupabase.rpc("support_order_additions", { p_customer_id: customerId, p_action: action, ...params });
  if (error) throw new Error(error.message);
  return data;
}
export function useSupportOrderAdditions(viewerId: string, customerId: string, enabled = true) {
  return useQuery({queryKey:additionKey(viewerId,customerId),queryFn:async () => (await additionRpc(customerId,"list")) as SupportOrderAddition[],enabled:enabled && Boolean(viewerId && customerId),refetchInterval:q=>q.state.status==="error"?15_000:5_000,gcTime:0,retry:false});
}
export function useSupportAdditionsForMessages(viewerId: string, customerId: string, ids: string[], connected:boolean) {
  return useQuery<SupportOrderAddition[]>({queryKey:["support-additions-by-message",viewerId,customerId,ids],enabled:Boolean(viewerId && customerId && ids.length),gcTime:0,retry:false,refetchInterval:q=>q.state.status==="error"?15000:connected?15000:5000,queryFn:async ({signal})=>{
    const {data,error}=await looseSupabase.rpc("support_order_additions_for_messages",{p_customer_id:customerId,p_message_ids:ids}).abortSignal(signal);
    if(error?.code==="PGRST202") return [] as SupportOrderAddition[];
    if(error) throw new Error(error.message);
    return (data??[]) as SupportOrderAddition[];
  }});
}
export function useSupportAdditionsForOrders(viewerId:string, customerId:string, ids:string[], enabled:boolean) {
  return useQuery<SupportOrderAddition[]>({queryKey:["support-additions-by-order",viewerId,customerId,ids],enabled:enabled&&Boolean(viewerId&&customerId&&ids.length),gcTime:0,retry:false,refetchInterval:15000,queryFn:async ({signal})=>{
    const {data,error}=await looseSupabase.rpc("support_order_additions_for_orders",{p_customer_id:customerId,p_order_ids:ids}).abortSignal(signal);
    if(error?.code==="PGRST202") return ((await additionRpc(customerId,"list")) as SupportOrderAddition[]).filter(row=>ids.includes(row.order_id));
    if(error)throw new Error(error.message);
    return (data??[]) as SupportOrderAddition[];
  }});
}
function useRefreshAdditions(viewerId: string, customerId: string) {
  const client = useQueryClient();
  return async () => {
    await Promise.all([
      client.invalidateQueries({queryKey: additionKey(viewerId, customerId)}),
      client.invalidateQueries({queryKey: ["support-additions-by-message",viewerId,customerId]}),
      client.invalidateQueries({queryKey: ["support-additions-by-order",viewerId,customerId]}),
      client.invalidateQueries({queryKey: ["support-chat", viewerId]}),
      client.invalidateQueries({queryKey: ["support-inbox", viewerId]}),
      client.invalidateQueries({queryKey: ["support-my-orders", viewerId]}),
      client.invalidateQueries({queryKey: ["support-addition-eligible-orders", viewerId]}),
      client.invalidateQueries({queryKey: ["my-orders"]}),
      client.invalidateQueries({queryKey: ["dashboard-orders"]}),
      client.invalidateQueries({queryKey: ["support-account-orders", viewerId, customerId]}),
      client.invalidateQueries({queryKey: ["support-account-order-detail", viewerId, customerId]}),
    ]);
  };
}
export function SupportAddItemComposer({ product, viewerId, ar, disabled, onDone, initiallyOpen=false }: {product: SupportProductContext; viewerId: string; ar: boolean; disabled: boolean; onDone: () => void; initiallyOpen?:boolean}) {
  const [orderId, setOrderId] = useState("");
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState(initiallyOpen);
  const requestId = useRef<string | null>(null);
  const lock = useRef(false);
  const refresh = useRefreshAdditions(viewerId, viewerId);
  const client = useQueryClient();
  const orders = useQuery({ queryKey: ["support-addition-eligible-orders", viewerId], queryFn: async () => (await additionRpc(viewerId, "orders")) as EligibleOrder[], enabled: opened && Boolean(viewerId), staleTime: 15_000, gcTime: 0, retry: false });
  const eligible = (orders.data ?? []).filter(o => o.currency === product.currency);
  const selected = eligible.find(o => o.order_id === orderId);
  async function submit() {
    if (lock.current || disabled || !selected || !product.variant_id || !product.available || !Number.isInteger(qty) || qty < 1 || qty > 20) return;
    lock.current = true; setBusy(true); setError("");
    requestId.current ??= crypto.randomUUID();
    try {
      const result = await additionRpc(viewerId, "request", {p_id: requestId.current, p_order_id: selected.order_id, p_variant_id: product.variant_id, p_quantity: qty, p_expected_price: product.price, p_expected_total: selected.total}) as {id:string;status:SupportOrderAddition["status"]};
      if (result.id !== requestId.current || !["pending","approved","rejected"].includes(result.status)) throw new Error("Unconfirmed addition request");
      // Only display a pending card after the server has acknowledged this request.
      // Do not turn a successful commit into a failed send if a refetch fails.
      if (result.status === "pending") {
        const key = additionKey(viewerId,viewerId);
        await client.cancelQueries({queryKey:key,exact:true});
        client.setQueryData<SupportOrderAddition[]>(key, rows => {
          const existing = rows?.find(row => row.id === result.id);
          if (existing) return rows;
          return [{id:result.id,order_id:selected.order_id,public_order_number:selected.public_order_number,title:product.title,variant_id:product.variant_id!,variant_title:product.variant ?? null,currency:product.currency,unit_price:product.price,quantity:qty,previous_total:selected.total,status:"pending",new_total:null},...(rows ?? [])];
        });
      }
      onDone();
      void refresh().catch(() => {});
    } catch (cause) {
      const reason=cause instanceof Error?cause.message:"";
      const messages:Record<string,[string,string]>={
        "Only new unpaid orders can be amended":["يمكن تعديل الطلبية الجديدة غير المدفوعة فقط.","Only new unpaid orders can be amended."],
        "Only new or confirmed unpaid orders can be amended":["الطلبية ليست جديدة أو مؤكدة وغير مدفوعة.","Only new or confirmed unpaid orders can be amended."],
        "Order total changed; refresh the quote":["تغيّر إجمالي الطلبية. اخترها مجدداً.","Order total changed. Select the order again."],
        "Product unavailable or price changed; request a new quote":["تغيّر السعر أو توفر المنتج. اختر المنتج مجدداً.","Price or availability changed. Select the product again."],
        "Insufficient stock":["الكمية المطلوبة غير متوفرة في المخزون.","Insufficient stock for the requested quantity."],
        "Support conversation unavailable":["أعد فتح المحادثة قبل طلب الإضافة.","Reopen the conversation before requesting an addition."],
        "Too many pending additions":["لديك طلبات إضافة معلّقة كثيرة. انتظر قرار الدعم.","Too many pending additions. Wait for staff decisions."]
      };
      setError(messages[reason]?.[ar?0:1]??(ar?"تعذر إرسال الطلب. تحقق من الاتصال وحالة الطلب ثم حاول مجدداً.":"Could not request addition. Check your connection and order status, then retry."));
      if(reason==="Order total changed; refresh the quote"){requestId.current=null;setOrderId("");void orders.refetch();}
    }
    finally {lock.current = false; setBusy(false);}
  }
  if (!product.variant_id || !product.available) return null;
  return <div className="space-y-2">
    {!initiallyOpen && <button type="button" data-testid="support-add-item-toggle" disabled={disabled || busy} aria-expanded={opened} onClick={() => setOpened(value => !value)} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 text-sm font-semibold text-primary"><Plus className="size-4" aria-hidden="true"/>{ar ? "إضافة إلى طلبية" : "Add item to order"}</button>}
    {opened && <div className="space-y-2 rounded-xl border border-border bg-card p-2">
      <p className="text-xs text-muted-foreground">{ar ? "اختر طلبية جديدة أو مؤكدة غير مدفوعة. لن يتغير الحساب إلا بعد موافقة الدعم." : "Choose a new or confirmed unpaid order. Your total changes only after staff approval."}</p>
      {orders.isPending ? <p role="status" className="text-xs">{ar ? "جارٍ تحميل الطلبات…" : "Loading orders…"}</p> : orders.isError ? <button type="button" onClick={() => void orders.refetch()} className="text-xs text-destructive underline">{ar ? "تعذر التحميل. إعادة المحاولة" : "Could not load orders. Retry"}</button> : !eligible.length ? <p className="text-xs">{ar ? "لا توجد طلبيات مؤهلة غير مدفوعة بهذه العملة. لا يمكن تعديل الطلبات قيد التجهيز أو الشحن أو المسلّمة أو المدفوعة من هنا." : "No eligible unpaid orders in this currency. Processing, shipped, delivered or paid orders cannot be changed here."}</p> : <div className="max-h-36 space-y-1 overflow-y-auto overscroll-contain">{eligible.map(order => <button key={order.order_id} type="button" disabled={busy || disabled} aria-pressed={orderId === order.order_id} data-testid="support-add-item-order" onClick={() => {setOrderId(order.order_id); requestId.current = null; setError("");}} className={"flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border px-2 text-xs " + (orderId === order.order_id ? "border-primary bg-primary/10" : "border-border")}><span className="flex flex-col items-start gap-0.5"><bdi>#{order.public_order_number}</bdi><span className="text-[10px] text-muted-foreground">{order.status==="confirmed"?(ar?"مؤكدة":"Confirmed"):(ar?"جديدة":"New")}</span></span><bdi>{price(order.total,order.currency)}</bdi></button>)}</div>}
      <label className="flex items-center justify-between text-xs">{ar ? "الكمية" : "Quantity"}<input type="number" min={1} max={20} value={qty} disabled={busy || disabled} onKeyDown={e => {if(e.key==="Enter") e.preventDefault();}} onChange={e => {setQty(Number(e.target.value)); requestId.current = null; setError("");}} className="min-h-10 w-20 rounded-lg border border-border bg-background px-2 text-base"/></label>
      {selected && <p className="text-xs">{ar ? "المبلغ المتوقع بعد الإضافة:" : "Estimated updated total:"} <bdi className="font-semibold">{price(selected.total + qty * product.price,product.currency)}</bdi></p>}
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      <button type="button" data-testid="support-add-item-request" disabled={disabled || busy || !selected || !Number.isInteger(qty) || qty<1 || qty>20} onClick={() => void submit()} className="min-h-10 w-full rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busy ? (ar ? "جارٍ الإرسال…" : "Sending…") : (ar ? "طلب موافقة الدعم" : "Request addition")}</button>
    </div>}
  </div>;
}
// A conversation card is only a historical snapshot. Refresh the selected variant
// before quoting an order amendment; the server still validates price and stock.
export function SupportMessageAddition({product,viewerId,ar,disabled,onDone}:{product:SupportProductContext;viewerId:string;ar:boolean;disabled:boolean;onDone:()=>void}) {
  const current=useQuery({queryKey:["support-addition-live-product",viewerId,product.handle],queryFn:()=>fetchProductByHandle(product.handle),enabled:Boolean(viewerId&&product.handle),gcTime:0,staleTime:0,retry:false});
  if(current.isPending)return <p role="status" className="p-2 text-xs">{ar?"جارٍ التحقق من السعر والتوفر…":"Checking current price and availability…"}</p>;
  if(current.isError)return <button type="button" onClick={()=>void current.refetch()} className="min-h-10 text-xs text-destructive underline">{ar?"تعذر التحقق. إعادة المحاولة":"Could not check product. Retry"}</button>;
  const item=current.data;
  const variant=item?.node.variants.edges.find(edge=>edge.node.id===product.variant_id)?.node;
  if(!item||item.node.id!==product.product_id||!variant)return <p role="status" className="p-2 text-xs text-muted-foreground">{ar?"هذا الخيار لم يعد متوفراً. اختر المنتج مجدداً من المتجر.":"This variant is no longer available. Choose the product again from the store."}</p>;
  const live=supportProductPreview(item,variant);
  if(!live.available)return <p role="status" className="p-2 text-xs text-muted-foreground">{ar?"المنتج غير متوفر حالياً.":"Product is currently unavailable."}</p>;
  return <div className="space-y-2 pt-1"><p className="text-xs">{ar?"السعر الحالي:":"Current price:"} <bdi className="font-semibold">{price(live.price,live.currency)}</bdi></p><SupportAddItemComposer key={live.product_id+":"+live.variant_id+":"+live.price+":"+live.currency} product={live} viewerId={viewerId} ar={ar} disabled={disabled} onDone={onDone} initiallyOpen/></div>;
}
export function SupportOrderAdditionCards({customerId,viewerId,staff,ar,canSend,rows,inline=false}: {customerId:string;viewerId:string;staff:boolean;ar:boolean;canSend:boolean;rows:SupportOrderAddition[];inline?:boolean}) {
  const [confirm, setConfirm] = useState<{id:string;action:"approve"|"reject";viewerId:string;customerId:string}|null>(null);
  const [visibleCount, setVisibleCount] = useState(5);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const refresh = useRefreshAdditions(viewerId, customerId);
  const client = useQueryClient();
  const pending = rows.filter(row => row.status === "pending");
  const resolved = rows.filter(row => row.status !== "pending");
  const activeConfirm = confirm?.viewerId === viewerId && confirm?.customerId === customerId && pending.some(row => row.id === confirm.id) ? confirm : null;
  async function decide() {
    if (!activeConfirm || !pending.some(row => row.id === activeConfirm.id) || lock.current || !staff || !canSend) return;
    lock.current=true;setBusy(true);setError("");
    try {
      const result = await additionRpc(customerId,activeConfirm.action,{p_id:activeConfirm.id}) as {id:string;status:SupportOrderAddition["status"];new_total?:number};
      if (result.id !== activeConfirm.id || !["approved","rejected"].includes(result.status)) throw new Error("Addition not resolved");
      await client.cancelQueries({queryKey:additionKey(viewerId,customerId),exact:true});
      client.setQueryData<SupportOrderAddition[]>(additionKey(viewerId,customerId), rows => rows?.map(row => row.id===result.id ? {...row,status:result.status,new_total:result.new_total ?? row.new_total} : row));
      client.setQueriesData<SupportOrderAddition[]>({queryKey:["support-additions-by-message",viewerId,customerId]},rows=>rows?.map(row=>row.id===result.id?{...row,status:result.status,new_total:result.new_total??row.new_total}:row));
      client.setQueriesData<SupportOrderAddition[]>({queryKey:["support-additions-by-order",viewerId,customerId]},rows=>rows?.map(row=>row.id===result.id?{...row,status:result.status,new_total:result.new_total??row.new_total}:row));
      setConfirm(null);void refresh().catch(() => {});
    }
    catch (cause) {
      const reason = cause instanceof Error ? cause.message : "";
      const known = /^(Only new unpaid orders can be amended|Only new or confirmed unpaid orders can be amended|Order changed; request a new quote|Product unavailable or price changed; request a new quote|Insufficient stock|Support conversation unavailable|Support action denied|Support access denied|Existing variant requires manual order review|Order already has inventory reservations|Order totals require manual review)$/;
      const arabic: Record<string,string> = {
        "Only new unpaid orders can be amended":"لا يمكن تعديل طلبية ليست جديدة وغير مدفوعة.",
         "Only new or confirmed unpaid orders can be amended":"يمكن تعديل الطلبية الجديدة أو المؤكدة غير المدفوعة فقط.",
        "Order changed; request a new quote":"تغيّرت الطلبية. ارفض هذا الطلب واطلب عرضاً جديداً من الزبون.",
        "Product unavailable or price changed; request a new quote":"تغيّر السعر أو التوفر. يلزم طلب جديد.",
        "Insufficient stock":"المخزون غير كافٍ.",
        "Support conversation unavailable":"أعد فتح المحادثة أولاً.",
        "Support action denied":"لا تملك صلاحية تنفيذ الإجراء.",
        "Support access denied":"لا تملك صلاحية الوصول.",
        "Existing variant requires manual order review":"تحتاج الطلبية إلى مراجعة يدوية.",
        "Order already has inventory reservations":"الطلبية مرتبطة بحجوزات مخزون.",
        "Order totals require manual review":"يجب مراجعة إجمالي الطلبية يدوياً."
      };
      setError(ar ? (arabic[reason] ?? "تعذر تنفيذ الإجراء. تحقق من الطلب والصلاحيات.") : (known.test(reason) ? reason : "Could not complete action. Check order status and permissions."));
    }
    finally {lock.current=false;setBusy(false);}
  }
  // Inline cards are attached to an authoritative message ID. The optional drawer lists pending actions only.
  if (!pending.length && !resolved.length) return null;
  return <section data-testid={inline?"support-order-additions-inline":"support-order-additions"} className="space-y-2 py-2" aria-label={ar ? "طلبات إضافة المنتجات" : "Order addition requests"}>
    {[...pending.slice(0,visibleCount), ...(inline ? resolved : [])].map(row => <div key={row.id} data-testid="support-order-addition-card" className={"space-y-2 rounded-xl border border-border bg-card p-3 text-sm " + (inline ? "w-full" : "max-w-[min(85%,24rem)] " + (staff ? "me-auto" : "ms-auto"))}>
      <div className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-xs font-semibold"><ShoppingBag className="size-4 text-primary" aria-hidden="true"/>{ar ? "إضافة إلى الطلب" : "Add item"} · <bdi>#{row.public_order_number}</bdi></span><span className={"text-xs font-medium " + (row.status==="approved"?"text-success":row.status==="rejected"?"text-destructive":"text-muted-foreground")}>{row.status==="approved"?(ar?"تمت الموافقة والإضافة":"Approved ✓"):row.status==="rejected"?(ar?"مرفوض":"Declined"):(ar?"بانتظار الموافقة":"Pending approval")}</span></div>
      <p className="break-words font-medium" dir="auto">{row.title}</p>{row.variant_title && !/^default( title)?$/i.test(row.variant_title) && <p className="text-xs text-muted-foreground" dir="auto">{row.variant_title}</p>}
      <p className="text-xs text-muted-foreground"><bdi>{price(row.unit_price,row.currency)}</bdi> × {row.quantity}</p>
      <div className="flex justify-between gap-2 border-t border-border pt-2 text-xs"><span>{ar?"الحساب السابق":"Previous total"} <bdi>{price(row.previous_total,row.currency)}</bdi></span><span className="font-semibold">{row.status==="approved"?(ar?"الحساب الجديد":"New total"):(ar?"الحساب المقترح":"Proposed total")} <bdi>{price(row.new_total ?? row.previous_total + row.unit_price*row.quantity,row.currency)}</bdi>{row.status!=="approved" && <span className="block font-normal text-muted-foreground">{ar?"تقديري":"Proposed"}</span>}</span></div>
      {staff && !canSend && row.status==="pending" && <p className="text-xs text-muted-foreground">{ar ? "أعد فتح المحادثة أو تحقّق من حالتها لاتخاذ القرار." : "Reopen the conversation or verify its status to decide."}</p>}
      {staff && canSend && row.status==="pending" && <div className="flex gap-2"><button type="button" disabled={busy} data-testid="support-add-item-approve" onClick={()=>{setError("");setConfirm({id:row.id,action:"approve",viewerId,customerId});}} className="min-h-10 flex-1 rounded-lg bg-primary px-2 text-xs font-semibold text-primary-foreground">{ar?"موافقة وإضافة":"Approve & add"}</button><button type="button" disabled={busy} onClick={()=>{setError("");setConfirm({id:row.id,action:"reject",viewerId,customerId});}} className="min-h-10 rounded-lg border border-border px-3 text-xs">{ar?"رفض":"Decline"}</button></div>}
      {activeConfirm?.id===row.id && <div className="space-y-2 border-t border-border pt-2"><p className="text-xs">{activeConfirm.action==="approve"?(ar?"تأكيد إضافة المنتج وتعديل إجمالي الطلب؟":"Confirm adding the item and updating the order total?"):(ar?"رفض طلب الإضافة؟":"Decline this addition?")}</p>{error && <p role="alert" className="text-xs text-destructive">{error}</p>}<div className="flex gap-2"><button type="button" disabled={busy||!canSend} data-testid="support-add-item-confirm" onClick={()=>void decide()} className="min-h-10 rounded-lg bg-primary px-3 text-xs text-primary-foreground">{busy?(ar?"جارٍ التنفيذ…":"Working…"):(ar?"تأكيد":"Confirm")}</button><button type="button" disabled={busy} onClick={()=>setConfirm(null)} className="min-h-10 rounded-lg border border-border px-3 text-xs">{ar?"إلغاء":"Cancel"}</button></div></div>}
    </div>)}
    {pending.length > visibleCount && <button type="button" data-testid="support-additions-show-more" onClick={() => setVisibleCount(count => count + 5)} className="mx-auto flex min-h-11 w-full max-w-sm items-center justify-center rounded-lg border border-border px-3 text-xs font-semibold text-primary">{ar ? "عرض المزيد من الطلبات" : "Show more requests"} ({pending.length - visibleCount})</button>}
  </section>;
}
