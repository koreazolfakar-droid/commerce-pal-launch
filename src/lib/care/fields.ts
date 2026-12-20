// Custom device fields, shared by the store's request wizard and the staff
// intake. Mirrors private.care_effective_field_definitions and
// private.care_validate_attributes; a stack test keeps them in step.
// Framework-free.

export type CareFieldOptionValue =
  string | { value: string; label_en?: string | null; label_ar?: string | null };

export type CareFieldDefinition = {
  id: string;
  category_id: string | null;
  device_type_id: string | null;
  key: string;
  label_en: string;
  label_ar: string;
  data_type: string;
  options: CareFieldOptionValue[] | null;
  is_required: boolean;
  min_value: number | null;
  max_value: number | null;
  max_length: number | null;
  sort_order: number;
};

export type CareFieldError =
  "care_attribute_invalid" | "care_attribute_too_long" | "care_attribute_out_of_range";

const MAX_DEPTH = 20;
const DEFAULT_TEXT_LIMIT = 500;

/**
 * Fields that apply to a device: the type's own fields first, then its
 * category and each ancestor (nearest first, at most 20 levels); the nearest
 * definition of a key wins. Only active fields and categories reach the
 * store's catalog, so an inactive ancestor ends the walk here.
 */
export function effectiveCareFields(input: {
  fields: CareFieldDefinition[];
  categories: { id: string; parent_id: string | null }[];
  types: { id: string; category_id: string }[];
  categoryId: string | null;
  deviceTypeId: string | null;
}): CareFieldDefinition[] {
  const type = input.deviceTypeId
    ? input.types.find((item) => item.id === input.deviceTypeId)
    : undefined;
  const scope = type?.category_id ?? input.categoryId;
  const parents = new Map(input.categories.map((item) => [item.id, item.parent_id]));
  const rank = new Map<string, number>();
  let current: string | null = scope && parents.has(scope) ? scope : null;
  for (let depth = 0; current && depth <= MAX_DEPTH && !rank.has(current); depth += 1) {
    rank.set(current, depth);
    current = parents.get(current) ?? null;
  }

  const best = new Map<string, { field: CareFieldDefinition; rank: number }>();
  for (const field of input.fields) {
    let fieldRank: number | undefined;
    if (input.deviceTypeId && field.device_type_id === input.deviceTypeId) fieldRank = -1;
    else if (field.category_id && rank.has(field.category_id))
      fieldRank = rank.get(field.category_id);
    if (fieldRank === undefined) continue;
    const existing = best.get(field.key);
    if (!existing || fieldRank < existing.rank) best.set(field.key, { field, rank: fieldRank });
  }
  return [...best.values()]
    .map((entry) => entry.field)
    .sort((a, b) => a.sort_order - b.sort_order || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

export function careFieldOptionValues(field: Pick<CareFieldDefinition, "options">): string[] {
  return (field.options ?? []).map((option) =>
    typeof option === "string" ? option : String(option?.value ?? ""),
  );
}

function isValidDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** The database's verdict on one value, or null when it is acceptable. */
export function checkCareFieldValue(
  field: CareFieldDefinition,
  value: unknown,
): CareFieldError | null {
  if (value === null || value === undefined) return null;
  switch (field.data_type) {
    case "text": {
      if (typeof value !== "string") return "care_attribute_invalid";
      const length = [...value.trim()].length;
      return length > (field.max_length ?? DEFAULT_TEXT_LIMIT) ? "care_attribute_too_long" : null;
    }
    case "number":
    case "integer": {
      if (typeof value !== "number" || !Number.isFinite(value)) return "care_attribute_invalid";
      if (field.data_type === "integer" && !Number.isInteger(value))
        return "care_attribute_invalid";
      if (
        (field.min_value !== null && value < field.min_value) ||
        (field.max_value !== null && value > field.max_value)
      ) {
        return "care_attribute_out_of_range";
      }
      return null;
    }
    case "boolean":
      return typeof value === "boolean" ? null : "care_attribute_invalid";
    case "date":
      return typeof value === "string" && isValidDate(value) ? null : "care_attribute_invalid";
    case "select":
      return typeof value === "string" && careFieldOptionValues(field).includes(value)
        ? null
        : "care_attribute_invalid";
    case "multiselect": {
      if (!Array.isArray(value) || value.length > 200) return "care_attribute_invalid";
      if (new Set(value).size !== value.length) return "care_attribute_invalid";
      const allowed = careFieldOptionValues(field);
      return value.every((item) => typeof item === "string" && allowed.includes(item))
        ? null
        : "care_attribute_invalid";
    }
    default:
      return "care_attribute_invalid";
  }
}

export function isFilledCareValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** Keys of required fields that have no value yet. */
export function missingRequiredCareFields(
  fields: Pick<CareFieldDefinition, "key" | "is_required">[],
  attributes: Record<string, unknown>,
): string[] {
  return fields
    .filter((field) => field.is_required && !isFilledCareValue(attributes[field.key]))
    .map((field) => field.key);
}

export function effectiveCareFieldKeys(fields: Pick<CareFieldDefinition, "key">[]): Set<string> {
  return new Set(fields.map((field) => field.key));
}
