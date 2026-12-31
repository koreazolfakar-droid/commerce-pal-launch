import { toast as sonner, type ExternalToast } from "sonner";
import type { ReactNode } from "react";
import { failureInArabic, messagePatternsAr, messageTranslationsAr } from "@/dashboard/messageTranslations";

/** A short dashboard message in the language on screen; unknown ones stay as written. */
export function localizeMessage(message: string, lang = document.documentElement.lang) {
  if (lang !== "ar") return message;
  const exact = messageTranslationsAr[message];
  if (exact) return exact;
  for (const [pattern, arabic] of messagePatternsAr) {
    const match = pattern.exec(message);
    if (match) {
      const filled = arabic.replace(/\$(\d)/g, (_, index) => match[Number(index)] ?? "");
      return filled.replace("\u2068\u2069", "").trim();
    }
  }
  return failureInArabic(message) ?? message;
}

const localize = (message: ReactNode) =>
  typeof message === "string" ? localizeMessage(message) : message;

/** Same calls as sonner's `toast`, in the dashboard's language. */
export const toast = {
  success: (message: ReactNode, options?: ExternalToast) =>
    sonner.success(localize(message), options),
  error: (message: ReactNode, options?: ExternalToast) => sonner.error(localize(message), options),
  info: (message: ReactNode, options?: ExternalToast) => sonner.info(localize(message), options),
};
