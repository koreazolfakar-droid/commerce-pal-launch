import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { rpcArgs } from "@/dashboard/lib/rpcArgs";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { getDashboardRole } from "@/dashboard/data/catalog";

type CustomerRow = Tables<"store_customers">;
type OrderRow = Tables<"store_orders">;

export type DashboardCustomerFilter = "all" | "vip" | "repeat" | "blocked";
export type DashboardCustomerSort = "spent" | "orders" | "recent" | "newest" | "name";
export type DashboardCustomerEmailFilter = "all" | "with" | "without";
/** The last order: in the last 30 or 90 days, longer ago, or none at all. */
export type DashboardCustomerLastOrder = "all" | "30" | "90" | "older" | "never";

/** What the customers list and its export ask for. */
export type DashboardCustomerQuery = {
  search?: string;
  filter?: DashboardCustomerFilter;
  sort?: DashboardCustomerSort;
  city?: string;
  tag?: string;
  email?: DashboardCustomerEmailFilter;
  lastOrder?: DashboardCustomerLastOrder;
};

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
  /** Customers with two orders or more, cancelled ones not counted. */
  repeat: number;
  blocked: number;
  averageLifetimeValue: number;
  /** What the filters can offer: the cities and tags in use. */
  cities: string[];
  tags: string[];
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
  /** The store account that placed it, when there was one. */
  customerUserId: string | null;
};

export type DashboardCustomerDetail = DashboardCustomerListItem & {
  defaultAddress: string | null;
  internalNotes: string | null;
  updatedAt: string;
  orders: DashboardCustomerOrder[];
  /** The store account behind the customer's newest linked order: who a chat goes to. */
  customerUserId: string | null;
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

/** From this many orders on, a customer "came back". */
const REPEAT_ORDERS = 2;

function throwIfError(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function requireDashboardStaff() {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard authentication is required.");
  return role;
}

function mapCustomer(row: CustomerRow): DashboardCustomerListItem {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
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

const inUse = (values: (string | null)[]) =>
  [...new Set(values.filter((value): value is string => Boolean(value?.trim())))].sort((a, b) =>
    a.localeCompare(b),
  );

async function loadCustomerStats(): Promise<DashboardCustomerStats> {
  const [total, vip, blocked, spendResult] = await Promise.all([
    countCustomers("all"),
    countCustomers("vip"),
    countCustomers("blocked"),
    loadAllRows(supabase.from("store_customers").select("total_spent,total_orders,city,tags")),
  ]);
  throwIfError(spendResult.error, "Loading customer lifetime value failed");
  const rows = spendResult.data ?? [];
  const spends = rows.map((row) => Number(row.total_spent) || 0);
  const averageLifetimeValue =
    spends.length > 0 ? spends.reduce((sum, value) => sum + value, 0) / spends.length : 0;
  return {
    total,
    vip,
    repeat: rows.filter((row) => row.total_orders >= REPEAT_ORDERS).length,
    blocked,
    averageLifetimeValue: Number(averageLifetimeValue.toFixed(2)),
    cities: inUse(rows.map((row) => row.city)),
    tags: inUse(rows.flatMap((row) => row.tags ?? [])),
  };
}

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** One page of customers that match, in the chosen order. */
async function loadCustomerPage(input: DashboardCustomerQuery, start: number, end: number) {
  let query = supabase.from("store_customers").select("*", { count: "exact" });

  const sort = input.sort ?? "recent";
  if (sort === "spent") query = query.order("total_spent", { ascending: false });
  if (sort === "orders") query = query.order("total_orders", { ascending: false });
  if (sort === "name") query = query.order("name", { ascending: true });
  if (sort !== "name" && sort !== "newest")
    query = query.order("last_order_at", { ascending: false, nullsFirst: false });
  query = query.order("created_at", { ascending: false }).order("id").range(start, end);

  if (input.filter === "vip") query = query.eq("is_vip", true);
  if (input.filter === "blocked") query = query.eq("is_blocked", true);
  if (input.filter === "repeat") query = query.gte("total_orders", REPEAT_ORDERS);
  if (input.city) query = query.eq("city", input.city);
  if (input.tag) query = query.contains("tags", `{"${input.tag.replace(/(["\\])/g, "\\$1")}"}`);
  if (input.email === "with") query = query.not("email", "is", null);
  if (input.email === "without") query = query.is("email", null);
  if (input.lastOrder === "30") query = query.gte("last_order_at", daysAgo(30));
  if (input.lastOrder === "90") query = query.gte("last_order_at", daysAgo(90));
  if (input.lastOrder === "older") query = query.lt("last_order_at", daysAgo(90));
  if (input.lastOrder === "never") query = query.is("last_order_at", null);

  const safe = (input.search ?? "").replace(/[%_,()]/g, " ").trim();
  if (safe) {
    query = query.or(
      `name.ilike.%${safe}%,phone.ilike.%${safe}%,email.ilike.%${safe}%,city.ilike.%${safe}%`,
    );
  }
  const result = await query;
  throwIfError(result.error, "Loading customers failed");
  return { rows: (result.data ?? []) as CustomerRow[], total: result.count ?? 0 };
}

export async function listDashboardCustomers(
  input: DashboardCustomerQuery & { page?: number; pageSize?: number } = {},
): Promise<DashboardCustomerListResult> {
  await requireDashboardStaff();

  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.trunc(input.pageSize ?? 20)));
  const start = (page - 1) * pageSize;
  const [result, stats] = await Promise.all([
    loadCustomerPage(input, start, start + pageSize - 1),
    loadCustomerStats(),
  ]);

  return {
    customers: result.rows.map(mapCustomer),
    total: result.total,
    page,
    pageSize,
    stats,
  };
}

/** Every customer the list's filters match, page by page, for the CSV file. */
export async function listDashboardCustomersForExport(
  input: DashboardCustomerQuery,
  limit = 5000,
): Promise<{
  customers: (DashboardCustomerListItem & { defaultAddress: string | null })[];
  total: number;
}> {
  await requireDashboardStaff();
  const customers = new Map<
    string,
    DashboardCustomerListItem & { defaultAddress: string | null }
  >();
  for (let start = 0; ; start += 100) {
    const { rows, total } = await loadCustomerPage(input, start, start + 99);
    // A new customer shifts the pages while they load: never write one twice.
    for (const row of rows)
      customers.set(row.id, { ...mapCustomer(row), defaultAddress: row.default_address });
    if (rows.length < 100 || customers.size >= limit)
      return { customers: [...customers.values()].slice(0, limit), total };
  }
}

export async function getDashboardCustomer(id: string): Promise<DashboardCustomerDetail | null> {
  await requireDashboardStaff();

  const { data, error } = await supabase
    .from("store_customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  throwIfError(error, "Loading customer failed");
  if (!data) return null;

  const { data: orders, error: ordersError } = await loadAllRows<OrderRow>({
    order: () => ({
      range: (from, to) =>
        supabase.rpc(
          "get_store_customer_orders_page",
          rpcArgs({
            p_customer_id: id,
            p_limit: to - from + 1,
            p_offset: from,
          }),
        ),
    }),
  });
  throwIfError(ordersError, "Loading customer orders failed");

  const row = data as CustomerRow;
  const orderRows = (orders ?? []) as OrderRow[];
  return {
    ...mapCustomer(row),
    defaultAddress: row.default_address,
    internalNotes: row.internal_notes,
    updatedAt: row.updated_at,
    customerUserId: orderRows.find((order) => order.customer_user_id)?.customer_user_id ?? null,
    orders: orderRows.map((order) => ({
      id: order.id,
      orderNumber: order.order_number,
      publicOrderNumber: order.public_order_number,
      status: order.status,
      paymentStatus: order.payment_status,
      total: Number(order.total) || 0,
      currency: order.currency,
      createdAt: order.created_at,
      customerUserId: order.customer_user_id ?? null,
    })),
  };
}

export async function createDashboardCustomer(
  input: DashboardCustomerCreateInput,
): Promise<DashboardCustomerDetail | null> {
  await requireDashboardStaff();
  const { data, error } = await supabase.rpc(
    "create_store_customer",
    rpcArgs({
      p_name: input.name,
      p_phone: input.phone,
      p_email: input.email || null,
      p_city: input.city || null,
      p_default_address: input.defaultAddress || null,
      p_tags: input.tags,
      p_is_vip: input.isVip,
      p_is_blocked: input.isBlocked,
      p_internal_notes: input.internalNotes || null,
    }),
  );
  throwIfError(error, "Creating customer failed");
  const row = data as CustomerRow | null;
  return row ? getDashboardCustomer(row.id) : null;
}

export async function updateDashboardCustomer(
  id: string,
  input: DashboardCustomerInput,
): Promise<DashboardCustomerDetail | null> {
  await requireDashboardStaff();
  const { error } = await supabase.rpc(
    "update_store_customer_profile",
    rpcArgs({
      p_customer_id: id,
      p_name: input.name,
      p_email: input.email || null,
      p_city: input.city || null,
      p_default_address: input.defaultAddress || null,
      p_tags: input.tags,
      p_is_vip: input.isVip,
      p_is_blocked: input.isBlocked,
      p_internal_notes: input.internalNotes || null,
    }),
  );
  throwIfError(error, "Updating customer failed");
  return getDashboardCustomer(id);
}

/**
 * Changes one part of a profile (a tag, the note, the blocked flag). The save
 * function takes the whole profile, so the rest is read again first: what
 * someone else changed meanwhile stays.
 */
export async function patchDashboardCustomer(
  id: string,
  change: (current: DashboardCustomerInput) => Partial<DashboardCustomerInput>,
): Promise<DashboardCustomerDetail | null> {
  await requireDashboardStaff();
  const { data, error } = await supabase
    .from("store_customers")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  throwIfError(error, "Loading customer failed");
  if (!data) throw new Error("Customer not found.");
  const row = data as CustomerRow;
  const current: DashboardCustomerInput = {
    name: row.name,
    email: row.email ?? "",
    city: row.city ?? "",
    defaultAddress: row.default_address ?? "",
    tags: row.tags ?? [],
    isVip: row.is_vip,
    isBlocked: row.is_blocked,
    internalNotes: row.internal_notes ?? "",
  };
  return updateDashboardCustomer(id, { ...current, ...change(current) });
}
