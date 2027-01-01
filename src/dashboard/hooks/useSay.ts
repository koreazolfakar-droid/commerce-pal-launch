import { useLanguage } from "@/dashboard/i18n";
import { localizeMessage } from "@/dashboard/lib/toast";

/** A fixed English line of a tool or a service, in the dashboard's language. */
export function useSay() {
  const { t, lang } = useLanguage();
  return (message: string) => {
    const known = t(message);
    return known === message ? localizeMessage(message, lang) : known;
  };
}
