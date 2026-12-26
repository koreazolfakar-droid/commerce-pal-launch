/**
 * Small shopper-facing phrases used on the cart, checkout and product page.
 * Presentation only.
 */

import { brandCountLabel } from "@/lib/brandDirectory";

type SettingsLike = Record<string, unknown> | undefined | null;

/** "منتج واحد", "منتجان", "3 منتجات", "11 منتجاً": the same counts as the brand directory. */
export function productCountLabel(count: number, language: "ar" | "en") {
  return brandCountLabel(count, language);
}

/**
 * How long delivery usually takes. Staff can set the words in the CMS settings
 * (delivery_estimate_ar / delivery_estimate_en); otherwise the store's shipping
 * policy figure is shown: 2–5 business days after the order is confirmed.
 */
export function deliveryEstimate(settings: SettingsLike, language: "ar" | "en") {
  const key = language === "ar" ? "delivery_estimate_ar" : "delivery_estimate_en";
  const configured = settings?.[key];
  if (typeof configured === "string" && configured.trim()) return configured.trim();
  return language === "ar"
    ? "التوصيل عادةً خلال 2–5 أيام عمل"
    : "Delivery usually takes 2–5 business days";
}
