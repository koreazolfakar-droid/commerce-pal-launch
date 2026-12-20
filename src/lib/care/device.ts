// How the store names a customer's device. Framework-free.

import type { CareDeviceLabel } from "./types.ts";

export function careDeviceName(
  label: CareDeviceLabel | null | undefined,
  lang: "en" | "ar",
): string {
  if (!label) return "";
  if (label.model) return [label.brand, label.model].filter(Boolean).join(" ");
  if (label.custom_name) return label.custom_name;
  const type = lang === "ar" ? label.type_ar : label.type_en;
  const category = lang === "ar" ? label.category_ar : label.category_en;
  return [label.brand, type ?? category].filter(Boolean).join(" ");
}

export function careDate(value: string | null | undefined, lang: "en" | "ar", withTime = false) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-LB-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  }).format(date);
}
