// Shapes the Care Edge Functions return to the store. Framework-free.

import type { CareFieldDefinition } from "./fields.ts";
import type { CareRepairStatus } from "./customerStatus.ts";

export type CareDeviceLabel = {
  category_en: string | null;
  category_ar: string | null;
  type_en: string | null;
  type_ar: string | null;
  brand: string | null;
  model: string | null;
  custom_name: string | null;
};

export type CareTimelineEntry = { status: CareRepairStatus; message: string | null; at: string };

export type CarePublicRepair = {
  reference: string;
  status: CareRepairStatus;
  service_mode: string | null;
  device: CareDeviceLabel | null;
  created_at: string;
  received_at: string | null;
  expected_completion_at: string | null;
  completed_at: string | null;
  delivered_at: string | null;
  timeline: CareTimelineEntry[];
};

/** A technician's summary the shop chose to share (submitted diagnoses only). */
export type CareOwnerFinding = {
  kind: "initial" | "additional" | "final_verification";
  summary: string;
  submitted_at: string;
};

/** A file the shop shared with the owner. Opened through care-customer by id only. */
export type CareOwnerAttachment = {
  id: string;
  kind: "intake" | "damage" | "diagnostic" | "progress" | "final" | "document";
  mime_type: string;
  caption: string | null;
  created_at: string;
};

/** The owner view after the server masked contact details and identifiers. */
export type CareOwnerRepair = CarePublicRepair & {
  problem_category: string | null;
  problem_description: string | null;
  symptoms: string | null;
  customer_note: string | null;
  accessories: unknown;
  contact: {
    name: string | null;
    phone: string | null;
    email: string | null;
    preferred_channel: string | null;
  };
  device_identifiers: { serial_number: string | null; imei: string | null };
  /** Newest first. Absent from servers without Phase 3A. */
  findings?: CareOwnerFinding[];
  /** Oldest first. Absent from servers without Phase 3B. */
  attachments?: CareOwnerAttachment[];
};

export type CareRepairSummary = {
  reference: string;
  status: CareRepairStatus;
  device: CareDeviceLabel | null;
  created_at: string;
  updated_at: string;
  expected_completion_at: string | null;
};

export type CareRepairFilter =
  "all" | "active" | "awaiting_approval" | "ready_for_pickup" | "completed";

export const CARE_REPAIR_FILTERS: readonly CareRepairFilter[] = [
  "all",
  "active",
  "awaiting_approval",
  "ready_for_pickup",
  "completed",
];

export type CareRepairCounts = {
  total: number;
  active: number;
  awaiting_approval: number;
  ready_for_pickup: number;
  completed: number;
};

export type CareCatalog = {
  categories: {
    id: string;
    parent_id: string | null;
    slug: string;
    name_en: string;
    name_ar: string;
  }[];
  types: {
    id: string;
    category_id: string;
    slug: string;
    name_en: string;
    name_ar: string;
    imei_policy: string;
    serial_policy: string;
  }[];
  brands: { id: string; slug: string; name: string }[];
  models: { id: string; brand_id: string; device_type_id: string | null; name: string }[];
  fields: CareFieldDefinition[];
  pickup_enabled: boolean;
  terms_version: string | null;
};
