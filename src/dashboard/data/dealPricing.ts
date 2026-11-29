import { supabase } from "@/integrations/supabase/client";
import { getDashboardRole } from "@/dashboard/data/catalog";
import { broadcastStorefrontRefresh, invalidateNativeStoreCache } from "@/lib/nativeStore";
import { calculateDealPrice } from "@/lib/dealsSelection";

export type DealVariant = { id: string; title: string; price: number; compareAt: number | null; updatedAt: string };
async function requireStaff() {
  if (!(await getDashboardRole())) throw new Error("Dashboard authentication is required.");
}
export async function loadDealVariants(productId: string): Promise<DealVariant[]> {
  await requireStaff();
  const { data, error } = await supabase.from("store_product_variants")
    .select("id,title,price,compare_at_price,updated_at")
    .eq("product_id", productId).eq("is_active", true).order("sort_order");
  if (error) throw new Error(error.message);
  return (data ?? []).map((row) => ({
    id: row.id, title: row.title, price: Number(row.price),
    compareAt: row.compare_at_price == null ? null : Number(row.compare_at_price),
    updatedAt: row.updated_at,
  }));
}
export async function saveDealVariantPrice(productId: string, variant: DealVariant, percent: number): Promise<void> {
  await requireStaff();
  const next = calculateDealPrice(variant.price, variant.compareAt, percent);
  if (!next) throw new Error("Invalid discount or resulting price.");
  // Existing staff-only RLS, optimistic concurrency, catalog summary and audit triggers.
  // Update only price fields: never overwrite stock, options, SKU or metadata.
  const { data, error } = await supabase.from("store_product_variants")
    .update({ price: next.price, compare_at_price: next.original })
    .eq("id", variant.id).eq("product_id", productId).eq("is_active", true)
    .eq("updated_at", variant.updatedAt).select("id").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Price or inventory changed, or access was denied. Reload before applying.");
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
}
