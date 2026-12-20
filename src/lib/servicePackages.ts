import type {
  DashboardProductVariant,
  DashboardProductVariantInput,
} from "@/dashboard/data/productManagement";
import type { StoreProductNode } from "@/lib/storeTypes";

/**
 * Digital services (recharge cards, internet bundles, subscriptions, gift cards)
 * sell packages instead of colours and storage. Each package is an ordinary
 * product variant, so prices, cart lines and orders keep working unchanged:
 *
 * - options.Package is the line the customer reads ("30 Days + $1 Credit").
 * - options.Group, when set, puts the package under a tab ("Prepaid vouchers").
 * - price / compare_at_price / image_url are the variant's own columns.
 * - An unavailable package stays active with tracked stock 0, so the storefront
 *   shows it as sold out. A removed package is deactivated, never deleted,
 *   so past orders keep pointing at it.
 */
export const SERVICE_PACKAGE_OPTION = "Package";
export const SERVICE_PACKAGE_GROUP_OPTION = "Group";
export const SERVICE_PACKAGE_LIMIT = 60;
export const SERVICE_PACKAGE_LABEL_MAX = 120;
export const SERVICE_PACKAGE_GROUP_MAX = 60;
export const SERVICE_PACKAGE_PRICE_MAX = 100000;

export type ServicePackageDraft = {
  /** Stable client key, also used for pending image uploads. */
  key: string;
  variantId?: string;
  label: string;
  group: string;
  price: string;
  compareAt: string;
  available: boolean;
  imageUrl: string;
};

export type ServicePackageField = "label" | "group" | "price" | "compareAt";
export type ServicePackageIssueCode =
  | "required"
  | "too_long"
  | "invalid"
  | "duplicate"
  | "compare_at_not_higher";

export type ServicePackageIssue = {
  key: string;
  field: ServicePackageField;
  code: ServicePackageIssueCode;
};

export type ServicePackageValidation = {
  valid: boolean;
  /** "empty" when there is no package, "too_many" above SERVICE_PACKAGE_LIMIT. */
  listIssue: "empty" | "too_many" | null;
  issues: ServicePackageIssue[];
};

type VariantInput = DashboardProductVariantInput;
type ExistingVariant = Pick<
  DashboardProductVariant,
  | "id"
  | "title"
  | "sku"
  | "barcode"
  | "price"
  | "compareAt"
  | "stock"
  | "trackInventory"
  | "allowBackorder"
  | "options"
  | "imageUrl"
  | "sortOrder"
  | "isActive"
>;

export type ServicePackageSyncPlan = {
  updates: Array<{ key: string; id: string; input: VariantInput }>;
  creates: Array<{ key: string; input: VariantInput }>;
  deactivate: Array<{ id: string; input: VariantInput }>;
};

/** Collapses whitespace so "30  Days" and "30 Days" are the same package. */
export function cleanPackageText(value: string) {
  return value.normalize("NFKC").trim().replace(/\s+/g, " ");
}

/** Accepts Arabic-Indic digits and the Arabic decimal separator. */
export function parsePackagePrice(value: string): number | null {
  const latin = value
    .trim()
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, ".")
    .replace(/^\$/, "");
  if (!/^\d+(?:\.\d{1,2})?$/.test(latin)) return null;
  const amount = Number(latin);
  return Number.isFinite(amount) ? amount : null;
}

function optionValue(options: Record<string, unknown> | undefined, name: string) {
  if (!options) return "";
  const wanted = name.toLowerCase();
  for (const [key, value] of Object.entries(options)) {
    if (key.trim().toLowerCase() === wanted && ["string", "number"].includes(typeof value)) {
      return cleanPackageText(String(value));
    }
  }
  return "";
}

export function isServicePackageVariant(variant: { options?: Record<string, unknown> }) {
  return optionValue(variant.options, SERVICE_PACKAGE_OPTION) !== "";
}

function packageAvailable(variant: Pick<ExistingVariant, "trackInventory" | "allowBackorder" | "stock">) {
  return !variant.trackInventory || variant.allowBackorder || variant.stock > 0;
}

let draftCounter = 0;
export function newServicePackageKey() {
  draftCounter += 1;
  return `package-${Date.now().toString(36)}-${draftCounter}`;
}

export function emptyServicePackage(group = "", price = ""): ServicePackageDraft {
  return {
    key: newServicePackageKey(),
    label: "",
    group,
    price,
    compareAt: "",
    available: true,
    imageUrl: "",
  };
}

/** Active package variants in their storefront order, ready for the editor. */
export function servicePackagesFromVariants(variants: readonly ExistingVariant[]): ServicePackageDraft[] {
  return variants
    .filter((variant) => variant.isActive && isServicePackageVariant(variant))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((variant) => ({
      key: `variant-${variant.id}`,
      variantId: variant.id,
      label: optionValue(variant.options, SERVICE_PACKAGE_OPTION),
      group: optionValue(variant.options, SERVICE_PACKAGE_GROUP_OPTION),
      price: String(variant.price),
      compareAt: variant.compareAt == null ? "" : String(variant.compareAt),
      available: packageAvailable(variant),
      imageUrl: variant.imageUrl,
    }));
}

export function validateServicePackages(drafts: readonly ServicePackageDraft[]): ServicePackageValidation {
  const issues: ServicePackageIssue[] = [];
  const seen = new Map<string, string>();
  for (const draft of drafts) {
    const label = cleanPackageText(draft.label);
    const group = cleanPackageText(draft.group);
    if (!label) issues.push({ key: draft.key, field: "label", code: "required" });
    else if (label.length > SERVICE_PACKAGE_LABEL_MAX) {
      issues.push({ key: draft.key, field: "label", code: "too_long" });
    }
    if (group.length > SERVICE_PACKAGE_GROUP_MAX) {
      issues.push({ key: draft.key, field: "group", code: "too_long" });
    }
    if (label) {
      const identity = `${group.toLowerCase()}\u0000${label.toLowerCase()}`;
      if (seen.has(identity)) issues.push({ key: draft.key, field: "label", code: "duplicate" });
      else seen.set(identity, draft.key);
    }

    const price = parsePackagePrice(draft.price);
    if (!draft.price.trim()) issues.push({ key: draft.key, field: "price", code: "required" });
    else if (price == null || price <= 0 || price > SERVICE_PACKAGE_PRICE_MAX) {
      issues.push({ key: draft.key, field: "price", code: "invalid" });
    }
    if (draft.compareAt.trim()) {
      const compareAt = parsePackagePrice(draft.compareAt);
      if (compareAt == null || compareAt > SERVICE_PACKAGE_PRICE_MAX) {
        issues.push({ key: draft.key, field: "compareAt", code: "invalid" });
      } else if (price != null && compareAt <= price) {
        issues.push({ key: draft.key, field: "compareAt", code: "compare_at_not_higher" });
      }
    }
  }
  const listIssue =
    drafts.length === 0 ? "empty" : drafts.length > SERVICE_PACKAGE_LIMIT ? "too_many" : null;
  return { valid: issues.length === 0 && listIssue === null, listIssue, issues };
}

/**
 * The picture the service itself shows: the first available package that has
 * an image, else the first package with one. Services have no photo panel, so
 * this is what the product's own image becomes when it is published.
 */
export function servicePackageCoverImage(drafts: readonly ServicePackageDraft[]): string {
  const withImage = drafts.filter((draft) => draft.imageUrl.trim());
  return (withImage.find((draft) => draft.available) ?? withImage[0])?.imageUrl.trim() ?? "";
}

/** A product gallery row, as far as choosing the service image needs it. */
export type ServiceGalleryImage = {
  id: string;
  url: string;
  isPrimary: boolean;
  sortOrder: number;
};

export type ServiceGalleryImagePlan =
  | { action: "none" }
  | { action: "insert"; url: string }
  | { action: "update"; imageId: string; url: string };

/** True for a package picture stored for this product (cms-media/variants/<product id>/...). */
function isOwnPackageImage(url: string, productId: string): boolean {
  const path = url.trim().split(/[?#]/)[0];
  return path.includes(`/storage/v1/object/public/cms-media/variants/${productId}/`);
}

/**
 * The store publishes a product only when its gallery has an image, but the
 * editor adds the gallery image only when a product is first created, and a
 * service is created before its package pictures are uploaded. This decides
 * how the service's gallery gets its first package picture:
 * - no usable gallery image: add the package picture;
 * - the picture is already in the gallery: change nothing;
 * - the first gallery image is an older package picture of this product, or
 *   blank: point it at the current one, so the service image follows its
 *   first package;
 * - anything else (a photo the merchant uploaded): leave it alone.
 */
export function planServiceGalleryImage(
  images: readonly ServiceGalleryImage[],
  coverUrl: string,
  productId: string,
): ServiceGalleryImagePlan {
  const url = coverUrl.trim();
  if (!url) return { action: "none" };
  if (images.some((image) => image.url.trim() === url)) return { action: "none" };
  const first = [...images].sort(
    (left, right) => Number(right.isPrimary) - Number(left.isPrimary) || left.sortOrder - right.sortOrder,
  )[0];
  if (!first) return { action: "insert", url };
  if (!first.url.trim() || isOwnPackageImage(first.url, productId)) {
    return { action: "update", imageId: first.id, url };
  }
  return { action: "none" };
}

/** True when at least one package has a saved image or one waiting to upload. */
export function servicePackagesHaveImage(
  drafts: readonly ServicePackageDraft[],
  pendingKeys: Iterable<string> = [],
): boolean {
  const pending = new Set(pendingKeys);
  return drafts.some((draft) => Boolean(draft.imageUrl.trim()) || pending.has(draft.key));
}

/** The "from" price: cheapest available package, else cheapest of all. */
export function servicePackageStartingPrice(drafts: readonly ServicePackageDraft[]): number | null {
  const priced = drafts
    .map((draft) => ({ draft, price: parsePackagePrice(draft.price) }))
    .filter((entry): entry is { draft: ServicePackageDraft; price: number } =>
      entry.price != null && entry.price > 0,
    );
  const pool = priced.some((entry) => entry.draft.available)
    ? priced.filter((entry) => entry.draft.available)
    : priced;
  return pool.length ? Math.min(...pool.map((entry) => entry.price)) : null;
}

function packageTitle(label: string, group: string) {
  return group ? `${group} · ${label}` : label;
}

function packageInput(
  draft: ServicePackageDraft,
  index: number,
  base: ExistingVariant | null,
): VariantInput {
  const label = cleanPackageText(draft.label);
  const group = cleanPackageText(draft.group);
  const compareAt = draft.compareAt.trim() ? parsePackagePrice(draft.compareAt) : null;
  return {
    title: packageTitle(label, group),
    // Identifiers belong to the existing row; packages never invent SKUs.
    sku: base?.sku ?? "",
    barcode: base?.barcode ?? "",
    price: parsePackagePrice(draft.price) ?? 0,
    compareAt,
    // Services have no stock. Available packages keep whatever count the row
    // had (no inventory movement); unavailable ones are tracked at zero.
    stock: draft.available ? base?.stock ?? 0 : 0,
    trackInventory: !draft.available,
    allowBackorder: false,
    options: group
      ? { [SERVICE_PACKAGE_GROUP_OPTION]: group, [SERVICE_PACKAGE_OPTION]: label }
      : { [SERVICE_PACKAGE_OPTION]: label },
    imageUrl: draft.imageUrl.trim(),
    sortOrder: index * 10,
    isActive: true,
  };
}

function deactivatedInput(variant: ExistingVariant): VariantInput {
  return {
    title: variant.title,
    sku: variant.sku,
    barcode: variant.barcode,
    price: variant.price,
    compareAt: variant.compareAt,
    stock: variant.stock,
    trackInventory: variant.trackInventory,
    allowBackorder: variant.allowBackorder,
    options: variant.options,
    imageUrl: variant.imageUrl,
    sortOrder: variant.sortOrder,
    isActive: false,
  };
}

/**
 * Turns the editor's packages into variant writes. Pure, so the exact writes
 * are unit-tested. Drafts must already pass validateServicePackages.
 *
 * - A draft that names an existing variant updates it.
 * - New drafts first reuse active rows that are not packages yet (the default
 *   variant every product starts with), then create rows.
 * - Every other active row is deactivated, never deleted.
 */
export function planServicePackageSync(
  existing: readonly ExistingVariant[],
  drafts: readonly ServicePackageDraft[],
): ServicePackageSyncPlan {
  const byId = new Map(existing.map((variant) => [variant.id, variant]));
  const claimed = new Set<string>();
  for (const draft of drafts) {
    if (draft.variantId && byId.has(draft.variantId)) claimed.add(draft.variantId);
  }
  const reusable = existing
    .filter((variant) => variant.isActive && !claimed.has(variant.id) && !isServicePackageVariant(variant))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const plan: ServicePackageSyncPlan = { updates: [], creates: [], deactivate: [] };
  drafts.forEach((draft, index) => {
    const current = draft.variantId ? byId.get(draft.variantId) : undefined;
    const target = current ?? reusable.shift();
    if (target) {
      claimed.add(target.id);
      plan.updates.push({ key: draft.key, id: target.id, input: packageInput(draft, index, target) });
    } else {
      plan.creates.push({ key: draft.key, input: packageInput(draft, index, null) });
    }
  });
  for (const variant of existing) {
    if (variant.isActive && !claimed.has(variant.id)) {
      plan.deactivate.push({ id: variant.id, input: deactivatedInput(variant) });
    }
  }
  return plan;
}

/** save_store_advanced_variants accepts 1 to 100 rows in one call. */
export const VARIANT_BATCH_LIMIT = 100;

/**
 * Splits variant writes into batches the database accepts. The caller lists
 * package rows first (at most SERVICE_PACKAGE_LIMIT), so every package lands
 * in the first batch and later batches only switch old rows off. No batch is
 * empty, so an empty list makes no call at all.
 */
export function chunkVariantBatch<T>(entries: readonly T[], size = VARIANT_BATCH_LIMIT): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < entries.length; start += size) {
    chunks.push(entries.slice(start, start + size));
  }
  return chunks;
}

/**
 * The batch save keeps a variant's saved picture when the new URL is empty, so
 * a package picture the merchant removed must be cleared on its own. Returns
 * the variants whose saved picture was removed and not replaced by an upload.
 */
export function servicePackageImagesToClear(
  updates: ServicePackageSyncPlan["updates"],
  existing: readonly Pick<ExistingVariant, "id" | "imageUrl">[],
  pendingKeys: Iterable<string>,
): string[] {
  const pending = new Set(pendingKeys);
  const savedImage = new Map(existing.map((variant) => [variant.id, variant.imageUrl?.trim() ?? ""]));
  return updates
    .filter((item) => !pending.has(item.key) && !item.input.imageUrl?.trim() && savedImage.get(item.id))
    .map((item) => item.id);
}

type StoreVariant = StoreProductNode["variants"]["edges"][number]["node"];

export type StorefrontServicePackage = {
  variant: StoreVariant;
  label: string;
  group: string;
};

export type StorefrontServicePackageGroup = {
  name: string;
  packages: StorefrontServicePackage[];
};

function selectedValue(variant: StoreVariant, name: string) {
  const wanted = name.toLowerCase();
  const option = variant.selectedOptions.find((entry) => entry.name.trim().toLowerCase() === wanted);
  return option ? cleanPackageText(option.value) : "";
}

/**
 * Package tabs for the product page, or null when the product is not sold as
 * packages (every variant must carry a Package option). Groups keep the
 * dashboard order; packages without a group share one unnamed group.
 */
export function storefrontServicePackages(
  node: Pick<StoreProductNode, "variants">,
): StorefrontServicePackageGroup[] | null {
  const variants = node.variants.edges.map((edge) => edge.node);
  if (!variants.length) return null;
  const packages = variants.map((variant) => ({
    variant,
    label: selectedValue(variant, SERVICE_PACKAGE_OPTION),
    group: selectedValue(variant, SERVICE_PACKAGE_GROUP_OPTION),
  }));
  if (packages.some((entry) => !entry.label)) return null;
  const groups = new Map<string, StorefrontServicePackage[]>();
  for (const entry of packages) {
    const list = groups.get(entry.group) ?? [];
    list.push(entry);
    groups.set(entry.group, list);
  }
  return [...groups].map(([name, list]) => ({ name, packages: list }));
}
