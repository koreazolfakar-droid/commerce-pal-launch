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
  /**
   * Sections of the add-product page that do not apply to this type. They are
   * hidden, never required, and their saved values are left as they are.
   */
  hiddenSections?: readonly ProductFormSection[];
  /** Placeholder examples for the name and description, as [Arabic, English]. */
  examples?: { title: readonly [string, string]; description: readonly [string, string] };
};

/**
 * Sections of the add-product page a product type can leave out. Name, price,
 * cost, stock (or packages), supplier and category apply to every type.
 */
export type ProductFormSection =
  | "brand"
  | "condition"
  | "warranty"
  | "specifications"
  | "shipping"
  | "media";

/**
 * Digital services have no physical condition, warranty, hardware
 * specifications or delivery: their packages carry each value and price.
 * Each package has its own image, so the product-level gallery is hidden too
 * and publishing a service needs no product image.
 */
const SERVICE_SECTIONS: readonly ProductFormSection[] = [
  "condition",
  "warranty",
  "specifications",
  "shipping",
  "media",
];
/** Alfa and Touch: the operator is the type itself, so no brand either. */
const OPERATOR_SERVICE_SECTIONS: readonly ProductFormSection[] = ["brand", ...SERVICE_SECTIONS];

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
    examples: {
      title: ["Samsung Galaxy S25 – 256GB – أسود", "Samsung Galaxy S25 – 256GB – Black"],
      description: ["هاتف بشاشة AMOLED وذاكرة 256GB؛ اذكر المواصفات المؤكدة فقط", "Smartphone with AMOLED display and 256GB storage; include verified facts only"],
    },
  },
  {
    id: "headphones",
    label: "Headphones",
    labelAr: "سماعات",
    icon: "Headphones",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["Apple AirPods Pro 2 – أبيض", "Apple AirPods Pro 2 – White"],
      description: ["سماعات لاسلكية مع إلغاء الضوضاء؛ اذكر المواصفات المؤكدة فقط", "Wireless earbuds with noise cancellation; include verified facts only"],
    },
  },
  {
    id: "chargers",
    label: "Charger",
    labelAr: "شاحن",
    icon: "PlugZap",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["شاحن Anker USB-C بقوة 20W", "Anker 20W USB-C charger"],
      description: ["شاحن جداري سريع بمنفذ USB-C؛ اذكر القوة والتوافق المؤكدين", "Fast wall charger with a USB-C port; include verified power and compatibility"],
    },
  },
  {
    id: "power-banks",
    label: "Power bank",
    labelAr: "باور بانك",
    icon: "BatteryCharging",
    variantOption: CAPACITY,
    serialTracking: false,
    examples: {
      title: ["باور بانك Anker بسعة 10000mAh", "Anker 10000mAh power bank"],
      description: ["باور بانك صغير بشحن سريع؛ اذكر السعة والمنافذ المؤكدة", "Compact power bank with fast charging; include verified capacity and ports"],
    },
  },
  {
    id: "cables",
    label: "Cable",
    labelAr: "كابل",
    icon: "Cable",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["كابل USB-C إلى Lightning بطول 1 متر", "USB-C to Lightning cable, 1 m"],
      description: ["كابل شحن ونقل بيانات؛ اذكر الطول والقوة المؤكدين", "Charging and data cable; include verified length and power"],
    },
  },
  {
    id: "accessories",
    label: "Case & accessory",
    labelAr: "كفر وإكسسوار",
    icon: "Shapes",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["كفر شفاف لـ iPhone 15", "Clear case for iPhone 15"],
      description: ["كفر خفيف بيحمي من الخدوش؛ اذكر الموديلات المتوافقة", "Slim case that protects against scratches; list the compatible models"],
    },
  },
  {
    id: "smartwatches",
    label: "Smartwatch",
    labelAr: "ساعة ذكية",
    icon: "Watch",
    variantOption: null,
    serialTracking: true,
    examples: {
      title: ["Apple Watch Series 10 – 46mm", "Apple Watch Series 10 – 46mm"],
      description: ["ساعة ذكية لتتبع الصحة والإشعارات؛ اذكر المواصفات المؤكدة فقط", "Smartwatch for health tracking and notifications; include verified facts only"],
    },
  },
  {
    id: "speakers",
    label: "Speaker",
    labelAr: "سبيكر",
    icon: "Speaker",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["سبيكر JBL Flip 6", "JBL Flip 6 speaker"],
      description: ["سبيكر بلوتوث مقاوم للماء؛ اذكر المواصفات المؤكدة فقط", "Waterproof Bluetooth speaker; include verified facts only"],
    },
  },
  {
    id: "tablets",
    label: "Tablet",
    labelAr: "تابلت",
    icon: "Tablet",
    variantOption: STORAGE,
    serialTracking: true,
    examples: {
      title: ["iPad Air 11 – 128GB", "iPad Air 11 – 128GB"],
      description: ["تابلت للدراسة والشغل؛ اذكر المواصفات المؤكدة فقط", "Tablet for study and work; include verified facts only"],
    },
  },
  {
    id: "laptops",
    label: "Laptop",
    labelAr: "لابتوب",
    icon: "Laptop",
    variantOption: STORAGE,
    serialTracking: true,
    examples: {
      title: ["Lenovo IdeaPad Slim 5 – 16GB – 512GB", "Lenovo IdeaPad Slim 5 – 16GB – 512GB"],
      description: ["لابتوب خفيف للشغل اليومي؛ اذكر المواصفات المؤكدة فقط", "Light laptop for everyday work; include verified facts only"],
    },
  },
  {
    id: "tvs",
    label: "TV",
    labelAr: "تلفزيون",
    icon: "Tv",
    variantOption: null,
    serialTracking: true,
    examples: {
      title: ["تلفزيون Samsung 55 إنش 4K", "Samsung 55-inch 4K TV"],
      description: ["تلفزيون ذكي بدقة 4K؛ اذكر المواصفات المؤكدة فقط", "4K smart TV; include verified facts only"],
    },
  },
  {
    id: "monitors",
    label: "Monitor",
    labelAr: "شاشة كمبيوتر",
    icon: "Monitor",
    variantOption: null,
    serialTracking: true,
    examples: {
      title: ["شاشة Dell 27 إنش", "Dell 27-inch monitor"],
      description: ["شاشة كمبيوتر للشغل والألعاب؛ اذكر المواصفات المؤكدة فقط", "Monitor for work and gaming; include verified facts only"],
    },
  },
  {
    id: "consoles",
    label: "Game console",
    labelAr: "جهاز ألعاب",
    icon: "Gamepad2",
    variantOption: STORAGE,
    serialTracking: true,
    examples: {
      title: ["PlayStation 5 Slim", "PlayStation 5 Slim"],
      description: ["جهاز ألعاب مع يد تحكم؛ اذكر محتويات العلبة المؤكدة", "Game console with a controller; list the verified box contents"],
    },
  },
  {
    id: "cameras",
    label: "Camera",
    labelAr: "كاميرا",
    icon: "Camera",
    variantOption: null,
    serialTracking: true,
    examples: {
      title: ["كاميرا Canon EOS R50", "Canon EOS R50 camera"],
      description: ["كاميرا للصور والفيديو؛ اذكر المواصفات المؤكدة فقط", "Camera for photos and video; include verified facts only"],
    },
  },
  {
    id: "routers",
    label: "Router",
    labelAr: "راوتر",
    icon: "Router",
    variantOption: null,
    serialTracking: true,
    examples: {
      title: ["راوتر TP-Link Archer AX55", "TP-Link Archer AX55 router"],
      description: ["راوتر واي فاي 6 للبيت؛ اذكر المواصفات المؤكدة فقط", "Wi-Fi 6 home router; include verified facts only"],
    },
  },
  {
    id: "peripherals",
    label: "Keyboard & mouse",
    labelAr: "كيبورد وماوس",
    icon: "Keyboard",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["ماوس Logitech MX Master 3S", "Logitech MX Master 3S mouse"],
      description: ["ماوس لاسلكي مريح للشغل؛ اذكر المواصفات المؤكدة فقط", "Comfortable wireless mouse for work; include verified facts only"],
    },
  },
  {
    id: "storage-media",
    label: "Memory & flash",
    labelAr: "ذاكرة وفلاشة",
    icon: "MemoryStick",
    variantOption: CAPACITY,
    serialTracking: false,
    examples: {
      title: ["فلاشة SanDisk بسعة 64GB", "SanDisk 64GB flash drive"],
      description: ["فلاشة USB لنقل الملفات؛ اذكر السعة والسرعة المؤكدتين", "USB flash drive for files; include verified capacity and speed"],
    },
  },
  {
    id: "personal-care",
    label: "Personal care",
    labelAr: "عناية شخصية",
    icon: "Wind",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["ماكينة حلاقة Philips", "Philips shaver"],
      description: ["ماكينة حلاقة بتنشحن؛ اذكر المواصفات المؤكدة فقط", "Rechargeable shaver; include verified facts only"],
    },
  },
  {
    id: "scales",
    label: "Scale",
    labelAr: "ميزان",
    icon: "Weight",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["ميزان ذكي Xiaomi", "Xiaomi smart scale"],
      description: ["ميزان رقمي بيتصل بالتطبيق؛ اذكر المواصفات المؤكدة فقط", "Digital scale that connects to an app; include verified facts only"],
    },
  },
  {
    id: "projectors",
    label: "Projector",
    labelAr: "بروجكتور",
    icon: "Projector",
    variantOption: null,
    serialTracking: true,
    examples: {
      title: ["بروجكتور XGIMI Halo+", "XGIMI Halo+ projector"],
      description: ["بروجكتور محمول للبيت؛ اذكر المواصفات المؤكدة فقط", "Portable home projector; include verified facts only"],
    },
  },
  {
    id: "bags",
    label: "Bag & backpack",
    labelAr: "حقيبة",
    icon: "Backpack",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["حقيبة ظهر Samsonite للابتوب 15.6 إنش", "Samsonite 15.6-inch laptop backpack"],
      description: ["حقيبة ظهر فيها جيب مبطّن للابتوب؛ اذكر المقاس والمادة المؤكدين", "Backpack with a padded laptop sleeve; include verified size and material"],
    },
  },
  {
    id: "games",
    label: "Video game",
    labelAr: "لعبة فيديو",
    icon: "Disc3",
    variantOption: null,
    serialTracking: false,
    examples: {
      title: ["لعبة EA Sports FC 25 لـ PS5", "EA Sports FC 25 for PS5"],
      description: ["لعبة كرة قدم على قرص؛ اذكر المنصة والإصدار واللغات المؤكدة", "Football game on disc; include the verified platform, edition and languages"],
    },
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
    // The bare operator name too, so a category called just "Alfa" or "تاتش" works.
    aliases: ["alfa", "ألفا", "الفا", ...carrierRechargeAliases(["alfa", "ألفا", "الفا"])],
    hiddenSections: OPERATOR_SERVICE_SECTIONS,
    examples: {
      title: ["تعبئة ألفا", "Alfa recharge"],
      description: ["رصيد ألفا للخطوط المسبقة الدفع؛ كل قيمة ومدتها بتنكتب بقسم الباقات", "Alfa prepaid credit; each amount and validity goes in Packages"],
    },
  },
  {
    id: "touch-recharge",
    label: "Touch recharge",
    labelAr: "تعبئة تاتش",
    icon: "Signal",
    variantOption: null,
    serialTracking: false,
    kind: "service",
    // The bare Arabic name too, so a category called just "تاتش" works. The bare
    // English "Touch" stays unmatched: it can be a touch-screen accessory.
    aliases: ["تاتش", "تتش", ...carrierRechargeAliases(["touch", "تاتش", "تتش"])],
    hiddenSections: OPERATOR_SERVICE_SECTIONS,
    examples: {
      title: ["تعبئة تاتش", "Touch recharge"],
      description: ["رصيد تاتش للخطوط المسبقة الدفع؛ كل قيمة ومدتها بتنكتب بقسم الباقات", "Touch prepaid credit; each amount and validity goes in Packages"],
    },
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
    hiddenSections: SERVICE_SECTIONS,
    examples: {
      title: ["باقات إنترنت ألفا", "Alfa internet bundles"],
      description: ["باقات إنترنت للموبايل؛ كل حجم وسعره بينكتبوا بقسم الباقات", "Mobile data bundles; each size and price goes in Packages"],
    },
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
    hiddenSections: SERVICE_SECTIONS,
    examples: {
      title: ["اشتراك Netflix", "Netflix subscription"],
      description: ["اشتراك بمنصة رقمية؛ كل خطة ومدتها بتنكتب بقسم الباقات", "Streaming subscription; each plan and duration goes in Packages"],
    },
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
    hiddenSections: SERVICE_SECTIONS,
    examples: {
      title: ["بطاقة iTunes", "iTunes gift card"],
      description: ["بطاقة هدايا رقمية؛ كل قيمة بتنكتب بقسم الباقات", "Digital gift card; each value goes in Packages"],
    },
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

/** Services that may share one telecom category. */
const TELECOM_TYPE_IDS: readonly string[] = ["alfa-recharge", "touch-recharge", "internet-bundles"];
const TELECOM_CATEGORY_KEYS: readonly string[] = [
  "telecom",
  "telecom-services",
  "اتصالات",
  "الاتصالات",
  "خدمات-الاتصالات",
  "خدمات-اتصالات",
];

function isTelecomCategory(category: Pick<CategoryLike, "name" | "slug">): boolean {
  return [category.slug, category.name].some((value) =>
    TELECOM_CATEGORY_KEYS.includes(categoryKey(value)),
  );
}

/**
 * The type of a product. Its category decides, except in a shared "Telecom"
 * category: that one holds several services, so the product type saved on the
 * product ("Alfa recharge") tells which one it is and keeps its packages editor.
 */
export function productTypeForProduct(
  category: Pick<CategoryLike, "name" | "slug"> | null | undefined,
  savedProductType: string | null | undefined,
): ProductTypeProfile | null {
  const type = productTypeForCategory(category);
  if (type || !category || !isTelecomCategory(category)) return type;
  const saved = categoryKey(savedProductType ?? "");
  return (
    PRODUCT_TYPES.find(
      (entry) => TELECOM_TYPE_IDS.includes(entry.id) && categoryKey(entry.label) === saved,
    ) ?? null
  );
}

/**
 * Best existing category for a type: active first, then the type's own category
 * before the shared telecom one, then one that already has fields.
 */
export function categoryForProductType<T extends CategoryLike>(
  typeId: string,
  categories: readonly T[],
): T | null {
  const isOwn = (category: T) => productTypeForCategory(category)?.id === typeId;
  const matches = categories.filter(
    (category) =>
      isOwn(category) || (TELECOM_TYPE_IDS.includes(typeId) && isTelecomCategory(category)),
  );
  const score = (category: T) =>
    (category.active === false ? 0 : 4) +
    (isOwn(category) ? 2 : 0) +
    (category.specTemplate.sections.length ? 1 : 0);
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

/** Whether a section of the add-product page applies to a type. Unknown products keep every section. */
export function productFormSectionVisible(
  type: Pick<ProductTypeProfile, "hiddenSections"> | null | undefined,
  section: ProductFormSection,
): boolean {
  return !(type?.hiddenSections ?? []).includes(section);
}

/**
 * The placeholder example for the name or description of a type, so an Alfa
 * recharge is not offered "Samsung Galaxy S25". Returns null for other keys and
 * for products without a type, which keep the general examples.
 */
export function productTypeExample(
  type: Pick<ProductTypeProfile, "examples"> | null | undefined,
  key: string,
  lang: "ar" | "en",
): string | null {
  const field = key === "title" || key === "titleAr" ? "title" : key === "description" || key === "descriptionAr" ? "description" : null;
  if (!field || !type?.examples) return null;
  // The Arabic name and description always take the Arabic example.
  const arabic = lang === "ar" || key.endsWith("Ar");
  return type.examples[field][arabic ? 0 : 1];
}

/**
 * Whether a collection's title is about this service type, so a service shows
 * "Alfa" and not "POCO" first. Matches the type's names, its aliases and the
 * chosen category's name in either direction ("Alfa" in "Alfa recharge").
 */
export function collectionFitsType(
  title: string,
  type: Pick<ProductTypeProfile, "label" | "labelAr" | "aliases" | "categoryLabel" | "categoryLabelAr">,
  categoryName?: string | null,
): boolean {
  const key = categoryKey(title);
  if (key.length < 2) return false;
  const terms = [type.label, type.labelAr, type.categoryLabel, type.categoryLabelAr, categoryName, ...(type.aliases ?? [])]
    .filter((term): term is string => Boolean(term))
    .map(categoryKey)
    .filter((term) => term.length >= 2);
  return terms.some((term) =>
    term === key ||
    term.split("-").includes(key) ||
    key.split("-").includes(term),
  );
}
