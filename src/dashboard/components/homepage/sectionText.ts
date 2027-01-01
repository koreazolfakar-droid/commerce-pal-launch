import {
  AlignLeft,
  BadgeCheck,
  Box,
  CirclePlay,
  Clock,
  CircleHelp,
  Image,
  LayoutGrid,
  LayoutTemplate,
  Library,
  Loader,
  Mail,
  Megaphone,
  PanelsTopLeft,
  RectangleHorizontal,
  Store,
  Tag,
  Ticket,
  type LucideIcon,
} from "lucide-react";
import {
  isSectionWithinSchedule,
  sectionTypeDescriptions,
  sectionTypeLabels,
  type HomepageSection,
  type SectionType,
} from "@/dashboard/data/homepageSections";

/** The five parts of the store's home page that always exist. */
export const CORE_HOMEPAGE_SECTION_KEYS = new Set([
  "hero",
  "categories",
  "brands",
  "featured_products",
  "trust",
]);

const typesAr: Record<SectionType, [label: string, description: string]> = {
  hero: ["واجهة رئيسية", "أول شي بيشوفو الزبون، مع عنوان وزر."],
  text: ["نص", "عنوان وفقرة وزر."],
  "image-text": ["صورة ونص", "صورة وحدها كلام."],
  banner: ["بنر", "بنر عريض مع صورة."],
  "product-carousel": ["شريط منتجات", "منتجات من الكتالوج بصف واحد."],
  "featured-products": ["منتجات مميزة", "منتجات بتختارها أو بتجي لحالها."],
  collection: ["مجموعة", "منتجات من مجموعة وحدة."],
  "collection-grid": ["شبكة مجموعة", "منتجات المجموعة بشكل شبكة."],
  brands: ["علامات تجارية", "شعارات العلامات التجارية."],
  categories: ["تصنيفات", "التصنيفات كبطاقات."],
  promo: ["قسم ترويجي", "حملة مع عنوان وزر."],
  trust: ["مزايا الخدمة", "ليش الزبون بيوثق فيك."],
  announcement: ["إعلان", "سطر قصير بعرض الصفحة."],
  faq: ["أسئلة شائعة", "أسئلة بتنفتح وبتتسكّر."],
  newsletter: ["نشرة بريدية", "دعوة للاشتراك بالنشرة."],
  video: ["فيديو", "رابط فيديو للحملة."],
  countdown: ["عد تنازلي", "حملة إلها وقت بتخلص فيه."],
  custom: ["محتوى خاص", "نص وصورة وأزرار متل ما بدك."],
};

const coreNames: Record<string, [en: string, ar: string]> = {
  hero: ["Main banners", "البنرات الرئيسية"],
  categories: ["Categories", "لوحات الأقسام"],
  featured_products: ["Best sellers", "الأكثر مبيعاً"],
  brands: ["Brands", "العلامات التجارية"],
  trust: ["Service promises", "مزايا الخدمة"],
};

/** What "Best sellers" is called once its products come from somewhere else. */
const featuredNames: Record<string, [en: string, ar: string]> = {
  newest: ["Newest products", "أحدث المنتجات"],
  manual: ["Chosen products", "منتجات مختارة"],
  collection: ["Products from a collection", "منتجات من مجموعة"],
  brand: ["Products from a brand", "منتجات من علامة"],
  category: ["Products from a category", "منتجات من تصنيف"],
};

export const sectionTypeLabel = (type: SectionType, ar: boolean) =>
  ar ? typesAr[type][0] : sectionTypeLabels[type];
export const sectionTypeDescription = (type: SectionType, ar: boolean) =>
  ar ? typesAr[type][1] : sectionTypeDescriptions[type];

/** Where a products section takes its products from. */
export function productSourceOf(section: HomepageSection) {
  return String(
    section.settings.source ??
      (section.sectionId === "featured_products" ? "best_sellers" : "collection"),
  );
}

/** The collection, brand or category a section takes its products from. */
export function sourceValueOf({ settings }: HomepageSection) {
  const collection = settings.source === "collection" ? settings.collection : undefined;
  return String(collection ?? settings.sourceValue ?? "").trim();
}

/** The products staff chose; older sections keep them in `sourceValue`, as the store reads them. */
export function chosenProductIds(section: HomepageSection) {
  const { manualProductIds, sourceValue } = section.settings;
  if (Array.isArray(manualProductIds))
    return manualProductIds.filter((id): id is string => typeof id === "string");
  if (productSourceOf(section) !== "manual") return [];
  return String(sourceValue ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
}

/**
 * The name on screen. A name that staff typed stays as typed; the name a section
 * was born with (its type, in English) is said in the language of the page.
 */
export function sectionName(section: HomepageSection, ar: boolean) {
  const name = section.name.trim();
  const copy = /^(.*?)((?: copy)+)$/.exec(name);
  const base = copy?.[1] ?? name;
  const bornWith = !base || base === sectionTypeLabels[section.type];
  const core = coreNames[section.sectionId];
  if (core && (bornWith || (ar && !/[\u0600-\u06ff]/.test(base)))) {
    const names =
      (section.sectionId === "featured_products" && featuredNames[productSourceOf(section)]) ||
      core;
    return names[ar ? 1 : 0];
  }
  if (!bornWith) return copy && ar ? `نسخة عن ${base}` : name;
  const label = sectionTypeLabel(section.type, ar);
  return copy ? (ar ? `نسخة عن ${label}` : `${label} copy`) : label;
}

const icons: Record<SectionType, LucideIcon> = {
  hero: Image,
  text: AlignLeft,
  "image-text": LayoutTemplate,
  banner: RectangleHorizontal,
  "product-carousel": Box,
  "featured-products": Box,
  collection: Library,
  "collection-grid": LayoutGrid,
  brands: Store,
  categories: LayoutGrid,
  promo: Ticket,
  trust: BadgeCheck,
  announcement: Megaphone,
  faq: CircleHelp,
  newsletter: Mail,
  video: CirclePlay,
  countdown: Clock,
  custom: PanelsTopLeft,
};
export const sectionIcon = (type: SectionType) => icons[type];
export const DealsIcon = Loader;
export const AdCardsIcon = Tag;

/** The two switches that hide a section ask the store the same thing. */
export const isSectionOn = (section: HomepageSection) =>
  section.enabled && section.showOnStorefront;
/** What the store does with the section today, once it is saved. */
export const isSectionLive = (section: HomepageSection) =>
  section.status === "published" && isSectionOn(section) && isSectionWithinSchedule(section);

/** "3 products" / "3 منتجات": the Arabic counted noun for 1, 2, 3-10 and more. */
export function counted(
  count: number,
  ar: boolean,
  en: [one: string, many: string],
  arabic: [one: string, two: string, few: string, many: string],
) {
  if (!ar) return `${count} ${count === 1 ? en[0] : en[1]}`;
  if (count === 1) return arabic[0];
  if (count === 2) return arabic[1];
  return `${count} ${count >= 3 && count <= 10 ? arabic[2] : arabic[3]}`;
}
export const productCount = (count: number, ar: boolean) =>
  counted(count, ar, ["product", "products"], ["منتج واحد", "منتجين", "منتجات", "منتج"]);

/** "ends in 14 hours": the last visible day is a whole day in UTC. */
export function endsIn(endDate: string, ar: boolean, now = Date.now()) {
  const end = Date.parse(`${endDate}T00:00:00Z`) + 86_400_000;
  const hours = Math.max(1, Math.ceil((end - now) / 3_600_000));
  if (hours < 48)
    return ar
      ? `بتخلص بعد ${counted(hours, true, ["", ""], ["ساعة", "ساعتين", "ساعات", "ساعة"])}`
      : `ends in ${counted(hours, false, ["hour", "hours"], ["", "", "", ""])}`;
  const days = Math.ceil(hours / 24);
  return ar
    ? `بتخلص بعد ${counted(days, true, ["", ""], ["يوم", "يومين", "أيام", "يوم"])}`
    : `ends in ${days} days`;
}

/** What the store really shows of a section today; the rest is only kept with it. */
export function storeUses(section: HomepageSection, part: "text" | "settings") {
  if (section.sectionId === "featured_products") return true;
  if (part === "text") return section.sectionId !== "hero" && section.sectionId !== "trust";
  return section.type === "faq" && !CORE_HOMEPAGE_SECTION_KEYS.has(section.sectionId);
}
