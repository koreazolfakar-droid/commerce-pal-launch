import { useLanguage } from "@/dashboard/i18n";
import { localizeMessage } from "@/dashboard/lib/toast";

/** `t` for words the dashboard shares, `tr` for sentences that only these pages use. */
export function useCollectionText() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  return {
    t,
    lang,
    ar,
    tr: (english: string, arabic: string) => (ar ? arabic : english),
    /** Errors are written in English next to their rule and translated here. */
    message: (text: string) => localizeMessage(text, lang),
    /** "3 products", with the Arabic plural forms. `object` is the form after a verb or noun. */
    products: (count: number, object = false) => {
      if (!ar) return `${count} ${count === 1 ? "product" : "products"}`;
      if (count === 1) return "منتج واحد";
      if (count === 2) return object ? "منتجين" : "منتجان";
      const form = new Intl.PluralRules("ar").select(count);
      return `${count} ${form === "few" ? "منتجات" : form === "many" ? "منتجاً" : "منتج"}`;
    },
  };
}
