import type { CareCopy } from "@/lib/care/copy";
import { CARE_REQUEST_LIMITS, type CareRequestProblem } from "@/lib/care/request";

export type Problems = Record<string, string>;

export function problemMap(list: CareRequestProblem[]): Problems {
  const map: Problems = {};
  for (const problem of list) map[problem.field] ??= problem.code;
  return map;
}

const LIMIT_FOR: Record<string, number> = {
  "device.customName": CARE_REQUEST_LIMITS.customName,
  "device.serialNumber": CARE_REQUEST_LIMITS.serial,
  "problem.description": CARE_REQUEST_LIMITS.description,
  "problem.symptoms": CARE_REQUEST_LIMITS.symptoms,
  customerNote: CARE_REQUEST_LIMITS.customerNote,
  "contact.name": CARE_REQUEST_LIMITS.name,
};

/** One short sentence for a field's problem code. */
export function problemText(copy: CareCopy, field: string, code: string, maxLength?: number) {
  if (code.endsWith("_required")) return copy["request.required"];
  if (code === "care_contact_phone_invalid") return copy["request.invalidPhone"];
  if (code === "care_contact_email_invalid") return copy["request.invalidEmail"];
  if (code === "care_attribute_too_long" && maxLength) return copy["request.tooLong"](maxLength);
  if (code.endsWith("_invalid") && LIMIT_FOR[field])
    return copy["request.tooLong"](LIMIT_FOR[field]);
  return copy["request.invalidValue"];
}

/** The draft field a server code is about, for focusing it. */
export function fieldForServerCode(code: string, field?: string): string {
  if (code.startsWith("care_attribute") && field) return `attributes.${field}`;
  if (code.startsWith("care_device_category") || code === "care_device_type_category_mismatch")
    return "device.categoryId";
  if (code.startsWith("care_device_type")) return "device.deviceTypeId";
  if (code.startsWith("care_device_brand")) return "device.brandId";
  if (code.startsWith("care_device_model")) return "device.modelId";
  if (code.startsWith("care_device_name")) return "device.customName";
  if (code.startsWith("care_device_serial")) return "device.serialNumber";
  if (code.startsWith("care_device_imei")) return "device.imei";
  if (code.startsWith("care_problem_description")) return "problem.description";
  if (code.startsWith("care_problem_symptoms")) return "problem.symptoms";
  if (code.startsWith("care_problem_started")) return "problem.startedOn";
  if (code === "care_customer_note_invalid") return "customerNote";
  if (code.startsWith("care_contact_name")) return "contact.name";
  if (code.startsWith("care_contact_phone")) return "contact.phone";
  if (code.startsWith("care_contact_email")) return "contact.email";
  if (code.startsWith("care_contact_channel")) return "contact.preferredChannel";
  return "";
}

/** DOM id of a draft field's control. */
export const controlId = (field: string) => `care-req-${field.replace(/\W+/g, "-")}`;

export const selectClass =
  "h-11 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive";

/** aria props that tie a control to its hint or error. */
export function describedBy(field: string, error?: string, hint?: string) {
  const id = controlId(field);
  return {
    id,
    "aria-invalid": error ? (true as const) : undefined,
    "aria-describedby": error ? `${id}-error` : hint ? `${id}-hint` : undefined,
  };
}
