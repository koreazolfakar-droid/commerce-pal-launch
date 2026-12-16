/**
 * Product kinds: the single place that says which extra fields each kind of
 * product has and which of them are required.
 *
 * - The add-product form draws its "kind fields" section from this list and
 *   redraws it as soon as the kind changes.
 * - The form checks the fields with validateProductAttributes() below.
 * - The database checks the same rules: the migration holds a copy of
 *   productKindServerDefinitions(). After editing this list, run
 *   `node scripts/generate-product-kind-migration.mjs` to write that copy as a
 *   new migration; e2e/product-kinds.test.mjs fails while the two differ.
 *
 * Values are stored in store_products.attributes (one JSON object) and the
 * kind in store_products.product_kind. Fields that belong to another kind, or
 * that the form hides, are never sent and the database rejects them.
 *
 * Name, price, cost, stock, supplier, brand and kind stay common fields of
 * every product and are not listed here.
 */

export type ProductKindOption = { value: string; label: string; labelAr: string };

export type ProductKindField = {
  key: string;
  label: string;
  labelAr: string;
  input: "text" | "select";
  required?: boolean;
  options?: readonly ProductKindOption[];
  placeholder?: string;
  placeholderAr?: string;
  /** Longest accepted value. Defaults to DEFAULT_ATTRIBUTE_LENGTH. */
  maxLength?: number;
  /**
   * The value also lives on each variant (colour, storage). The field is hidden
   * when a product has several variants, and on a new product it fills the
   * first variant's option.
   */
  variantOption?: "color" | "storage";
};

export type ProductKind = {
  id: string;
  label: string;
  labelAr: string;
  hint: string;
  hintAr: string;
  fields: readonly ProductKindField[];
  /** Product types (src/dashboard/lib/productTypes.ts) that start with this kind. */
  productTypes?: readonly string[];
  /**
   * Whether the optional "track IMEI / serial per device" switch is offered.
   * Undefined keeps the product type's own setting.
   */
  serialTracking?: boolean;
};

export const DEFAULT_PRODUCT_KIND = "general";
export const DEFAULT_ATTRIBUTE_LENGTH = 120;

export const PRODUCT_KINDS: readonly ProductKind[] = [
  {
    id: "internet-card",
    label: "Internet card",
    labelAr: "بطاقة نت",
    hint: "Recharge cards and internet bundles.",
    hintAr: "كروت التعبئة وباقات الإنترنت.",
    productTypes: ["alfa-recharge", "touch-recharge", "internet-bundles"],
    serialTracking: false,
    fields: [
      {
        key: "provider",
        label: "Provider",
        labelAr: "المزود",
        input: "select",
        required: true,
        options: [
          { value: "alfa", label: "Alfa", labelAr: "ألفا" },
          { value: "touch", label: "Touch", labelAr: "تاتش" },
          { value: "ogero", label: "Ogero", labelAr: "أوجيرو" },
          { value: "other", label: "Other", labelAr: "غير ذلك" },
        ],
      },
      {
        key: "package",
        label: "Value / package",
        labelAr: "القيمة / الباقة",
        input: "text",
        required: true,
        placeholder: "e.g. $10 or 20 GB",
        placeholderAr: "مثلاً 10$ أو 20 GB",
      },
      {
        key: "validity",
        label: "Validity",
        labelAr: "مدة الصلاحية",
        input: "text",
        placeholder: "e.g. 30 days",
        placeholderAr: "مثلاً 30 يوم",
      },
    ],
  },
  {
    id: "phone",
    label: "Phone",
    labelAr: "هاتف",
    hint: "IMEI is entered per device when stock is received, and it is optional.",
    hintAr: "الـ IMEI بينكتب لكل جهاز وقت استلام المخزون، وهو اختياري.",
    productTypes: ["smartphones"],
    serialTracking: true,
    fields: [
      {
        key: "model",
        label: "Model",
        labelAr: "الموديل",
        input: "text",
        placeholder: "e.g. iPhone 15",
        placeholderAr: "مثلاً iPhone 15",
      },
      {
        key: "storage",
        label: "Storage",
        labelAr: "التخزين",
        input: "text",
        placeholder: "e.g. 128 GB",
        placeholderAr: "مثلاً 128 GB",
        variantOption: "storage",
      },
      {
        key: "color",
        label: "Colour",
        labelAr: "اللون",
        input: "text",
        variantOption: "color",
      },
    ],
  },
  {
    id: "headphones",
    label: "Headphones",
    labelAr: "سماعات",
    hint: "Earbuds, headsets and headphones.",
    hintAr: "سماعات أذن ورأس.",
    productTypes: ["headphones"],
    serialTracking: false,
    fields: [
      {
        key: "connection",
        label: "Wired / wireless",
        labelAr: "سلكي / لاسلكي",
        input: "select",
        required: true,
        options: [
          { value: "wired", label: "Wired", labelAr: "سلكي" },
          { value: "wireless", label: "Wireless", labelAr: "لاسلكي" },
        ],
      },
      {
        key: "color",
        label: "Colour",
        labelAr: "اللون",
        input: "text",
        variantOption: "color",
      },
    ],
  },
  {
    id: DEFAULT_PRODUCT_KIND,
    label: "General / other",
    labelAr: "عام / أخرى",
    hint: "No extra fields.",
    hintAr: "بدون حقول إضافية.",
    fields: [],
  },
];

export type ProductAttributes = Record<string, string>;

export type ProductAttributeError = { key: string; en: string; ar: string };

export function productKindById(id: string | null | undefined): ProductKind {
  return (
    PRODUCT_KINDS.find((kind) => kind.id === id) ??
    (PRODUCT_KINDS.find((kind) => kind.id === DEFAULT_PRODUCT_KIND) as ProductKind)
  );
}

export function isProductKind(id: string | null | undefined): boolean {
  return PRODUCT_KINDS.some((kind) => kind.id === id);
}

/** The kind a product type starts with (phone type -> phone kind). */
export function productKindForProductType(typeId: string | null | undefined): string {
  if (!typeId) return DEFAULT_PRODUCT_KIND;
  return (
    PRODUCT_KINDS.find((kind) => kind.productTypes?.includes(typeId))?.id ?? DEFAULT_PRODUCT_KIND
  );
}

type FieldVisibility = {
  /** The product has several variants, so colour and storage live on each variant. */
  multiVariant?: boolean;
};

/** The fields the form shows for a kind. */
export function visibleProductKindFields(
  kindId: string | null | undefined,
  { multiVariant = false }: FieldVisibility = {},
): ProductKindField[] {
  return productKindById(kindId).fields.filter((field) => !(multiVariant && field.variantOption));
}

/** Read a stored attributes value: an object of strings, anything else ignored. */
export function normalizeProductAttributes(value: unknown): ProductAttributes {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: ProductAttributes = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "string" || typeof raw === "number") {
      const text = String(raw).normalize("NFKC").trim();
      if (text) result[key] = text;
    }
  }
  return result;
}

/**
 * What is sent to the server: only the visible fields of the chosen kind,
 * trimmed, without empty values. Fields of other kinds and hidden fields are
 * dropped, so they are neither required nor stored.
 */
export function productAttributesForSave(
  kindId: string | null | undefined,
  values: ProductAttributes,
  visibility: FieldVisibility = {},
): ProductAttributes {
  const result: ProductAttributes = {};
  for (const field of visibleProductKindFields(kindId, visibility)) {
    const value = (values[field.key] ?? "").normalize("NFKC").trim();
    if (value) result[field.key] = value;
  }
  return result;
}

/** Same rules as the database: required, allowed option, length. */
export function validateProductAttributes(
  kindId: string | null | undefined,
  values: ProductAttributes,
  visibility: FieldVisibility = {},
): { valid: boolean; errors: ProductAttributeError[] } {
  const errors: ProductAttributeError[] = [];
  for (const field of visibleProductKindFields(kindId, visibility)) {
    const value = (values[field.key] ?? "").trim();
    if (!value) {
      if (field.required) {
        errors.push({
          key: field.key,
          en: `${field.label} is required.`,
          ar: `${field.labelAr} مطلوب.`,
        });
      }
      continue;
    }
    if (field.options && !field.options.some((option) => option.value === value)) {
      errors.push({
        key: field.key,
        en: `Choose a ${field.label.toLowerCase()} from the list.`,
        ar: `اختر ${field.labelAr} من القائمة.`,
      });
      continue;
    }
    const max = field.maxLength ?? DEFAULT_ATTRIBUTE_LENGTH;
    if (value.length > max) {
      errors.push({
        key: field.key,
        en: `${field.label} must be ${max} characters or fewer.`,
        ar: `${field.labelAr} لازم يكون ${max} حرف أو أقل.`,
      });
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * The rules the database enforces, as stored in the migration's
 * private.store_product_kind_definitions(). Labels are left out on purpose:
 * the server only needs keys, required flags, options and lengths.
 */
export function productKindServerDefinitions() {
  return Object.fromEntries(
    PRODUCT_KINDS.map((kind) => [
      kind.id,
      {
        fields: kind.fields.map((field) => ({
          key: field.key,
          required: Boolean(field.required),
          maxLength: field.maxLength ?? DEFAULT_ATTRIBUTE_LENGTH,
          ...(field.options ? { options: field.options.map((option) => option.value) } : {}),
        })),
      },
    ]),
  );
}

/** Names a kind and one of its fields, for error messages that come back from the server. */
export function productKindFieldNames(kindId: string, key: string) {
  const kind = productKindById(kindId);
  const field =
    kind.fields.find((entry) => entry.key === key) ??
    PRODUCT_KINDS.flatMap((entry) => entry.fields).find((entry) => entry.key === key);
  return {
    fieldEn: field?.label ?? key,
    fieldAr: field?.labelAr ?? key,
    kindEn: kind.label,
    kindAr: kind.labelAr,
  };
}
