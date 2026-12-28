/**
 * Turns low-level save failures into words a merchant can act on.
 * Unknown messages pass through unchanged so nothing is hidden.
 */
export type FriendlySaveError = {
  message: string;
  field?: "sku" | "barcode";
  /** Where the problem is solved, when that is another page. */
  link?: "receiving";
};

/** Stock and received devices of a product with IMEI tracking; null when unknown. */
export type SerialStockCount = { stock: number; devices: number | null };

/** Names a kind field for an error message; the form passes one built from src/lib/productKinds.ts. */
export type KindFieldNamer = (
  kindId: string,
  key: string,
) => { fieldEn: string; fieldAr: string; kindEn: string; kindAr: string };

const plainNames: KindFieldNamer = (kindId, key) => ({
  fieldEn: key,
  fieldAr: key,
  kindEn: kindId,
  kindAr: kindId,
});

/** The database refused a stock number that does not match the received devices. */
export function isSerialStockError(message: string) {
  return /serialized stock must match received devices/i.test(message);
}

export function friendlyProductSaveError(
  message: string,
  ar: boolean,
  nameKindField: KindFieldNamer = plainNames,
  serialStock?: SerialStockCount,
): FriendlySaveError {
  const text = message.toLowerCase();
  // private.check_serial_variant_stock and private.guard_serial_stock_changes.
  if (isSerialStockError(message)) {
    const counts = serialStock && serialStock.devices !== null && serialStock.devices !== serialStock.stock
      ? ar
        ? `المخزون ${serialStock.stock}، بس الأجهزة المستلمة ${serialStock.devices}. `
        : `Stock is ${serialStock.stock}, but ${serialStock.devices} devices are received. `
      : "";
    return {
      link: "receiving",
      message: ar
        ? `${counts}مع تتبّع IMEI لازم كل قطعة بالمخزون تكون مسجّلة بالاستلام. سجّل الأجهزة هونيك وجرّب تحفظ.`
        : `${counts}With IMEI tracking, every unit in stock must be recorded in Receiving. Record the devices there, then save again.`,
    };
  }
  if (/serial tracking cannot be disabled/.test(text)) {
    return {
      message: ar
        ? "ما فيك توقّف تتبّع IMEI وفي أجهزة بالمخزون أو محجوزة لطلب."
        : "IMEI tracking stays on while devices are in stock or set aside for an order.",
    };
  }
  // Messages from private.validate_store_product_attributes (the server copy of
  // src/lib/productKinds.ts).
  const attribute =
    /product attribute (\S+) (is required|is not allowed|has an unknown option|is too long|must be text|is empty)(?: for kind (\S+))?/.exec(
      message,
    );
  if (attribute) {
    const [, key, problem, kindId = ""] = attribute;
    const labels = nameKindField(kindId, key);
    if (problem === "is required") {
      return {
        message: ar
          ? `${labels.fieldAr} مطلوب لـ${labels.kindAr}.`
          : `${labels.fieldEn} is required for ${labels.kindEn}.`,
      };
    }
    if (problem === "is not allowed") {
      return {
        message: ar
          ? `${labels.fieldAr} مش من حقول ${labels.kindAr}.`
          : `${labels.fieldEn} is not a field of ${labels.kindEn}.`,
      };
    }
    if (problem === "has an unknown option") {
      return {
        message: ar
          ? `اختر ${labels.fieldAr} من القائمة.`
          : `Choose ${labels.fieldEn} from the list.`,
      };
    }
    return {
      message: ar
        ? `صحّح ${labels.fieldAr} وجرّب تحفظ.`
        : `Check ${labels.fieldEn}, then save again.`,
    };
  }
  if (/unknown product kind/.test(text)) {
    return {
      message: ar
        ? "النوع المختار مش معروف. اختر نوع من القائمة."
        : "Unknown kind. Choose one from the list.",
    };
  }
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
