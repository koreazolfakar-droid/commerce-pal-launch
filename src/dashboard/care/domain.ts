// Space Call Care staff rules shared by the dashboard pages. Framework-free so
// unit tests can import it directly. The server remains the authority: these
// rules only decide what the interface offers.

export const CARE_STATUSES = [
  "requested",
  "received",
  "inspection",
  "awaiting_approval",
  "waiting_parts",
  "in_repair",
  "quality_control",
  "ready_for_pickup",
  "delivered",
  "on_hold",
  "rejected",
  "unrepairable",
  "cancelled",
] as const;
export type CareStatus = (typeof CARE_STATUSES)[number];

export const CARE_CAPABILITIES = [
  "care.admin",
  "care.manage",
  "care.reception",
  "care.technician",
  "care.finance",
  "care.reports",
] as const;
export type CareCapability = (typeof CARE_CAPABILITIES)[number];

export type CareTab = "new" | "active" | "awaiting_customer" | "ready" | "closed" | "all";
export const CARE_TABS: CareTab[] = [
  "new",
  "active",
  "awaiting_customer",
  "ready",
  "closed",
  "all",
];

const TAB_STATUSES: Record<Exclude<CareTab, "all">, CareStatus[]> = {
  new: ["requested"],
  active: [
    "received",
    "inspection",
    "waiting_parts",
    "in_repair",
    "quality_control",
    "on_hold",
    "rejected",
    "unrepairable",
  ],
  awaiting_customer: ["awaiting_approval"],
  ready: ["ready_for_pickup"],
  closed: ["delivered", "cancelled"],
};

export function statusesForTab(tab: CareTab): CareStatus[] | null {
  return tab === "all" ? null : [...TAB_STATUSES[tab]];
}

export function isCareStatus(value: unknown): value is CareStatus {
  return typeof value === "string" && (CARE_STATUSES as readonly string[]).includes(value);
}

export type CareArea = "queue" | "detail" | "intake" | "setup" | "settings";

export const CARE_HREFS = {
  queue: "/dashboard/care",
  intake: "/dashboard/care/new",
  setup: "/dashboard/care/setup",
  settings: "/dashboard/care/settings",
} as const;

export function careRepairHref(id: string) {
  return `${CARE_HREFS.queue}/repairs/${encodeURIComponent(id)}`;
}

export function hasCareCapability(caps: readonly string[], cap: CareCapability) {
  return caps.includes("care.admin") || caps.includes(cap);
}

const AREA_CAPABILITIES: Record<CareArea, CareCapability[] | "any"> = {
  queue: "any",
  detail: "any",
  intake: ["care.reception", "care.manage"],
  setup: ["care.manage"],
  settings: ["care.admin"],
};

export function canUseCareArea(caps: readonly string[], area: CareArea) {
  const known = caps.filter((cap) => (CARE_CAPABILITIES as readonly string[]).includes(cap));
  if (known.length === 0) return false;
  const required = AREA_CAPABILITIES[area];
  return required === "any" || required.some((cap) => hasCareCapability(known, cap));
}

/** Navigation filter: any non-Care destination is left to its existing rules. */
export function canSeeCareHref(href: string, caps: readonly string[]) {
  const path = href.split(/[?#]/)[0].replace(/\/+$/, "");
  if (path !== CARE_HREFS.queue && !path.startsWith(`${CARE_HREFS.queue}/`)) return true;
  if (path === CARE_HREFS.intake) return canUseCareArea(caps, "intake");
  if (path === CARE_HREFS.setup) return canUseCareArea(caps, "setup");
  if (path === CARE_HREFS.settings) return canUseCareArea(caps, "settings");
  if (path === CARE_HREFS.queue) return canUseCareArea(caps, "queue");
  return canUseCareArea(caps, "detail");
}

export function canAssignTechnician(caps: readonly string[]) {
  return hasCareCapability(caps, "care.manage");
}

/** Mirrors private.care_can_use_internal_notes; the server also requires a technician's assignment. */
export function canUseInternalNotes(caps: readonly string[]) {
  return (["care.reception", "care.manage", "care.technician"] as const).some((cap) =>
    hasCareCapability(caps, cap),
  );
}

export function canManageTracking(caps: readonly string[]) {
  return hasCareCapability(caps, "care.reception") || hasCareCapability(caps, "care.manage");
}

export type CareTransitionRule = {
  from_status: string;
  to_status: string;
  required_capability: string;
  requires_reason: boolean;
  customer_visible: boolean;
  is_active: boolean;
};

export type CareTransitionOption = { to: CareStatus; requiresReason: boolean };

/** Mirrors private.care_transition_status_impl so the page offers only what the server accepts. */
export function availableTransitions(
  rules: CareTransitionRule[],
  repair: { status: string; hold_from_status: string | null; received_at: string | null },
  caps: readonly string[],
  assignedToMe: boolean,
): CareTransitionOption[] {
  if (repair.status === "cancelled" && !repair.received_at) return [];
  const manager = caps.includes("care.admin") || caps.includes("care.manage");
  return rules
    .filter(
      (rule) =>
        rule.is_active && rule.from_status === repair.status && isCareStatus(rule.to_status),
    )
    .filter((rule) => {
      if (manager) return true;
      if (!caps.includes(rule.required_capability)) return false;
      return rule.required_capability !== "care.technician" || assignedToMe;
    })
    .filter(
      (rule) =>
        repair.status !== "on_hold" ||
        rule.to_status === "cancelled" ||
        rule.to_status === repair.hold_from_status,
    )
    .map((rule) => ({ to: rule.to_status as CareStatus, requiresReason: rule.requires_reason }));
}

export type CareStaffPresetId = "admin" | "manager" | "reception" | "technician" | "accountant";

export const CARE_STAFF_PRESETS: { id: CareStaffPresetId; capabilities: CareCapability[] }[] = [
  { id: "admin", capabilities: ["care.admin"] },
  { id: "manager", capabilities: ["care.manage", "care.reception", "care.reports"] },
  { id: "reception", capabilities: ["care.reception"] },
  { id: "technician", capabilities: ["care.technician"] },
  { id: "accountant", capabilities: ["care.finance", "care.reports"] },
];

export function presetForCapabilities(caps: readonly string[]): CareStaffPresetId | "custom" {
  const wanted = [...new Set(caps)].sort().join(",");
  const match = CARE_STAFF_PRESETS.find(
    (preset) => [...preset.capabilities].sort().join(",") === wanted,
  );
  return match?.id ?? "custom";
}

export type CareAccess = {
  status: "loading" | "ready" | "unavailable";
  capabilities: CareCapability[];
};

export const CARE_ACCESS_LOADING: CareAccess = { status: "loading", capabilities: [] };
export const CARE_ACCESS_UNAVAILABLE: CareAccess = { status: "unavailable", capabilities: [] };

/** Anything but a well-formed answer from care_my_access() means no Care access. */
export function parseCareAccess(raw: unknown): CareAccess {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return { ...CARE_ACCESS_UNAVAILABLE, capabilities: [] };
  const capabilities = (raw as { capabilities?: unknown }).capabilities;
  if (!Array.isArray(capabilities)) return { ...CARE_ACCESS_UNAVAILABLE, capabilities: [] };
  return {
    status: "ready",
    capabilities: capabilities.filter((cap): cap is CareCapability =>
      (CARE_CAPABILITIES as readonly string[]).includes(cap),
    ),
  };
}

export type CareDeviceLabel = {
  category_en: string | null;
  category_ar: string | null;
  type_en: string | null;
  type_ar: string | null;
  brand: string | null;
  model: string | null;
  custom_name: string | null;
};

export function careDeviceLabel(label: CareDeviceLabel | null | undefined, lang: "en" | "ar") {
  if (!label) return "—";
  const brandModel = [label.brand, label.model].filter(Boolean).join(" ");
  if (label.model) return brandModel;
  if (label.custom_name) return label.custom_name;
  const type = lang === "ar" ? label.type_ar : label.type_en;
  const category = lang === "ar" ? label.category_ar : label.category_en;
  return [label.brand, type ?? category].filter(Boolean).join(" ") || "—";
}
