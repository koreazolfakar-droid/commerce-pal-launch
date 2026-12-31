import { type WarrantyPolicy } from "@/lib/advancedProduct";
import { rpcArgs } from "@/dashboard/lib/rpcArgs";
import { orderSearchFilter } from "@/dashboard/lib/orderSearch";
import { supabase } from "@/integrations/supabase/client";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import type { Tables } from "@/integrations/supabase/types";
import { getDashboardRole } from "@/dashboard/data/catalog";
import { loadDashboardProductThumbnails } from "@/dashboard/data/home";
import { loadAllRows } from "@/dashboard/lib/loadAllRows";

type OrderRow = Tables<"store_orders"> & {
  public_order_number: string;
  delivery_type: string | null;
  version: number;
  completed_at: string | null;
};
type OrderItemRow = Tables<"store_order_items">;
type ProductImageRow = Tables<"store_product_images">;

export type DashboardOrderStatus =
  | "new"
  | "confirmed"
  | "processing"
  | "ready"
  | "out_for_delivery"
  | "delivered"
  | "done"
  | "cancelled";

export type DashboardDeliveryType = "pending" | "paid" | "free";

export type DashboardPaymentStatus = "unpaid" | "paid" | "refunded" | "partially_refunded";

export type DashboardOrdersSort = "newest" | "oldest" | "total_high" | "total_low";

export type DashboardOrderListItem = {
  id: string;
  orderNumber: number;
  publicOrderNumber: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  itemSummary: string;
  itemCount: number;
  /** Order lines (products), whatever their quantities. */
  lineCount: number;
  /** Pictures of the first products, for the list. */
  images: string[];
  total: number;
  currency: string;
  paymentStatus: DashboardPaymentStatus;
  paymentMethod: string;
  status: DashboardOrderStatus;
  createdAt: string;
};

export type DashboardOrderSerial = {
  id: string;
  lineId: string;
  serialNumber: string | null;
  imei1: string | null;
  imei2: string | null;
  verifiedAt: string | null;
  soldAt: string | null;
  releasedAt: string | null;
  cancellationReturnAt: string | null;
  releaseReason: "order_cancel" | "customer_return" | null;
};

export type DashboardOrderItem = {
  id: string;
  productId: string | null;
  variantId: string | null;
  title: string;
  variantTitle: string | null;
  sku: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  options: unknown;
  imageUrl: string;
  warranty?: WarrantyPolicy;
  warrantySaleDate?: string | null;
  warrantyExpiry?: string | null;
  warrantyActivation?: string | null;
  serials: DashboardOrderSerial[];
};

export type DashboardOrderDetail = {
  id: string;
  orderNumber: number;
  publicOrderNumber: string;
  status: DashboardOrderStatus;
  paymentStatus: DashboardPaymentStatus;
  paymentMethod: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  deliveryAddress: string | null;
  city: string | null;
  notes: string | null;
  customerReference: string | null;
  currency: string;
  subtotal: number;
  shippingTotal: number;
  discountTotal: number;
  total: number;
  source: string;
  /** The customer's account, when the order was placed signed in. */
  customerUserId: string | null;
  deliveryType: DashboardDeliveryType;
  deliveryLocation: unknown;
  version: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: DashboardOrderItem[];
};

export type DashboardOrderStats = {
  all: number;
  new: number;
  confirmed: number;
  processing: number;
  ready: number;
  outForDelivery: number;
  delivered: number;
  done: number;
  cancelled: number;
};

export type DashboardOrdersResult = {
  orders: DashboardOrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  stats: DashboardOrderStats;
};

function throwIfError(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function requireDashboardStaff() {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard authentication is required.");
  return role;
}

function statusFromRow(value: string): DashboardOrderStatus {
  if (
    value === "new" ||
    value === "confirmed" ||
    value === "processing" ||
    value === "ready" ||
    value === "out_for_delivery" ||
    value === "delivered" ||
    value === "done" ||
    value === "cancelled"
  ) {
    return value;
  }
  return "new";
}

function paymentFromRow(value: string): DashboardPaymentStatus {
  if (
    value === "unpaid" ||
    value === "paid" ||
    value === "refunded" ||
    value === "partially_refunded"
  ) {
    return value;
  }
  return "unpaid";
}

type DashboardOrderStatsRpcRow = {
  all_count: number | string;
  new_count: number | string;
  confirmed_count: number | string;
  processing_count: number | string;
  ready_count: number | string;
  out_for_delivery_count: number | string;
  delivered_count: number | string;
  done_count: number | string;
  cancelled_count: number | string;
};

/** Counts per order status for the whole store, for the home page's
 * "Needs you" row (same RPC the Orders page uses for its tabs). */
export async function loadDashboardOrderStats(): Promise<DashboardOrderStats> {
  await requireDashboardStaff();
  return loadOrderStats();
}

/** Orders not paid yet, cancelled ones left out (nothing is left to collect
 * on them), for "Needs you". The amount adds up the first 1000 rows. */
export async function loadDashboardUnpaidOrders(): Promise<{ count: number; total: number }> {
  await requireDashboardStaff();
  const { data, count, error } = await supabase
    .from("store_orders")
    .select("total", { count: "exact" })
    .eq("payment_status", "unpaid")
    .neq("status", "cancelled")
    .limit(1000);
  throwIfError(error, "Loading unpaid orders failed");
  const rows = (data ?? []) as { total: number | string | null }[];
  return {
    count: count ?? rows.length,
    total: rows.reduce((sum, row) => sum + (Number(row.total) || 0), 0),
  };
}

async function loadOrderStats(): Promise<DashboardOrderStats> {
  const { data, error } = await looseSupabase.rpc("get_dashboard_order_stats");
  throwIfError(error, "Loading order stats failed");

  const row = (Array.isArray(data) ? data[0] : data) as DashboardOrderStatsRpcRow | null;
  const count = (value: number | string | undefined) => Number(value ?? 0) || 0;

  return {
    all: count(row?.all_count),
    new: count(row?.new_count),
    confirmed: count(row?.confirmed_count),
    processing: count(row?.processing_count),
    ready: count(row?.ready_count),
    outForDelivery: count(row?.out_for_delivery_count),
    delivered: count(row?.delivered_count),
    done: count(row?.done_count),
    cancelled: count(row?.cancelled_count),
  };
}

export async function listDashboardOrders(input?: {
  search?: string;
  status?: "all" | DashboardOrderStatus;
  paymentStatus?: "all" | DashboardPaymentStatus;
  deliveryType?: "all" | DashboardDeliveryType;
  sort?: DashboardOrdersSort;
  page?: number;
  pageSize?: number;
}): Promise<DashboardOrdersResult> {
  await requireDashboardStaff();

  const page = Math.max(1, Math.trunc(input?.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input?.pageSize ?? 10)));
  const start = (page - 1) * pageSize;
  const end = start + pageSize - 1;
  const search = input?.search?.trim() ?? "";
  const status = input?.status ?? "all";
  const paymentStatus = input?.paymentStatus ?? "all";
  const deliveryType = input?.deliveryType ?? "all";
  const sort = input?.sort ?? "newest";

  let query = supabase
    .from("store_orders")
    .select(
      "id,order_number,public_order_number,status,payment_status,payment_method,customer_name,customer_phone,customer_email,total,currency,created_at",
      { count: "exact" },
    );

  if (status !== "all") query = query.eq("status", status);
  if (paymentStatus !== "all") query = query.eq("payment_status", paymentStatus);
  if (deliveryType !== "all") query = query.eq("delivery_type", deliveryType);

  const filter = orderSearchFilter(search);
  if (filter.kind === "orderNumber") {
    query = query.eq("order_number", filter.value);
  } else if (filter.kind === "publicNumber") {
    query = query.eq("public_order_number", filter.value);
  } else if (filter.kind === "orderNumberOrPhone") {
    // A long number is usually a phone typed without +961; still allow an order number.
    query = query.or(
      [
        filter.orderNumber === null ? null : `order_number.eq.${filter.orderNumber}`,
        `customer_phone.ilike.%${filter.phoneDigits}%`,
      ]
        .filter(Boolean)
        .join(","),
    );
  } else if (filter.kind === "text") {
    const safe = filter.value;
    query = query.or(
      `public_order_number.ilike.%${safe}%,customer_name.ilike.%${safe}%,customer_phone.ilike.%${safe}%,customer_email.ilike.%${safe}%`,
    );
  }

  if (sort === "oldest") {
    query = query.order("created_at", { ascending: true });
  } else if (sort === "total_high") {
    query = query.order("total", { ascending: false }).order("created_at", { ascending: false });
  } else if (sort === "total_low") {
    query = query.order("total", { ascending: true }).order("created_at", { ascending: false });
  } else {
    query = query.order("created_at", { ascending: false });
  }

  query = query.range(start, end);

  const [orderResult, stats] = await Promise.all([query, loadOrderStats()]);
  throwIfError(orderResult.error, "Loading orders failed");

  const rows = (orderResult.data ?? []) as Pick<
    OrderRow,
    | "id"
    | "order_number"
    | "public_order_number"
    | "status"
    | "payment_status"
    | "payment_method"
    | "customer_name"
    | "customer_phone"
    | "customer_email"
    | "total"
    | "currency"
    | "created_at"
  >[];

  const orderIds = rows.map((row) => row.id);
  type ListItemRow = Pick<OrderItemRow, "order_id" | "title" | "quantity" | "product_id">;
  let items: ListItemRow[] = [];
  if (orderIds.length) {
    const itemResult = await supabase
      .from("store_order_items")
      .select("order_id,title,quantity,product_id")
      .in("order_id", orderIds)
      .order("created_at", { ascending: true });
    throwIfError(itemResult.error, "Loading order item summaries failed");
    items = itemResult.data ?? [];
  }

  const itemsByOrder = new Map<string, ListItemRow[]>();
  for (const item of items) {
    const current = itemsByOrder.get(item.order_id) ?? [];
    current.push(item);
    itemsByOrder.set(item.order_id, current);
  }
  // Pictures are a help, not the list: a failure leaves the grey tiles.
  const pictures = await loadDashboardProductThumbnails(
    items.map((item) => item.product_id ?? ""),
  ).catch((): Record<string, string> => ({}));

  return {
    total: orderResult.count ?? 0,
    page,
    pageSize,
    stats,
    orders: rows.map((row) => {
      const orderItems = itemsByOrder.get(row.id) ?? [];
      const itemCount = orderItems.reduce((sum, item) => sum + item.quantity, 0);
      const preview = orderItems
        .slice(0, 2)
        .map((item) => (item.quantity > 1 ? `${item.title} ×${item.quantity}` : item.title))
        .join(", ");
      return {
        id: row.id,
        orderNumber: row.order_number,
        publicOrderNumber: row.public_order_number,
        customerName: row.customer_name,
        customerPhone: row.customer_phone ?? "",
        customerEmail: row.customer_email,
        itemSummary: preview + (orderItems.length > 2 ? ` +${orderItems.length - 2} more` : ""),
        itemCount,
        lineCount: orderItems.length,
        images: orderItems.slice(0, 2).map((item) => pictures[item.product_id ?? ""] ?? ""),
        total: Number(row.total) || 0,
        currency: row.currency,
        paymentStatus: paymentFromRow(row.payment_status),
        paymentMethod: row.payment_method,
        status: statusFromRow(row.status),
        createdAt: row.created_at,
      };
    }),
  };
}

// Authenticated staff order history for the selected support account. Never match by
// name, phone or email: those fields are not proof of order ownership.
export type SupportAccountOrderFilter = "all" | "active" | "delivered" | "cancelled";

export async function listSupportAccountOrders(customerId: string, page = 0, filter: SupportAccountOrderFilter = "all") {
  await requireDashboardStaff();
  const size = 10;
  const start = Math.max(0, Math.trunc(page)) * size;
  let query = supabase.from("store_orders")
    .select("id,public_order_number,status,payment_status,total,currency,created_at,updated_at,completed_at", { count: "exact" })
    .eq("customer_user_id", customerId);
  if (filter === "active") query = query.in("status", ["new", "confirmed", "processing", "ready", "out_for_delivery"]);
  if (filter === "delivered") query = query.in("status", ["delivered", "done"]);
  if (filter === "cancelled") query = query.eq("status", "cancelled");
  const result = await query.order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(start, start + size - 1);
  throwIfError(result.error, "Loading account orders failed");
  return {
    orders: result.data ?? [],
    total: result.count ?? 0,
    hasMore: (result.count ?? 0) > start + size,
  };
}

/** The first two product pictures of each order, for the order cards beside a chat. */
export async function loadSupportOrderPictures(orderIds: string[]): Promise<Record<string, string[]>> {
  if (!orderIds.length) return {};
  await requireDashboardStaff();
  const { data, error } = await supabase
    .from("store_order_items")
    .select("order_id,product_id")
    .in("order_id", orderIds)
    .order("created_at", { ascending: true });
  throwIfError(error, "Loading order pictures failed");
  const lines = data ?? [];
  const pictures = await loadDashboardProductThumbnails(lines.map((line) => line.product_id ?? ""));
  const byOrder: Record<string, string[]> = {};
  for (const line of lines) (byOrder[line.order_id] ??= []).push(pictures[line.product_id ?? ""] ?? "");
  return byOrder;
}

/** What the account paid for completed orders, counted as the customer records count it. */
export async function loadSupportAccountSpend(customerId: string): Promise<number> {
  await requireDashboardStaff();
  const { data, error } = await loadAllRows<{ total: number }>(
    supabase
      .from("store_orders")
      .select("id,total")
      .eq("customer_user_id", customerId)
      .eq("status", "done")
      .neq("payment_status", "refunded"),
  );
  if (error) throw new Error("Loading the account's spend failed");
  return (data ?? []).reduce((sum, order) => sum + (Number(order.total) || 0), 0);
}

/** Every order that matches the list's filters, page after page, for the CSV export. */
export async function listDashboardOrdersForExport(
  input: Omit<NonNullable<Parameters<typeof listDashboardOrders>[0]>, "page" | "pageSize">,
  limit = 5000,
): Promise<{ orders: DashboardOrderListItem[]; total: number }> {
  const orders: DashboardOrderListItem[] = [];
  const seen = new Set<string>();
  for (let page = 1; ; page += 1) {
    const next = await listDashboardOrders({ ...input, page, pageSize: 100 });
    // A new order shifts the pages while they load: never write one twice.
    for (const order of next.orders) {
      if (seen.has(order.id)) continue;
      seen.add(order.id);
      orders.push(order);
    }
    if (next.orders.length < 100 || orders.length >= limit)
      return { orders: orders.slice(0, limit), total: next.total };
  }
}

/** How many orders the same account placed before this one, cancelled ones left out. */
export async function countPreviousCustomerOrders(
  order: Pick<DashboardOrderDetail, "id" | "customerUserId" | "createdAt">,
): Promise<number | null> {
  if (!order.customerUserId) return null;
  await requireDashboardStaff();
  const { count, error } = await supabase
    .from("store_orders")
    .select("id", { count: "exact", head: true })
    .eq("customer_user_id", order.customerUserId)
    .neq("id", order.id)
    .neq("status", "cancelled")
    .lt("created_at", order.createdAt);
  throwIfError(error, "Counting earlier orders failed");
  return count ?? 0;
}

export async function getDashboardOrder(id: string): Promise<DashboardOrderDetail | null> {
  await requireDashboardStaff();

  const [orderResult, itemResult, serialResult] = await Promise.all([
    supabase.from("store_orders").select("*").eq("id", id).maybeSingle(),
    supabase
      .from("store_order_items")
      .select("*")
      .eq("order_id", id)
      .order("created_at", { ascending: true }),
    looseSupabase.rpc("get_dashboard_order_serial_assignments", rpcArgs({ p_order_id: id })),
  ]);

  throwIfError(orderResult.error, "Loading order failed");
  throwIfError(itemResult.error, "Loading order items failed");
  throwIfError(serialResult.error, "Loading device assignments failed");
  if (!orderResult.data) return null;

  const order = orderResult.data as OrderRow;
  const items = (itemResult.data ?? []) as OrderItemRow[];
  const serialsByLine = new Map<string, DashboardOrderSerial[]>();
  for (const serial of (serialResult.data ?? []) as DashboardOrderSerial[]) {
    const line = serialsByLine.get(serial.lineId) ?? [];
    line.push(serial);
    serialsByLine.set(serial.lineId, line);
  }

  const productIds = [...new Set(items.map((item) => item.product_id).filter(Boolean))] as string[];
  const imageByProduct = new Map<string, string>();

  if (productIds.length) {
    const imageResult = await supabase
      .from("store_product_images")
      .select("*")
      .in("product_id", productIds)
      .order("is_primary", { ascending: false })
      .order("sort_order", { ascending: true });
    throwIfError(imageResult.error, "Loading order product images failed");

    for (const image of (imageResult.data ?? []) as ProductImageRow[]) {
      if (!imageByProduct.has(image.product_id)) imageByProduct.set(image.product_id, image.url);
    }
  }

  return {
    id: order.id,
    orderNumber: order.order_number,
    publicOrderNumber: order.public_order_number,
    status: statusFromRow(order.status),
    paymentStatus: paymentFromRow(order.payment_status),
    paymentMethod: order.payment_method,
    customerName: order.customer_name,
    customerPhone: order.customer_phone ?? "",
    customerEmail: order.customer_email,
    deliveryAddress: order.delivery_address,
    city: order.city,
    notes: order.notes,
    customerReference: order.customer_reference,
    currency: order.currency,
    subtotal: Number(order.subtotal) || 0,
    shippingTotal: Number(order.shipping_total) || 0,
    discountTotal: Number(order.discount_total) || 0,
    total: Number(order.total) || 0,
    source: order.source,
    customerUserId: order.customer_user_id ?? null,
    deliveryType:
      order.delivery_type === "paid" || order.delivery_type === "free"
        ? order.delivery_type
        : "pending",
    deliveryLocation: order.delivery_location,
    version: order.version,
    completedAt: order.completed_at,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    items: items.map((item) => ({
      id: item.id,
      productId: item.product_id,
      variantId: item.variant_id,
      title: item.title,
      variantTitle: item.variant_title,
      sku: item.sku,
      unitPrice: Number(item.unit_price) || 0,
      quantity: item.quantity,
      lineTotal: Number(item.line_total) || 0,
      options: item.options,
      warranty: item.warranty_snapshot ? item.warranty_snapshot as WarrantyPolicy : undefined,
      warrantySaleDate: item.warranty_sale_date,
      warrantyExpiry: item.warranty_expires_on,
      warrantyActivation: item.warranty_activation_date,
      serials: serialsByLine.get(item.id) ?? [],
      imageUrl: item.product_id ? (imageByProduct.get(item.product_id) ?? "") : "",
    })),
  };
}

export async function processDashboardOrderSerial(orderId: string, assignmentId: string, identifier: string, returned: boolean) {
  await requireDashboardStaff();
  const { error } = await looseSupabase.rpc("process_dashboard_order_serial", rpcArgs({
    p_order_id: orderId, p_assignment_id: assignmentId, p_identifier: identifier, p_return: returned,
  }));
  throwIfError(error, "Saving device assignment failed");
}

export async function activateDashboardOrderWarranty(orderId: string, lineId: string, date: string) {
  await requireDashboardStaff();
  const { error } = await looseSupabase.rpc("activate_store_order_warranty", rpcArgs({
    p_order_id: orderId, p_line_id: lineId, p_date: date,
  }));
  throwIfError(error, "Activating warranty failed");
}

export async function updateDashboardOrderStatus(
  id: string,
  status: DashboardOrderStatus,
  expectedVersion: number,
): Promise<DashboardOrderDetail | null> {
  await requireDashboardStaff();
  const { error } = await supabase.rpc(
    "update_store_order_status",
    rpcArgs({
      p_order_id: id,
      p_status: status,
      p_expected_version: expectedVersion,
    }),
  );
  throwIfError(error, "Updating order status failed");
  return getDashboardOrder(id);
}

export async function updateDashboardOrderPaymentStatus(
  id: string,
  paymentStatus: DashboardPaymentStatus,
  expectedVersion: number,
): Promise<DashboardOrderDetail | null> {
  await requireDashboardStaff();
  const { error } = await supabase.rpc(
    "update_store_order_payment_status",
    rpcArgs({
      p_order_id: id,
      p_payment_status: paymentStatus,
      p_expected_version: expectedVersion,
    }),
  );
  throwIfError(error, "Updating order payment status failed");
  return getDashboardOrder(id);
}

export async function updateDashboardOrderDelivery(
  id: string,
  deliveryType: Exclude<DashboardDeliveryType, "pending">,
  shippingTotal: number,
  expectedVersion: number,
): Promise<DashboardOrderDetail | null> {
  await requireDashboardStaff();
  const { error } = await looseSupabase.rpc(
    "update_store_order_delivery",
    rpcArgs({
      p_order_id: id,
      p_delivery_type: deliveryType,
      p_shipping_total: deliveryType === "free" ? 0 : shippingTotal,
      p_expected_version: expectedVersion,
    }),
  );
  throwIfError(error, "Updating order delivery failed");
  return getDashboardOrder(id);
}

/**
 * Messages for the guards that keep order money edits in step with POS sales and invoices
 * (database codes raised by update_store_order_payment_status / update_store_order_delivery).
 */
export const ORDER_MUTATION_ERROR_MESSAGES: Record<string, { en: string; ar: string }> = {
  pos_order_locked: {
    en: "This is a POS sale. Refund it with a return on its POS invoice; its payment and delivery can't be changed here.",
    ar: "هذا الطلب بيع من نقطة البيع. استرجع المبلغ عبر إرجاع على فاتورته في نقطة البيع، ولا يمكن تعديل الدفع أو التوصيل من هنا.",
  },
  order_invoice_issued: {
    en: "This order already has an invoice. Record payments and refunds on the invoice. To change the delivery fee, an admin must void the unpaid invoice first.",
    ar: "لهذا الطلب فاتورة صادرة. سجّل الدفعات والاسترجاعات على الفاتورة. ولتعديل رسوم التوصيل يجب على المدير إلغاء الفاتورة غير المدفوعة أولًا.",
  },
};

export function isPosOrder(order: Pick<DashboardOrderDetail, "source">): boolean {
  return order.source === "pos";
}

export function orderMutationErrorMessage(
  error: unknown,
  lang: "en" | "ar",
  fallback: string,
): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  for (const [code, message] of Object.entries(ORDER_MUTATION_ERROR_MESSAGES)) {
    if (raw.includes(code)) return message[lang];
  }
  return raw || fallback;
}

export function nextOrderStatus(status: DashboardOrderStatus): DashboardOrderStatus | null {
  if (status === "new") return "confirmed";
  if (status === "confirmed") return "processing";
  if (status === "processing") return "ready";
  if (status === "ready") return "out_for_delivery";
  if (status === "out_for_delivery") return "delivered";
  if (status === "delivered") return "done";
  return null;
}

export function orderStatusLabel(status: DashboardOrderStatus) {
  if (status === "out_for_delivery") return "Out for delivery";
  if (status === "done") return "Done";
  if (status === "new") return "New";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export function paymentStatusLabel(status: DashboardPaymentStatus) {
  return status
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
