import { loadRowsByIds, loadAllRows } from "@/dashboard/lib/loadAllRows";
import { supabase } from "@/integrations/supabase/client";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { loadInventoryWorkspace, type InventoryPage } from "@/dashboard/data/inventory";
import { matchesInventorySearch } from "@/dashboard/lib/inventoryRows";

/**
 * What surrounds the counted stock: units on their way with purchase orders,
 * units held by confirmed orders, the stock's value at cost, and who sells an
 * item. Read only, from the same tables and with the same rules as the
 * purchasing pages; the counts themselves stay in data/inventory.ts.
 */

const OPEN_PURCHASE_STATUSES = ["approved", "ordered", "partially_received"] as const;
/** Confirmed and not yet delivered. A new order holds nothing: stock leaves on confirmation. */
const HOLDING_ORDER_STATUSES = ["confirmed", "processing", "ready", "out_for_delivery"] as const;

/** Units per variant; lines saved without a variant are kept under their product. */
export type StockFlow = {
  byVariant: ReadonlyMap<string, number>;
  byProduct: ReadonlyMap<string, number>;
  /** Every product with units in this flow. */
  productIds: string[];
  /** How many variants (or products without one) have units in this flow. */
  itemCount: number;
  units: number;
  /** The purchase orders behind each key, for the hint on the number. */
  sources: ReadonlyMap<string, string[]>;
};

type FlowLine = {
  productId: string | null;
  variantId: string | null;
  quantity: number;
  source?: string;
};

function fail(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

export function sumStockFlow(lines: FlowLine[]): StockFlow {
  const byVariant = new Map<string, number>();
  const byProduct = new Map<string, number>();
  const sources = new Map<string, string[]>();
  const products = new Set<string>();
  let units = 0;
  for (const line of lines) {
    const key = line.variantId ?? line.productId;
    if (!key || line.quantity <= 0) continue;
    const target = line.variantId ? byVariant : byProduct;
    target.set(key, (target.get(key) ?? 0) + line.quantity);
    units += line.quantity;
    if (line.productId) products.add(line.productId);
    if (line.source) {
      const known = sources.get(key) ?? [];
      if (!known.includes(line.source)) sources.set(key, [...known, line.source]);
    }
  }
  return {
    byVariant,
    byProduct,
    productIds: [...products],
    itemCount: byVariant.size + byProduct.size,
    units,
    sources,
  };
}

/** Ordered from suppliers and not received yet: expected units less the approved receipts. */
export async function loadIncomingStock(): Promise<StockFlow> {
  const orders = await loadAllRows<{ id: string; po_number: string }>(
    supabase
      .from("store_purchase_orders")
      .select("id,po_number")
      .in("status", [...OPEN_PURCHASE_STATUSES]),
  );
  fail(orders.error, "Loading open purchase orders failed");
  const numbers = new Map((orders.data ?? []).map((row) => [row.id, row.po_number]));
  const orderIds = [...numbers.keys()];
  if (!orderIds.length) return sumStockFlow([]);

  const [items, receipts] = await Promise.all([
    loadRowsByIds<{
      id: string;
      purchase_order_id: string;
      product_id: string;
      variant_id: string | null;
      expected_quantity: number;
    }>(orderIds, (batch) =>
      supabase
        .from("store_purchase_order_items")
        .select("id,purchase_order_id,product_id,variant_id,expected_quantity")
        .in("purchase_order_id", batch),
    ),
    loadRowsByIds<{ id: string }>(orderIds, (batch) =>
      supabase
        .from("store_receivings")
        .select("id")
        .eq("status", "approved")
        .in("purchase_order_id", batch),
    ),
  ]);
  fail(items.error, "Loading purchase order items failed");
  fail(receipts.error, "Loading approved receipts failed");

  const received = await loadRowsByIds<{
    purchase_order_item_id: string;
    received_quantity: number;
  }>(
    (receipts.data ?? []).map((row) => row.id),
    (batch) =>
      supabase
        .from("store_receiving_items")
        .select("id,purchase_order_item_id,received_quantity")
        .in("receiving_id", batch),
  );
  fail(received.error, "Loading received quantities failed");
  const receivedByItem = new Map<string, number>();
  for (const line of received.data ?? [])
    receivedByItem.set(
      line.purchase_order_item_id,
      (receivedByItem.get(line.purchase_order_item_id) ?? 0) + line.received_quantity,
    );

  return sumStockFlow(
    (items.data ?? []).map((item) => ({
      productId: item.product_id,
      variantId: item.variant_id,
      quantity: item.expected_quantity - (receivedByItem.get(item.id) ?? 0),
      source: numbers.get(item.purchase_order_id),
    })),
  );
}

/** Units of confirmed orders still in the store; the counted stock already leaves them out. */
export async function loadOrderHolds(): Promise<StockFlow> {
  const orders = await loadAllRows<{ id: string }>(
    supabase
      .from("store_orders")
      .select("id")
      .in("status", [...HOLDING_ORDER_STATUSES]),
  );
  fail(orders.error, "Loading open orders failed");
  const items = await loadRowsByIds<{
    product_id: string | null;
    variant_id: string | null;
    quantity: number;
  }>(
    (orders.data ?? []).map((row) => row.id),
    (batch) =>
      supabase
        .from("store_order_items")
        .select("id,product_id,variant_id,quantity")
        .in("order_id", batch),
  );
  fail(items.error, "Loading order items failed");
  return sumStockFlow(
    (items.data ?? []).map((item) => ({
      productId: item.product_id,
      variantId: item.variant_id,
      quantity: item.quantity,
    })),
  );
}

/** Tracked stock and cost per variant, to value the stock without reading it all again. */
export type StockCosts = ReadonlyMap<string, { stock: number; cost: number }>;

export async function loadStockCosts(): Promise<StockCosts> {
  const { data, error } = await loadAllRows<{
    id: string;
    stock_quantity: number;
    average_cost: number | null;
  }>(
    supabase
      .from("store_product_variants")
      .select("id,stock_quantity,average_cost")
      .eq("track_inventory", true),
  );
  fail(error, "Loading stock costs failed");
  return new Map(
    (data ?? []).map((row) => [
      row.id,
      { stock: row.stock_quantity, cost: Number(row.average_cost ?? 0) },
    ]),
  );
}

/** Value at cost, and how many stocked variants have no cost and so count as nothing. */
export function stockValue(costs: StockCosts) {
  let value = 0;
  let withoutCost = 0;
  for (const { stock, cost } of costs.values()) {
    if (stock <= 0) continue;
    if (Number.isFinite(cost) && cost > 0) value += stock * cost;
    else withoutCost += 1;
  }
  return { value, withoutCost };
}

/**
 * Products on their way, a page at a time. The inventory RPC has no filter for
 * them, so the products are read by id and searched and paged here.
 */
export async function loadIncomingInventoryPage(
  incoming: StockFlow,
  input: { search: string; category: string; page: number; pageSize: number },
): Promise<InventoryPage> {
  const rows = incoming.productIds.length ? await loadInventoryWorkspace(incoming.productIds) : [];
  const matching = new Set(
    rows
      .filter(
        (row) =>
          (input.category === "all" ||
            (input.category === "uncategorized"
              ? !row.categoryId
              : row.categoryId === input.category)) &&
          matchesInventorySearch(row, input.search),
      )
      .map((row) => row.productId),
  );
  const ids = [...new Set(rows.map((row) => row.productId))].filter((id) => matching.has(id));
  const start = (input.page - 1) * input.pageSize;
  const shown = new Set(ids.slice(start, start + input.pageSize));
  return {
    items: rows.filter((row) => shown.has(row.productId)),
    page: input.page,
    pageSize: input.pageSize,
    productCountOnPage: shown.size,
    totalCount: ids.length,
    paginationMode: "products",
  };
}

export type SupplierChoice = { id: string; name: string };

/**
 * Who to order each item from, by variant id and by product id: the preferred
 * supplier, else the one on the item's latest purchase order. Active suppliers
 * only; an item missing from the map has no known supplier.
 */
export async function loadItemSuppliers(
  productIds: string[],
): Promise<ReadonlyMap<string, SupplierChoice>> {
  if (!productIds.length) return new Map();
  type Link = { supplier_id: string; product_id: string; variant_id: string | null };
  const [links, lines] = await Promise.all([
    loadRowsByIds<Link>(productIds, (batch) =>
      looseSupabase
        .from("store_supplier_products")
        .select("id,supplier_id,product_id,variant_id")
        .eq("is_preferred", true)
        .in("product_id", batch),
    ),
    loadRowsByIds<{ purchase_order_id: string; product_id: string; variant_id: string | null }>(
      productIds,
      (batch) =>
        supabase
          .from("store_purchase_order_items")
          .select("id,purchase_order_id,product_id,variant_id")
          .in("product_id", batch),
    ),
  ]);
  // The preferred links are optional: the latest purchase order still answers.
  if (links.error) console.warn("[dashboard-inventory] supplier links failed", links.error.message);
  fail(lines.error, "Loading supplier history failed");

  const orders = await loadRowsByIds<{
    id: string;
    supplier_id: string;
    status: string;
    created_at: string;
  }>(
    (lines.data ?? []).map((line) => line.purchase_order_id),
    (batch) =>
      supabase
        .from("store_purchase_orders")
        .select("id,supplier_id,status,created_at")
        .in("id", batch),
  );
  fail(orders.error, "Loading supplier history failed");
  const orderById = new Map(
    (orders.data ?? [])
      .filter((order) => !["cancelled", "rejected"].includes(order.status))
      .map((order) => [order.id, order]),
  );

  const supplierIds = [
    ...(links.data ?? []).map((link) => link.supplier_id),
    ...[...orderById.values()].map((order) => order.supplier_id),
  ];
  const suppliers = await loadRowsByIds<SupplierChoice>(supplierIds, (batch) =>
    supabase.from("store_suppliers").select("id,name").eq("is_active", true).in("id", batch),
  );
  fail(suppliers.error, "Loading suppliers failed");
  const active = new Map((suppliers.data ?? []).map((row) => [row.id, row]));

  const choices = new Map<string, SupplierChoice>();
  const put = (key: string | null, supplierId: string) => {
    const supplier = active.get(supplierId);
    if (key && supplier && !choices.has(key)) choices.set(key, supplier);
  };
  for (const link of links.data ?? []) put(link.variant_id ?? link.product_id, link.supplier_id);
  const history = (lines.data ?? [])
    .map((line) => ({ line, order: orderById.get(line.purchase_order_id) }))
    .sort((a, b) => (b.order?.created_at ?? "").localeCompare(a.order?.created_at ?? ""));
  for (const { line, order } of history) {
    if (!order) continue;
    // A product's preferred supplier comes before the history of one of its variants.
    if (!choices.has(line.product_id)) put(line.variant_id, order.supplier_id);
    if (!line.variant_id) put(line.product_id, order.supplier_id);
  }
  return choices;
}
