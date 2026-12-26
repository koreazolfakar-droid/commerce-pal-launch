/** Product color presentation only. Stored variant names remain unchanged. */
export const PRODUCT_COLOR_PRESETS = [
  { name: "Black", ar: "أسود", hex: "#111214" },
  { name: "Graphite", ar: "غرافيت", hex: "#3a3a3c" },
  { name: "White", ar: "أبيض", hex: "#f7f7f8" },
  { name: "Silver", ar: "فضي", hex: "#d8dade" },
  { name: "Gold", ar: "ذهبي", hex: "#e2c48d" },
  { name: "Blue", ar: "أزرق", hex: "#2f6fed" },
  { name: "Navy", ar: "كحلي", hex: "#1e3a8a" },
  { name: "Red", ar: "أحمر", hex: "#e0303a" },
  { name: "Green", ar: "أخضر", hex: "#2e9e5b" },
  { name: "Pink", ar: "وردي", hex: "#f0a7c0" },
  { name: "Purple", ar: "بنفسجي", hex: "#a78bfa" },
  { name: "Beige", ar: "بيج", hex: "#e4d8c6" },
  { name: "Gray", ar: "رمادي", hex: "#8e8e93" },
  { name: "Charcoal", ar: "فحمي", hex: "#36393f" },
  { name: "Jet Black", ar: "أسود داكن", hex: "#0d0d0f" },
  { name: "Midnight", ar: "منتصف الليل", hex: "#1c1f2b" },
  { name: "Midnight Blue", ar: "أزرق ليلي", hex: "#191f38" },
  { name: "Sky Blue", ar: "أزرق سماوي", hex: "#7dd3fc" },
  { name: "Ice Blue", ar: "أزرق جليدي", hex: "#c7deee" },
  { name: "Titanium", ar: "تيتانيوم", hex: "#8f8a83" },
  { name: "Natural Titanium", ar: "تيتانيوم طبيعي", hex: "#b5ada0" },
  { name: "Desert Titanium", ar: "تيتانيوم صحراوي", hex: "#d8b08c" },
  { name: "Black Titanium", ar: "تيتانيوم أسود", hex: "#343436" },
  { name: "White Titanium", ar: "تيتانيوم أبيض", hex: "#e7e4df" },
  { name: "Rose Gold", ar: "ذهبي وردي", hex: "#d8a39d" },
  { name: "Starlight", ar: "ضوء النجوم", hex: "#f2ece1" },
  { name: "Cream", ar: "كريمي", hex: "#efe7d8" },
  { name: "Mint", ar: "نعناعي", hex: "#9fe3cf" },
  { name: "Olive", ar: "زيتوني", hex: "#7b8b52" },
  { name: "Teal", ar: "أزرق مخضر", hex: "#0f9b8e" },
  { name: "Lavender", ar: "لافندر", hex: "#c4b5fd" },
  { name: "Burgundy", ar: "عنابي", hex: "#7b2233" },
  { name: "Yellow", ar: "أصفر", hex: "#f5c518" },
  { name: "Orange", ar: "برتقالي", hex: "#f97316" },
  { name: "Brown", ar: "بني", hex: "#8b5e3c" },
  { name: "Copper", ar: "نحاسي", hex: "#b87333" },
  { name: "Coral", ar: "مرجاني", hex: "#ff7f6b" },
  { name: "Clear", ar: "شفاف", hex: "#f4f4f5" },
] as const;

function normalizeColor(value: string) {
  return value.trim().toLowerCase().replace(/[أإآ]/g, "ا").replace(/\s+/g, " ");
}

export function findProductColor(value: string) {
  const key = normalizeColor(value);
  if (!key) return undefined;
  return PRODUCT_COLOR_PRESETS.find((color) =>
    normalizeColor(color.name) === key || normalizeColor(color.ar) === key ||
    (key === "grey" && color.name === "Gray"),
  );
}

export function searchProductColors(query: string) {
  const key = normalizeColor(query);
  return PRODUCT_COLOR_PRESETS.filter((color) =>
    normalizeColor(color.name).includes(key) || normalizeColor(color.ar).includes(key) ||
    (key === "grey" && color.name === "Gray"),
  );
}

/** Strict CSS-safe color values, optionally paired with a merchant's display name. */
export function explicitProductColorHex(value: string): string | null {
  const match = value.trim().match(/^(?:#[0-9a-f]{6}|[^\r\n]+ \(#[0-9a-f]{6}\))$/i);
  return match ? match[0].match(/#[0-9a-f]{6}(?=\)?$)/i)![0].toUpperCase() : null;
}

export function parseProductColorChannels(input: string): string | null {
  const value = input.trim();
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toUpperCase();
  const rgb = /^(?:rgb\(\s*)?(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)?$/i.exec(value);
  if (!rgb || /^rgb\(/i.test(value) !== value.endsWith(")")) return null;
  const channels = rgb.slice(1).map(Number);
  return channels.some((channel) => channel > 255) ? null : productColorHex(channels);
}

export function productColorHex(channels: readonly number[]) {
  return "#" + channels.map((channel) => channel.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function dominantProductColors(pixels: Uint8ClampedArray) {
  const colors = new Map<number, { count: number; sum: [number, number, number] }>();
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < 180) continue;
    const [r, g, b] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const bucket = ((r >> 5) << 6) + ((g >> 5) << 3) + (b >> 5);
    const color = colors.get(bucket) ?? { count: 0, sum: [0, 0, 0] };
    color.count += 1;
    color.sum[0] += r;
    color.sum[1] += g;
    color.sum[2] += b;
    colors.set(bucket, color);
  }
  return [...colors.values()].sort((a, b) => b.count - a.count).slice(0, 5).map(({ count, sum }) =>
    productColorHex(sum.map((value) => Math.round(value / count))),
  );
}

/** CSS colours for common product colour option words (presentation only). */
const COLOR_WORDS: Record<string, string> = {
  black: "#111214",
  graphite: "#3a3a3c",
  grey: "#8e8e93",
  gray: "#8e8e93",
  space: "#4a4a4f",
  titanium: "#8f8a83",
  silver: "#d8dade",
  white: "#f7f7f8",
  cream: "#efe7d8",
  beige: "#e4d8c6",
  gold: "#e2c48d",
  rose: "#e8b4b8",
  pink: "#f0a7c0",
  purple: "#a78bfa",
  violet: "#8b5cf6",
  lavender: "#c4b5fd",
  blue: "#2f6fed",
  navy: "#1e3a8a",
  teal: "#0f9b8e",
  mint: "#9fe3cf",
  green: "#2e9e5b",
  lime: "#a3e635",
  yellow: "#f5c518",
  orange: "#f97316",
  red: "#e0303a",
  burgundy: "#7b2233",
  brown: "#8b5e3c",
  bronze: "#a97142",
  copper: "#b87333",
  sand: "#dfd3b8",
  ivory: "#f4efe4",
  charcoal: "#36393f",
  midnight: "#1c1f2b",
  starlight: "#f2ece1",
  natural: "#d8cfc2",
  desert: "#d8b08c",
  ocean: "#1f6f8b",
  sky: "#7dd3fc",
  coral: "#ff7f6b",
  jade: "#00a86b",
  obsidian: "#151517",
  sage: "#b2c2a4",
  olive: "#7b8b52",
  mist: "#c7d6e0",
  jetblack: "#0d0d0f",
  jet: "#0d0d0f",
  apricot: "#f2c39b",
  oat: "#e6dcc8",
  pearl: "#f1eeea",
  velvet: "#141416",
  clear: "#f4f4f5",
  aurora: "#eef2f6",
  phantom: "#17181c",
  sprout: "#a8d5a2",
  malachite: "#0f7b5a",
  fir: "#274d38",
  cypress: "#2f4f42",
  nebula: "#8d8b86",
  luminous: "#ff7a1a",
  misty: "#b9a7c7",
  ethereal: "#8ab6dd",
  moonshadow: "#2a2b30",
  geek: "#1b1c20",
  awesome: "#4b4f56",
  light: "#cfe3f2",
  cobalt: "#5b4bd0",
  shadow: "#3a3550",
  glacier: "#d8e5ee",
};

const ARABIC_COLORS: Record<string, string> = {
  أسود: "#111214",
  اسود: "#111214",
  أبيض: "#f7f7f8",
  ابيض: "#f7f7f8",
  فضي: "#d8dade",
  ذهبي: "#e2c48d",
  أزرق: "#2f6fed",
  ازرق: "#2f6fed",
  أحمر: "#e0303a",
  احمر: "#e0303a",
  أخضر: "#2e9e5b",
  اخضر: "#2e9e5b",
  وردي: "#f0a7c0",
  بنفسجي: "#a78bfa",
  رمادي: "#8e8e93",
  بيج: "#e4d8c6",
};

/** A CSS colour for a stored colour value, or null when it names none we know. */
export function productSwatchColor(value: string): string | null {
  const sampled = explicitProductColorHex(value);
  if (sampled) return sampled;
  const preset = findProductColor(value);
  if (preset) return preset.hex;
  const arabic = Object.entries(ARABIC_COLORS).find(([name]) => value.includes(name));
  if (arabic) return arabic[1];
  const normalized = value.toLowerCase().replace(/[^a-z]/g, "");
  if (COLOR_WORDS[normalized]) return COLOR_WORDS[normalized];
  const words = value
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  for (const word of [...words].reverse()) {
    if (COLOR_WORDS[word]) return COLOR_WORDS[word];
  }
  return null;
}

/**
 * Plain colour words inside a maker's colour name ("Cosmic Orange", "Wine Red"),
 * each mapped to the preset that names it. Read from the last word back, so
 * "Titanium Silver" is silver and "Black Titanium" stays an exact preset first.
 */
const BASE_COLOR_PRESETS: Record<string, string> = {
  black: "Black",
  jetblack: "Jet Black",
  white: "White",
  silver: "Silver",
  gold: "Gold",
  blue: "Blue",
  ultramarine: "Blue",
  navy: "Navy",
  red: "Red",
  green: "Green",
  sage: "Green",
  pink: "Pink",
  purple: "Purple",
  violet: "Purple",
  lavender: "Lavender",
  gray: "Gray",
  grey: "Gray",
  graphite: "Graphite",
  charcoal: "Charcoal",
  orange: "Orange",
  apricot: "Orange",
  yellow: "Yellow",
  brown: "Brown",
  beige: "Beige",
  cream: "Cream",
  teal: "Teal",
  mint: "Mint",
  olive: "Olive",
  burgundy: "Burgundy",
  coral: "Coral",
  copper: "Copper",
  titanium: "Titanium",
};

/**
 * The colour name a shopper reads on a product card. Stored values never change:
 * English keeps the maker's name, Arabic gets the preset's Arabic name, or the
 * plain colour inside a marketing name, or the stored text when neither is known.
 */
export function productColorName(value: string, language: "ar" | "en"): string {
  const stored = value.trim();
  if (!stored) return stored;
  const preset = findProductColor(stored);
  // A colour typed in Arabic ("اسود") reads as its preset in either language:
  // "أسود" on the Arabic store and "Black" on the English one.
  if (/[\u0600-\u06ff]/.test(stored)) {
    if (!preset) return stored;
    return language === "ar" ? preset.ar : preset.name;
  }
  if (language !== "ar") return stored;
  if (preset) return preset.ar;
  const words = stored
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  for (const word of [...words].reverse()) {
    const name = BASE_COLOR_PRESETS[word];
    if (name) return findProductColor(name)?.ar ?? stored;
  }
  return stored;
}
