import { careCopy } from "@/lib/care/copy";
import { useLanguage } from "@/lib/i18n";

/** Care text in the shopper's language, plus whether the page is Arabic. */
export function useCareCopy() {
  const { language } = useLanguage();
  const ar = language === "ar";
  return { copy: careCopy(ar ? "ar" : "en"), ar };
}
