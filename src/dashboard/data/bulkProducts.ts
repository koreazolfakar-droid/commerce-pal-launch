import { supabase } from "@/integrations/supabase/client";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import type { Json, Tables } from "@/integrations/supabase/types";
import { getDashboardRole } from "@/dashboard/data/catalog";
import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { rpcArgs } from "@/dashboard/lib/rpcArgs";

type Row = Tables<"store_product_variants"> & {
  catalog_details?: Json | null;
  store_variant_expected_costs?: { expected_cost: number | null } | null;
};

export type BulkVariant = {
  id: string;
  productId: string;
  title: string;
  price: number;
  compareAt: number | null;
  stock: number;
  /** Stock follows IMEI or serial numbers, so only receiving and sales change it. */
  serialTracked: boolean;
  active: boolean;
  /** The row exactly as stored: a price change must carry everything else over. */
  row: Row;
};

/** Every version of the chosen products, in the products' own order. */
export async function loadBulkVariants(productIds: string[]): Promise<BulkVariant[]> {
  if (!(await getDashboardRole())) throw new Error("Dashboard authentication is required.");
  const ids = [...new Set(productIds)];
  const variants: Row[] = [];
  const tracked = new Set<string>();
  for (let start = 0; start < ids.length; start += 50) {
    const chunk = ids.slice(start, start + 50);
    const [rows, products] = await Promise.all([
      loadAllRows(
        supabase
          .from("store_product_variants")
          .select("*,store_variant_expected_costs(expected_cost)")
          .in("product_id", chunk)
          .order("sort_order", { ascending: true }),
      ),
      looseSupabase.from("store_products").select("id,serial_tracking").in("id", chunk),
    ]);
    if (rows.error) throw new Error(`Loading product variants failed: ${rows.error.message}`);
    if (products.error) throw new Error(`Loading products failed: ${products.error.message}`);
    variants.push(...((rows.data ?? []) as unknown as Row[]));
    for (const product of (products.data ?? []) as { id: string; serial_tracking?: boolean }[])
      if (product.serial_tracking) tracked.add(product.id);
  }
  const order = new Map(ids.map((id, index) => [id, index]));
  return variants
    .sort((a, b) => (order.get(a.product_id) ?? 0) - (order.get(b.product_id) ?? 0))
    .map((row) => ({
      id: row.id,
      productId: row.product_id,
      title: row.title,
      price: Number(row.price),
      compareAt: row.compare_at_price == null ? null : Number(row.compare_at_price),
      stock: row.stock_quantity,
      serialTracked: tracked.has(row.product_id),
      active: row.is_active,
      row,
    }));
}

/**
 * New prices for one product's versions, all or none. Everything else goes back
 * exactly as it was read; the stock baseline makes the server keep whatever a
 * sale changed in the meantime. A price somebody else changed since the list was
 * read is never overwritten: the product is refused and shown again as it is now.
 */
export async function saveBulkPrices(
  productId: string,
  changes: { variant: BulkVariant; price: number }[],
): Promise<void> {
  const now = new Map((await loadBulkVariants([productId])).map((row) => [row.id, row]));
  const fresh = changes.map(({ variant, price }) => {
    const current = now.get(variant.id);
    if (!current || current.price !== variant.price || current.compareAt !== variant.compareAt)
      throw new Error("This price was changed somewhere else. Check the new one, then try again.");
    return { variant: current, price };
  });
  const { error } = await supabase.rpc(
    "save_store_advanced_variants" as never,
    rpcArgs({
      p_product_id: productId,
      p_batch: fresh.map(({ variant: { row }, price }) => ({
        id: row.id,
        p_title: row.title,
        p_sku: row.sku ?? "",
        p_barcode: row.barcode ?? "",
        p_price: price,
        p_compare_at_price: row.compare_at_price,
        p_stock: row.stock_quantity,
        stockBaseline: row.stock_quantity,
        p_track_inventory: row.track_inventory,
        p_allow_backorder: row.allow_backorder,
        p_options: row.options,
        p_image_url: row.image_url ?? "",
        imageBaseline: row.image_url ?? "",
        p_sort_order: row.sort_order,
        p_is_active: row.is_active,
        details: row.catalog_details ?? null,
        expectedCost: row.store_variant_expected_costs?.expected_cost ?? null,
      })),
    }) as never,
  );
  if (error) throw new Error(error.message);
}
