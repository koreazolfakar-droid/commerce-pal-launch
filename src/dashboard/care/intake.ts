// Staff intake form rules. They mirror private.care_create_repair and
// private.care_register_device so staff get feedback before sending; the
// server still checks everything and its care_* code is the final word.

export type CarePriority = "low" | "normal" | "high" | "urgent";
export type CareContactChannel = "" | "phone" | "whatsapp" | "email" | "sms";

export type CareIntakeDraft = {
  storeCustomerId: string | null;
  contact: { name: string; phone: string; email: string; preferredChannel: CareContactChannel };
  device: {
    categoryId: string;
    deviceTypeId: string;
    brandId: string;
    modelId: string;
    customName: string;
    serialNumber: string;
    imei: string;
    description: string;
    attributes: Record<string, unknown>;
  };
  problem: { description: string; category: string; symptoms: string; startedOn: string };
  conditionNotes: string;
  accessories: string[];
  customerNote: string;
  priority: CarePriority;
};

export type CareFieldProblem = { field: string; code: string };
export type CareIdentifierPolicy = { imei_policy: string; serial_policy: string };
export type CareFieldRequirement = {
  key: string;
  data_type: string;
  is_required: boolean;
  is_active: boolean;
};

export const CARE_PRIORITIES: CarePriority[] = ["low", "normal", "high", "urgent"];
export const CARE_CONTACT_CHANNELS: Exclude<CareContactChannel, "">[] = [
  "phone",
  "whatsapp",
  "email",
  "sms",
];

const PHONE = /^\+?[0-9\s().-]{3,32}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function emptyIntakeDraft(): CareIntakeDraft {
  return {
    storeCustomerId: null,
    contact: { name: "", phone: "", email: "", preferredChannel: "" },
    device: {
      categoryId: "",
      deviceTypeId: "",
      brandId: "",
      modelId: "",
      customName: "",
      serialNumber: "",
      imei: "",
      description: "",
      attributes: {},
    },
    problem: { description: "", category: "", symptoms: "", startedOn: "" },
    conditionNotes: "",
    accessories: [],
    customerNote: "",
    priority: "normal",
  };
}

const clean = (value: string) => value.trim();
const tooLong = (value: string, max: number) => clean(value).length > max;

export function validateIntakeDraft(
  draft: CareIntakeDraft,
  today: string,
  policy?: CareIdentifierPolicy | null,
): CareFieldProblem[] {
  const problems: CareFieldProblem[] = [];
  const add = (field: string, code: string) => problems.push({ field, code });
  const { contact, device, problem } = draft;

  const name = clean(contact.name);
  if (!name) add("contact.name", "care_contact_name_required");
  else if (name.length > 120) add("contact.name", "care_contact_name_invalid");
  const phone = clean(contact.phone);
  if (phone && (phone.length > 32 || !PHONE.test(phone)))
    add("contact.phone", "care_contact_phone_invalid");
  const email = clean(contact.email);
  if (email && (email.length > 200 || !EMAIL.test(email)))
    add("contact.email", "care_contact_email_invalid");
  if (!phone && !email && !draft.storeCustomerId) add("contact.phone", "care_contact_required");

  const description = clean(problem.description);
  if (!description) add("problem.description", "care_problem_description_required");
  else if (description.length > 4000)
    add("problem.description", "care_problem_description_invalid");
  if (tooLong(problem.category, 80)) add("problem.category", "care_problem_category_invalid");
  if (tooLong(problem.symptoms, 2000)) add("problem.symptoms", "care_problem_symptoms_invalid");
  if (problem.startedOn && (!DATE.test(problem.startedOn) || problem.startedOn > today)) {
    add("problem.startedOn", "care_problem_started_on_invalid");
  }

  if (tooLong(draft.conditionNotes, 4000)) add("conditionNotes", "care_intake_condition_invalid");
  const accessories = draft.accessories.map(clean).filter(Boolean);
  if (accessories.length > 50 || accessories.some((item) => item.length > 120)) {
    add("accessories", "care_intake_accessories_invalid");
  }
  if (tooLong(draft.customerNote, 2000)) add("customerNote", "care_customer_note_invalid");

  if (!device.categoryId && !device.deviceTypeId)
    add("device.categoryId", "care_device_category_invalid");
  const customName = clean(device.customName);
  if (customName.length > 160) add("device.customName", "care_device_name_invalid");
  else if (!customName && !device.deviceTypeId && !device.modelId) {
    add("device.customName", "care_device_name_required");
  }
  const serial = clean(device.serialNumber);
  if (serial.length > 120) add("device.serialNumber", "care_device_serial_invalid");
  else if (serial && policy?.serial_policy === "hidden") {
    add("device.serialNumber", "care_device_serial_not_applicable");
  } else if (!serial && policy?.serial_policy === "required") {
    add("device.serialNumber", "care_device_serial_required");
  }
  const imei = device.imei.replace(/[\s-]/g, "");
  if (imei && policy?.imei_policy === "hidden")
    add("device.imei", "care_device_imei_not_applicable");
  else if (imei && !/^[0-9]{14,16}$/.test(imei)) add("device.imei", "care_device_imei_invalid");
  else if (!imei && policy?.imei_policy === "required")
    add("device.imei", "care_device_imei_required");
  if (tooLong(device.description, 2000))
    add("device.description", "care_device_description_invalid");

  return problems;
}

function filled(value: unknown) {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** Keys of active required custom fields that have no value yet. */
export function missingRequiredFields(
  fields: CareFieldRequirement[],
  attributes: Record<string, unknown>,
): string[] {
  return fields
    .filter((field) => field.is_active && field.is_required && !filled(attributes[field.key]))
    .map((field) => field.key);
}

function compact(entries: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(entries).filter(
      ([, value]) => value !== undefined && value !== null && value !== "",
    ),
  );
}

const optional = (value: string) => clean(value) || undefined;

export function buildIntakePayload(draft: CareIntakeDraft): Record<string, unknown> {
  const { contact, device, problem } = draft;
  const attributes = Object.fromEntries(
    Object.entries(device.attributes).filter(([, value]) => filled(value)),
  );
  const accessories = draft.accessories.map(clean).filter(Boolean);
  const notes = optional(draft.conditionNotes);
  return compact({
    store_customer_id: draft.storeCustomerId || undefined,
    contact: compact({
      name: clean(contact.name),
      phone: optional(contact.phone),
      email: optional(contact.email),
      preferred_channel: contact.preferredChannel || undefined,
    }),
    problem: compact({
      description: clean(problem.description),
      category: optional(problem.category),
      symptoms: optional(problem.symptoms),
      started_on: problem.startedOn || undefined,
    }),
    intake: { condition: notes ? { notes } : {}, accessories },
    device: compact({
      category_id: device.categoryId || undefined,
      device_type_id: device.deviceTypeId || undefined,
      brand_id: device.modelId ? undefined : device.brandId || undefined,
      model_id: device.modelId || undefined,
      custom_name: optional(device.customName),
      serial_number: optional(device.serialNumber),
      imei: optional(device.imei),
      description: optional(device.description),
      attributes: Object.keys(attributes).length ? attributes : undefined,
    }),
    customer_note: optional(draft.customerNote),
    priority: draft.priority,
    service_mode: "drop_off",
  });
}
