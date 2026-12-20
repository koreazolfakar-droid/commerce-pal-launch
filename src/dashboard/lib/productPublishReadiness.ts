/**
 * Read-only publish preflight. Conditions in the "blocker" group mirror the
 * existing editor validation; optional merchandising tips do not add new gates.
 */
export type ProductReviewIssue = {
  id: string;
  kind: "blocker" | "recommendation";
  sectionId: string;
  fieldKey?: string;
  specKey?: string;
  titleEn: string;
  titleAr: string;
  detailEn: string;
  detailAr: string;
};
export type ProductReviewInput = {
  validationErrors: Partial<Record<
    "title" | "price" | "stock" | "compareAt" | "productType" |
    "tags" | "titleAr" | "descriptionAr", string
  >>;
  invalidSpecifications: { key: string; label: string; labelAr?: string; message: string }[];
  /**
   * Fields of the chosen kind (src/lib/productKinds.ts) that are missing or
   * wrong. Omitted when the kind has no fields.
   */
  kindFields?: {
    total: number;
    invalid: { key: string; label: string; labelAr: string; message: string; messageAr: string }[];
  };
  /**
   * Package problems of a digital service, the same ones that stop its save,
   * so the review never says "ready" while publishing would be refused.
   */
  servicePackages?: {
    /** "empty" when no package exists. */
    listIssue: "empty" | "too_many" | null;
    invalid: { index: number; field: string; message: string; messageAr: string }[];
  };
  /**
   * Digital services have no barcode, and the storefront falls back to the
   * title when SEO is empty, so neither gets a tip for them.
   */
  isService?: boolean;
  isNew: boolean;
  hasPublishImage: boolean;
  hasAnyImage: boolean;
  /**
   * Where the publish image comes from. Services (Alfa, Touch) have no photo
   * panel: their first package image becomes the product image, so the
   * missing-image blocker points at the packages instead.
   */
  publishImageSource?: "product" | "package";
  description: string;
  brandId: string;
  /** False for types without a brand (Alfa, Touch recharge): no brand tip. */
  brandApplies?: boolean;
  categoryId: string;
  /**
   * The chosen category is switched off in the store. The product still lists
   * in search and All products, but not under the category, so it is a tip.
   */
  categoryHidden?: boolean;
  sku: string;
  barcode: string;
  seoTitle: string;
  seoDescription: string;
  stock: string;
  specificationFields: number;
  filledSpecifications: number;
};
export type ProductReviewResult = {
  blockers: ProductReviewIssue[];
  recommendations: ProductReviewIssue[];
  checksPassed: number;
  checksTotal: number;
  canPublish: boolean;
};

const FIELD_META: Record<
  keyof ProductReviewInput["validationErrors"],
  { sectionId: string; titleEn: string; titleAr: string }
> = {
  title: { sectionId: "product-information", titleEn: "Product name", titleAr: "اسم المنتج" },
  price: { sectionId: "product-pricing", titleEn: "Selling price", titleAr: "سعر البيع" },
  stock: { sectionId: "product-inventory", titleEn: "Inventory quantity", titleAr: "كمية المخزون" },
  compareAt: { sectionId: "product-pricing", titleEn: "Compare-at price", titleAr: "سعر المقارنة" },
  productType: { sectionId: "product-organization", titleEn: "Product type", titleAr: "نوع المنتج" },
  tags: { sectionId: "product-organization", titleEn: "Product tags", titleAr: "وسوم المنتج" },
  titleAr: { sectionId: "product-information", titleEn: "Arabic title", titleAr: "اسم المنتج بالعربية" },
  descriptionAr: { sectionId: "product-information", titleEn: "Arabic description", titleAr: "وصف المنتج بالعربية" },
};

export function buildProductPublishReadiness(input: ProductReviewInput): ProductReviewResult {
  const blockers: ProductReviewIssue[] = [];
  const recommendations: ProductReviewIssue[] = [];
  const addTip = (
    id: string, sectionId: string, titleEn: string, titleAr: string,
    detailEn: string, detailAr: string,
  ) => recommendations.push({
    id, kind: "recommendation", sectionId, titleEn, titleAr, detailEn, detailAr,
  });

  for (const [key, message] of Object.entries(input.validationErrors)) {
    if (!message) continue;
    const meta = FIELD_META[key as keyof typeof FIELD_META];
    if (!meta) continue;
    blockers.push({
      id: "invalid-" + key, kind: "blocker", sectionId: meta.sectionId,
      fieldKey: key, titleEn: meta.titleEn, titleAr: meta.titleAr,
      detailEn: message,
      detailAr: "صحّح هذه الخانة قبل النشر. " + (
        key === "title" ? "اكتب اسماً واضحاً للمنتج." :
        key === "price" ? "يجب أن يكون السعر رقماً أكبر من صفر." :
        key === "stock" ? "اكتب كمية صحيحة لا تقل عن صفر." :
        key === "compareAt" ? "تأكد أن سعر المقارنة ليس أقل من سعر البيع." :
        "راجع طول النص أو تنسيقه."
      ),
    });
  }
  if (input.isNew && !input.hasPublishImage) {
    blockers.push(input.publishImageSource === "package" ? {
      id: "missing-image", kind: "blocker", sectionId: "product-variants",
      titleEn: "Package image", titleAr: "صورة الباقة",
      detailEn: "Add an image to at least one package. The first package image becomes the service image.",
      detailAr: "أضف صورة لباقة واحدة على الأقل. أول صورة باقة بتصير صورة الخدمة.",
    } : {
      id: "missing-image", kind: "blocker", sectionId: "product-media",
      titleEn: "Product photo", titleAr: "صورة المنتج",
      detailEn: "New products need at least one queued image before publishing.",
      detailAr: "أضف صورة واحدة على الأقل للمنتج الجديد قبل النشر.",
    });
  }
  for (const field of input.invalidSpecifications) {
    blockers.push({
      id: "invalid-spec-" + field.key, kind: "blocker",
      sectionId: "product-specifications", specKey: field.key,
      titleEn: field.label, titleAr: field.labelAr || field.label,
      detailEn: field.message,
      detailAr: "تحقق من تنسيق القيمة ووحدة القياس.",
    });
  }

  const packages = input.servicePackages;
  if (packages?.listIssue) blockers.push({
    id: "packages-" + packages.listIssue, kind: "blocker", sectionId: "product-variants",
    titleEn: "Packages", titleAr: "الباقات",
    detailEn: packages.listIssue === "empty" ? "Add at least one package." : "Remove packages to stay within the limit.",
    detailAr: packages.listIssue === "empty" ? "زيد باقة وحدة على الأقل." : "شيل باقات لتضل ضمن الحد.",
  });
  // Report every invalid field, not merely the first error in each package.
  // Each blocker carries a stable selector so the review can focus its exact input.
  const packageFieldLabels: Record<string, { en: string; ar: string }> = {
    label: { en: "Name", ar: "الاسم" },
    group: { en: "Tab", ar: "التبويب" },
    price: { en: "Price", ar: "السعر" },
    compareAt: { en: "Compare-at price", ar: "السعر قبل الخصم" },
  };
  for (const issue of packages?.invalid ?? []) {
    const fieldLabel = packageFieldLabels[issue.field] ?? { en: issue.field, ar: issue.field };
    blockers.push({
      id: `package-${issue.index}-${issue.field}`,
      kind: "blocker",
      sectionId: "product-variants",
      fieldKey: `package:${issue.index}:${issue.field}`,
      titleEn: `Package ${issue.index + 1} · ${fieldLabel.en}`,
      titleAr: `الباقة ${issue.index + 1} · ${fieldLabel.ar}`,
      detailEn: issue.message,
      detailAr: issue.messageAr,
    });
  }

  for (const field of input.kindFields?.invalid ?? []) {
    blockers.push({
      id: "invalid-attribute-" + field.key, kind: "blocker",
      sectionId: "product-kind", fieldKey: "attribute:" + field.key,
      titleEn: field.label, titleAr: field.labelAr,
      detailEn: field.message, detailAr: field.messageAr,
    });
  }

  if (!input.description.trim()) addTip(
    "description", "product-information", "Product description", "وصف المنتج",
    "A short verified description helps shoppers understand the product.",
    "أضف وصفاً مختصراً ودقيقاً ليساعد الزبون على فهم المنتج.",
  );
  if (!input.categoryId) addTip(
    "category", "product-information", "Category", "التصنيف",
    "Choose the matching category to show the right specifications.",
    "اختر التصنيف الصحيح لعرض المواصفات المناسبة.",
  );
  if (input.categoryId && input.categoryHidden) addTip(
    "category-hidden", "product-information", "Hidden category", "فئة مخفية",
    "This category is hidden from the store, so the product won't show under it. Show the category in the store from the type picker or Categories.",
    "هالفئة مخفية عن المتجر، فالمنتج ما بيطلع تحتها. أظهر الفئة بالمتجر من اختيار النوع أو من صفحة الفئات.",
  );
  if (input.brandApplies !== false && !input.brandId) addTip(
    "brand", "product-information", "Brand", "العلامة التجارية",
    "Select the official brand when available.", "اختر العلامة الرسمية إذا كانت متوفرة.",
  );
  if (!input.sku.trim()) addTip(
    "sku", "product-inventory", "SKU", "رمز المخزون SKU",
    "An internal product code helps identify the right item.",
    "رمز داخلي يسهّل تمييز المنتج وتتبع المخزون.",
  );
  if (!input.isService && !input.barcode.trim()) addTip(
    "barcode", "product-inventory", "Barcode", "الباركود",
    "Enter the exact barcode if the manufacturer supplies one; do not invent it.",
    "أدخل الباركود الحقيقي إذا كان متوفراً، ولا تستخدم رقماً افتراضياً.",
  );
  if (!input.hasAnyImage && !input.isNew) {
    if (input.publishImageSource === "package") addTip(
      "image", "product-variants", "Package image", "صورة الباقة",
      "Add an image to a package. The first package image is the service image.",
      "أضف صورة لباقة. أول صورة باقة هي صورة الخدمة.",
    );
    else addTip(
      "image", "product-media", "Product image", "صورة المنتج",
      "An image is strongly recommended for an existing product.",
      "يُنصح بإضافة صورة للمنتج المحفوظ.",
    );
  }
  if (input.specificationFields > 0 && input.filledSpecifications === 0) addTip(
    "specifications", "product-specifications", "Technical specifications", "المواصفات التقنية",
    "Add verified facts from the product's exact model.",
    "أدخل المواصفات المؤكدة للموديل نفسه.",
  );
  if (!input.isService && (!input.seoTitle.trim() || !input.seoDescription.trim())) addTip(
    "seo", "product-seo", "Search appearance", "ظهور المنتج في البحث",
    "A descriptive SEO title and description can improve how the listing appears.",
    "أضف عنوان SEO ووصفاً مختصراً لتحسين طريقة ظهور المنتج في البحث.",
  );
  if (Number(input.stock) === 0 && !input.validationErrors.stock) addTip(
    "zero-stock", "product-inventory", "Out-of-stock item", "المنتج غير متوفر",
    "The item may be published as out of stock. Verify this is intentional.",
    "يمكن نشر المنتج بكمية صفر؛ تأكد أن ذلك مقصود.",
  );

  const coreKeys: (keyof ProductReviewInput["validationErrors"])[] = ["title", "price", "stock"];
  const extraValidation = (Object.keys(FIELD_META) as (keyof ProductReviewInput["validationErrors"])[])
    .filter((key) => !coreKeys.includes(key) && Boolean(input.validationErrors[key]));
  const checksTotal = coreKeys.length + extraValidation.length +
    Number(input.isNew) + Number(input.specificationFields > 0) +
    Number(Boolean(input.kindFields?.total)) + Number(Boolean(packages));
  const checksPassed = coreKeys.filter((key) => !input.validationErrors[key]).length +
    Number(input.isNew && input.hasPublishImage) +
    Number(input.specificationFields > 0 && input.invalidSpecifications.length === 0) +
    Number(Boolean(input.kindFields?.total) && !input.kindFields?.invalid.length) +
    Number(Boolean(packages) && !packages?.listIssue && !packages?.invalid.length);

  return {
    blockers, recommendations, checksPassed, checksTotal,
    canPublish: blockers.length === 0,
  };
}
