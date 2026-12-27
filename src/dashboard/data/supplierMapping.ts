import { getDashboardRole } from "@/dashboard/data/catalog";
import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { supabase } from "@/integrations/supabase/client";
import {
  draftToRow,
  mappingErrorMessage,
  rowToLink,
  validateLinkDraft,
  type SupplierLinkDraft,
  type SupplierProductLink,
} from "@/dashboard/lib/supplierMapping";

// store_supplier_products and its RPC are newer than the generated types, so
// they go through the loosely typed client (see looseClient.ts).
const LINK_COLUMNS =
  "id,supplier_id,product_id,variant_id,supplier_sku,supplier_product_name,unit_cost,currency,min_order_quantity,lead_time_days,is_preferred,is_active,notes,updated_at";

export type MappingProductOption = {
  key: string;
  productId: string;
  variantId: string | null;
  title: string;
  /** Product name alone, for the row's first line. */
  productTitle?: string;
  /** Option name (colour, size) when the product has several, for the row's second line. */
  variantTitle?: string | null;
  sku: string;
  price: number | null;
  averageCost: number | null;
  stock: number;
  status: string;
};

export type MappingSuggestion = {
  supplierId: string;
  productId: string;
  variantId: string | null;
  lastUnitCost: number | null;
  currency: string;
  lastOrderedAt: string;
  orderCount: number;
  totalQuantity: number;
};

async function requireStaff() {
  if (!(await getDashboardRole())) throw new Error("Dashboard authentication is required.");
}

function fail(error: { message: string } | null) {
  if (error) throw new Error(mappingErrorMessage(error.message));
}

const toNumber = (value: unknown) =>
  value === null || value === undefined || value === "" ? null : Number(value);

/** Whether the mapping table exists yet (it is missing until the migration is applied). */
export function isMappingUnavailable(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /store_supplier_products|PGRST205|PGRST202|42P01|schema cache/i.test(message);
}

export async function loadSupplierLinks(): Promise<SupplierProductLink[]> {
  await requireStaff();
  const result = await loadAllRows<Record<string, unknown>>(
    looseSupabase.from("store_supplier_products").select(LINK_COLUMNS),
  );
  fail(result.error);
  return (result.data ?? []).map(rowToLink);
}

/** Every product, and every variant of products that have variants, for the mapping table. */
export async function loadMappingProductOptions(): Promise<MappingProductOption[]> {
  await requireStaff();
  const [products, variants] = await Promise.all([
    loadAllRows(
      supabase
        .from("store_products")
        .select("id,title,sku,base_price,average_cost,stock_quantity,status"),
    ),
    loadAllRows(
      supabase
        .from("store_product_variants")
        .select("id,product_id,title,sku,price,average_cost,stock_quantity,is_active,sort_order"),
    ),
  ]);
  fail(products.error);
  fail(variants.error);
  const byProduct = new Map<string, NonNullable<typeof variants.data>>();
  for (const variant of variants.data ?? []) {
    const rows = byProduct.get(variant.product_id) ?? [];
    rows.push(variant);
    byProduct.set(variant.product_id, rows);
  }
  const options: MappingProductOption[] = [];
  for (const product of [...(products.data ?? [])].sort((a, b) => a.title.localeCompare(b.title))) {
    if (product.status === "archived") continue;
    const productVariants = (byProduct.get(product.id) ?? []).sort(
      (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
    );
    if (productVariants.length > 1) {
      for (const variant of productVariants) {
        options.push({
          key: `${product.id}:${variant.id}`,
          productId: product.id,
          variantId: variant.id,
          title: `${product.title} · ${variant.title}`,
          productTitle: product.title,
          variantTitle: variant.title,
          sku: variant.sku ?? product.sku ?? "",
          price: toNumber(variant.price),
          averageCost: toNumber(variant.average_cost),
          stock: variant.stock_quantity ?? 0,
          status: variant.is_active === false ? "inactive" : product.status,
        });
      }
    } else {
      options.push({
        key: product.id,
        productId: product.id,
        variantId: null,
        title: product.title,
        productTitle: product.title,
        variantTitle: null,
        sku: product.sku ?? productVariants[0]?.sku ?? "",
        price: toNumber(product.base_price),
        averageCost: toNumber(product.average_cost),
        stock: product.stock_quantity ?? 0,
        status: product.status,
      });
    }
  }
  return options;
}

export async function saveSupplierLink(draft: SupplierLinkDraft): Promise<SupplierProductLink> {
  await requireStaff();
  const errors = Object.values(validateLinkDraft(draft));
  if (errors.length) throw new Error(errors[0]);
  const row = draftToRow(draft);
  const query = draft.id
    ? looseSupabase
        .from("store_supplier_products")
        .update({
          supplier_sku: row.supplier_sku,
          supplier_product_name: row.supplier_product_name,
          unit_cost: row.unit_cost,
          currency: row.currency,
          min_order_quantity: row.min_order_quantity,
          lead_time_days: row.lead_time_days,
          is_preferred: row.is_preferred,
          is_active: row.is_active,
          notes: row.notes,
        })
        .eq("id", draft.id)
    : looseSupabase.from("store_supplier_products").insert(row);
  const { data, error } = await query.select(LINK_COLUMNS).single();
  fail(error);
  return rowToLink(data as Record<string, unknown>);
}

export async function setPreferredSupplierLink(id: string) {
  await requireStaff();
  const { error } = await looseSupabase
    .from("store_supplier_products")
    .update({ is_preferred: true, is_active: true })
    .eq("id", id);
  fail(error);
}

export async function deleteSupplierLink(id: string) {
  await requireStaff();
  const { error } = await looseSupabase.from("store_supplier_products").delete().eq("id", id);
  fail(error);
}

/** Supplier/product pairs bought on approved purchase orders but not linked yet. */
export async function loadMappingSuggestions(supplierId?: string): Promise<MappingSuggestion[]> {
  await requireStaff();
  const { data, error } = await looseSupabase.rpc("dashboard_supplier_mapping_suggestions", {
    p_supplier_id: supplierId || null,
    p_limit: 200,
  });
  fail(error);
  return ((data ?? []) as Record<string, unknown>[]).map((row) => ({
    supplierId: String(row.supplier_id),
    productId: String(row.product_id),
    variantId: row.variant_id ? String(row.variant_id) : null,
    lastUnitCost: toNumber(row.last_unit_cost),
    currency: String(row.currency ?? "USD"),
    lastOrderedAt: String(row.last_ordered_at ?? ""),
    orderCount: Number(row.order_count ?? 0),
    totalQuantity: Number(row.total_quantity ?? 0),
  }));
}

/** Link several purchase-history suggestions at once; returns how many were saved. */
export async function linkSuggestions(suggestions: MappingSuggestion[]) {
  await requireStaff();
  if (!suggestions.length) return 0;
  const rows = suggestions.map((item) => ({
    supplier_id: item.supplierId,
    product_id: item.productId,
    variant_id: item.variantId,
    unit_cost: item.lastUnitCost,
    currency: /^[A-Z]{3}$/.test(item.currency) ? item.currency : "USD",
  }));
  const { data, error } = await looseSupabase
    .from("store_supplier_products")
    .upsert(rows, { onConflict: "supplier_id,product_id,variant_id", ignoreDuplicates: true })
    .select("id");
  fail(error);
  return Array.isArray(data) ? data.length : 0;
}

export type ProductSupplierChoice = {
  /** Active suppliers, by name. */
  suppliers: { id: string; name: string }[];
  /** The product's preferred supplier (product-level link), or "". */
  preferredSupplierId: string;
  /** False until the supplier mapping migration is applied. */
  available: boolean;
};

/** Suppliers for the product form, and which one is the product's preferred supplier. */
export async function loadProductSupplierChoice(
  productId?: string,
): Promise<ProductSupplierChoice> {
  await requireStaff();
  const suppliers = await loadAllRows<{ id: string; name: string; is_active: boolean }>(
    supabase.from("store_suppliers").select("id,name,is_active").order("name", { ascending: true }),
  );
  fail(suppliers.error);
  const active = (suppliers.data ?? [])
    .filter((row) => row.is_active !== false)
    .map((row) => ({ id: row.id, name: row.name }));
  if (!productId) return { suppliers: active, preferredSupplierId: "", available: true };
  const { data, error } = await looseSupabase
    .from("store_supplier_products")
    .select("supplier_id")
    .eq("product_id", productId)
    .is("variant_id", null)
    .eq("is_preferred", true)
    .maybeSingle();
  if (error && isMappingUnavailable(new Error(error.message))) {
    return { suppliers: active, preferredSupplierId: "", available: false };
  }
  fail(error);
  const preferredSupplierId = (data as { supplier_id?: string } | null)?.supplier_id ?? "";
  return { suppliers: active, preferredSupplierId, available: true };
}

/**
 * Make supplierId the product's preferred supplier: reuse its link when one
 * exists, otherwise add one. An empty supplierId clears the preference only;
 * links and their costs are kept for purchase orders.
 */
export async function saveProductPreferredSupplier(productId: string, supplierId: string) {
  await requireStaff();
  if (!supplierId) {
    const { error } = await looseSupabase
      .from("store_supplier_products")
      .update({ is_preferred: false })
      .eq("product_id", productId)
      .is("variant_id", null)
      .eq("is_preferred", true);
    fail(error);
    return;
  }
  const { data, error } = await looseSupabase
    .from("store_supplier_products")
    .select("id")
    .eq("product_id", productId)
    .eq("supplier_id", supplierId)
    .is("variant_id", null)
    .maybeSingle();
  fail(error);
  const linkId = (data as { id?: string } | null)?.id;
  if (linkId) {
    await setPreferredSupplierLink(linkId);
    return;
  }
  await saveSupplierLink({
    supplierId,
    productId,
    variantId: null,
    supplierSku: "",
    supplierProductName: "",
    unitCost: "",
    currency: "USD",
    minOrderQuantity: "1",
    leadTimeDays: "",
    isPreferred: true,
    isActive: true,
    notes: "",
  });
}
