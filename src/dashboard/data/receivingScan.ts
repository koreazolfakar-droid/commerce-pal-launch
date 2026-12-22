import { getDashboardRole } from "@/dashboard/data/catalog";
import type {
  ScanCondition,
  ScanOutcome,
  ScanRequest,
  ScanResult,
} from "@/dashboard/lib/receivingScan";
import { looseSupabase } from "@/integrations/supabase/looseClient";

// These tables and RPCs are newer than the generated types (see looseClient.ts).

export type ScanLine = {
  poItemId: string;
  productId: string;
  variantId: string | null;
  title: string;
  sku: string | null;
  barcode: string | null;
  imageUrl: string | null;
  ordered: number;
  freeOrdered: number;
  minStock: number | null;
  maxStock: number | null;
  previouslyReceived: number;
  remaining: number;
  counted: number;
  usable: number;
  damaged: number;
  unitCost: number;
  currentStock: number;
  serialTracking: boolean;
};

export type RecentScan = {
  scanId: string;
  result: ScanOutcome;
  code: string | null;
  units: number;
  condition: ScanCondition;
  method: "scan" | "manual";
  poItemId: string | null;
  createdAt: string;
  undone: boolean;
  title: string | null;
};

export type ScanState = {
  poId: string;
  poNumber: string;
  status: string;
  currency: string;
  supplierId: string;
  supplierName: string;
  draftId: string | null;
  blockedReason: "not_open" | "draft_exists" | null;
  lines: ScanLine[];
  recent: RecentScan[];
};

export type ScanException = {
  scanId: string;
  code: string | null;
  result: ScanOutcome;
  times: number;
  lastAt: string;
  poId: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  product: { title: string; imageUrl: string | null } | null;
};

export type ProductBarcode = {
  id: string;
  variantId: string;
  supplierId: string | null;
  code: string;
  unitsPerScan: number;
  packageLabel: string | null;
  status: "pending" | "approved" | "rejected" | "retired";
};

export type PendingBarcode = ProductBarcode & { title: string; supplierName: string | null };

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await looseSupabase.rpc(fn, args);
  // Keep code and status: the queue uses them to tell a refusal from a lost request.
  if (error) throw Object.assign(new Error(error.message), { code: error.code, status });
  return data as T;
}

export const loadScanState = (poId: string) =>
  call<ScanState>("receiving_scan_state", { p_po_id: poId });

export const sendScan = (poId: string, request: ScanRequest) =>
  call<ScanResult>("receiving_scan", {
    p_po_id: poId,
    p_request_id: request.requestId,
    p_code: request.code,
    p_po_item_id: request.poItemId,
    p_quantity: request.quantity,
    p_condition: request.condition,
  });

export const undoScan = (scanId: string) =>
  call<ScanState>("receiving_scan_undo", { p_scan_id: scanId });

export const resetScans = (poId: string) =>
  call<ScanState>("receiving_scan_reset", { p_po_id: poId });

export const createDraftFromScans = (input: {
  poId: string;
  invoiceNumber: string;
  employeeLabel: string;
  notes: string;
  rejections: { poItemId: string; quantity: number; reason: string }[];
}) =>
  call<string>("receiving_scan_create_draft", {
    p_po_id: input.poId,
    p_invoice_number: input.invoiceNumber,
    p_employee_label: input.employeeLabel || null,
    p_notes: input.notes || null,
    // Sent only when used, so the call also works before the migration.
    ...(input.rejections.length ? { p_rejections: input.rejections } : {}),
  });

export const loadScanExceptions = (poId: string | null = null) =>
  call<ScanException[]>("receiving_scan_exceptions", { p_po_id: poId });

export const dismissScanException = (scanId: string, note: string) =>
  call<null>("receiving_scan_dismiss_exception", { p_scan_id: scanId, p_note: note });

export const saveProductBarcode = (input: {
  code: string;
  variantId: string;
  supplierId: string | null;
  unitsPerScan: number;
  packageLabel: string;
}) => call<ProductBarcode>("save_product_barcode", { p_input: input });

export const reviewProductBarcode = (id: string, decision: "approved" | "rejected" | "retired") =>
  call<ProductBarcode>("review_product_barcode", { p_id: id, p_decision: decision });

export async function loadPendingBarcodes(): Promise<PendingBarcode[]> {
  const { data, error } = await looseSupabase
    .from("store_product_barcodes")
    .select(
      "id,variant_id,supplier_id,code,units_per_scan,package_label,status,store_products(title),store_product_variants(title),store_suppliers(name)",
    )
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  type Row = {
    id: string;
    variant_id: string;
    supplier_id: string | null;
    code: string;
    units_per_scan: number;
    package_label: string | null;
    status: ProductBarcode["status"];
    store_products: { title: string } | null;
    store_product_variants: { title: string } | null;
    store_suppliers: { name: string } | null;
  };
  return (data as Row[]).map((row) => ({
    id: row.id,
    variantId: row.variant_id,
    supplierId: row.supplier_id,
    code: row.code,
    unitsPerScan: row.units_per_scan,
    packageLabel: row.package_label,
    status: row.status,
    title: [row.store_products?.title, row.store_product_variants?.title]
      .filter((part) => part && !/^default( title)?$/i.test(part))
      .join(" · "),
    supplierName: row.store_suppliers?.name ?? null,
  }));
}

export type OpenOrder = {
  id: string;
  poNumber: string;
  supplierName: string;
  status: string;
  expectedAt: string | null;
};

export async function loadOpenOrders(): Promise<OpenOrder[]> {
  if (!(await getDashboardRole())) throw new Error("dashboard_staff_required");
  const { data, error } = await looseSupabase
    .from("store_purchase_orders")
    .select("id,po_number,status,expected_at,store_suppliers(name)")
    .in("status", ["ordered", "partially_received"])
    .order("expected_at", { ascending: true, nullsFirst: false })
    .limit(200);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  type Row = {
    id: string;
    po_number: string;
    status: string;
    expected_at: string | null;
    store_suppliers: { name: string } | null;
  };
  return (data as Row[]).map((row) => ({
    id: row.id,
    poNumber: row.po_number,
    status: row.status,
    expectedAt: row.expected_at,
    supplierName: row.store_suppliers?.name ?? "",
  }));
}
