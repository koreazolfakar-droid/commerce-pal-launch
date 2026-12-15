import { recommendSpecificationPreset, specificationPresetById } from "@/lib/specificationPresets";
import type { ProductSpecificationTemplate } from "@/lib/productSpecifications";

/**
 * Product types drive the "What are you adding?" picker and decide which
 * type-specific inputs the product editor shows. Each type is backed by a
 * specification preset of the same id; the category's saved template stays
 * the source of truth for which specification keys the server accepts.
 */
export type ProductTypeProfile = {
  /** Specification preset id. */
  id: string;
  label: string;
  labelAr: string;
  /** Short emoji used as a language-neutral visual cue in the picker. */
  /** lucide-react icon name, drawn by the picker. */
  icon: string;
  /** Quick variant option shown on new products, or null when it does not apply. */
  variantOption: { label: string; labelAr: string } | null;
  /** IMEI / serial-number tracking is meaningful for this type. */
  serialTracking: boolean;
  /**
   * "service" marks digital services (recharge, bundles, subscriptions, gift
   * cards). They have no hardware specification preset and are shown in
   * their own group in the picker. Physical products leave it unset.
   */
  kind?: "service";
  /** Name given to the category created for this type, when it differs from the label. */
  categoryLabel?: string;
  categoryLabelAr?: string;
  /** Category names or slugs, in English or Arabic, that mean this type. */
  aliases?: readonly string[];
};

const STORAGE = { label: "Storage / capacity", labelAr: "التخزين / السعة" };
const CAPACITY = { label: "Capacity", labelAr: "السعة" };

/** "Alfa recharge", "تعبئة ألفا", "كروت الفا"… in either word order. */
function carrierRechargeAliases(carrier: readonly string[]): string[] {
  const words = [
    "recharge", "credit", "top-up", "topup", "card", "cards", "dollars",
    "تعبئة", "تشريج", "رصيد", "شحن", "كرت", "كروت", "بطاقات", "دولارات",
  ];
  return carrier.flatMap((name) => words.flatMap((word) => [`${name} ${word}`, `${word} ${name}`]));
}

/** Ordered by how often a Lebanese phone & electronics store adds them. */
export const PRODUCT_TYPES: readonly ProductTypeProfile[] = [
  {
    id: "smartphones",
    label: "Phone",
    labelAr: "هاتف",
    icon: "Smartphone",
    variantOption: STORAGE,
    serialTracking: true,
  },
  {
    id: "headphones",
    label: "Headphones",
    labelAr: "سماعات",
    icon: "Headphones",
    variantOption: null,
    serialTracking: false,
  },
  {
    id: "chargers",
    label: "Charger",
    labelAr: "شاحن",
    icon: "PlugZap",
    variantOption: null,
    serialTracking: false,
  },
  {
    id: "power-banks",
    label: "Power bank",
    labelAr: "باور بانك",
    icon: "BatteryCharging",
    variantOption: CAPACITY,
    serialTracking: false,
  },
  {
    id: "cables",
    label: "Cable",
    labelAr: "كابل",
    icon: "Cable",
    variantOption: null,
    serialTracking: false,
  },
  {
    id: "accessories",
    label: "Case & accessory",
    labelAr: "كفر وإكسسوار",
    icon: "Shapes",
    variantOption: null,
    serialTracking: false,
  },
  {
    id: "smartwatches",
    label: "Smartwatch",
    labelAr: "ساعة ذكية",
    icon: "Watch",
    variantOption: null,
    serialTracking: true,
  },
  {
    id: "speakers",
    label: "Speaker",
    labelAr: "سبيكر",
    icon: "Speaker",
    variantOption: null,
    serialTracking: false,
  },
  {
    id: "tablets",
    label: "Tablet",
    labelAr: "تابلت",
    icon: "Tablet",
    variantOption: STORAGE,
    serialTracking: true,
  },
  {
    id: "laptops",
    label: "Laptop",
    labelAr: "لابتوب",
    icon: "Laptop",
    variantOption: STORAGE,
    serialTracking: true,
  },
  {
    id: "tvs",
    label: "TV",
    labelAr: "تلفزيون",
    icon: "Tv",
    variantOption: null,
    serialTracking: true,
  },
  {
    id: "monitors",
    label: "Monitor",
    labelAr: "شاشة كمبيوتر",
    icon: "Monitor",
    variantOption: null,
    serialTracking: true,
  },
  {
    id: "consoles",
    label: "Game console",
    labelAr: "جهاز ألعاب",
    icon: "Gamepad2",
    variantOption: STORAGE,
    serialTracking: true,
  },
  {
    id: "cameras",
    label: "Camera",
    labelAr: "كاميرا",
    icon: "Camera",
    variantOption: null,
    serialTracking: true,
  },
  {
    id: "routers",
    label: "Router",
    labelAr: "راوتر",
    icon: "Router",
    variantOption: null,
    serialTracking: true,
  },
  {
    id: "peripherals",
    label: "Keyboard & mouse",
    labelAr: "كيبورد وماوس",
    icon: "Keyboard",
    variantOption: null,
    serialTracking: false,
  },
  {
    id: "storage-media",
    label: "Memory & flash",
    labelAr: "ذاكرة وفلاشة",
    icon: "MemoryStick",
    variantOption: CAPACITY,
    serialTracking: false,
  },
  {
    id: "personal-care",
    label: "Personal care",
    labelAr: "عناية شخصية",
    icon: "Wind",
    variantOption: null,
    serialTracking: false,
  },
  {
    id: "scales",
    label: "Scale",
    labelAr: "ميزان",
    icon: "Weight",
    variantOption: null,
    serialTracking: false,
  },
  {
    id: "projectors",
    label: "Projector",
    labelAr: "بروجكتور",
    icon: "Projector",
    variantOption: null,
    serialTracking: true,
  },
  // Digital services reuse the existing product record and editor; they only
  // skip hardware specifications, variants and serial tracking.
  {
    id: "alfa-recharge",
    label: "Alfa recharge",
    labelAr: "تعبئة ألفا",
    icon: "RadioTower",
    variantOption: null,
    serialTracking: false,
    kind: "service",
    aliases: carrierRechargeAliases(["alfa", "ألفا", "الفا"]),
  },
  {
    id: "touch-recharge",
    label: "Touch recharge",
    labelAr: "تعبئة تاتش",
    icon: "Signal",
    variantOption: null,
    serialTracking: false,
    kind: "service",
    aliases: carrierRechargeAliases(["touch", "تاتش", "تتش"]),
  },
  {
    id: "internet-bundles",
    label: "Internet bundle",
    labelAr: "باقة إنترنت",
    icon: "Wifi",
    variantOption: null,
    serialTracking: false,
    kind: "service",
    categoryLabel: "Internet bundles",
    categoryLabelAr: "باقات إنترنت",
    aliases: [
      "internet-bundle", "internet-packages", "internet-package", "data-bundles", "data-bundle",
      "data-packages", "mobile-data", "باقات إنترنت", "باقة إنترنت", "باقات انترنت", "باقة انترنت",
      "باقات الإنترنت", "باقات الانترنت", "حزم إنترنت", "حزم انترنت",
    ],
  },
  {
    id: "streaming-subscriptions",
    label: "Streaming subscription",
    labelAr: "اشتراك منصات رقمية",
    icon: "MonitorPlay",
    variantOption: null,
    serialTracking: false,
    kind: "service",
    categoryLabel: "Streaming subscriptions",
    categoryLabelAr: "اشتراكات المنصات الرقمية",
    aliases: [
      "streaming", "streaming-subscription", "streaming-services", "digital-subscriptions",
      "اشتراك منصات رقمية", "اشتراكات منصات رقمية", "اشتراكات رقمية", "اشتراكات المنصات",
      "اشتراكات المنصات الرقمية", "منصات رقمية",
    ],
  },
  {
    id: "gift-cards",
    label: "Gift card",
    labelAr: "بطاقة هدايا رقمية",
    icon: "Gift",
    variantOption: null,
    serialTracking: false,
    kind: "service",
    categoryLabel: "Digital gift cards",
    categoryLabelAr: "بطاقات هدايا رقمية",
    aliases: [
      "gift-card", "giftcards", "giftcard", "digital-gift-cards", "digital-gift-card", "e-gift-cards",
      "egift-cards", "بطاقات هدايا", "بطاقة هدايا", "بطاقات هدايا رقمية", "بطاقة هدايا رقمية",
      "بطاقات الهدايا", "كروت هدايا", "كرت هدايا",
    ],
  },
];

type CategoryLike = {
  id: string;
  name: string;
  slug: string;
  active?: boolean;
  specTemplate: ProductSpecificationTemplate;
};

export function productTypeById(id: string | null | undefined): ProductTypeProfile | null {
  return PRODUCT_TYPES.find((type) => type.id === id) ?? null;
}

/** Digital services such as recharge, bundles, subscriptions and gift cards. */
export function isServiceType(type: Pick<ProductTypeProfile, "kind"> | null | undefined): boolean {
  return type?.kind === "service";
}

/** Same normalisation as category presets: case, spaces and punctuation are ignored. */
function categoryKey(value: string): string {
  return value
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function serviceTypeForName(value: string): ProductTypeProfile | null {
  const key = categoryKey(value);
  if (!key) return null;
  return (
    PRODUCT_TYPES.find(
      (type) =>
        isServiceType(type) &&
        (type.id === key || (type.aliases ?? []).some((alias) => categoryKey(alias) === key)),
    ) ?? null
  );
}

/** The product type a category represents, matched conservatively by slug, then name. */
export function productTypeForCategory(
  category: Pick<CategoryLike, "name" | "slug"> | null | undefined,
) {
  if (!category) return null;
  // Services have no specification preset, so they are matched by their own
  // id and aliases first. The slug may carry the "-2" suffix added when a
  // category was created next to an existing slug.
  const service =
    serviceTypeForName(category.slug.replace(/-\d+$/, "")) ?? serviceTypeForName(category.name);
  if (service) return service;
  const preset =
    recommendSpecificationPreset(category.slug) ?? recommendSpecificationPreset(category.name);
  return productTypeById(preset?.id);
}

/** Best existing category for a type: active first, then one that already has fields. */
export function categoryForProductType<T extends CategoryLike>(
  typeId: string,
  categories: readonly T[],
): T | null {
  const matches = categories.filter((category) => productTypeForCategory(category)?.id === typeId);
  const score = (category: T) =>
    (category.active === false ? 0 : 2) + (category.specTemplate.sections.length ? 1 : 0);
  return [...matches].sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Ready-made template for a type, or null when the type has none. */
export function productTypeTemplate(typeId: string): ProductSpecificationTemplate | null {
  const preset = specificationPresetById(typeId);
  return preset ? preset.template : null;
}

/** Field labels to preview what the editor will ask for this type. */
export function productTypeFieldPreview(
  template: ProductSpecificationTemplate,
  ar: boolean,
  limit = 5,
): string[] {
  return template.sections
    .flatMap((section) => section.fields)
    .slice(0, limit)
    .map((field) => (ar ? field.labelAr || field.label : field.label));
}

/** Type name inside an English sentence: "TV" stays "TV", "Power bank" becomes "power bank". */
export function productTypeInSentence(type: Pick<ProductTypeProfile, "label">): string {
  return /^[A-Z]{2,}/.test(type.label) ? type.label : type.label.toLowerCase();
}
