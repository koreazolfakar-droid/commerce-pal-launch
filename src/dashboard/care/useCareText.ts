import { useCallback } from "react";

import { useLanguage } from "@/dashboard/i18n";
import { careArabic } from "./i18n";

/**
 * Care pages translate with their own dictionary first. Short words such as
 * "Delivered" already mean something else elsewhere in the dashboard, and the
 * shared dictionary must not change, so Care does not rely on it for these.
 */
export function useCareText() {
  const { t: dashboardT, lang } = useLanguage();
  const t = useCallback(
    (key: string) => (lang === "ar" ? (careArabic[key] ?? dashboardT(key)) : key),
    [dashboardT, lang],
  );
  return { t, lang };
}
