import {
  BadgePercent,
  BatteryCharging,
  Cable,
  Camera,
  Gamepad2,
  Headphones,
  Keyboard,
  Laptop,
  LayoutGrid,
  Monitor,
  Mouse,
  Package,
  Smartphone,
  Speaker,
  Tablet,
  Tag,
  Watch,
  type LucideIcon,
} from "lucide-react";

export const categoryIconMap: Record<string, LucideIcon> = {
  Smartphone,
  Tablet,
  Watch,
  Headphones,
  BatteryCharging,
  Cable,
  Gamepad2,
  Laptop,
  Mouse,
  Keyboard,
  Monitor,
  Speaker,
  Camera,
  Tag,
  Package,
  LayoutGrid,
  BadgePercent,
};

export const categoryIconOptions = Object.keys(categoryIconMap);

const ARABIC_NAMES: Record<string, string> = {
  Smartphone: "هاتف",
  Tablet: "تابلت",
  Watch: "ساعة",
  Headphones: "سماعات",
  BatteryCharging: "شحن",
  Cable: "كابل",
  Gamepad2: "ألعاب",
  Laptop: "لابتوب",
  Mouse: "ماوس",
  Keyboard: "لوحة مفاتيح",
  Monitor: "شاشة",
  Speaker: "سبيكر",
  Camera: "كاميرا",
  Tag: "بطاقة سعر",
  Package: "علبة",
  LayoutGrid: "كل الأنواع",
  BadgePercent: "عروض",
};

/** What the picture shows, for the tooltip and screen readers. */
export function categoryIconName(icon: string, ar: boolean) {
  return ar ? (ARABIC_NAMES[icon] ?? icon) : icon;
}
