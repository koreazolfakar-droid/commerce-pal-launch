type OptionLanguage = "ar" | "en";

/**
 * Names of the variant options staff fill per product type, by lower-case
 * stored name. The fields are listed in src/dashboard/lib/variantOptionFields.ts.
 */
const OPTION_NAMES: Readonly<Record<string, Readonly<Record<OptionLanguage, string>>>> = {
  "band color": { en: "Band color", ar: "لون السوار" },
  "band size": { en: "Band size", ar: "مقاس السوار" },
  "cable included": { en: "Cable included", ar: "كابل مرفق" },
  "case size": { en: "Case size", ar: "حجم الهيكل" },
  "charging port": { en: "Charging port", ar: "منفذ الشحن" },
  "connection type": { en: "Connection type", ar: "نوع الاتصال" },
  connectivity: { en: "Connectivity", ar: "الاتصال" },
  connector: { en: "Connector", ar: "نوع الوصلة" },
  edition: { en: "Edition", ar: "الإصدار" },
  graphics: { en: "Graphics", ar: "بطاقة الرسوميات" },
  interface: { en: "Interface", ar: "نوع المنفذ" },
  "keyboard layout": { en: "Keyboard layout", ar: "توزيع لوحة المفاتيح" },
  length: { en: "Length", ar: "الطول" },
  material: { en: "Material", ar: "الخامة" },
  model: { en: "Model", ar: "موديل الجهاز" },
  "network type": { en: "Network Type", ar: "نوع الشبكة" },
  "noise cancellation": { en: "Noise cancellation", ar: "إلغاء الضوضاء" },
  platform: { en: "Platform", ar: "المنصة" },
  "plug type": { en: "Plug type", ar: "نوع القابس" },
  power: { en: "Power", ar: "القوة" },
  processor: { en: "Processor", ar: "المعالج" },
  region: { en: "Region", ar: "المنطقة" },
  resolution: { en: "Resolution", ar: "الدقة" },
  "screen size": { en: "Screen size", ar: "حجم الشاشة" },
  "sim type": { en: "SIM Type", ar: "نوع الشريحة" },
  size: { en: "Size", ar: "المقاس" },
  "switch type": { en: "Switch type", ar: "نوع الأزرار" },
};

/** Plain words among the suggested values. Codes such as USB-C or 5G read the same in both languages. */
const OPTION_WORDS_AR: Readonly<Record<string, string>> = {
  "1-pack": "قطعة واحدة",
  "2-pack": "قطعتان",
  "3-pack": "3 قطع",
  "body only": "بدون عدسة",
  clear: "شفاف",
  deluxe: "ديلوكس",
  digital: "رقمي",
  disc: "قرص",
  english: "إنجليزي",
  "english / arabic": "إنجليزي / عربي",
  europe: "أوروبا",
  global: "عالمي",
  integrated: "مدمجة",
  large: "كبير",
  leather: "جلد",
  medium: "وسط",
  "middle east": "الشرق الأوسط",
  "no anc": "بدون ANC",
  "region free": "كل المناطق",
  silicone: "سيليكون",
  small: "صغير",
  standard: "عادي",
  "tempered glass": "زجاج مقوّى",
  usa: "أمريكا",
  wired: "سلكي",
  wireless: "لاسلكي",
  "with cable": "مع كابل",
  "with lens": "مع عدسة",
  "without cable": "بدون كابل",
};

const lookupKey = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

function optionNames(name: string) {
  const key = lookupKey(name);
  return Object.hasOwn(OPTION_NAMES, key) ? OPTION_NAMES[key] : null;
}

/** Presentation only: never change the option names/values used to select a variant. */
export function productOptionKind(name: string) {
  if (/colou?r|shade|finish|اللون|الألوان|لون/i.test(name)) return "color";
  if (/storage|التخزين|سعة التخزين/i.test(name)) return "storage";
  if (/^(?:ram|memory|الذاكرة)$/i.test(name.trim())) return "memory";
  return "other";
}

/** `values` tells the capacity of a power bank from the storage of a phone: both are stored as "storage". */
export function productOptionLabel(
  name: string,
  language: OptionLanguage,
  values: readonly string[] = [],
) {
  const named = optionNames(name);
  if (named) return named[language];
  const labels = {
    color: { en: "Color", ar: "اللون" },
    storage: { en: "Storage", ar: "التخزين" },
    memory: { en: "Memory", ar: "الذاكرة" },
  };
  const kind = productOptionKind(name);
  if (kind === "storage" && values.some((value) => /\d\s*mAh\b/i.test(value))) {
    return language === "ar" ? "السعة" : "Capacity";
  }
  return kind === "other" ? name : labels[kind][language];
}

export function productOptionValue(name: string, value: string, language: OptionLanguage = "en") {
  if (language === "ar" && optionNames(name)) {
    const word = lookupKey(value);
    return Object.hasOwn(OPTION_WORDS_AR, word) ? OPTION_WORDS_AR[word] : value;
  }
  const kind = productOptionKind(name);
  return (kind === "storage" || kind === "memory") && /^\d+$/.test(value.trim())
    ? `${value.trim()}GB`
    : value;
}

/** The options we name, in the shopper's language, so they line up with the specification table's rows. */
export function localizedVariantOptions(
  options: ReadonlyArray<{ name: string; value: string }>,
  language: OptionLanguage,
) {
  return options.map(({ name, value }) =>
    optionNames(name)
      ? {
          name: productOptionLabel(name, language),
          value: productOptionValue(name, value, language),
        }
      : { name, value },
  );
}
