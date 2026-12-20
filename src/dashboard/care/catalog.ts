// Catalog setup rules. They mirror the table constraints behind
// care_save_catalog_entry so managers get feedback before sending; the
// server still checks everything and its error is the final word.

import type {
  CareBrand,
  CareCategory,
  CareDeviceType,
  CareFieldDefinition,
  CareFieldOption,
  CareFieldType,
  CareIdentifierRule,
  CareModel,
} from "../data/care.ts";

export type CareCatalogSection = "categories" | "types" | "brands" | "models" | "fields";
export const CARE_CATALOG_SECTIONS: CareCatalogSection[] = [
  "categories",
  "types",
  "brands",
  "models",
  "fields",
];

export const CARE_FIELD_TYPES: CareFieldType[] = [
  "text",
  "number",
  "integer",
  "boolean",
  "date",
  "select",
  "multiselect",
];
export const CARE_IDENTIFIER_RULES: CareIdentifierRule[] = ["hidden", "optional", "required"];

/** English source text; pages pass it through the Care translator. */
export const CARE_CATALOG_MESSAGES = {
  required: "Required.",
  duplicate: "This value is already used.",
  tooLong: "Too long.",
  slug: "Use lowercase English letters, numbers and single hyphens.",
  key: "Start with a letter, then lowercase letters, numbers or underscores (2 to 41 characters).",
  number: "Enter a number.",
  integer: "Enter a whole number.",
  range: "The maximum must not be less than the minimum.",
  maxLength: "Enter a whole number from 1 to 2000.",
  optionsRequired: "Add at least one option, one per line.",
  optionsDuplicate: "Each option must be different.",
  optionsTooMany: "Use at most 200 options.",
} as const;

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const KEY_PATTERN = /^[a-z][a-z0-9_]{1,40}$/;
const NAME_MAX = 120;
const MODEL_NAME_MAX = 160;
const DESCRIPTION_MAX = 1000;
const SLUG_MAX = 80;
const OPTION_MAX = 120;
const OPTIONS_MAX = 200;

function ascii(text: string) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** A slug suggestion from a name; empty when the name has no Latin letters or digits. */
export function careSlug(text: string) {
  const words = ascii(text).match(/[a-z0-9]+/g) ?? [];
  let slug = "";
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > SLUG_MAX) {
      if (!slug) slug = word.slice(0, SLUG_MAX);
      break;
    }
    slug = next;
  }
  return slug;
}

/** A field key suggestion from a label; empty when the label has no Latin letters or digits. */
export function careFieldKey(text: string) {
  const words = ascii(text).match(/[a-z0-9]+/g) ?? [];
  if (!words.length) return "";
  let key = words.join("_");
  if (!/^[a-z]/.test(key)) key = `f_${key}`;
  return key.slice(0, 41).replace(/_+$/, "");
}

function optionText(option: CareFieldOption) {
  if (typeof option === "string") return option;
  const parts = [option.value, option.label_en ?? "", option.label_ar ?? ""];
  while (parts.length > 1 && !parts[parts.length - 1]) parts.pop();
  return parts.join(" | ");
}

/** One option per line: "value", or "value | English label | Arabic label". */
export function formatFieldOptions(options: readonly CareFieldOption[]) {
  return options.map(optionText).join("\n");
}

export function parseFieldOptions(text: string): {
  options: CareFieldOption[];
  error: string | null;
} {
  const options: CareFieldOption[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const [value, labelEn = "", labelAr = ""] = line.split("|").map((part) => part.trim());
    if (!value) return { options, error: CARE_CATALOG_MESSAGES.optionsRequired };
    if ([value, labelEn, labelAr].some((part) => part.length > OPTION_MAX)) {
      return { options, error: CARE_CATALOG_MESSAGES.tooLong };
    }
    if (seen.has(value)) return { options, error: CARE_CATALOG_MESSAGES.optionsDuplicate };
    seen.add(value);
    options.push(
      labelEn || labelAr
        ? {
            value,
            ...(labelEn ? { label_en: labelEn } : {}),
            ...(labelAr ? { label_ar: labelAr } : {}),
          }
        : value,
    );
  }
  if (!options.length) return { options, error: CARE_CATALOG_MESSAGES.optionsRequired };
  if (options.length > OPTIONS_MAX) return { options, error: CARE_CATALOG_MESSAGES.optionsTooMany };
  return { options, error: null };
}

export type CategoryDraft = {
  kind: "category";
  parentId: string;
  nameEn: string;
  nameAr: string;
  slug: string;
  description: string;
  sortOrder: string;
  isActive: boolean;
};
export type TypeDraft = {
  kind: "type";
  categoryId: string;
  nameEn: string;
  nameAr: string;
  slug: string;
  imeiPolicy: CareIdentifierRule;
  serialPolicy: CareIdentifierRule;
  sortOrder: string;
  isActive: boolean;
};
export type BrandDraft = { kind: "brand"; name: string; slug: string; isActive: boolean };
export type ModelDraft = {
  kind: "model";
  brandId: string;
  deviceTypeId: string;
  name: string;
  isActive: boolean;
};
/** scope is "category:<id>" or "type:<id>". */
export type FieldDraft = {
  kind: "field";
  scope: string;
  key: string;
  labelEn: string;
  labelAr: string;
  dataType: CareFieldType;
  options: string;
  isRequired: boolean;
  minValue: string;
  maxValue: string;
  maxLength: string;
  sortOrder: string;
  isActive: boolean;
};
export type CatalogDraft = CategoryDraft | TypeDraft | BrandDraft | ModelDraft | FieldDraft;
export type CatalogKind = CatalogDraft["kind"];

type CatalogRecord = {
  category: CareCategory;
  type: CareDeviceType;
  brand: CareBrand;
  model: CareModel;
  field: CareFieldDefinition;
};
type DraftFor<K extends CatalogKind> = Extract<CatalogDraft, { kind: K }>;

const numberText = (value: number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);

/** An empty draft, or the editable copy of a saved entry. */
export function catalogDraft<K extends CatalogKind>(
  kind: K,
  record: CatalogRecord[K] | null,
): DraftFor<K> {
  const drafts: { [Kind in CatalogKind]: (item: CatalogRecord[Kind] | null) => DraftFor<Kind> } = {
    category: (item) => ({
      kind: "category",
      parentId: item?.parent_id ?? "",
      nameEn: item?.name_en ?? "",
      nameAr: item?.name_ar ?? "",
      slug: item?.slug ?? "",
      description: item?.description ?? "",
      sortOrder: String(item?.sort_order ?? 0),
      isActive: item?.is_active ?? true,
    }),
    type: (item) => ({
      kind: "type",
      categoryId: item?.category_id ?? "",
      nameEn: item?.name_en ?? "",
      nameAr: item?.name_ar ?? "",
      slug: item?.slug ?? "",
      imeiPolicy: item?.imei_policy ?? "hidden",
      serialPolicy: item?.serial_policy ?? "optional",
      sortOrder: String(item?.sort_order ?? 0),
      isActive: item?.is_active ?? true,
    }),
    brand: (item) => ({
      kind: "brand",
      name: item?.name ?? "",
      slug: item?.slug ?? "",
      isActive: item?.is_active ?? true,
    }),
    model: (item) => ({
      kind: "model",
      brandId: item?.brand_id ?? "",
      deviceTypeId: item?.device_type_id ?? "",
      name: item?.name ?? "",
      isActive: item?.is_active ?? true,
    }),
    field: (item) => ({
      kind: "field",
      scope: item
        ? item.device_type_id
          ? `type:${item.device_type_id}`
          : `category:${item.category_id}`
        : "",
      key: item?.key ?? "",
      labelEn: item?.label_en ?? "",
      labelAr: item?.label_ar ?? "",
      dataType: item?.data_type ?? "text",
      options: formatFieldOptions(item?.options ?? []),
      isRequired: item?.is_required ?? false,
      minValue: numberText(item?.min_value),
      maxValue: numberText(item?.max_value),
      maxLength: numberText(item?.max_length),
      sortOrder: String(item?.sort_order ?? 0),
      isActive: item?.is_active ?? true,
    }),
  };
  return drafts[kind](record);
}

export type CatalogErrors = Partial<Record<string, string>>;

function requireText(errors: CatalogErrors, key: string, value: string, max: number) {
  const text = value.trim();
  if (!text) errors[key] = CARE_CATALOG_MESSAGES.required;
  else if (text.length > max) errors[key] = CARE_CATALOG_MESSAGES.tooLong;
}

function checkSlug(errors: CatalogErrors, slug: string) {
  if (!slug) errors.slug = CARE_CATALOG_MESSAGES.required;
  else if (slug.length > SLUG_MAX || !SLUG_PATTERN.test(slug)) {
    errors.slug = CARE_CATALOG_MESSAGES.slug;
  }
}

function checkSortOrder(errors: CatalogErrors, value: string) {
  if (value.trim() && !/^-?\d{1,9}$/.test(value.trim())) {
    errors.sortOrder = CARE_CATALOG_MESSAGES.integer;
  }
}

const isNumberType = (type: CareFieldType) => type === "number" || type === "integer";
const isChoiceType = (type: CareFieldType) => type === "select" || type === "multiselect";

function readNumber(value: string, integer: boolean): number | null | "invalid" {
  const text = value.trim();
  if (!text) return null;
  const pattern = integer ? /^-?\d{1,15}$/ : /^-?\d{1,15}(\.\d{1,6})?$/;
  return pattern.test(text) ? Number(text) : "invalid";
}

/** Field-by-field problems, keyed by the draft property they concern. */
export function validateCatalogDraft(draft: CatalogDraft, editing: boolean): CatalogErrors {
  const errors: CatalogErrors = {};
  switch (draft.kind) {
    case "category":
      requireText(errors, "nameEn", draft.nameEn, NAME_MAX);
      requireText(errors, "nameAr", draft.nameAr, NAME_MAX);
      checkSlug(errors, draft.slug);
      if (draft.description.trim().length > DESCRIPTION_MAX) {
        errors.description = CARE_CATALOG_MESSAGES.tooLong;
      }
      checkSortOrder(errors, draft.sortOrder);
      break;
    case "type":
      if (!draft.categoryId) errors.categoryId = CARE_CATALOG_MESSAGES.required;
      requireText(errors, "nameEn", draft.nameEn, NAME_MAX);
      requireText(errors, "nameAr", draft.nameAr, NAME_MAX);
      checkSlug(errors, draft.slug);
      checkSortOrder(errors, draft.sortOrder);
      break;
    case "brand":
      requireText(errors, "name", draft.name, NAME_MAX);
      checkSlug(errors, draft.slug);
      break;
    case "model":
      if (!draft.brandId) errors.brandId = CARE_CATALOG_MESSAGES.required;
      requireText(errors, "name", draft.name, MODEL_NAME_MAX);
      break;
    case "field": {
      if (!editing) {
        if (!/^(category|type):./.test(draft.scope)) errors.scope = CARE_CATALOG_MESSAGES.required;
        if (!draft.key) errors.key = CARE_CATALOG_MESSAGES.required;
        else if (!KEY_PATTERN.test(draft.key)) errors.key = CARE_CATALOG_MESSAGES.key;
      }
      requireText(errors, "labelEn", draft.labelEn, NAME_MAX);
      requireText(errors, "labelAr", draft.labelAr, NAME_MAX);
      if (isChoiceType(draft.dataType)) {
        const { error } = parseFieldOptions(draft.options);
        if (error) errors.options = error;
      }
      if (isNumberType(draft.dataType)) {
        const integer = draft.dataType === "integer";
        const message = integer ? CARE_CATALOG_MESSAGES.integer : CARE_CATALOG_MESSAGES.number;
        const min = readNumber(draft.minValue, integer);
        const max = readNumber(draft.maxValue, integer);
        if (min === "invalid") errors.minValue = message;
        if (max === "invalid") errors.maxValue = message;
        if (typeof min === "number" && typeof max === "number" && min > max) {
          errors.maxValue = CARE_CATALOG_MESSAGES.range;
        }
      }
      if (draft.dataType === "text" && draft.maxLength.trim()) {
        const length = readNumber(draft.maxLength, true);
        if (typeof length !== "number" || length < 1 || length > 2000) {
          errors.maxLength = CARE_CATALOG_MESSAGES.maxLength;
        }
      }
      checkSortOrder(errors, draft.sortOrder);
      break;
    }
  }
  return errors;
}

const sortOrder = (value: string) => (value.trim() ? Number(value.trim()) : 0);
const optionalNumber = (value: string, integer: boolean) => {
  const read = readNumber(value, integer);
  return typeof read === "number" ? read : null;
};

/** The care_save_catalog_entry payload. A saved field's key, scope and type are left out. */
export function catalogPayload(draft: CatalogDraft, editing: boolean): Record<string, unknown> {
  switch (draft.kind) {
    case "category":
      return {
        parent_id: draft.parentId || null,
        name_en: draft.nameEn.trim(),
        name_ar: draft.nameAr.trim(),
        slug: draft.slug,
        description: draft.description.trim() || null,
        sort_order: sortOrder(draft.sortOrder),
        is_active: draft.isActive,
      };
    case "type":
      return {
        category_id: draft.categoryId,
        name_en: draft.nameEn.trim(),
        name_ar: draft.nameAr.trim(),
        slug: draft.slug,
        imei_policy: draft.imeiPolicy,
        serial_policy: draft.serialPolicy,
        sort_order: sortOrder(draft.sortOrder),
        is_active: draft.isActive,
      };
    case "brand":
      return { name: draft.name.trim(), slug: draft.slug, is_active: draft.isActive };
    case "model":
      return {
        brand_id: draft.brandId,
        device_type_id: draft.deviceTypeId || null,
        name: draft.name.trim(),
        is_active: draft.isActive,
      };
    case "field": {
      const numeric = isNumberType(draft.dataType);
      const integer = draft.dataType === "integer";
      const changeable = {
        label_en: draft.labelEn.trim(),
        label_ar: draft.labelAr.trim(),
        options: isChoiceType(draft.dataType) ? parseFieldOptions(draft.options).options : [],
        is_required: draft.isRequired,
        min_value: numeric ? optionalNumber(draft.minValue, integer) : null,
        max_value: numeric ? optionalNumber(draft.maxValue, integer) : null,
        max_length: draft.dataType === "text" ? optionalNumber(draft.maxLength, true) : null,
        sort_order: sortOrder(draft.sortOrder),
        is_active: draft.isActive,
      };
      if (editing) return changeable;
      const [scope, id] = draft.scope.split(":");
      return {
        category_id: scope === "category" ? id : null,
        device_type_id: scope === "type" ? id : null,
        key: draft.key,
        data_type: draft.dataType,
        ...changeable,
      };
    }
  }
}

/** Categories that may become the parent of `id`: never itself or one of its descendants. */
export function categoryChoicesForParent<T extends { id: string; parent_id: string | null }>(
  categories: readonly T[],
  id: string | null,
): T[] {
  if (!id) return [...categories];
  const excluded = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const item of categories) {
      if (item.parent_id && excluded.has(item.parent_id) && !excluded.has(item.id)) {
        excluded.add(item.id);
        grew = true;
      }
    }
  }
  return categories.filter((item) => !excluded.has(item.id));
}
