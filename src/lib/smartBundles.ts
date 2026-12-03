import type { StoreProduct } from "@/lib/storeTypes";

type Variant = StoreProduct["node"]["variants"]["edges"][number]["node"];
export type AccessoryMatch = {
  product: StoreProduct;
  variant: Variant;
  kind: "charger" | "cable";
};

const phoneCategories = new Set(["smartphone", "smartphones", "tablet", "tablets"]);
const chargerCategories = new Set(["charger", "chargers", "wall-charger", "wall-chargers"]);
const cableCategories = new Set(["cable", "cables", "charging-cable", "usb-cable"]);

function normalized(value: string) {
  return value.normalize("NFKC").trim().toLowerCase();
}

function spec(product: StoreProduct, labels: string[]) {
  const values = (product.node.specificationGroups ?? [])
    .flatMap((group) => group.rows)
    .filter((row) => labels.includes(normalized(row.label)) ||
      labels.includes(normalized(row.labelAr ?? "")))
    .map((row) => normalized(row.value))
    .filter(Boolean);
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] : "";
}

function usbC(value: string) {
  return /^(?:usb[ -]?c|type[ -]?c|usb type[ -]?c)$/.test(value);
}

function protocols(value: string) {
  const aliases: Record<string, string> = {
    pd: "pd", "usb pd": "pd", "usb power delivery": "pd", "power delivery": "pd",
    pps: "pps", "programmable power supply": "pps",
  };
  return value.split(/[,;/+]/).flatMap((part) => {
    const key = part.trim();
    return Object.hasOwn(aliases, key) ? [aliases[key]] : [];
  });
}

function watts(value: string) {
  const match = /^(\d+(?:\.\d+)?)\s*(?:w|watts?|واط)$/.exec(value);
  return match ? Number(match[1]) : 0;
}

export function isSmartBundleDevice(product: StoreProduct) {
  return phoneCategories.has(normalized(product.node.categorySlug ?? ""));
}

export function rankCompatibleAccessories(
  device: StoreProduct,
  catalog: StoreProduct[],
): AccessoryMatch[] {
  if (!isSmartBundleDevice(device) || device.node.availableForSale === false ||
    !device.node.variants.edges.some(({ node }) => node.availableForSale &&
      (!node.trackInventory || Number(node.stockQuantity) > 0))) return [];
  // Product-level specifications cannot establish compatibility for mixed-model variants.
  if (device.node.variants.edges.length > 1 && device.node.variants.edges.some(({ node }) =>
    !node.selectedOptions.length || node.selectedOptions.some(({ name }) =>
      !/^(?:color|colour|storage|memory|ram|capacity|اللون|لون|السعة|التخزين|الذاكرة)$/i.test(name.trim()),
    ),
  )) return [];
  const port = spec(device, ["charging port", "charging connector", "usb port", "منفذ الشحن"]);
  const power = watts(spec(device, ["wired charging", "charging power", "charging", "قدرة الشحن السلكي", "قدرة الشحن"]));
  const supported = protocols(spec(device, ["charging protocols", "fast-charge standards", "supported standards", "معايير الشحن السريع"]));
  if (!usbC(port) || !power || !supported.length) return [];

  const currency = device.node.priceRange.minVariantPrice.currencyCode;
  const matches: AccessoryMatch[] = [];
  for (const product of catalog) {
    if (product.node.id === device.node.id || product.node.availableForSale === false) continue;
    // Do not infer which wattage or connector a multi-variant accessory represents.
    const variants = product.node.variants.edges;
    if (variants.length !== 1) continue;
    const variant = variants[0].node;
    if (!variant.availableForSale || variant.price.currencyCode !== currency ||
      !Number.isFinite(Number(variant.price.amount)) || Number(variant.price.amount) <= 0 ||
      (variant.trackInventory && !(Number(variant.stockQuantity) > 0))) continue;
    const category = normalized(product.node.categorySlug ?? "");
    if (chargerCategories.has(category)) {
      const output = spec(product, ["output port", "output connector", "ports", "منفذ الإخراج", "المنافذ"]);
      const max = watts(spec(product, ["maximum output", "max output", "output power", "charging power", "power", "أقصى قدرة إخراج", "قدرة الشحن"]));
      const offered = protocols(spec(product, ["charging protocols", "fast-charge standards", "supported standards", "protocols", "معايير الشحن السريع"]));
      if (usbC(output) && max >= power && supported.some((item) => offered.includes(item))) {
        matches.push({ product, variant, kind: "charger" });
      }
    } else if (cableCategories.has(category)) {
      const a = spec(product, ["first connector", "connector a", "الطرف الأول"]);
      const b = spec(product, ["second connector", "connector b", "الطرف الثاني"]);
      const max = watts(spec(product, ["maximum charging power", "max power", "أقصى قدرة شحن"]));
      // Only the explicitly specified USB-C to USB-C power path is supported initially.
      if (usbC(a) && usbC(b) && max >= power) matches.push({ product, variant, kind: "cable" });
    }
  }
  return matches.sort((a, b) => Number(a.variant.price.amount) - Number(b.variant.price.amount) ||
    a.product.node.id.localeCompare(b.product.node.id));
}
