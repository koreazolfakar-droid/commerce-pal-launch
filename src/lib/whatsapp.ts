import { STORE_CONFIG, STORE_NAME } from "@/lib/storeConfig";

export const WHATSAPP_NUMBER = STORE_CONFIG.whatsappNumber;

interface WhatsAppOrder {
  title: string;
  url: string;
  quantity?: number;
  options?: Array<{ name: string; value: string }>;
  whatsappNumber?: string;
  storeName?: string;
  /** The shopper's store language; the message is written in it. */
  language?: "ar" | "en";
}

function optionLine(options: Array<{ name: string; value: string }>, language: "ar" | "en") {
  const variant = options
    .filter((option) => option.value && option.value !== "Default Title")
    .map((option) => `${option.name}: ${option.value}`)
    .join(", ");
  if (!variant) return "";
  return language === "ar" ? `الخيارات: ${variant}` : `Selected options: ${variant}`;
}

function resolvedWhatsAppNumber(number?: string) {
  const digits = (number ?? "").replace(/\D/g, "");
  return digits || WHATSAPP_NUMBER;
}

export function whatsappUrl(message: string, whatsappNumber?: string) {
  return `https://wa.me/${resolvedWhatsAppNumber(whatsappNumber)}?text=${encodeURIComponent(message)}`;
}

/** "Ask us" on a product page: a question about the product, in the shopper's language. */
export function productWhatsAppUrl({
  title,
  url,
  quantity = 1,
  options = [],
  whatsappNumber,
  storeName = STORE_NAME,
  language = "en",
}: WhatsAppOrder) {
  const ar = language === "ar";
  const lines = [
    ar ? `مرحباً ${storeName}، عندي سؤال عن هذا المنتج:` : `Hello ${storeName}, I have a question about this product:`,
    title,
    optionLine(options, language),
    ar ? `الكمية: ${quantity}` : `Quantity: ${quantity}`,
    url,
  ].filter(Boolean);
  return whatsappUrl(lines.join("\n"), whatsappNumber);
}

/** Out-of-stock products: ask the store when the selected option is back. */
export function productAvailabilityWhatsAppUrl({
  title,
  url,
  options = [],
  whatsappNumber,
  storeName = STORE_NAME,
  language = "en",
}: WhatsAppOrder) {
  const lines = [
    language === "ar"
      ? `مرحباً ${storeName}، هل رجع هذا المنتج متوفراً؟`
      : `Hello ${storeName}, is this product available again?`,
    title,
    optionLine(options, language),
    url,
  ].filter(Boolean);
  return whatsappUrl(lines.join("\n"), whatsappNumber);
}

export const generalWhatsAppUrl = (
  whatsappNumber?: string,
  storeName = STORE_NAME,
) =>
  whatsappUrl(`Hello ${storeName}, I would like help choosing a product.`, whatsappNumber);
