/**
 * One place for how the dashboard writes numbers, money and dates.
 *
 * Arabic screens use Arabic month names with Western digits and the usual
 * 1,234.50 separators, the way Lebanese shops write prices and dates
 * ("21 ديسمبر 2026"). Before, some pages used Eastern Arabic digits and
 * others Western digits, so the same total looked different between pages.
 *
 * Money is always written "$1,149.00". Formatting USD with an Arabic locale
 * gives "US$" after the number, which right-to-left layout turns into "$US".
 */
export type DashboardLanguage = "en" | "ar";

/** Locale for dates, times and plain numbers. */
export function dashboardLocale(lang: DashboardLanguage | string) {
  return lang === "ar" ? "ar-u-nu-latn" : "en-US";
}

/** Locale for currency amounts, in both languages. */
export const MONEY_LOCALE = "en-US";

export function formatMoney(
  value: number,
  currency = "USD",
  options: Omit<Intl.NumberFormatOptions, "style" | "currency"> = {},
) {
  try {
    return new Intl.NumberFormat(MONEY_LOCALE, {
      style: "currency",
      currency: currency || "USD",
      ...options,
    }).format(value);
  } catch {
    return `${currency || "USD"} ${value.toFixed(2)}`;
  }
}

/** Date and time, e.g. "Dec 21, 2026, 08:00 PM" or "21 ديسمبر 2026، 08:00 م". */
export function formatDateTime(value: string | number | Date, lang: DashboardLanguage | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString(dashboardLocale(lang), {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
