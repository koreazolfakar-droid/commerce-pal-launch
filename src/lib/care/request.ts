// The customer's repair request: draft, per-step checks with the database's
// own codes, and the exact payload private.care_create_repair accepts.
// Framework-free.

import type { CareFieldDefinition } from "./fields.ts";
import { checkCareFieldValue, effectiveCareFieldKeys, isFilledCareValue } from "./fields.ts";

export type CareRequestChannel = "whatsapp" | "phone" | "sms" | "email";

export type CareRequestDraft = {
  device: {
    categoryId: string;
    deviceTypeId: string;
    brandId: string;
    modelId: string;
    customName: string;
    serialNumber: string;
    imei: string;
    attributes: Record<string, unknown>;
  };
  problem: { description: string; symptoms: string; startedOn: string };
  contact: { name: string; phone: string; email: string; preferredChannel: CareRequestChannel };
  customerNote: string;
};

export type CareRequestStep = 1 | 2 | 3 | 4;
export type CareRequestProblem = { field: string; code: string };

export const CARE_REQUEST_CHANNELS: readonly CareRequestChannel[] = [
  "whatsapp",
  "phone",
  "sms",
  "email",
];

export const CARE_REQUEST_LIMITS = {
  name: 120,
  phone: 32,
  email: 200,
  description: 4000,
  symptoms: 2000,
  customerNote: 2000,
  customName: 160,
  serial: 120,
  imei: 40,
} as const;

const PHONE = /^\+?[0-9\s().-]{3,32}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Postgres char_length counts code points, not UTF-16 units. */
const length = (value: string) => [...value].length;
const clean = (value: string) => String(value ?? "").trim();

function westernDigits(value: string) {
  return value
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

const cleanPhone = (value: string) => westernDigits(clean(value));
const cleanImei = (value: string) => westernDigits(clean(value)).replace(/[\s-]/g, "");

export function emptyCareRequestDraft(profile?: {
  fullName: string;
  phone: string;
  email: string;
}): CareRequestDraft {
  return {
    device: {
      categoryId: "",
      deviceTypeId: "",
      brandId: "",
      modelId: "",
      customName: "",
      serialNumber: "",
      imei: "",
      attributes: {},
    },
    problem: { description: "", symptoms: "", startedOn: "" },
    contact: {
      name: profile?.fullName ?? "",
      phone: profile?.phone ?? "",
      email: profile?.email ?? "",
      preferredChannel: "whatsapp",
    },
    customerNote: "",
  };
}

function isValidDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function validateCareRequestStep(
  step: CareRequestStep,
  draft: CareRequestDraft,
  ctx: {
    fields: CareFieldDefinition[];
    identifiers: { imei_policy: string; serial_policy: string } | null;
    today: string;
  },
): CareRequestProblem[] {
  const problems: CareRequestProblem[] = [];
  const add = (field: string, code: string) => problems.push({ field, code });
  const tooLong = (value: string, max: number) => length(clean(value)) > max;

  if (step === 1) {
    const { device } = draft;
    if (!device.categoryId && !device.deviceTypeId)
      add("device.categoryId", "care_device_category_invalid");
    if (tooLong(device.customName, CARE_REQUEST_LIMITS.customName))
      add("device.customName", "care_device_name_invalid");
    else if (!device.deviceTypeId && !device.modelId && !clean(device.customName))
      add("device.customName", "care_device_name_required");

    const policy = ctx.identifiers ?? { imei_policy: "optional", serial_policy: "optional" };
    const serial = clean(device.serialNumber);
    if (length(serial) > CARE_REQUEST_LIMITS.serial)
      add("device.serialNumber", "care_device_serial_invalid");
    else if (serial && policy.serial_policy === "hidden")
      add("device.serialNumber", "care_device_serial_not_applicable");
    else if (!serial && policy.serial_policy === "required")
      add("device.serialNumber", "care_device_serial_required");

    const imei = cleanImei(device.imei);
    if (length(clean(device.imei)) > CARE_REQUEST_LIMITS.imei)
      add("device.imei", "care_device_imei_invalid");
    else if (imei && policy.imei_policy === "hidden")
      add("device.imei", "care_device_imei_not_applicable");
    else if (!imei && policy.imei_policy === "required")
      add("device.imei", "care_device_imei_required");
    else if (imei && !/^[0-9]{14,16}$/.test(imei)) add("device.imei", "care_device_imei_invalid");

    for (const field of ctx.fields) {
      const value = device.attributes[field.key];
      if (!isFilledCareValue(value)) {
        if (field.is_required) add(`attributes.${field.key}`, "care_attribute_required");
        continue;
      }
      const code = checkCareFieldValue(field, value);
      if (code) add(`attributes.${field.key}`, code);
    }
  }

  if (step === 2) {
    const { problem } = draft;
    if (!clean(problem.description))
      add("problem.description", "care_problem_description_required");
    else if (tooLong(problem.description, CARE_REQUEST_LIMITS.description))
      add("problem.description", "care_problem_description_invalid");
    if (tooLong(problem.symptoms, CARE_REQUEST_LIMITS.symptoms))
      add("problem.symptoms", "care_problem_symptoms_invalid");
    const started = clean(problem.startedOn);
    if (started && (!isValidDate(started) || started > ctx.today))
      add("problem.startedOn", "care_problem_started_on_invalid");
    if (tooLong(draft.customerNote, CARE_REQUEST_LIMITS.customerNote))
      add("customerNote", "care_customer_note_invalid");
  }

  if (step === 3) {
    const { contact } = draft;
    if (!clean(contact.name)) add("contact.name", "care_contact_name_required");
    else if (tooLong(contact.name, CARE_REQUEST_LIMITS.name))
      add("contact.name", "care_contact_name_invalid");
    const phone = cleanPhone(contact.phone);
    if (!phone) add("contact.phone", "care_contact_phone_required");
    else if (!PHONE.test(phone)) add("contact.phone", "care_contact_phone_invalid");
    const email = clean(contact.email);
    if (email && (length(email) > CARE_REQUEST_LIMITS.email || !EMAIL.test(email)))
      add("contact.email", "care_contact_email_invalid");
    if (!CARE_REQUEST_CHANNELS.includes(contact.preferredChannel))
      add("contact.preferredChannel", "care_contact_channel_invalid");
  }

  return problems;
}

function compact(entries: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(entries).filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    ),
  );
}

function cleanAttribute(value: unknown) {
  if (typeof value === "string") return clean(value) || undefined;
  if (Array.isArray(value)) return value.length ? value : undefined;
  return value ?? undefined;
}

/** Exactly what the database accepts from a customer; nothing a customer may not set. */
export function buildCareRequestPayload(
  draft: CareRequestDraft,
  fields: CareFieldDefinition[],
): Record<string, unknown> {
  const { device, problem, contact } = draft;
  const keys = effectiveCareFieldKeys(fields);
  const attributes = compact(
    Object.fromEntries(
      Object.entries(device.attributes)
        .filter(([key]) => keys.has(key))
        .map(([key, value]) => [key, cleanAttribute(value)]),
    ),
  );
  const imei = cleanImei(device.imei);
  return compact({
    device: compact({
      category_id: device.categoryId || undefined,
      device_type_id: device.deviceTypeId || undefined,
      brand_id: device.modelId ? undefined : device.brandId || undefined,
      model_id: device.modelId || undefined,
      custom_name: device.modelId ? undefined : clean(device.customName) || undefined,
      serial_number: clean(device.serialNumber) || undefined,
      imei: imei || undefined,
      attributes: Object.keys(attributes).length ? attributes : undefined,
    }),
    problem: compact({
      description: clean(problem.description),
      symptoms: clean(problem.symptoms),
      started_on: clean(problem.startedOn),
    }),
    contact: compact({
      name: clean(contact.name),
      phone: cleanPhone(contact.phone),
      email: clean(contact.email).toLowerCase(),
      preferred_channel: contact.preferredChannel,
    }),
    customer_note: clean(draft.customerNote),
    service_mode: "drop_off",
    terms_accepted: true,
  });
}

/** Which wizard step a server error belongs to. */
export function stepForCareError(code: string): CareRequestStep {
  if (
    code.startsWith("care_device_") ||
    code.startsWith("care_attribute") ||
    code === "care_service_mode_unavailable"
  )
    return 1;
  if (code.startsWith("care_problem_") || code === "care_customer_note_invalid") return 2;
  if (code.startsWith("care_contact_")) return 3;
  return 4;
}

/** 24 random bytes as 32 base64url characters (the gateway requires 32+). */
export function newCareIdempotencyKey(
  fill: (bytes: Uint8Array) => void = (bytes) => crypto.getRandomValues(bytes),
): string {
  const bytes = new Uint8Array(24);
  fill(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function careDraftStorageKey(identity: string): string {
  return `space-call:care-request:${identity}`;
}

export type StoredCareDraft = {
  identity: string;
  idempotencyKey: string;
  step: CareRequestStep;
  draft: CareRequestDraft;
};

const text = (value: unknown) => (typeof value === "string" ? value : "");

/** A stored draft only for the identity that wrote it, with every field typed. */
export function parseStoredCareDraft(raw: string | null, identity: string): StoredCareDraft | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredCareDraft> | null;
    if (!value || value.identity !== identity) return null;
    if (
      typeof value.idempotencyKey !== "string" ||
      !/^[A-Za-z0-9_-]{32,128}$/.test(value.idempotencyKey)
    )
      return null;
    const step = [1, 2, 3, 4].includes(Number(value.step))
      ? (Number(value.step) as CareRequestStep)
      : 1;
    const stored = (value.draft ?? {}) as Partial<CareRequestDraft>;
    const base = emptyCareRequestDraft();
    const device = (stored.device ?? {}) as Partial<CareRequestDraft["device"]>;
    const problem = (stored.problem ?? {}) as Partial<CareRequestDraft["problem"]>;
    const contact = (stored.contact ?? {}) as Partial<CareRequestDraft["contact"]>;
    const attributes =
      device.attributes &&
      typeof device.attributes === "object" &&
      !Array.isArray(device.attributes)
        ? device.attributes
        : {};
    return {
      identity,
      idempotencyKey: value.idempotencyKey,
      step,
      draft: {
        device: {
          categoryId: text(device.categoryId),
          deviceTypeId: text(device.deviceTypeId),
          brandId: text(device.brandId),
          modelId: text(device.modelId),
          customName: text(device.customName),
          serialNumber: text(device.serialNumber),
          imei: text(device.imei),
          attributes,
        },
        problem: {
          description: text(problem.description),
          symptoms: text(problem.symptoms),
          startedOn: text(problem.startedOn),
        },
        contact: {
          name: text(contact.name),
          phone: text(contact.phone),
          email: text(contact.email),
          preferredChannel: CARE_REQUEST_CHANNELS.includes(
            contact.preferredChannel as CareRequestChannel,
          )
            ? (contact.preferredChannel as CareRequestChannel)
            : base.contact.preferredChannel,
        },
        customerNote: text(stored.customerNote),
      },
    };
  } catch {
    return null;
  }
}

type DraftStorage = {
  readonly length: number;
  key(index: number): string | null;
  removeItem(key: string): void;
};

/**
 * Keeps only the draft of the identity now using the tab (the account id, or
 * "guest" when signed out). Called whenever the session changes, so signing
 * out or switching accounts removes the other identity's contact details.
 */
export function keepOnlyCareDraftFor(storage: DraftStorage, identity: string): void {
  try {
    const keep = careDraftStorageKey(identity);
    const remove: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key && key.startsWith("space-call:care-request:") && key !== keep) remove.push(key);
    }
    for (const key of remove) storage.removeItem(key);
  } catch {
    // Storage unavailable: nothing was kept either.
  }
}
