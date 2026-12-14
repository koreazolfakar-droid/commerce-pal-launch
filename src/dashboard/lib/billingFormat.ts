// Amounts on receipts and at the register use Latin digits in both languages:
// they match the keypad, the barcode labels and printed price tags.

// Left-to-right isolate: amounts keep their order inside Arabic sentences.
const LTR = (text: string) => `\u2066${text}\u2069`;

export function formatMoney(value: number, currency = "USD"): string {
  const amount = Number.isFinite(value) ? value : 0;
  const sign = amount < 0 ? "−" : "";
  const absolute = Math.abs(amount);
  if (currency === "USD") {
    return LTR(
      `${sign}$${absolute.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    );
  }
  const decimals = Math.abs(absolute % 1) > 0.0001 ? 2 : 0;
  return LTR(
    `${sign}${absolute.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: 2 })} ${currencyLabel(currency)}`,
  );
}

export function currencyLabel(currency: string): string {
  if (currency === "LBP") return "LL";
  return currency;
}

export function formatNumber(value: number, digits = 0): string {
  return (Number.isFinite(value) ? value : 0).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatDateTime(value: string | null | undefined, lang: "en" | "ar"): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-LB-u-nu-latn" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

/** Parses a typed amount, accepting thousands separators and Arabic digits. */
export function parseAmount(input: string): number {
  const normalized = input
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٫]/g, ".")
    .replace(/[,\s٬]/g, "");
  const value = Number(normalized);
  return Number.isFinite(value) ? value : NaN;
}

export const METHOD_LABELS: Record<string, { en: string; ar: string }> = {
  cash: { en: "Cash", ar: "نقدًا" },
  card: { en: "Card", ar: "بطاقة" },
  whish: { en: "Whish", ar: "Whish" },
  transfer: { en: "Transfer", ar: "تحويل" },
  mixed: { en: "Split", ar: "مقسّم" },
};

export const STATUS_LABELS: Record<string, { en: string; ar: string }> = {
  unpaid: { en: "Unpaid", ar: "غير مدفوعة" },
  partial: { en: "Partly paid", ar: "مدفوعة جزئيًا" },
  paid: { en: "Paid", ar: "مدفوعة" },
  refunded: { en: "Refunded", ar: "مستردّة" },
  void: { en: "Void", ar: "ملغاة" },
};
