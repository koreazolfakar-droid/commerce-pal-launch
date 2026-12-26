// Space Call Care staff data layer.
//
// Every read and write goes through careRpc or careTable, and only to the
// functions and tables the Care migrations grant to signed-in users. The
// database enforces every permission; this module never decides access.
// A tracking secret returned by an RPC is handed to the caller once and is
// never stored or logged here.
import { FunctionsHttpError } from "@supabase/supabase-js";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

import { DASHBOARD_AUTH_REQUIRED_EVENT } from "@/dashboard/data/catalog";
import {
  CARE_ACCESS_UNAVAILABLE,
  parseCareAccess,
  statusesForTab,
  type CareAccess,
  type CareCapability,
  type CareDeviceLabel,
  type CareStatus,
  type CareTab,
  type CareTransitionRule,
} from "@/dashboard/care/domain";
import { isCareAuthError } from "@/dashboard/care/messages";
import type { CareAttachment } from "@/dashboard/care/attachments";
import type {
  CareChecklistTemplate,
  CareDiagnostic,
  CareQualityCheck,
} from "@/dashboard/care/diagnostics";
import type { CarePriority } from "@/dashboard/care/intake";
import { supabase } from "@/integrations/supabase/client";

// The generated types do not include the Care schema yet; keep that contained.
const db = supabase as unknown as SupabaseClient;

type CareRpcName =
  | "care_my_access"
  | "care_list_repairs"
  | "care_get_repair"
  | "care_transition_status"
  | "care_assign_technician"
  | "care_add_internal_note"
  | "care_save_diagnostic"
  | "care_record_quality_check"
  | "care_prepare_attachment"
  | "care_set_attachment_visibility"
  | "care_archive_attachment"
  | "care_rotate_tracking_credential"
  | "care_revoke_tracking_credential"
  | "care_create_repair_request"
  | "care_device_fields"
  | "care_save_catalog_entry"
  | "care_save_staff"
  | "care_update_settings";

type CareTableName =
  | "repair_status_transitions"
  | "repair_device_categories"
  | "repair_device_types"
  | "repair_device_brands"
  | "repair_device_models"
  | "repair_field_definitions"
  | "repair_staff"
  | "repair_settings"
  | "user_roles";

/** A Care failure with the stable code the database raised. */
export class CareError extends Error {
  readonly code: string;
  readonly detail: string | null;
  readonly sqlState: string | null;

  constructor(code: string, detail: string | null = null, sqlState: string | null = null) {
    super(code);
    this.name = "CareError";
    this.code = code;
    this.detail = detail;
    this.sqlState = sqlState;
  }
}

function toCareError(error: PostgrestError | Error): CareError {
  const postgrest = error as Partial<PostgrestError>;
  const sqlState = postgrest.code ?? null;
  const message = error.message ?? "";
  if (isCareAuthError({ code: sqlState ?? undefined, message })) {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event(DASHBOARD_AUTH_REQUIRED_EVENT));
    }
    return new CareError("care_authentication_required", null, sqlState);
  }
  if (/^care_[a-z_]+$/.test(message)) {
    return new CareError(message, postgrest.details ?? null, sqlState);
  }
  // Plain constraint errors from catalog writes (unique slug, check limits).
  if (sqlState === "23505") return new CareError("care_duplicate", null, sqlState);
  if (sqlState === "23514" || sqlState === "22P02" || sqlState === "23502") {
    return new CareError("care_invalid_value", null, sqlState);
  }
  return new CareError("care_unexpected", null, sqlState);
}

async function careRpc<T>(name: CareRpcName, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) throw toCareError(error);
  return data as T;
}

function careTable(name: CareTableName) {
  return db.from(name);
}

async function rows<T>(
  query: PromiseLike<{ data: unknown; error: PostgrestError | null }>,
): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw toCareError(error);
  return (data ?? []) as T[];
}

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

/** The caller's Care capabilities. Never throws: any failure means no access. */
export async function getCareAccess(): Promise<CareAccess> {
  try {
    return parseCareAccess(await careRpc<unknown>("care_my_access"));
  } catch {
    return CARE_ACCESS_UNAVAILABLE;
  }
}

// ---------------------------------------------------------------------------
// Repairs
// ---------------------------------------------------------------------------

export type CareSort = "created_desc" | "created_asc" | "updated_desc" | "priority";

export type CareRepairFilters = {
  search?: string;
  statuses?: CareStatus[] | null;
  priority?: CarePriority | null;
  technicianId?: string | null;
  categoryId?: string | null;
  /** Local calendar days (YYYY-MM-DD), both inclusive. */
  from?: string;
  to?: string;
  sort?: CareSort;
};

/** Local midnight of a YYYY-MM-DD day, moved by `days`, as an ISO instant. */
function localDayStart(day: string | undefined, days = 0) {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const [year, month, date] = day.split("-").map(Number);
  const start = new Date(year, month - 1, date + days);
  return Number.isNaN(start.getTime()) ? null : start.toISOString();
}

export type CareRepairListRow = {
  id: string;
  reference: string;
  status: CareStatus;
  priority: CarePriority;
  source: string;
  service_mode: string;
  contact_name: string;
  device: CareDeviceLabel | null;
  assigned_technician_id: string | null;
  expected_completion_at: string | null;
  created_at: string;
  updated_at: string;
  version: number;
};

export type CareRepairPage = {
  total: number;
  page: number;
  page_size: number;
  rows: CareRepairListRow[];
};

function filterPayload(filters: CareRepairFilters) {
  const payload: Record<string, unknown> = {};
  const search = filters.search?.trim();
  if (search) payload.search = search;
  if (filters.statuses?.length) payload.statuses = filters.statuses;
  if (filters.priority) payload.priority = filters.priority;
  if (filters.technicianId) payload.technician_id = filters.technicianId;
  if (filters.categoryId) payload.category_id = filters.categoryId;
  const from = localDayStart(filters.from);
  if (from) payload.from = from;
  // The server's upper bound is exclusive: send the start of the next day.
  const to = localDayStart(filters.to, 1);
  if (to) payload.to = to;
  if (filters.sort) payload.sort = filters.sort;
  return payload;
}

export async function listCareRepairs(
  filters: CareRepairFilters,
  page: number,
  pageSize: number,
): Promise<CareRepairPage> {
  return careRpc<CareRepairPage>("care_list_repairs", {
    p_filters: filterPayload(filters),
    p_page: page,
    p_page_size: pageSize,
  });
}

/** How many repairs each tab holds, with the other filters applied. */
export async function countCareTabs(
  tabs: readonly CareTab[],
  filters: Omit<CareRepairFilters, "statuses" | "sort">,
): Promise<Record<CareTab, number>> {
  const totals = await Promise.all(
    tabs.map(async (tab) => {
      const page = await careRpc<CareRepairPage>("care_list_repairs", {
        p_filters: filterPayload({ ...filters, statuses: statusesForTab(tab) }),
        p_page: 1,
        p_page_size: 1,
      });
      return [tab, page.total] as const;
    }),
  );
  return Object.fromEntries(totals) as Record<CareTab, number>;
}

export type CareRepairRecord = {
  id: string;
  reference: string;
  device_id: string;
  customer_user_id: string | null;
  store_customer_id: string | null;
  contact_name: string;
  contact_phone: string | null;
  contact_email: string | null;
  preferred_channel: string;
  status: CareStatus;
  hold_from_status: CareStatus | null;
  priority: CarePriority;
  source: string;
  service_mode: string;
  problem_category: string | null;
  problem_description: string;
  symptoms: string | null;
  issue_started_on: string | null;
  intake_condition: Record<string, unknown>;
  accessories: string[];
  customer_note: string | null;
  expected_completion_at: string | null;
  assigned_technician_id: string | null;
  version: number;
  received_at: string | null;
  completed_at: string | null;
  delivered_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type CareDeviceRecord = {
  id: string;
  category_id: string;
  device_type_id: string | null;
  brand_id: string | null;
  model_id: string | null;
  custom_name: string | null;
  serial_number: string | null;
  imei: string | null;
  description: string | null;
  attributes: Record<string, unknown>;
  label: CareDeviceLabel | null;
};

export type CareHistoryEntry = {
  id: string;
  from_status: CareStatus | null;
  to_status: CareStatus;
  actor_user_id: string | null;
  actor_kind: "staff" | "customer" | "system";
  reason: string | null;
  customer_message: string | null;
  customer_visible: boolean;
  created_at: string;
};

export type CareAssignment = {
  id: string;
  assignee_user_id: string;
  status: "active" | "ended";
  assigned_by: string | null;
  reason: string | null;
  assigned_at: string;
  ended_at: string | null;
  end_reason: string | null;
};

export type CareInternalNote = {
  id: string;
  author_user_id: string | null;
  body: string;
  created_at: string;
};

export type CareTrackingState = {
  active: boolean;
  issued_at: string;
  expires_at: string | null;
  last_used_at: string | null;
};

export type CareRepairDetail = {
  repair: CareRepairRecord;
  device: CareDeviceRecord;
  history: CareHistoryEntry[];
  assignments: CareAssignment[];
  internal_notes: CareInternalNote[];
  /** Phase 3A. Empty for finance and reports, like internal notes. */
  diagnostics?: CareDiagnostic[];
  quality_checks?: CareQualityCheck[];
  templates?: CareChecklistTemplate[];
  /** Phase 3B. Confirmed, live files; empty for finance and reports. */
  attachments?: CareAttachment[];
  tracking: CareTrackingState | null;
};

export async function getCareRepair(id: string): Promise<CareRepairDetail> {
  return careRpc<CareRepairDetail>("care_get_repair", { p_repair_id: id });
}

/** The signed-in user's id, from the local session (no network call). */
export async function getCareUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function transitionCareRepair(input: {
  repairId: string;
  toStatus: CareStatus;
  expectedVersion: number;
  reason?: string;
  customerMessage?: string;
  internalNote?: string;
}) {
  return careRpc<CareRepairDetail>("care_transition_status", {
    p_repair_id: input.repairId,
    p_to_status: input.toStatus,
    p_expected_version: input.expectedVersion,
    p_reason: input.reason?.trim() || null,
    p_customer_message: input.customerMessage?.trim() || null,
    p_internal_note: input.internalNote?.trim() || null,
  });
}

export async function assignCareTechnician(input: {
  repairId: string;
  technicianUserId: string;
  expectedVersion: number;
  reason?: string;
}) {
  return careRpc<CareRepairDetail>("care_assign_technician", {
    p_repair_id: input.repairId,
    p_technician_user_id: input.technicianUserId,
    p_expected_version: input.expectedVersion,
    p_reason: input.reason?.trim() || null,
  });
}

export async function addCareNote(repairId: string, body: string) {
  return careRpc<CareInternalNote>("care_add_internal_note", {
    p_repair_id: repairId,
    p_body: body,
  });
}

/** Saves a diagnostic draft (new when diagnosticId is null), or submits it. */
export async function saveCareDiagnostic(input: {
  repairId: string;
  diagnosticId: string | null;
  expectedVersion: number | null;
  payload: Record<string, unknown>;
  submit: boolean;
}) {
  return careRpc<CareDiagnostic>("care_save_diagnostic", {
    p_repair_id: input.repairId,
    p_diagnostic_id: input.diagnosticId,
    p_expected_version: input.expectedVersion,
    p_payload: input.payload,
    p_submit: input.submit,
  });
}

export async function recordCareQualityCheck(repairId: string, payload: Record<string, unknown>) {
  return careRpc<CareQualityCheck>("care_record_quality_check", {
    p_repair_id: repairId,
    p_payload: payload,
  });
}

// Repair files live in the private repair-private bucket. The server reserves
// the object name; the storage policy accepts only that name, from this user,
// once. Links are signed for two minutes and never stored.
const CARE_FILES_BUCKET = "repair-private";
const CARE_FILE_LINK_SECONDS = 120;

/** Reserve, upload and confirm one file. A failed upload leaves an unused reservation. */
export async function attachCareFile(input: {
  repairId: string;
  file: File;
  payload: Record<string, unknown>;
}): Promise<CareAttachment> {
  const prepared = await careRpc<CareAttachment>("care_prepare_attachment", {
    p_repair_id: input.repairId,
    p_payload: input.payload,
  });
  const file = input.file;
  const { error } = await db.storage.from(CARE_FILES_BUCKET).upload(prepared.storage_path, file, {
    contentType: file.type,
    upsert: false,
    cacheControl: "0",
  });
  if (error) throw new CareError("care_attachment_upload_failed");
  return verifyCareFile(prepared.id);
}

/**
 * The care-attachments Edge Function reads the stored bytes, refuses a file
 * whose contents do not match its type (and removes it), and confirms the
 * rest. A confirmed file still waits for a clean virus scan before sharing.
 */
async function verifyCareFile(attachmentId: string): Promise<CareAttachment> {
  let result: { data: unknown; error: unknown };
  try {
    result = await db.functions.invoke("care-attachments", {
      body: { action: "verify", attachment_id: attachmentId },
    });
  } catch {
    throw new CareError("care_attachment_check_failed");
  }
  if (result.error) {
    let payload: Record<string, unknown> | null = null;
    if (result.error instanceof FunctionsHttpError) {
      try {
        payload = (await (result.error.context as Response).json()) as Record<string, unknown>;
      } catch {
        // Not JSON: reported generically.
      }
    }
    const reason = typeof payload?.reason === "string" ? payload.reason : null;
    switch (payload?.error) {
      case "file_rejected":
        throw new CareError("care_attachment_rejected", reason);
      case "not_found":
        throw new CareError("care_attachment_not_found");
      case "not_uploaded":
        throw new CareError("care_attachment_not_uploaded");
      case "invalid_session":
      case "authentication_required":
        throw toCareError(new Error("care_authentication_required"));
      default:
        throw new CareError("care_attachment_check_failed");
    }
  }
  const data = result.data as { attachment?: CareAttachment } | null;
  if (!data?.attachment) throw new CareError("care_attachment_check_failed");
  return data.attachment;
}

/** A short-lived link to one file; the storage policy decides who gets one. */
export async function careFileLink(path: string): Promise<string> {
  const { data, error } = await db.storage
    .from(CARE_FILES_BUCKET)
    .createSignedUrl(path, CARE_FILE_LINK_SECONDS);
  if (error || !data?.signedUrl) throw new CareError("care_attachment_link_failed");
  return data.signedUrl;
}

export async function setCareAttachmentVisibility(input: {
  attachmentId: string;
  visibility: "internal" | "customer";
  expectedVersion: number;
}) {
  return careRpc<CareAttachment>("care_set_attachment_visibility", {
    p_attachment_id: input.attachmentId,
    p_visibility: input.visibility,
    p_expected_version: input.expectedVersion,
  });
}

export async function archiveCareAttachment(input: {
  attachmentId: string;
  reason: string;
  expectedVersion: number;
}) {
  return careRpc<CareAttachment>("care_archive_attachment", {
    p_attachment_id: input.attachmentId,
    p_reason: input.reason.trim() || null,
    p_expected_version: input.expectedVersion,
  });
}

/** Issues a new tracking secret. The caller shows it once and drops it. */
export async function rotateCareTracking(repairId: string, reason: string) {
  return careRpc<{ reference: string; tracking_secret: string }>(
    "care_rotate_tracking_credential",
    { p_repair_id: repairId, p_reason: reason.trim() || null },
  );
}

export async function revokeCareTracking(repairId: string, reason: string) {
  await careRpc<unknown>("care_revoke_tracking_credential", {
    p_repair_id: repairId,
    p_reason: reason.trim() || null,
  });
}

export type CareCreatedRepair = {
  id: string;
  reference: string;
  status: CareStatus;
  tracking_secret: string | null;
  replayed: boolean;
};

export async function createCareRepair(payload: Record<string, unknown>, idempotencyKey: string) {
  return careRpc<CareCreatedRepair>("care_create_repair_request", {
    p_payload: payload,
    p_idempotency_key: idempotencyKey,
  });
}

export async function listCareTransitionRules(): Promise<CareTransitionRule[]> {
  return rows<CareTransitionRule>(
    careTable("repair_status_transitions").select(
      "from_status, to_status, required_capability, requires_reason, customer_visible, is_active",
    ),
  );
}

// ---------------------------------------------------------------------------
// Device catalog
// ---------------------------------------------------------------------------

export type CareCategory = {
  id: string;
  parent_id: string | null;
  slug: string;
  name_en: string;
  name_ar: string;
  description: string | null;
  is_active: boolean;
  sort_order: number;
};

export type CareIdentifierRule = "hidden" | "optional" | "required";

export type CareDeviceType = {
  id: string;
  category_id: string;
  slug: string;
  name_en: string;
  name_ar: string;
  imei_policy: CareIdentifierRule;
  serial_policy: CareIdentifierRule;
  is_active: boolean;
  sort_order: number;
};

export type CareBrand = { id: string; slug: string; name: string; is_active: boolean };

export type CareModel = {
  id: string;
  brand_id: string;
  device_type_id: string | null;
  name: string;
  is_active: boolean;
};

export type CareFieldType =
  "text" | "number" | "integer" | "boolean" | "date" | "select" | "multiselect";

export type CareFieldOption = string | { value: string; label_en?: string; label_ar?: string };

export type CareFieldDefinition = {
  id: string;
  category_id: string | null;
  device_type_id: string | null;
  key: string;
  label_en: string;
  label_ar: string;
  data_type: CareFieldType;
  options: CareFieldOption[];
  is_required: boolean;
  min_value: number | null;
  max_value: number | null;
  max_length: number | null;
  is_active: boolean;
  sort_order: number;
};

export type CareCatalog = {
  categories: CareCategory[];
  types: CareDeviceType[];
  brands: CareBrand[];
  models: CareModel[];
  fields: CareFieldDefinition[];
};

export async function loadCareCatalog(): Promise<CareCatalog> {
  const [categories, types, brands, models, fields] = await Promise.all([
    rows<CareCategory>(
      careTable("repair_device_categories")
        .select("id, parent_id, slug, name_en, name_ar, description, is_active, sort_order")
        .order("sort_order")
        .order("name_en"),
    ),
    rows<CareDeviceType>(
      careTable("repair_device_types")
        .select(
          "id, category_id, slug, name_en, name_ar, imei_policy, serial_policy, is_active, sort_order",
        )
        .order("sort_order")
        .order("name_en"),
    ),
    rows<CareBrand>(
      careTable("repair_device_brands").select("id, slug, name, is_active").order("name"),
    ),
    rows<CareModel>(
      careTable("repair_device_models")
        .select("id, brand_id, device_type_id, name, is_active")
        .order("name"),
    ),
    rows<CareFieldDefinition>(
      careTable("repair_field_definitions")
        .select(
          "id, category_id, device_type_id, key, label_en, label_ar, data_type, options, is_required, min_value, max_value, max_length, is_active, sort_order",
        )
        .order("sort_order")
        .order("key"),
    ),
  ]);
  return { categories, types, brands, models, fields };
}

/** The active custom fields that apply to a category and, optionally, a type. */
export async function getCareDeviceFields(categoryId: string, deviceTypeId: string | null) {
  return careRpc<CareFieldDefinition[]>("care_device_fields", {
    p_category_id: categoryId,
    p_device_type_id: deviceTypeId,
  });
}

export type CareCatalogKind = "category" | "type" | "brand" | "model" | "field";

export async function saveCareCatalogEntry(
  kind: CareCatalogKind,
  id: string | null,
  payload: Record<string, unknown>,
) {
  return careRpc<{ id: string }>("care_save_catalog_entry", {
    p_kind: kind,
    p_id: id,
    p_payload: payload,
  });
}

// ---------------------------------------------------------------------------
// Team and settings
// ---------------------------------------------------------------------------

export type CareStaffMember = {
  user_id: string;
  display_name: string;
  capabilities: CareCapability[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export async function listCareStaff(): Promise<CareStaffMember[]> {
  return rows<CareStaffMember>(
    careTable("repair_staff")
      .select("user_id, display_name, capabilities, is_active, created_at, updated_at")
      .order("display_name"),
  );
}

export async function saveCareStaff(input: {
  userId: string;
  displayName: string;
  capabilities: CareCapability[];
  isActive: boolean;
}) {
  return careRpc<CareStaffMember>("care_save_staff", {
    p_user_id: input.userId,
    p_display_name: input.displayName.trim(),
    p_capabilities: input.capabilities,
    p_is_active: input.isActive,
  });
}

export type CareDashboardAccount = { user_id: string; role: string; created_at: string };

/** Dashboard accounts an administrator can add to the Care team. */
export async function listDashboardStaffForCare(): Promise<CareDashboardAccount[]> {
  return rows<CareDashboardAccount>(
    careTable("user_roles").select("user_id, role, created_at").order("created_at"),
  );
}

export type CareSettings = {
  care_enabled: boolean;
  public_tracking_enabled: boolean;
  guest_submissions_enabled: boolean;
  customer_portal_enabled: boolean;
  pickup_enabled: boolean;
  reference_prefix: string;
  tracking_secret_ttl_days: number;
  terms_version: string;
  version: number;
  updated_at: string;
};

export async function getCareSettings(): Promise<CareSettings | null> {
  const list = await rows<CareSettings>(
    careTable("repair_settings").select(
      "care_enabled, public_tracking_enabled, guest_submissions_enabled, customer_portal_enabled, pickup_enabled, reference_prefix, tracking_secret_ttl_days, terms_version, version, updated_at",
    ),
  );
  return list[0] ?? null;
}

/** Only the staff-side switches; customer-facing ones stay read-only here. */
export type CareSettingsChange = Partial<
  Pick<CareSettings, "care_enabled" | "reference_prefix" | "tracking_secret_ttl_days">
>;

export async function updateCareSettings(change: CareSettingsChange, expectedVersion: number) {
  return careRpc<CareSettings>("care_update_settings", {
    p_settings: change,
    p_expected_version: expectedVersion,
  });
}
