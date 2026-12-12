import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { rpcArgs } from "@/dashboard/lib/rpcArgs";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { getDashboardRole } from "@/dashboard/data/catalog";
import {
  blindIndexFilter,
  callPiiGateway,
  decryptCustomerPii,
  PiiGatewayError,
  phoneSearchTokens,
} from "@/lib/piiGateway";

type CustomerRow = Tables<"store_customers">;
type OrderRow = Tables<"store_orders">;

export type DashboardCustomerFilter = "all" | "vip" | "blocked";

export type DashboardCustomerListItem = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string | null;
  tags: string[];
  isVip: boolean;
  isBlocked: boolean;
  totalOrders: number;
  totalSpent: number;
  lastOrderAt: string | null;
  createdAt: string;
};

export type DashboardCustomerStats = {
  total: number;
  vip: number;
  blocked: number;
  averageLifetimeValue: number;
};

export type DashboardCustomerListResult = {
  customers: DashboardCustomerListItem[];
  total: number;
  page: number;
  pageSize: number;
  stats: DashboardCustomerStats;
};

export type DashboardCustomerOrder = {
  id: string;
  orderNumber: number;
  publicOrderNumber: string;
  status: string;
  paymentStatus: string;
  total: number;
  currency: string;
  createdAt: string;
};

export type DashboardCustomerDetail = DashboardCustomerListItem & {
  defaultAddress: string | null;
  internalNotes: string | null;
  updatedAt: string;
  orders: DashboardCustomerOrder[];
};

export type DashboardCustomerInput = {
  name: string;
  email: string;
  city: string;
  defaultAddress: string;
  tags: string[];
  isVip: boolean;
  isBlocked: boolean;
  internalNotes: string;
};

export type DashboardCustomerCreateInput = DashboardCustomerInput & {
  phone: string;
};

function throwIfError(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function requireDashboardStaff() {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard authentication is required.");
  return role;
}

// Phone and default address are encrypted at rest; they are never selected
// directly and are decrypted per page through the customer-pii gateway.
const CUSTOMER_COLUMNS =
  "id,name,email,city,tags,is_vip,is_blocked,total_orders,total_spent,last_order_at,created_at,updated_at,internal_notes";
const CUSTOMER_ORDER_COLUMNS =
  "id,order_number,public_order_number,status,payment_status,total,currency,created_at";

type CustomerListRow = Pick<
  CustomerRow,
  | "id"
  | "name"
  | "email"
  | "city"
  | "tags"
  | "is_vip"
  | "is_blocked"
  | "total_orders"
  | "total_spent"
  | "last_order_at"
  | "created_at"
  | "updated_at"
  | "internal_notes"
>;

const CRM_ERROR_MESSAGES: Record<string, string> = {
  customer_phone_exists: "A customer with this phone number already exists.",
  invalid_phone: "Enter a valid customer phone number.",
  customer_name_required: "Enter a valid customer name.",
  customer_not_found: "Customer not found.",
  forbidden: "Dashboard staff permission is required.",
  rate_limited: "Too many requests. Please wait a moment and try again.",
  pii_not_configured:
    "Customer data protection is not configured. Please contact an administrator.",
};

function gatewayFailure(cause: unknown, label: string): never {
  if (cause instanceof PiiGatewayError) {
    throw new Error(CRM_ERROR_MESSAGES[cause.code] ?? `${label}: ${cause.code}`);
  }
  throw cause;
}

function mapCustomer(row: CustomerListRow, phone: string): DashboardCustomerListItem {
  return {
    id: row.id,
    name: row.name,
    phone,
    email: row.email,
    city: row.city,
    tags: row.tags ?? [],
    isVip: row.is_vip,
    isBlocked: row.is_blocked,
    totalOrders: row.total_orders,
    totalSpent: Number(row.total_spent) || 0,
    lastOrderAt: row.last_order_at,
    createdAt: row.created_at,
  };
}

async function countCustomers(filter?: DashboardCustomerFilter) {
  let query = supabase.from("store_customers").select("id", { count: "exact", head: true });
  if (filter === "vip") query = query.eq("is_vip", true);
  if (filter === "blocked") query = query.eq("is_blocked", true);
  const { count, error } = await query;
  throwIfError(error, "Counting customers failed");
  return count ?? 0;
}

async function loadCustomerStats(): Promise<DashboardCustomerStats> {
  const [total, vip, blocked, spendResult] = await Promise.all([
    countCustomers("all"),
    countCustomers("vip"),
    countCustomers("blocked"),
    loadAllRows(supabase.from("store_customers").select("total_spent")),
  ]);
  throwIfError(spendResult.error, "Loading customer lifetime value failed");
  const spends = (spendResult.data ?? []).map((row) => Number(row.total_spent) || 0);
  const averageLifetimeValue =
    spends.length > 0 ? spends.reduce((sum, value) => sum + value, 0) / spends.length : 0;
  return {
    total,
    vip,
    blocked,
    averageLifetimeValue: Number(averageLifetimeValue.toFixed(2)),
  };
}

export async function listDashboardCustomers(input?: {
  search?: string;
  filter?: DashboardCustomerFilter;
  page?: number;
  pageSize?: number;
}): Promise<DashboardCustomerListResult> {
  await requireDashboardStaff();

  const page = Math.max(1, Math.trunc(input?.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input?.pageSize ?? 20)));
  const start = (page - 1) * pageSize;
  const end = start + pageSize - 1;
  const search = input?.search?.trim() ?? "";
  const filter = input?.filter ?? "all";

  const phoneTokens = search ? await phoneSearchTokens(search) : [];

  let query = supabase
    .from("store_customers")
    .select(CUSTOMER_COLUMNS, { count: "exact" })
    .order("last_order_at", { ascending: false, nullsFirst: false })
    .order("created_at", { ascending: false })
    .range(start, end);

  if (filter === "vip") query = query.eq("is_vip", true);
  if (filter === "blocked") query = query.eq("is_blocked", true);

  if (search) {
    const safe = search.replace(/[%_,()]/g, " ").trim();
    const clauses = safe
      ? [`name.ilike.%${safe}%`, `email.ilike.%${safe}%`, `city.ilike.%${safe}%`]
      : [];
    // Phones are matched exactly through the keyed blind index, never by substring.
    const phoneClause = blindIndexFilter("phone_bidx", phoneTokens);
    if (phoneClause) clauses.push(phoneClause);
    if (clauses.length) query = query.or(clauses.join(","));
  }

  const [result, stats] = await Promise.all([query, loadCustomerStats()]);
  throwIfError(result.error, "Loading customers failed");
  const rows = (result.data ?? []) as unknown as CustomerListRow[];
  const pii = await decryptCustomerPii(rows.map((row) => row.id));

  return {
    customers: rows.map((row) => mapCustomer(row, pii.get(row.id)?.phone ?? "")),
    total: result.count ?? 0,
    page,
    pageSize,
    stats,
  };
}

export async function getDashboardCustomer(id: string): Promise<DashboardCustomerDetail | null> {
  await requireDashboardStaff();

  const { data, error } = await supabase
    .from("store_customers")
    .select(CUSTOMER_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  throwIfError(error, "Loading customer failed");
  if (!data) return null;
  const row = data as unknown as CustomerListRow;
  const pii = (await decryptCustomerPii([row.id])).get(row.id);

  const { data: orders, error: ordersError } = await loadAllRows<OrderRow>({
    order: () => ({
      range: (from, to) =>
        supabase
          .rpc(
            "get_store_customer_orders_page",
            rpcArgs({
              p_customer_id: id,
              p_limit: to - from + 1,
              p_offset: from,
            }),
          )
          // Only order summary columns; no customer phone, address or location.
          .select(CUSTOMER_ORDER_COLUMNS),
    }),
  });
  throwIfError(ordersError, "Loading customer orders failed");

  return {
    ...mapCustomer(row, pii?.phone ?? ""),
    defaultAddress: pii?.default_address ?? null,
    internalNotes: row.internal_notes,
    updatedAt: row.updated_at,
    orders: ((orders ?? []) as OrderRow[]).map((order) => ({
      id: order.id,
      orderNumber: order.order_number,
      publicOrderNumber: order.public_order_number,
      status: order.status,
      paymentStatus: order.payment_status,
      total: Number(order.total) || 0,
      currency: order.currency,
      createdAt: order.created_at,
    })),
  };
}

function crmPayload(input: DashboardCustomerInput) {
  return {
    name: input.name,
    email: input.email || null,
    city: input.city || null,
    default_address: input.defaultAddress || null,
    tags: input.tags,
    is_vip: input.isVip,
    is_blocked: input.isBlocked,
    internal_notes: input.internalNotes || null,
  };
}

export async function createDashboardCustomer(
  input: DashboardCustomerCreateInput,
): Promise<DashboardCustomerDetail | null> {
  await requireDashboardStaff();
  // The gateway encrypts phone and address and computes the phone blind index;
  // the database re-checks the caller's dashboard role.
  const data = await callPiiGateway<{ id?: string | null }>("crm.create", {
    ...crmPayload(input),
    phone: input.phone,
  }).catch((cause) => gatewayFailure(cause, "Creating customer failed"));
  return typeof data.id === "string" ? getDashboardCustomer(data.id) : null;
}

export async function updateDashboardCustomer(
  id: string,
  input: DashboardCustomerInput,
): Promise<DashboardCustomerDetail | null> {
  await requireDashboardStaff();
  await callPiiGateway("crm.update", { ...crmPayload(input), customer_id: id }).catch((cause) =>
    gatewayFailure(cause, "Updating customer failed"),
  );
  return getDashboardCustomer(id);
}
