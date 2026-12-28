/**
 * The option fields of the "Add / Edit variant" window, per product type.
 *
 * Only what tells one version from another belongs here (the length of a
 * cable, the case size of a watch): shoppers pick between these values on the
 * product page. Facts that are the same for every version stay in the
 * product's Specifications section.
 *
 * `key` is the option name stored on the variant. Keep it in English and
 * unchanged: live variants already use these names, and a new spelling would
 * become a second option on the product page. Names shown to shoppers are in
 * src/lib/productOptionDisplay.ts.
 *
 * Color has its own picker. Storage and capacity share one stored option,
 * `storage`; whether a type has it, and its label, is `variantOption` in
 * src/dashboard/lib/productTypes.ts.
 */
export type VariantOptionField = {
  key: string;
  label: string;
  labelAr: string;
  /**
   * Values to tap. Any other text is accepted too. The cart and the product
   * cards print a value without its field name, so it must read on its own
   * ("With cable", not "Yes"). Give plain words their Arabic in OPTION_WORDS_AR
   * (src/lib/productOptionDisplay.ts).
   */
  suggestions: readonly string[];
};

type OptionValue = string | number | boolean;
type Options = Record<string, OptionValue>;

const field = (
  key: string,
  labelAr: string,
  suggestions: readonly string[],
  label = key,
): VariantOptionField => ({
  key,
  label,
  labelAr,
  suggestions,
});

const ram = (...suggestions: string[]) => field("RAM", "الذاكرة RAM", suggestions);
const edition = (...suggestions: string[]) => field("Edition", "الإصدار", suggestions);
const screenSize = (...suggestions: string[]) => field("Screen size", "حجم الشاشة", suggestions);
const resolution = (...suggestions: string[]) => field("Resolution", "الدقة", suggestions);
const power = (...suggestions: string[]) => field("Power", "القوة", suggestions);
const region = (...suggestions: string[]) => field("Region", "المنطقة", suggestions);
const KEYBOARD_LAYOUT = field("Keyboard layout", "توزيع لوحة المفاتيح", [
  "English",
  "English / Arabic",
  "French (AZERTY)",
]);

/** What the window showed for everything before it knew the type: the phone's options. */
export const GENERAL_VARIANT_OPTION_FIELDS: readonly VariantOptionField[] = [
  ram("4GB", "6GB", "8GB", "12GB", "16GB"),
  region("Global", "Middle East", "USA", "Europe"),
  field("SIM Type", "نوع الشريحة", ["Nano-SIM + eSIM", "Dual SIM", "eSIM", "Nano-SIM"]),
  field("Network Type", "نوع الشبكة", ["5G", "4G LTE"]),
];

const FIELDS_BY_TYPE: Readonly<Record<string, readonly VariantOptionField[]>> = {
  smartphones: GENERAL_VARIANT_OPTION_FIELDS,
  laptops: [
    ram("8GB", "16GB", "32GB", "64GB"),
    field("Processor", "المعالج", ["Core i5", "Core i7", "Core Ultra 7", "Ryzen 5", "Ryzen 7"]),
    field("Graphics", "بطاقة الرسوميات", ["Integrated", "RTX 4050", "RTX 4060", "RTX 5060"]),
    screenSize('13.3"', '14"', '15.6"', '16"'),
    KEYBOARD_LAYOUT,
  ],
  tablets: [
    ram("4GB", "6GB", "8GB", "12GB"),
    field("Connectivity", "الاتصال", ["Wi-Fi", "Wi-Fi + Cellular"]),
  ],
  headphones: [
    field("Connection type", "نوع الاتصال", ["Wireless", "Wired"]),
    field("Noise cancellation", "إلغاء الضوضاء", ["ANC", "No ANC"]),
    field("Charging port", "منفذ الشحن", ["USB-C", "Lightning", "MagSafe"]),
  ],
  smartwatches: [
    field("Case size", "حجم الهيكل", ["40mm", "42mm", "44mm", "46mm", "49mm"]),
    field("Band color", "لون السوار", ["Black", "White", "Blue", "Orange"]),
    field("Band size", "مقاس السوار", ["S/M", "M/L"]),
    field("Connectivity", "الاتصال", ["GPS", "GPS + Cellular"]),
  ],
  chargers: [
    power("20W", "25W", "45W", "65W", "100W"),
    field("Plug type", "نوع القابس", ["EU (2-pin)", "UK (3-pin)", "US"]),
    field("Cable included", "كابل مرفق", ["With cable", "Without cable"]),
  ],
  cables: [
    field("Length", "الطول", ["1m", "2m", "3m"]),
    power("20W", "60W", "100W", "240W"),
    field("Connector", "نوع الوصلة", [
      "USB-C to USB-C",
      "USB-C to Lightning",
      "USB-A to USB-C",
      "USB-A to Lightning",
    ]),
  ],
  "power-banks": [power("20W", "22.5W", "45W", "65W", "100W")],
  accessories: [
    field(
      "Model",
      "موديل الجهاز",
      ["iPhone 18 Pro", "iPhone 18 Pro Max", "Galaxy S26 Ultra"],
      "Device model",
    ),
    field("Material", "الخامة", ["Silicone", "Leather", "Clear", "Tempered glass"]),
  ],
  tvs: [screenSize('43"', '50"', '55"', '65"', '75"'), resolution("Full HD", "4K", "8K")],
  monitors: [screenSize('24"', '27"', '32"', '34"'), resolution("Full HD", "QHD", "4K")],
  projectors: [screenSize('100"', '120"', '150"'), resolution("HD", "Full HD", "4K")],
  consoles: [edition("Disc", "Digital")],
  games: [
    field("Platform", "المنصة", ["PS5", "PS4", "Xbox Series X|S", "Nintendo Switch", "PC"]),
    edition("Standard", "Deluxe"),
    region("Region free", "Middle East", "Europe", "USA"),
  ],
  "storage-media": [
    field("Interface", "نوع المنفذ", ["USB-A", "USB-C", "USB-A + USB-C", "microSD"]),
  ],
  bags: [field("Size", "المقاس", ["Small", "Medium", "Large", '15.6"', '17"'])],
  peripherals: [
    KEYBOARD_LAYOUT,
    field("Switch type", "نوع الأزرار", [
      "Membrane",
      "Mechanical (red)",
      "Mechanical (blue)",
      "Mechanical (brown)",
    ]),
  ],
  cameras: [edition("Body only", "With lens")],
  routers: [edition("1-pack", "2-pack", "3-pack")],
  speakers: [edition("Standard", "Mini", "Pro")],
  scales: [edition("Standard", "Pro")],
  "personal-care": [edition("Standard", "Pro")],
};

/** Capacities to tap in the storage field, for the types that have one. */
const STORAGE_BY_TYPE: Readonly<Record<string, readonly string[]>> = {
  smartphones: ["128GB", "256GB", "512GB", "1TB"],
  tablets: ["64GB", "128GB", "256GB", "512GB"],
  laptops: ["256GB", "512GB", "1TB", "2TB"],
  consoles: ["512GB", "1TB", "2TB"],
  "power-banks": ["5000mAh", "10000mAh", "20000mAh", "30000mAh"],
  "storage-media": ["32GB", "64GB", "128GB", "256GB", "512GB"],
};

/** Every version of these comes in one look: a game disc, a memory card. */
const TYPES_WITHOUT_COLOR: readonly string[] = ["games", "storage-media"];

/** Names the window or the database handles on its own, so never a free option. */
const OWN_FIELD_NAMES: readonly string[] = [
  "color",
  "colour",
  "storage",
  "capacity",
  "condition",
  "model number",
];

const optionKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The fields of a type, or null when the product has no known hardware type. */
export function variantOptionFields(
  typeId: string | null | undefined,
): readonly VariantOptionField[] | null {
  return typeId && Object.hasOwn(FIELDS_BY_TYPE, typeId) ? FIELDS_BY_TYPE[typeId] : null;
}

export function variantTypeHasColor(typeId: string | null | undefined): boolean {
  return !typeId || !TYPES_WITHOUT_COLOR.includes(typeId);
}

export function variantStorageSuggestions(typeId: string | null | undefined): readonly string[] {
  return (typeId && STORAGE_BY_TYPE[typeId]) || [];
}

export function readVariantOption(options: Options, key: string): string {
  const name = Object.keys(options).find((entry) => optionKey(entry) === optionKey(key));
  return name === undefined ? "" : String(options[name]);
}

/** Replaces the option whatever its spelling, so "length" and "Length" never both stay. */
export function writeVariantOption(options: Options, key: string, value: string): Options {
  const next = Object.fromEntries(
    Object.entries(options).filter(([name]) => optionKey(name) !== optionKey(key)),
  );
  if (value) next[key] = value;
  return next;
}

/**
 * Saved options that have no field of their own in the window. Pass both the
 * saved options and the draft, so a field does not vanish while it is emptied.
 */
export function otherVariantOptionNames(
  sources: readonly Options[],
  shownKeys: readonly string[],
): string[] {
  const taken = new Set([...OWN_FIELD_NAMES, ...shownKeys].map(optionKey));
  const names: string[] = [];
  for (const name of sources.flatMap((options) => Object.keys(options))) {
    if (taken.has(optionKey(name))) continue;
    taken.add(optionKey(name));
    names.push(name);
  }
  return names;
}

/** The database refuses blank option values, so an emptied field must not stop the save. */
export function cleanVariantOptions(options: Options): Options {
  return Object.fromEntries(
    Object.entries(options)
      .map(([name, value]) => [name, typeof value === "string" ? value.trim() : value] as const)
      .filter(([, value]) => value !== ""),
  );
}

/** "Black / 2m / 60W": the title of a version staff left without a name. */
export function variantTitleFromOptions(
  options: Options,
  fields: readonly VariantOptionField[],
): string {
  return ["color", "storage", ...fields.map((entry) => entry.key)]
    .map((key) => readVariantOption(options, key).trim())
    .filter(Boolean)
    .join(" / ")
    .slice(0, 180)
    .trim();
}

/** Two example lines for "Generate variant combinations", about the product's own type. */
export function variantGeneratorExample(typeId: string | null | undefined): string {
  const fields = variantOptionFields(typeId);
  const storage = fields ? variantStorageSuggestions(typeId) : ["128GB", "256GB"];
  const second = storage.length
    ? { key: "storage", values: storage }
    : { key: fields?.[0]?.key ?? "", values: fields?.[0]?.suggestions ?? [] };
  return [
    ...(variantTypeHasColor(typeId) ? ["color: Black, White"] : []),
    ...(second.key ? [`${second.key}: ${second.values.slice(0, 2).join(", ")}`] : []),
  ].join("\n");
}
