/**
 * Turns low-level save failures into words a merchant can act on.
 * Unknown messages pass through unchanged so nothing is hidden.
 */
export type FriendlySaveError = { message: string; field?: "sku" | "barcode" };

export function friendlyProductSaveError(message: string, ar: boolean): FriendlySaveError {
  const text = message.toLowerCase();
  const duplicate = /duplicate key|unique constraint|already exists|23505/.test(text);
  if (duplicate && /sku/.test(text)) {
    return {
      field: "sku",
      message: ar
        ? "هالـ SKU مستعمل لمنتج تاني. غيّره أو فضّيه وجرّب تحفظ."
        : "This SKU is already used by another product. Change it or leave it empty, then save again.",
    };
  }
  if (duplicate && /barcode/.test(text)) {
    return {
      field: "barcode",
      message: ar
        ? "هالباركود مستعمل لمنتج تاني. تأكد منه وجرّب تحفظ."
        : "This barcode is already used by another product. Check it, then save again.",
    };
  }
  if (duplicate && /slug|handle/.test(text)) {
    return {
      message: ar
        ? "رابط المنتج مستعمل لمنتج تاني. غيّر رابط المنتج من قسم SEO وجرّب تحفظ."
        : "This product URL is already used. Change the URL handle in SEO, then save again.",
    };
  }
  if (
    /jwt expired|invalid jwt|refresh token|session (has )?expired|authentication is required/.test(
      text,
    )
  ) {
    return {
      message: ar
        ? "انتهت جلستك. سجّل دخول بتبويب تاني ورجاع احفظ؛ تعديلاتك لسا موجودة بهالصفحة."
        : "Your session expired. Sign in again in another tab, then save; your changes are still on this page.",
    };
  }
  if (/failed to fetch|networkerror|network request failed|load failed/.test(text)) {
    return {
      message: ar
        ? "ما في اتصال بالإنترنت. تأكد من الاتصال وجرّب تحفظ مرة تانية."
        : "No connection. Check your internet and save again.",
    };
  }
  return { message };
}
