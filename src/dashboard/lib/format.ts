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

/** Day only, e.g. "Dec 21, 2026" or "21 ديسمبر 2026", for dense tables. */
export function formatDate(value: string | number | Date, lang: DashboardLanguage | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(dashboardLocale(lang), {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Day and month, e.g. "20 ديسمبر", with the year only when it is not this year. */
export function formatDayMonth(value: string | number | Date, lang: DashboardLanguage | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(dashboardLocale(lang), {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
}

/** Hour and minute, e.g. "02:48 PM". */
export function formatTime(value: string | number | Date, lang: DashboardLanguage | string) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleTimeString(dashboardLocale(lang), { hour: "2-digit", minute: "2-digit" });
}

/** Recent times as "2h ago"; older ones as "Nov 28", with the year when it is not this year. */
export function formatShortTime(
  value: string | number | Date,
  lang: DashboardLanguage | string,
  now = Date.now(),
) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const minutes = Math.max(0, Math.floor((now - date.getTime()) / 60_000));
  if (minutes < 7 * 1440) {
    const relative = new Intl.RelativeTimeFormat(dashboardLocale(lang), {
      numeric: "auto",
      style: "narrow",
    });
    if (minutes < 1) return relative.format(0, "second");
    if (minutes < 60) return relative.format(-minutes, "minute");
    if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), "hour");
    return relative.format(-Math.floor(minutes / 1440), "day");
  }
  return date.toLocaleDateString(dashboardLocale(lang), {
    month: "short",
    day: "numeric",
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
  });
}
