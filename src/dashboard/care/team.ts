// Team and settings rules for Care administrators. They mirror
// care_save_staff, the repair_staff constraints and care_update_settings;
// the server still checks everything and decides.

import type {
  CareDashboardAccount,
  CareSettings,
  CareSettingsChange,
  CareStaffMember,
} from "../data/care.ts";
import {
  CARE_CAPABILITIES,
  CARE_STAFF_PRESETS,
  presetForCapabilities,
  type CareCapability,
  type CareStaffPresetId,
} from "./domain.ts";

/** English source text; pages pass it through the Care translator. */
export const CARE_TEAM_MESSAGES = {
  required: "Required.",
  tooLong: "Too long.",
  userId: "Enter a valid user ID.",
  capabilities: "Choose at least one permission.",
  prefix: "Use 2 to 4 capital English letters.",
  ttl: "Enter a whole number of days from 1 to 3650.",
} as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAME_MAX = 120;

/** The account picker's value for "enter a user ID by hand". */
export const CARE_MANUAL_ACCOUNT = "manual";

export type CareTeamRow = {
  userId: string;
  kind: "staff" | "implicit_admin";
  displayName: string | null;
  capabilities: CareCapability[];
  isActive: boolean;
  dashboardAdmin: boolean;
  member: CareStaffMember | null;
};

/** Care staff first (in the server's order), then dashboard admins who are not Care staff. */
export function careTeamRows(
  staff: readonly CareStaffMember[],
  roles: readonly CareDashboardAccount[],
): CareTeamRow[] {
  const admins = new Set(roles.filter((role) => role.role === "admin").map((role) => role.user_id));
  const staffIds = new Set(staff.map((item) => item.user_id));
  return [
    ...staff.map((item) => ({
      userId: item.user_id,
      kind: "staff" as const,
      displayName: item.display_name,
      capabilities: item.capabilities,
      isActive: item.is_active,
      dashboardAdmin: admins.has(item.user_id),
      member: item,
    })),
    ...[...admins]
      .filter((userId) => !staffIds.has(userId))
      .map((userId) => ({
        userId,
        kind: "implicit_admin" as const,
        displayName: null,
        capabilities: ["care.admin" as const],
        isActive: true,
        dashboardAdmin: true,
        member: null,
      })),
  ];
}

/** Dashboard accounts that can join the Care team: not admins, not already Care staff. */
export function addableAccounts(
  roles: readonly CareDashboardAccount[],
  staff: readonly CareStaffMember[],
): CareDashboardAccount[] {
  const staffIds = new Set(staff.map((item) => item.user_id));
  const seen = new Set<string>();
  return roles.filter((role) => {
    if (role.role === "admin" || staffIds.has(role.user_id) || seen.has(role.user_id)) return false;
    seen.add(role.user_id);
    return true;
  });
}

export type CareStaffDraft = {
  userId: string;
  manualUserId: string;
  displayName: string;
  preset: CareStaffPresetId | "custom";
  capabilities: CareCapability[];
  isActive: boolean;
};

export function staffDraft(member: CareStaffMember | null): CareStaffDraft {
  if (!member) {
    return {
      userId: "",
      manualUserId: "",
      displayName: "",
      preset: "technician",
      capabilities: [],
      isActive: true,
    };
  }
  return {
    userId: member.user_id,
    manualUserId: "",
    displayName: member.display_name,
    preset: presetForCapabilities(member.capabilities),
    capabilities: [...member.capabilities],
    isActive: member.is_active,
  };
}

export function staffAccountId(draft: CareStaffDraft) {
  return draft.userId === CARE_MANUAL_ACCOUNT ? draft.manualUserId.trim() : draft.userId;
}

export function staffCapabilities(draft: CareStaffDraft): CareCapability[] {
  if (draft.preset === "custom") {
    return CARE_CAPABILITIES.filter((capability) => draft.capabilities.includes(capability));
  }
  return [...(CARE_STAFF_PRESETS.find((preset) => preset.id === draft.preset)?.capabilities ?? [])];
}

export function validateStaffDraft(
  draft: CareStaffDraft,
  editing: boolean,
): Partial<Record<"account" | "displayName" | "capabilities", string>> {
  const errors: Partial<Record<"account" | "displayName" | "capabilities", string>> = {};
  if (!editing) {
    const account = staffAccountId(draft);
    if (!draft.userId || (draft.userId === CARE_MANUAL_ACCOUNT && !account)) {
      errors.account = CARE_TEAM_MESSAGES.required;
    } else if (!UUID_PATTERN.test(account)) {
      errors.account = CARE_TEAM_MESSAGES.userId;
    }
  }
  const name = draft.displayName.trim();
  if (!name) errors.displayName = CARE_TEAM_MESSAGES.required;
  else if (name.length > NAME_MAX) errors.displayName = CARE_TEAM_MESSAGES.tooLong;
  if (!staffCapabilities(draft).length) errors.capabilities = CARE_TEAM_MESSAGES.capabilities;
  return errors;
}

export type CareSettingsDraft = { careEnabled: boolean; referencePrefix: string; ttlDays: string };

export function settingsDraft(settings: CareSettings): CareSettingsDraft {
  return {
    careEnabled: settings.care_enabled,
    referencePrefix: settings.reference_prefix,
    ttlDays: String(settings.tracking_secret_ttl_days),
  };
}

export function validateSettingsDraft(
  draft: CareSettingsDraft,
): Partial<Record<"referencePrefix" | "ttlDays", string>> {
  const errors: Partial<Record<"referencePrefix" | "ttlDays", string>> = {};
  if (!/^[A-Z]{2,4}$/.test(draft.referencePrefix))
    errors.referencePrefix = CARE_TEAM_MESSAGES.prefix;
  const days = draft.ttlDays.trim();
  if (!/^\d{1,4}$/.test(days) || Number(days) < 1 || Number(days) > 3650) {
    errors.ttlDays = CARE_TEAM_MESSAGES.ttl;
  }
  return errors;
}

/** Only the staff-side values that differ from the saved settings. */
export function settingsChange(
  draft: CareSettingsDraft,
  settings: CareSettings,
): CareSettingsChange {
  const change: CareSettingsChange = {};
  if (draft.careEnabled !== settings.care_enabled) change.care_enabled = draft.careEnabled;
  if (draft.referencePrefix !== settings.reference_prefix) {
    change.reference_prefix = draft.referencePrefix;
  }
  const days = Number(draft.ttlDays.trim());
  if (days !== settings.tracking_secret_ttl_days) change.tracking_secret_ttl_days = days;
  return change;
}
