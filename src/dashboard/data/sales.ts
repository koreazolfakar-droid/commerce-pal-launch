import { getDashboardRole } from "@/dashboard/data/catalog";
import { supabase } from "@/integrations/supabase/client";
import { looseSupabase } from "@/integrations/supabase/looseClient";
import { blindIndexFilter, decryptSalePii, phoneSearchTokens } from "@/lib/piiGateway";

type SaleRow = {
  id: string;
  order_id: string;
  order_number: number;
  customer_name: string;
  payment_method: string;
  payment_status: string;
  currency: string;
  subtotal: number | string;
  shipping_total: number | string;
  discount_total: number | string;
  total: number | string;
  completed_at: string;
};

export type DashboardSale = {
  id: string;
  orderId: string;
  orderNumber: number;
  customerName: string;
  customerPhone: string;
  paymentMethod: string;
  paymentStatus: string;
  currency: string;
  subtotal: number;
  shippingTotal: number;
  discountTotal: number;
  total: number;
  completedAt: string;
};

export type DashboardSalesResult = {
  sales: DashboardSale[];
  total: number;
  page: number;
  pageSize: number;
};

function throwIfError(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function requireDashboardStaff() {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard authentication is required.");
}

export async function listDashboardSales(input?: {
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<DashboardSalesResult> {
  await requireDashboardStaff();

  const page = Math.max(1, Math.trunc(input?.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input?.pageSize ?? 10)));
  const start = (page - 1) * pageSize;
  const end = start + pageSize - 1;
  const search = input?.search?.trim() ?? "";

  const phoneTokens = search ? await phoneSearchTokens(search) : [];
  // Phones are matched exactly through the keyed blind index, never by substring.
  const phoneClause = blindIndexFilter("customer_phone_bidx", phoneTokens);

  // customer_phone is encrypted at rest and decrypted through the customer-pii gateway.
  let query = looseSupabase
    .from("store_sales")
    .select(
      "id,order_id,order_number,customer_name,payment_method,payment_status,currency,subtotal,shipping_total,discount_total,total,completed_at",
      { count: "exact" },
    )
    .order("completed_at", { ascending: false })
    .range(start, end);

  if (search) {
    if (/^\d+$/.test(search)) {
      const orderNumber = Number(search);
      const clauses = Number.isSafeInteger(orderNumber) ? [`order_number.eq.${orderNumber}`] : [];
      if (phoneClause) clauses.push(phoneClause);
      query = clauses.length
        ? query.or(clauses.join(","))
        : query.eq("id", "00000000-0000-0000-0000-000000000000");
    } else {
      const safe = search.replace(/[%_,()]/g, " ").trim();
      const clauses = safe ? [`customer_name.ilike.%${safe}%`] : [];
      if (phoneClause) clauses.push(phoneClause);
      if (clauses.length) query = query.or(clauses.join(","));
    }
  }

  const { data, count, error } = await query;
  throwIfError(error, "Loading sales failed");

  const rows = (data ?? []) as SaleRow[];
  const pii = await decryptSalePii(rows.map((sale) => sale.id));
  return {
    total: count ?? 0,
    page,
    pageSize,
    sales: rows.map((sale) => ({
      id: sale.id,
      orderId: sale.order_id,
      orderNumber: sale.order_number,
      customerName: sale.customer_name,
      customerPhone: pii.get(sale.id)?.customer_phone ?? "",
      paymentMethod: sale.payment_method,
      paymentStatus: sale.payment_status,
      currency: sale.currency,
      subtotal: Number(sale.subtotal) || 0,
      shippingTotal: Number(sale.shipping_total) || 0,
      discountTotal: Number(sale.discount_total) || 0,
      total: Number(sale.total) || 0,
      completedAt: sale.completed_at,
    })),
  };
}
