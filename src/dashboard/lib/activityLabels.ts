type Lang = "en" | "ar";

const ACTIONS: Record<string, readonly [string, string]> = {
  insert: ["Added", "إضافة"],
  create: ["Added", "إضافة"],
  update: ["Updated", "تعديل"],
  delete: ["Deleted", "حذف"],
  publish: ["Published", "نشر"],
  category_normalized: ["Category renamed", "توحيد اسم التصنيف"],
  category_merged: ["Categories merged", "دمج تصنيفات"],
  delivery_fee_deleted: ["Delivery fee deleted", "حذف رسم توصيل"],
};

const ENTITIES: Record<string, readonly [string, string]> = {
  product: ["product", "منتج"],
  variant: ["variant", "نسخة منتج"],
  store_category: ["category", "تصنيف"],
};

const COMPLETE = new Set(["category_normalized", "category_merged", "delivery_fee_deleted"]);

/** "update" + "product" → "Updated product". Codes without a label are shown as stored. */
export function activityLabel(action: string, entity: string, lang: Lang) {
  const index = lang === "ar" ? 1 : 0;
  const code = action.toLowerCase();
  const actionText = ACTIONS[code]?.[index] ?? action;
  if (COMPLETE.has(code) || !entity) return actionText;
  return `${actionText} ${ENTITIES[entity.toLowerCase()]?.[index] ?? entity}`;
}

const ROLES: Record<string, string> = {
  admin: "مسؤول",
  editor: "محرر",
  staff: "موظف",
  viewer: "مشاهد",
};

/** "admin · MFA enrolled" as the staff list writes it, in Arabic. */
export function staffDetailLabel(detail: string, lang: Lang) {
  if (lang !== "ar") return detail;
  const [role, mfa] = detail.split(" · ");
  const mfaText =
    mfa === "MFA enrolled"
      ? "التحقق بخطوتين مفعّل"
      : mfa === "MFA not enrolled"
        ? "التحقق بخطوتين غير مفعّل"
        : mfa;
  return [ROLES[role] ?? role, mfaText].filter(Boolean).join(" · ");
}
