import { supabase } from "@/integrations/supabase/client";
import { getDashboardRole } from "@/dashboard/data/catalog";
import { loadAllRows, loadRowsByIds } from "@/dashboard/lib/loadAllRows";
import { createDashboardCollection, saveDashboardCollectionProducts } from "@/dashboard/data/collections";

async function requireStaff() {
  if (!(await getDashboardRole())) throw new Error("Dashboard authentication is required.");
}

export async function loadBrandInventoryCosts(brandId: string) {
  await requireStaff();
  const result = await loadAllRows(supabase.from("store_products").select("id,stock_quantity,average_cost").eq("brand_id", brandId));
  if (result.error) throw new Error(result.error.message);
  return result.data ?? [];
}

export async function loadBrandRelationships(brandId: string) {
  await requireStaff();
  const productResult = await loadAllRows(supabase.from("store_products").select("id").eq("brand_id", brandId));
  if (productResult.error) throw new Error(productResult.error.message);
  const productIds = (productResult.data ?? []).map((item) => item.id);
  if (!productIds.length) return { collections: [], suppliers: [] };

  const [lines, memberships] = await Promise.all([
    loadRowsByIds(productIds, (ids) => supabase.from("store_purchase_order_items").select("id,product_id,purchase_order_id").in("product_id", ids)),
    (async () => {
      const data: { collection_id: string; product_id: string }[] = [];
      for (let start = 0; start < productIds.length; start += 100) {
        const ids = productIds.slice(start, start + 100);
        let offset = 0;
        while (true) {
          const result = await supabase.from("store_collection_products").select("collection_id,product_id").in("product_id", ids).order("collection_id").order("product_id").range(offset, offset + 99);
          if (result.error) throw new Error(result.error.message);
          const rows = result.data ?? [];
          data.push(...rows);
          offset += rows.length;
          // A short page is the last one (see LOAD_ALL_ROWS_PAGE_SIZE).
          if (rows.length < 100) break;
        }
      }
      return data;
    })(),
  ]);
  if (lines.error) throw new Error(lines.error.message);
  const [orders, collections] = await Promise.all([
    loadRowsByIds((lines.data ?? []).map((line) => line.purchase_order_id), (ids) => supabase.from("store_purchase_orders").select("id,supplier_id,status,created_at").in("id", ids)),
    loadRowsByIds(memberships.map((item) => item.collection_id), (ids) => supabase.from("store_collections").select("id,title,title_ar,handle,is_active").in("id", ids)),
  ]);
  if (orders.error) throw new Error(orders.error.message);
  if (collections.error) throw new Error(collections.error.message);
  // Exclude draft, rejected and cancelled orders; these are not confirmed sourcing.
  const validOrders = new Map((orders.data ?? []).filter((order) => ["approved", "issued", "ordered", "partially_received", "received", "closed"].includes(order.status)).map((order) => [order.id, order]));
  const supplierIds = [...new Set([...validOrders.values()].map((order) => order.supplier_id))];
  const suppliers = await loadRowsByIds(supplierIds, (ids) => supabase.from("store_suppliers").select("id,name,code,is_active").in("id", ids));
  if (suppliers.error) throw new Error(suppliers.error.message);
  const supplierLinks = new Map<string, { products: Set<string>; orders: Set<string>; latest: string }>();
  for (const line of lines.data ?? []) {
    const order = validOrders.get(line.purchase_order_id);
    if (!order) continue;
    const entry = supplierLinks.get(order.supplier_id) ?? { products: new Set<string>(), orders: new Set<string>(), latest: "" };
    entry.products.add(line.product_id);
    entry.orders.add(order.id);
    if (order.created_at > entry.latest) entry.latest = order.created_at;
    supplierLinks.set(order.supplier_id, entry);
  }
  const collectionCounts = new Map<string, Set<string>>();
  for (const item of memberships) {
    const ids = collectionCounts.get(item.collection_id) ?? new Set<string>();
    ids.add(item.product_id);
    collectionCounts.set(item.collection_id, ids);
  }
  return {
    collections: (collections.data ?? []).map((collection) => ({ ...collection, brandProductCount: collectionCounts.get(collection.id)?.size ?? 0 })).sort((a, b) => a.title.localeCompare(b.title)),
    suppliers: (suppliers.data ?? []).map((supplier) => {
      const link = supplierLinks.get(supplier.id);
      return { ...supplier, productCount: link?.products.size ?? 0, orderCount: link?.orders.size ?? 0, latest: link?.latest ?? "" };
    }).sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name)),
  };
}

export async function createBrandCollection(brandId: string, title: string, handle: string, productIds: string[]) {
  await requireStaff();
  const ids = [...new Set(productIds)];
  if (!ids.length || title.trim().length < 2 || title.length > 160 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(handle) || handle.length > 160) throw new Error("Choose products and enter a valid collection title and handle.");
  const current = await loadRowsByIds(ids, (batch) => supabase.from("store_products").select("id").eq("brand_id", brandId).in("id", batch));
  if (current.error) throw new Error(current.error.message);
  if (current.data?.length !== ids.length) throw new Error("Product assignments changed. Refresh before creating a collection.");
  // Existing RPC creates a new hidden collection. Never replace an existing collection's members.
  const collection = await createDashboardCollection({ title: title.trim(), handle, titleAr: "", description: "", imageUrl: "", isActive: false, isFeatured: false, seoTitle: "", seoDescription: "" });
  try {
    await saveDashboardCollectionProducts(collection.id, ids);
    return { collection, assigned: true as const };
  } catch {
    // Creation and membership are separate RPCs. Keep the hidden draft recoverable rather than deleting it.
    return { collection, assigned: false as const };
  }
}
