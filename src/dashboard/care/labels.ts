// English display names for Care values. Pages translate them with t(); the
// unit tests require an Arabic entry in careArabic for every one of them.
import type { CareCapability, CareStaffPresetId, CareStatus, CareTab } from "./domain.ts";
import type { CareContactChannel, CarePriority } from "./intake.ts";

export const CARE_STATUS_LABELS: Record<CareStatus, string> = {
  requested: "Requested",
  received: "Received",
  inspection: "Inspection",
  awaiting_approval: "Awaiting approval",
  waiting_parts: "Waiting for parts",
  in_repair: "In repair",
  quality_control: "Quality check",
  ready_for_pickup: "Ready for pickup",
  delivered: "Delivered",
  on_hold: "On hold",
  rejected: "Rejected",
  unrepairable: "Cannot be repaired",
  cancelled: "Cancelled",
};

export const CARE_TAB_LABELS: Record<CareTab, string> = {
  new: "New",
  active: "In progress",
  awaiting_customer: "Awaiting customer",
  ready: "Ready",
  closed: "Closed",
  all: "All",
};

export const CARE_PRIORITY_LABELS: Record<CarePriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export const CARE_CHANNEL_LABELS: Record<Exclude<CareContactChannel, "">, string> = {
  phone: "Phone call",
  whatsapp: "WhatsApp",
  email: "Email",
  sms: "SMS",
};

export const CARE_CAPABILITY_LABELS: Record<CareCapability, string> = {
  "care.admin": "Care administrator",
  "care.manage": "Manage repairs",
  "care.reception": "Reception",
  "care.technician": "Technician",
  "care.finance": "Finance",
  "care.reports": "Reports",
};

export const CARE_PRESET_LABELS: Record<CareStaffPresetId | "custom", string> = {
  admin: "Administrator",
  manager: "Repair manager",
  reception: "Receptionist",
  technician: "Technician",
  accountant: "Accountant",
  custom: "Custom",
};

export const CARE_SOURCE_LABELS: Record<string, string> = {
  customer_portal: "Customer request",
  in_store: "In store",
  staff: "Staff intake",
  service_center: "Service center",
};

export const CARE_SORT_LABELS: Record<
  "created_desc" | "created_asc" | "updated_desc" | "priority",
  string
> = {
  created_desc: "Newest first",
  created_asc: "Oldest first",
  updated_desc: "Recently updated",
  priority: "Highest priority",
};

/** The button that moves a repair to a status. */
export const CARE_ACTION_LABELS: Record<CareStatus, string> = {
  requested: "Reopen request",
  received: "Receive device",
  inspection: "Start inspection",
  awaiting_approval: "Send for customer approval",
  waiting_parts: "Wait for parts",
  in_repair: "Start repair",
  quality_control: "Send to quality check",
  ready_for_pickup: "Mark ready for pickup",
  delivered: "Hand over to customer",
  on_hold: "Put on hold",
  rejected: "Customer declined",
  unrepairable: "Mark as unrepairable",
  cancelled: "Cancel repair",
};

// Where the same target means something different, the source decides.
const CARE_ACTION_OVERRIDES: Record<string, string> = {
  "awaiting_approval>waiting_parts": "Approved: wait for parts",
  "awaiting_approval>in_repair": "Approved: start repair",
  "quality_control>in_repair": "Back to repair",
  "in_repair>inspection": "Back to inspection",
  "on_hold>inspection": "Resume inspection",
  "on_hold>waiting_parts": "Resume waiting for parts",
  "on_hold>in_repair": "Resume repair",
  "rejected>ready_for_pickup": "Return device to customer",
  "unrepairable>ready_for_pickup": "Return device to customer",
  "cancelled>ready_for_pickup": "Return device to customer",
};

export function careActionLabel(from: CareStatus, to: CareStatus) {
  return CARE_ACTION_OVERRIDES[`${from}>${to}`] ?? CARE_ACTION_LABELS[to];
}

export const CARE_ACTOR_LABELS: Record<string, string> = {
  staff: "Staff",
  customer: "Customer",
  system: "System",
};

/** Every label above, for the translation completeness test. */
export const CARE_ALL_LABELS = [
  CARE_STATUS_LABELS,
  CARE_TAB_LABELS,
  CARE_PRIORITY_LABELS,
  CARE_CHANNEL_LABELS,
  CARE_CAPABILITY_LABELS,
  CARE_PRESET_LABELS,
  CARE_SOURCE_LABELS,
  CARE_SORT_LABELS,
  CARE_ACTION_LABELS,
  CARE_ACTION_OVERRIDES,
  CARE_ACTOR_LABELS,
].flatMap((labels) => Object.values(labels));
