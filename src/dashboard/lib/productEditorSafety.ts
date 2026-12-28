import type { DashboardProduct } from "@/dashboard/data/catalog";

/**
 * Decisions that keep the product editor from hiding, overwriting or misreporting
 * a product. Pure, so they are tested without the page
 * (e2e/dashboard-product-editor-safety.test.mjs).
 */
type Status = DashboardProduct["status"];

export type ProductSaveAction = "save" | "save-draft" | "publish";

/** The buttons for a product, from its saved status and the one picked in the form. */
export function productSaveActions(
  saved: Status | null,
  selected: Status,
): { secondary: ProductSaveAction | null; primary: ProductSaveAction; canHide: boolean } {
  const canHide = saved === "Active";
  // A status picked by hand is applied by the one save button.
  if (saved === "Active" || (saved && selected !== saved)) {
    return { secondary: null, primary: "save", canHide };
  }
  return { secondary: saved === "Archived" ? "save" : "save-draft", primary: "publish", canHide };
}

/** True when the change takes a published product out of the store. */
export function leavesStore(saved: Status | null | undefined, next: Status) {
  return saved === "Active" && next !== "Active";
}

export type ProductSaveState = "saving" | "error" | "unsaved" | "saved" | "not-saved";

export function productSaveState({
  saving,
  failed,
  dirty,
  savedAt,
}: {
  saving: boolean;
  /** The last save attempt did not finish. */
  failed: boolean;
  dirty: boolean;
  savedAt: string | null;
}): ProductSaveState {
  if (saving) return "saving";
  if (dirty) return failed ? "error" : "unsaved";
  return savedAt ? "saved" : "not-saved";
}

/** Fields named in the "someone else changed this product" dialog. */
export const PRODUCT_CONFLICT_LABELS = {
  title: { en: "Title", ar: "اسم المنتج" },
  description: { en: "Description", ar: "الوصف" },
  status: { en: "Status", ar: "الحالة" },
  price: { en: "Price", ar: "السعر" },
  compareAt: { en: "Compare-at price", ar: "السعر قبل الخصم" },
  sku: { en: "SKU", ar: "SKU" },
  barcode: { en: "Barcode", ar: "الباركود" },
  image: { en: "Main image", ar: "الصورة الرئيسية" },
  brand: { en: "Brand", ar: "الماركة" },
  category: { en: "Category", ar: "الفئة" },
  seo: { en: "Search appearance", ar: "الظهور بالبحث" },
  link: { en: "Product link", ar: "رابط المنتج" },
  specifications: { en: "Specifications", ar: "المواصفات" },
  translations: { en: "Arabic text", ar: "النص العربي" },
  organization: { en: "Type label and tags", ar: "تسمية النوع والوسوم" },
  details: { en: "Condition, warranty and dimensions", ar: "الحالة والكفالة والأبعاد" },
  cost: { en: "Unit cost", ar: "تكلفة الوحدة" },
  serialTracking: { en: "IMEI tracking", ar: "تتبّع IMEI" },
  typeFields: { en: "Fields of the product type", ar: "خانات نوع المنتج" },
  collections: { en: "Collections", ar: "المجموعات" },
} as const;
export type ProductConflictField = keyof typeof PRODUCT_CONFLICT_LABELS;

/** One text for equal values: key order, outer spaces and empty entries do not count. */
function canonical(value: unknown): string {
  const clean = (entry: unknown): unknown => {
    if (typeof entry === "string") return entry.trim() || undefined;
    if (entry === null || entry === undefined) return undefined;
    if (Array.isArray(entry))
      return entry.length ? entry.map((item) => clean(item) ?? null) : undefined;
    if (typeof entry === "object") {
      const pairs = Object.entries(entry)
        .map(([key, item]) => [key, clean(item)] as const)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1));
      return pairs.length ? Object.fromEntries(pairs) : undefined;
    }
    return entry;
  };
  return JSON.stringify(clean(value)) ?? "";
}

/**
 * What changed on the server since the editor last knew the product. Stock is
 * left out: sales move it, and the save keeps or checks it by itself.
 */
export function productConflictFields(
  known: DashboardProduct,
  latest: DashboardProduct,
  knownCollections: readonly string[],
  latestCollections: readonly string[],
): ProductConflictField[] {
  const values = (product: DashboardProduct, collections: readonly string[]) => {
    const compared: Partial<Record<ProductConflictField, unknown>> = {
      title: product.name,
      description: product.description,
      status: product.status,
      image: product.image,
      brand: product.brandId,
      category: product.categoryId,
      seo: [product.seoTitle, product.seoDescription],
      link: product.handle,
      specifications: product.specifications,
      translations: [product.organization?.titleAr, product.organization?.descriptionAr],
      organization: [
        product.organization?.productType,
        [...(product.organization?.tags ?? [])].sort(),
      ],
      details: product.catalogDetails,
      cost: product.expectedCost,
      serialTracking: product.serialTracking ?? false,
      typeFields: product.attributes,
      collections: [...collections].sort(),
    };
    // With several variants these belong to the variant manager, not this form.
    if (latest.variantCount <= 1) {
      compared.price = product.price;
      compared.compareAt = product.compareAt;
      compared.sku = product.sku;
      compared.barcode = product.barcode;
    }
    return compared;
  };
  const before = values(known, knownCollections);
  const after = values(latest, latestCollections);
  return (Object.keys(PRODUCT_CONFLICT_LABELS) as ProductConflictField[]).filter(
    (field) => canonical(before[field]) !== canonical(after[field]),
  );
}
