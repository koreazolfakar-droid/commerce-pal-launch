import { CONDITION_LABELS, productCondition, readCatalogDetails, type CatalogDetails } from "@/lib/advancedProduct";
import { usedPhoneProducts } from "@/lib/usedPhones";
import { publicSupabase } from "@/integrations/supabase/publicClient";
import type { Json, Tables } from "@/integrations/supabase/types";
import type { StoreCollection, StoreCollectionCovers, StoreProduct } from "@/lib/storeTypes";
import { buildCatalogIndex, categoryDefinition } from "@/lib/taxonomy";
import { productSearchScore, textSearchScore } from "@/lib/searchRanking";
import { specificationGroups } from "@/lib/productSpecifications";

type ProductRow = Tables<"store_products">;
type VariantRow = Tables<"store_product_variants">;
type ImageRow = Tables<"store_product_images">;
type CollectionRow = Tables<"store_collections">;
type CollectionLinkRow = Tables<"store_collection_products">;
type BrandRow = Tables<"cms_brands">;
type CategoryRow = Tables<"store_categories">;

type StorefrontProductRow = Pick<
  ProductRow,
  | "id"
  | "title"
  | "title_ar"
  | "description"
  | "description_ar"
  | "description_html"
  | "handle"
  | "brand_id"
  | "category_id"
  | "product_type"
  | "specifications"
  | "catalog_details"
  | "created_at"
  | "updated_at"
  | "seo_title"
  | "seo_description"
  | "tags"
  | "base_price"
  | "compare_at_price"
  | "currency"
  | "track_inventory"
  | "allow_backorder"
  | "stock_quantity"
  | "best_seller"
  | "sort_order"
>;
type StorefrontVariantRow = Pick<
  VariantRow,
  | "id"
  | "product_id"
  | "title"
  | "price"
  | "compare_at_price"
  | "is_active"
  | "track_inventory"
  | "allow_backorder"
  | "stock_quantity"
  | "sku"
  | "barcode"
  | "image_url"
  | "options"
  | "catalog_details"
  | "sort_order"
>;
type StorefrontImageRow = Pick<
  ImageRow,
  "product_id" | "url" | "thumbnail_url" | "alt_text" | "is_primary" | "sort_order"
>;
type StorefrontCollectionRow = Pick<
  CollectionRow,
  | "id"
  | "handle"
  | "title"
  | "title_ar"
  | "description"
  | "image_url"
  | "is_featured"
  | "seo_title"
  | "seo_description"
>;
type StorefrontCollectionLinkRow = Pick<
  CollectionLinkRow,
  "collection_id" | "product_id" | "sort_order"
>;
type StorefrontBrandRow = Pick<BrandRow, "id" | "name" | "slug">;
type StorefrontBrandUsageRow = Pick<ProductRow, "brand_id">;
type StorefrontCategoryRow = Pick<
  CategoryRow,
  "id" | "name" | "slug" | "is_active" | "spec_template"
>;
type StorefrontNavigationCategoryRow = Pick<
  CategoryRow,
  "id" | "name" | "name_ar" | "slug" | "sort_order"
>;
type NavigationProductRow = Pick<
  ProductRow,
  "id" | "title" | "handle" | "brand_id" | "category_id" | "product_type" | "tags" | "catalog_details"
> & { variants?: Array<Pick<VariantRow, "options" | "is_active">> };

type RustCatalogCardBrand = {
  id: string;
  name: string;
  slug: string;
};

type RustCatalogCardVariant = {
  id: string;
  title: string;
  price: Json;
  compare_at_price: Json | null;
  is_active: boolean;
  track_inventory: boolean;
  allow_backorder: boolean;
  stock_quantity: number;
  sku: string | null;
  barcode: string | null;
  image_url: string | null;
  options: Json;
  catalog_details?: Json;
  sort_order: number;
};

type RustCatalogCardImage = {
  url: string;
  thumbnail_url: string | null;
  alt_text: string | null;
  is_primary: boolean;
  sort_order: number;
};

type RustCatalogCardRow = {
  id: string;
  title: string;
  handle: string;
  brand_id: string | null;
  product_type: string | null;
  currency: string;
  base_price: Json;
  compare_at_price: Json | null;
  stock_quantity: number;
  track_inventory: boolean;
  allow_backorder: boolean;
  created_at: string;
  updated_at: string;
  tags: string[];
  catalog_details?: Json;
  brand: RustCatalogCardBrand | null;
  variants: RustCatalogCardVariant[];
  images: RustCatalogCardImage[];
};

const STOREFRONT_PRODUCT_SELECT =
  "id,title,title_ar,description,description_ar,description_html,handle,brand_id,category_id,product_type,specifications,catalog_details,created_at,updated_at,seo_title,seo_description,tags,base_price,compare_at_price,currency,track_inventory,allow_backorder,stock_quantity,best_seller,sort_order" as const;
const STOREFRONT_VARIANT_SELECT =
  "id,product_id,title,price,compare_at_price,is_active,track_inventory,allow_backorder,stock_quantity,sku,barcode,image_url,options,catalog_details,sort_order" as const;
const STOREFRONT_IMAGE_SELECT =
  "product_id,url,thumbnail_url,alt_text,is_primary,sort_order" as const;
const STOREFRONT_COLLECTION_SELECT =
  "id,handle,title,title_ar,description,image_url,is_featured,seo_title,seo_description" as const;
const STOREFRONT_COLLECTION_LINK_SELECT = "collection_id,product_id,sort_order" as const;
const STOREFRONT_BRAND_SELECT = "id,name,slug" as const;
const STOREFRONT_CATEGORY_SELECT = "id,name,slug,is_active,spec_template" as const;
const STOREFRONT_NAVIGATION_CATEGORY_SELECT = "id,name,name_ar,slug,sort_order" as const;
const STOREFRONT_NAVIGATION_PRODUCT_SELECT =
  "id,title,handle,brand_id,category_id,product_type,tags,catalog_details,variants:store_product_variants(options,is_active)" as const;
const RUST_CATALOG_BASE_URL = "https://space-call-rust-backend-production.up.railway.app";
const RUST_CATALOG_TIMEOUT_MS = 1_800;
// The Rust catalogue is a canary only. Keep the public Supabase catalogue as
// the reliable default until the optional backend has production coverage.
const RUST_CATALOG_CANARY_ENABLED = import.meta.env.VITE_STOREFRONT_RUST_CATALOG_CANARY === "true";

type NativeProduct = {
  product: StoreProduct;
  row: StorefrontProductRow;
};

type NativeSnapshot = {
  products: NativeProduct[];
  collections: StorefrontCollectionRow[];
  links: StorefrontCollectionLinkRow[];
  brands: StorefrontBrandRow[];
  categories: StorefrontCategoryRow[];
};

const CACHE_TTL_MS = 30_000;
const HYDRATED_PRODUCT_CACHE_TTL_MS = 60_000;
const hydratedProductCache = new Map<string, { expiresAt: number; product: StoreProduct }>();
// After the fresh window ends, keep serving the last snapshot for up to five
// minutes while a single background refresh runs. Repeat storefront visitors
// never wait on the database round-trip.
const STALE_TTL_MS = 5 * 60_000;
let cachedSnapshot: { expiresAt: number; staleUntil: number; value: NativeSnapshot } | null = null;
let pendingSnapshot: Promise<NativeSnapshot> | null = null;

const STOREFRONT_REFRESH_STORAGE_KEY = "space-call-storefront-refresh-v1";
const STOREFRONT_REFRESH_EVENT = "space-call:storefront-refresh";
const storefrontRefreshSubscribers = new Set<() => void>();
let storefrontRefreshListenerInstalled = false;

function notifyStorefrontRefreshSubscribers() {
  for (const subscriber of storefrontRefreshSubscribers) subscriber();
}

function installStorefrontRefreshBridge() {
  if (typeof window === "undefined" || storefrontRefreshListenerInstalled) return;
  storefrontRefreshListenerInstalled = true;

  const refresh = () => {
    invalidateNativeStoreCache();
    notifyStorefrontRefreshSubscribers();
  };
  const storageRefresh = (event: StorageEvent) => {
    if (event.key === STOREFRONT_REFRESH_STORAGE_KEY) refresh();
  };

  window.addEventListener(STOREFRONT_REFRESH_EVENT, refresh);
  window.addEventListener("storage", storageRefresh);
}

export function subscribeStorefrontRefresh(subscriber: () => void) {
  storefrontRefreshSubscribers.add(subscriber);
  installStorefrontRefreshBridge();
  return () => storefrontRefreshSubscribers.delete(subscriber);
}

/**
 * Storefront read failures are logged with detail on the server but surfaced to
 * the document (SSR dehydration, error boundaries) only as a generic message, so
 * upstream/database error text never reaches the browser.
 */
export class StorefrontUnavailableError extends Error {
  constructor(label: string) {
    super(`Storefront ${label} is temporarily unavailable`);
    this.name = "StorefrontUnavailableError";
  }
}

function storefrontReadError(label: string, detail: unknown): StorefrontUnavailableError {
  console.error(
    `[storefront] Supabase ${label} read failed`,
    detail instanceof Error ? detail.message : (detail as { message?: string } | null)?.message,
  );
  return new StorefrontUnavailableError(label);
}

function assertResult<T>(
  result: { data: T | null; error: { message: string } | null },
  label: string,
): T {
  if (result.error) throw storefrontReadError(label, result.error);
  if (result.data === null) throw new Error(`Supabase ${label} returned no data`);
  return result.data;
}

type PublicReadError = { message: string; code?: string };

function isMissingCategorySpecTemplate(error: PublicReadError | null | undefined) {
  if (!error) return false;
  return (
    error.code === "42703" ||
    /store_categories\.spec_template.*does not exist/i.test(error.message) ||
    /spec_template.*does not exist/i.test(error.message)
  );
}

function categoryRowsOrEmpty(
  result: { data: StorefrontCategoryRow[] | null; error: PublicReadError | null },
  label: string,
): StorefrontCategoryRow[] {
  if (isMissingCategorySpecTemplate(result.error)) {
    console.warn(
      `Supabase ${label} is temporarily missing spec_template; continuing without category templates.`,
    );
    return [];
  }
  return assertResult(result, label);
}

function normalizeOptionName(name: string) {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

function optionNamePreference(name: string) {
  const trimmed = name.trim();
  const letters = trimmed.replace(/[^A-Za-z]/g, "");
  if (!letters) return 0;
  if (letters === letters.toUpperCase()) return 3;
  if (/^[A-Z]/.test(trimmed)) return 2;
  return 1;
}

function canonicalOptionNames(values: Json[]) {
  const names = new Map<string, string>();
  for (const value of values) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    for (const [rawName, rawValue] of Object.entries(value)) {
      if (!["string", "number", "boolean"].includes(typeof rawValue)) continue;
      const displayName = rawName.trim().replace(/\s+/g, " ");
      if (!displayName) continue;
      const key = normalizeOptionName(displayName);
      const current = names.get(key);
      if (!current || optionNamePreference(displayName) > optionNamePreference(current)) {
        names.set(key, displayName);
      }
    }
  }
  return names;
}

function optionEntries(
  value: Json,
  canonicalNames?: ReadonlyMap<string, string>,
): Array<{ name: string; value: string }> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];

  const entries = new Map<string, string>();
  for (const [rawName, raw] of Object.entries(value)) {
    if (!["string", "number", "boolean"].includes(typeof raw)) continue;
    const normalized = normalizeOptionName(rawName);
    if (!normalized) continue;
    const condition = normalized === "condition" ? productCondition(raw) : undefined;
    const name = condition ? "Condition" : canonicalNames?.get(normalized) ?? rawName.trim().replace(/\s+/g, " ");
    entries.set(name, condition ? CONDITION_LABELS[condition][0] : String(raw));
  }

  return [...entries].map(([name, optionValue]) => ({ name, value: optionValue }));
}

function conditionFromOptions(options: Json) {
  return options && typeof options === "object" && !Array.isArray(options)
    ? productCondition(options.condition)
    : undefined;
}

function optionsWithCondition(options: Json, defaultCondition: CatalogDetails["condition"]): Json {
  if (!defaultCondition || conditionFromOptions(options)) return options;
  const supplied = options && typeof options === "object" && !Array.isArray(options) ? options : {};
  return { ...supplied, condition: defaultCondition };
}

function resolvedVariantConditions(variants: Array<{ options: Json; is_active: boolean }>, defaultCondition: CatalogDetails["condition"]) {
  return [...new Set(variants.filter((variant) => variant.is_active)
    .flatMap((variant) => {
      const condition = conditionFromOptions(variant.options) || defaultCondition;
      return condition ? [condition] : [];
    }))];
}

function groupByProduct<T extends { product_id: string }>(rows: T[]) {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const list = grouped.get(row.product_id);
    if (list) list.push(row);
    else grouped.set(row.product_id, [row]);
  }
  return grouped;
}

function money(amount: number, currencyCode: string) {
  return { amount: String(amount), currencyCode };
}

function buildProduct(
  row: StorefrontProductRow,
  variants: StorefrontVariantRow[],
  images: StorefrontImageRow[],
  collections: StorefrontCollectionRow[],
  brand?: StorefrontBrandRow,
  category?: StorefrontCategoryRow,
): StoreProduct {
  const details = readCatalogDetails(row.catalog_details);
  const sortedVariants = [...variants].sort((a, b) => a.sort_order - b.sort_order);
  const sortedImages = [...images].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order,
  );
  const prices = sortedVariants.map((variant) => Number(variant.price)).filter(Number.isFinite);
  const comparePrices = sortedVariants
    .map((variant) => variant.compare_at_price)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const minPrice = prices.length ? Math.min(...prices) : Number(row.base_price || 0);
  const minCompare = comparePrices.length
    ? Math.min(...comparePrices)
    : row.compare_at_price == null
      ? null
      : Number(row.compare_at_price);

  const canonicalNames = canonicalOptionNames(sortedVariants.map((variant) => variant.options));
  const optionValues = new Map<string, string[]>();
  for (const variant of sortedVariants) {
    for (const option of optionEntries(optionsWithCondition(variant.options, details.condition), canonicalNames)) {
      const values = optionValues.get(option.name) ?? [];
      if (!values.includes(option.value)) values.push(option.value);
      optionValues.set(option.name, values);
    }
  }

  const mappedVariants = sortedVariants.map((variant) => {
    const availableForSale =
      variant.is_active &&
      (!variant.track_inventory || variant.allow_backorder || variant.stock_quantity > 0);
    return {
      node: {
        id: variant.id,
        title: variant.title,
        price: money(Number(variant.price), row.currency),
        compareAtPrice:
          variant.compare_at_price == null
            ? null
            : money(Number(variant.compare_at_price), row.currency),
        availableForSale,
        condition: conditionFromOptions(variant.options) || details.condition || undefined,
        catalogDetails: variant.catalog_details ? readCatalogDetails(variant.catalog_details) : undefined,
        warrantyOverride: Boolean(variant.catalog_details && typeof variant.catalog_details === "object" && "warranty" in variant.catalog_details),
        trackInventory: variant.track_inventory,
        allowBackorder: variant.allow_backorder,
        stockQuantity: variant.stock_quantity,
        sku: variant.sku,
        barcode: variant.barcode,
        image: variant.image_url ? { url: variant.image_url, altText: null } : null,
        selectedOptions: optionEntries(optionsWithCondition(variant.options, details.condition), canonicalNames),
      },
    };
  });

  const availableForSale = sortedVariants.length
    ? mappedVariants.some((edge) => edge.node.availableForSale)
    : !row.track_inventory || row.allow_backorder || row.stock_quantity > 0;

  return {
    node: {
      id: row.id,
      title: row.title,
      titleAr: row.title_ar?.trim() || undefined,
      description: row.description,
      descriptionAr: row.description_ar?.trim() || undefined,
      descriptionHtml: row.description_html ?? undefined,
      handle: row.handle,
      categoryId: row.category_id,
      categorySlug: category?.is_active ? category.slug : undefined,
      categoryName: category?.is_active ? category.name : undefined,
      vendor: brand?.name,
      vendorSlug: brand?.slug,
      vendorHidden: Boolean(row.brand_id && !brand),
      productType: row.product_type ?? undefined,
      seoTitle: row.seo_title ?? undefined,
      seoDescription: row.seo_description ?? undefined,
      availableForSale,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      tags: row.tags,
      condition: details.condition || undefined,
      catalogDetails: row.catalog_details ? details : undefined,
      variantConditions: resolvedVariantConditions(sortedVariants, details.condition),
      noindex: details.noindex,
      canonicalPath: details.canonicalPath || undefined,
      specificationGroups: [
        ...specificationGroups(category?.spec_template, row.specifications),
        ...(details.customSpecs.length ? [{
          title: "Additional specifications",
          titleAr: "مواصفات إضافية",
          rows: details.customSpecs.map(({ name, value }) => ({ label: name, value })),
        }] : []),
      ],
      priceRange: { minVariantPrice: money(minPrice, row.currency) },
      compareAtPriceRange:
        minCompare == null ? undefined : { minVariantPrice: money(minCompare, row.currency) },
      images: {
        edges: sortedImages.map((image) => ({
          node: {
            url: image.url,
            ...(image.thumbnail_url ? { thumbnailUrl: image.thumbnail_url } : {}),
            altText: image.alt_text,
          },
        })),
      },
      collections: {
        edges: collections.map((collection) => ({
          node: { handle: collection.handle, title: collection.title },
        })),
      },
      variants: { edges: mappedVariants },
      options: [...optionValues].map(([name, values]) => ({ name, values })),
    },
  };
}

async function hydrateProductRows(productRows: StorefrontProductRow[]): Promise<StoreProduct[]> {
  if (!productRows.length) return [];

  const now = Date.now();
  const cachedProducts = new Map<string, StoreProduct>();
  const missingRows: StorefrontProductRow[] = [];

  for (const row of productRows) {
    const cached = hydratedProductCache.get(row.id);
    if (cached && cached.expiresAt > now) {
      cachedProducts.set(row.id, cached.product);
    } else {
      if (cached) hydratedProductCache.delete(row.id);
      missingRows.push(row);
    }
  }

  if (missingRows.length) {
    const productIds = missingRows.map((row) => row.id);
    const categoryIds = [
      ...new Set(
        missingRows.map((row) => row.category_id).filter((id): id is string => Boolean(id)),
      ),
    ];
    const brandIds = [
      ...new Set(missingRows.map((row) => row.brand_id).filter((id): id is string => Boolean(id))),
    ];
    const [variantResult, imageResult, linkResult, categoryResult, brandResult] = await Promise.all(
      [
        publicSupabase
          .from("store_product_variants")
          .select(STOREFRONT_VARIANT_SELECT)
          .in("product_id", productIds)
          .eq("is_active", true)
          .order("sort_order", { ascending: true }),
        publicSupabase
          .from("store_product_images")
          .select(STOREFRONT_IMAGE_SELECT)
          .in("product_id", productIds)
          .order("sort_order", { ascending: true }),
        publicSupabase
          .from("store_collection_products")
          .select(STOREFRONT_COLLECTION_LINK_SELECT)
          .in("product_id", productIds)
          .order("sort_order", { ascending: true }),
        categoryIds.length
          ? publicSupabase
              .from("store_categories")
              .select(STOREFRONT_CATEGORY_SELECT)
              .in("id", categoryIds)
          : Promise.resolve({ data: [] as StorefrontCategoryRow[], error: null }),
        brandIds.length
          ? publicSupabase
              .from("cms_brands")
              .select(STOREFRONT_BRAND_SELECT)
              .in("id", brandIds)
              .eq("is_visible", true)
          : Promise.resolve({ data: [] as StorefrontBrandRow[], error: null }),
      ],
    );

    const variants = assertResult(variantResult, "bounded product variants");
    const images = assertResult(imageResult, "bounded product images");
    const links = assertResult(linkResult, "bounded product collection links");
    const categoryRows = categoryRowsOrEmpty(categoryResult, "bounded product categories");
    const variantsByProduct = groupByProduct(variants);
    const imagesByProduct = groupByProduct(images);
    const linksByProduct = groupByProduct(links);

    const collectionIds = [...new Set(links.map((link) => link.collection_id))];
    let collections: StorefrontCollectionRow[] = [];
    if (collectionIds.length) {
      const collectionResult = await publicSupabase
        .from("store_collections")
        .select(STOREFRONT_COLLECTION_SELECT)
        .in("id", collectionIds)
        .eq("is_active", true);
      collections = assertResult(collectionResult, "bounded product collections");
    }

    const brands = assertResult(brandResult, "bounded product brands");

    const collectionsById = new Map(collections.map((row) => [row.id, row]));
    const brandsById = new Map(brands.map((row) => [row.id, row]));
    const categoriesById = new Map(categoryRows.map((row) => [row.id, row]));
    const expiresAt = Date.now() + HYDRATED_PRODUCT_CACHE_TTL_MS;

    for (const row of missingRows) {
      const productCollections = (linksByProduct.get(row.id) ?? [])
        .map((link) => collectionsById.get(link.collection_id))
        .filter((collection): collection is StorefrontCollectionRow => Boolean(collection));
      const product = buildProduct(
        row,
        variantsByProduct.get(row.id) ?? [],
        imagesByProduct.get(row.id) ?? [],
        productCollections,
        row.brand_id ? brandsById.get(row.brand_id) : undefined,
        row.category_id ? categoriesById.get(row.category_id) : undefined,
      );
      hydratedProductCache.set(row.id, { expiresAt, product });
      cachedProducts.set(row.id, product);
    }
  }

  return productRows
    .map((row) => cachedProducts.get(row.id))
    .filter((product): product is StoreProduct => Boolean(product));
}

/**
 * Supabase's per-response row limit must not silently hide products at the end
 * of the catalog (or leave their variants, images and category links behind).
 * Use stable ordering across every page for deterministic snapshots.
 */
async function fetchAllSnapshotPages<T>(
  page: (
    start: number,
    end: number,
  ) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>,
  label: string,
): Promise<T[]> {
  const pageSize = 500;
  const results: T[] = [];
  for (let start = 0; ; start += pageSize) {
    const batch = assertResult(await page(start, start + pageSize - 1), label);
    results.push(...batch);
    if (batch.length < pageSize) return results;
  }
}

async function fetchSnapshot(): Promise<NativeSnapshot> {
  const [productRows, variantRows, imageRows, collectionRows, links, brands, categories] =
    await Promise.all([
      fetchAllSnapshotPages<StorefrontProductRow>(
        (from, to) =>
          publicSupabase
            .from("store_products")
            .select(STOREFRONT_PRODUCT_SELECT)
            .eq("status", "active")
            .order("sort_order", { ascending: true })
            .order("created_at", { ascending: false })
            .order("id", { ascending: true })
            .range(from, to),
        "products",
      ),
      fetchAllSnapshotPages<StorefrontVariantRow>(
        (from, to) =>
          publicSupabase
            .from("store_product_variants")
            .select(STOREFRONT_VARIANT_SELECT)
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        "variants",
      ),
      fetchAllSnapshotPages<StorefrontImageRow>(
        (from, to) =>
          publicSupabase
            .from("store_product_images")
            .select(STOREFRONT_IMAGE_SELECT)
            .order("sort_order", { ascending: true })
            .order("product_id", { ascending: true })
            .order("url", { ascending: true })
            .range(from, to),
        "images",
      ),
      fetchAllSnapshotPages<StorefrontCollectionRow>(
        (from, to) =>
          publicSupabase
            .from("store_collections")
            .select(STOREFRONT_COLLECTION_SELECT)
            .eq("is_active", true)
            .order("sort_order", { ascending: true })
            .order("title", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        "collections",
      ),
      fetchAllSnapshotPages<StorefrontCollectionLinkRow>(
        (from, to) =>
          publicSupabase
            .from("store_collection_products")
            .select(STOREFRONT_COLLECTION_LINK_SELECT)
            .order("sort_order", { ascending: true })
            .order("collection_id", { ascending: true })
            .order("product_id", { ascending: true })
            .range(from, to),
        "collection links",
      ),
      fetchAllSnapshotPages<StorefrontBrandRow>(
        (from, to) =>
          publicSupabase
            .from("cms_brands")
            .select(STOREFRONT_BRAND_SELECT)
            .eq("is_visible", true)
            .order("sort_order", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        "brands",
      ),
      fetchAllSnapshotPages<StorefrontCategoryRow>(async (from, to) => {
        const result = await publicSupabase
          .from("store_categories")
          .select(STOREFRONT_CATEGORY_SELECT)
          .order("id", { ascending: true })
          .range(from, to);
        if (isMissingCategorySpecTemplate(result.error)) {
          console.warn(
            "Supabase category templates unavailable; continuing without category metadata.",
          );
          return { data: [] as StorefrontCategoryRow[], error: null };
        }
        return result;
      }, "categories"),
    ]);

  const variantsByProduct = groupByProduct(variantRows);
  const imagesByProduct = groupByProduct(imageRows);
  const linksByProduct = groupByProduct(links);
  const collectionsById = new Map(collectionRows.map((row) => [row.id, row]));
  const brandsById = new Map(brands.map((row) => [row.id, row]));
  const categoriesById = new Map(categories.map((row) => [row.id, row]));

  const products: NativeProduct[] = productRows.map((row) => {
    const productCollections = (linksByProduct.get(row.id) ?? [])
      .map((link) => collectionsById.get(link.collection_id))
      .filter((collection): collection is StorefrontCollectionRow => Boolean(collection));
    return {
      row,
      product: buildProduct(
        row,
        variantsByProduct.get(row.id) ?? [],
        imagesByProduct.get(row.id) ?? [],
        productCollections,
        row.brand_id ? brandsById.get(row.brand_id) : undefined,
        row.category_id ? categoriesById.get(row.category_id) : undefined,
      ),
    };
  });

  const value = { products, collections: collectionRows, links, brands, categories };
  const fetchedAt = Date.now();
  cachedSnapshot = {
    expiresAt: fetchedAt + CACHE_TTL_MS,
    staleUntil: fetchedAt + CACHE_TTL_MS + STALE_TTL_MS,
    value,
  };
  return value;
}

function startSnapshotRefresh(): Promise<NativeSnapshot> {
  if (!pendingSnapshot) {
    pendingSnapshot = fetchSnapshot()
      .catch((error) => {
        // A failed background refresh keeps serving the stale snapshot.
        console.warn("Native store background refresh failed.", error);
        return cachedSnapshot?.value ?? Promise.reject(error);
      })
      .finally(() => {
        pendingSnapshot = null;
      });
  }
  return pendingSnapshot;
}

async function loadSnapshot(): Promise<NativeSnapshot> {
  const now = Date.now();
  if (cachedSnapshot && cachedSnapshot.expiresAt > now) return cachedSnapshot.value;
  if (cachedSnapshot && cachedSnapshot.staleUntil > now) {
    // Serve the stale snapshot immediately and refresh once in the background.
    void startSnapshotRefresh();
    return cachedSnapshot.value;
  }
  return startSnapshotRefresh();
}

export function invalidateNativeStoreCache() {
  cachedSnapshot = null;
  hydratedProductCache.clear();
}

export function broadcastStorefrontRefresh() {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(
      STOREFRONT_REFRESH_STORAGE_KEY,
      `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
  } catch {
    // Cross-tab refresh is best effort; the current tab still receives the event below.
  }

  window.dispatchEvent(new Event(STOREFRONT_REFRESH_EVENT));
}

function publicProducts(snapshot: NativeSnapshot) {
  return snapshot.products.map((entry) => entry.product);
}

function isRustCatalogRow(value: unknown): value is StorefrontProductRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;

  return (
    typeof row.id === "string" &&
    typeof row.title === "string" &&
    typeof row.description === "string" &&
    typeof row.handle === "string" &&
    typeof row.currency === "string" &&
    typeof row.stock_quantity === "number" &&
    typeof row.track_inventory === "boolean" &&
    typeof row.allow_backorder === "boolean" &&
    typeof row.best_seller === "boolean" &&
    typeof row.created_at === "string" &&
    typeof row.updated_at === "string" &&
    typeof row.sort_order === "number" &&
    Array.isArray(row.tags) && "catalog_details" in row
  );
}

async function fetchRustCatalogRows(first: number): Promise<StorefrontProductRow[]> {
  const limit = Math.min(500, Math.max(1, Math.trunc(first)));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RUST_CATALOG_TIMEOUT_MS);

  try {
    const response = await fetch(`${RUST_CATALOG_BASE_URL}/api/catalog/products?limit=${limit}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Rust catalog returned HTTP ${response.status}`);
    }

    const payload: unknown = await response.json();
    if (!Array.isArray(payload) || !payload.every(isRustCatalogRow)) {
      throw new Error("Rust catalog returned an incompatible product contract");
    }

    return payload;
  } finally {
    clearTimeout(timeout);
  }
}

function isRustCatalogCardRow(value: unknown): value is RustCatalogCardRow {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;

  return (
    typeof row.id === "string" &&
    typeof row.title === "string" &&
    typeof row.handle === "string" &&
    typeof row.currency === "string" &&
    typeof row.stock_quantity === "number" &&
    typeof row.track_inventory === "boolean" &&
    typeof row.allow_backorder === "boolean" &&
    typeof row.created_at === "string" &&
    typeof row.updated_at === "string" &&
    Array.isArray(row.tags) &&
    "catalog_details" in row &&
    Array.isArray(row.variants) &&
    Array.isArray(row.images)
  );
}

function moneyValue(value: Json | null | undefined) {
  return typeof value === "number" || typeof value === "string" ? String(value) : "0";
}

function buildPreviewProduct(row: RustCatalogCardRow): StoreProduct {
  const details = readCatalogDetails(row.catalog_details);
  const variants = [...row.variants]
    .filter((variant) => variant.is_active)
    .sort((a, b) => a.sort_order - b.sort_order);
  const canonicalNames = canonicalOptionNames(variants.map((variant) => variant.options));
  const mappedVariants = variants.map((variant) => {
    const availableForSale =
      !variant.track_inventory || variant.allow_backorder || variant.stock_quantity > 0;
    return {
      node: {
        id: variant.id,
        title: variant.title,
        price: money(Number(variant.price), row.currency),
        compareAtPrice:
          variant.compare_at_price == null
            ? null
            : money(Number(variant.compare_at_price), row.currency),
        availableForSale,
        condition: conditionFromOptions(variant.options) || details.condition || undefined,
        catalogDetails: variant.catalog_details ? readCatalogDetails(variant.catalog_details) : undefined,
        warrantyOverride: Boolean(variant.catalog_details && typeof variant.catalog_details === "object" && "warranty" in variant.catalog_details),
        trackInventory: variant.track_inventory,
        allowBackorder: variant.allow_backorder,
        stockQuantity: variant.stock_quantity,
        sku: variant.sku,
        barcode: variant.barcode,
        image: variant.image_url ? { url: variant.image_url, altText: null } : null,
        selectedOptions: optionEntries(optionsWithCondition(variant.options, details.condition), canonicalNames),
      },
    };
  });

  const optionValues = new Map<string, string[]>();
  for (const variant of variants) {
    for (const option of optionEntries(optionsWithCondition(variant.options, details.condition), canonicalNames)) {
      const values = optionValues.get(option.name) ?? [];
      if (!values.includes(option.value)) values.push(option.value);
      optionValues.set(option.name, values);
    }
  }

  const prices = variants
    .map((variant) => Number(moneyValue(variant.price)))
    .filter(Number.isFinite);
  const comparePrices = variants
    .map((variant) => Number(moneyValue(variant.compare_at_price)))
    .filter((value) => Number.isFinite(value) && value > 0);
  const minPrice = prices.length ? Math.min(...prices) : Number(moneyValue(row.base_price));
  const minCompare = comparePrices.length
    ? Math.min(...comparePrices)
    : row.compare_at_price == null
      ? null
      : Number(moneyValue(row.compare_at_price));
  const availableForSale = mappedVariants.length
    ? mappedVariants.some((variant) => variant.node.availableForSale)
    : !row.track_inventory || row.allow_backorder || row.stock_quantity > 0;
  const images = [...row.images].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order,
  );

  return {
    node: {
      id: row.id,
      title: row.title,
      description: "",
      handle: row.handle,
      vendor: row.brand?.name,
      vendorSlug: row.brand?.slug,
      vendorHidden: Boolean(row.brand_id && !row.brand),
      productType: row.product_type ?? undefined,
      condition: details.condition || undefined,
      catalogDetails: row.catalog_details ? details : undefined,
      variantConditions: resolvedVariantConditions(variants, details.condition),
      noindex: details.noindex,
      canonicalPath: details.canonicalPath || undefined,
      availableForSale,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      tags: row.tags,
      priceRange: { minVariantPrice: money(minPrice, row.currency) },
      compareAtPriceRange:
        minCompare == null || !Number.isFinite(minCompare)
          ? undefined
          : { minVariantPrice: money(minCompare, row.currency) },
      images: {
        edges: images.map((image) => ({
          node: {
            url: image.url,
            ...(image.thumbnail_url ? { thumbnailUrl: image.thumbnail_url } : {}),
            altText: image.alt_text,
          },
        })),
      },
      collections: { edges: [] },
      variants: { edges: mappedVariants },
      options: [...optionValues].map(([name, values]) => ({ name, values })),
    },
  };
}

async function fetchRustCatalogCards(first: number): Promise<RustCatalogCardRow[]> {
  const limit = Math.min(24, Math.max(1, Math.trunc(first)));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), RUST_CATALOG_TIMEOUT_MS);

  try {
    const response = await fetch(`${RUST_CATALOG_BASE_URL}/api/catalog/cards?limit=${limit}`, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Rust catalog cards returned HTTP ${response.status}`);
    }

    const payload: unknown = await response.json();
    if (!Array.isArray(payload) || !payload.every(isRustCatalogCardRow)) {
      throw new Error("Rust catalog cards returned an incompatible contract");
    }

    return payload;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchSupabaseCatalogPreview(first: number): Promise<StoreProduct[]> {
  const result = await publicSupabase
    .from("store_products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.trunc(first)));

  return hydrateProductRows(assertResult(result, "catalog preview products"));
}

export async function fetchCatalogPreviewProducts(first = 24): Promise<StoreProduct[]> {
  if (first <= 0) return [];

  if (RUST_CATALOG_CANARY_ENABLED) {
    try {
      const rows = await fetchRustCatalogCards(first);
      return rows.map(buildPreviewProduct);
    } catch (error) {
      console.warn("Rust catalog card canary failed; using Supabase.", error);
    }
  }

  return fetchSupabaseCatalogPreview(first);
}

export async function fetchCatalogProducts(first = 500): Promise<StoreProduct[]> {
  if (first <= 0) return [];

  if (RUST_CATALOG_CANARY_ENABLED && first <= 500) {
    try {
      const rows = await fetchRustCatalogRows(first);
      return hydrateProductRows(rows);
    } catch (error) {
      console.warn("Rust catalog canary failed; using Supabase.", error);
    }
  }

  // Match the direct Supabase snapshot used by storefront search so every
  // publicly visible active product appears in /shop as well.
  return publicProducts(await loadSnapshot()).slice(0, Math.trunc(first));
}

export async function fetchHomepageProducts(first = 48): Promise<StoreProduct[]> {
  if (first <= 0) return [];
  const productResult = await publicSupabase
    .from("store_products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .eq("status", "active")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(first);
  const rows = assertResult(productResult, "homepage products");
  return hydrateProductRows(rows);
}

export async function fetchBrandVendors(): Promise<string[]> {
  const [brandResult, productResult] = await Promise.all([
    publicSupabase
      .from("cms_brands")
      .select(STOREFRONT_BRAND_SELECT)
      .eq("is_visible", true)
      .order("sort_order", { ascending: true }),
    publicSupabase
      .from("store_products")
      .select("brand_id")
      .eq("status", "active")
      .not("brand_id", "is", null),
  ]);

  const brands = assertResult(brandResult, "catalog brands");
  const productRows = assertResult(
    productResult,
    "catalog brand usage",
  ) as StorefrontBrandUsageRow[];
  const usedBrandIds = new Set(
    productRows.map((row) => row.brand_id).filter((id): id is string => Boolean(id)),
  );

  return brands.filter((brand) => usedBrandIds.has(brand.id)).map((brand) => brand.name);
}

/**
 * Lightweight facets for global navigation.
 *
 * Header/menu rendering only needs category and brand metadata. Keep that
 * critical path independent from the full product snapshot so it never loads
 * variant or image tables merely to render navigation.
 */
export async function fetchNavigationCatalogFacets() {
  // These rows now also drive section membership. Never silently use a
  // PostgREST-truncated first page or unstable ordering at page boundaries.
  const [productRows, collectionRows, links, brands, managedCategories] = await Promise.all([
    fetchAllSnapshotPages<NavigationProductRow>(
      (from, to) => publicSupabase
        .from("store_products")
        .select(STOREFRONT_NAVIGATION_PRODUCT_SELECT)
        .eq("status", "active")
        .order("sort_order")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
      "navigation products",
    ),
    fetchAllSnapshotPages<StorefrontCollectionRow>(
      (from, to) => publicSupabase
        .from("store_collections")
        .select(STOREFRONT_COLLECTION_SELECT)
        .eq("is_active", true)
        .order("id")
        .range(from, to),
      "navigation collections",
    ),
    fetchAllSnapshotPages<StorefrontCollectionLinkRow>(
      (from, to) => publicSupabase
        .from("store_collection_products")
        .select(STOREFRONT_COLLECTION_LINK_SELECT)
        .order("sort_order")
        .order("collection_id")
        .order("product_id")
        .range(from, to),
      "navigation collection links",
    ),
    fetchAllSnapshotPages<StorefrontBrandRow>(
      (from, to) => publicSupabase
        .from("cms_brands")
        .select(STOREFRONT_BRAND_SELECT)
        .eq("is_visible", true)
        .order("sort_order")
        .order("id")
        .range(from, to),
      "navigation brands",
    ),
    fetchAllSnapshotPages<StorefrontNavigationCategoryRow>(
      (from, to) => publicSupabase
        .from("store_categories")
        .select(STOREFRONT_NAVIGATION_CATEGORY_SELECT)
        .eq("is_active", true)
        .order("sort_order")
        .order("name")
        .order("id")
        .range(from, to),
      "navigation categories",
    ).catch(() => null),
  ]);
  const managedCategoriesById = new Map(
    (managedCategories ?? []).map((category) => [category.id, category]),
  );

  const collectionsById = new Map(collectionRows.map((row) => [row.id, row]));
  const linksByProduct = groupByProduct(links);
  const brandsById = new Map(brands.map((row) => [row.id, row]));

  const products: StoreProduct[] = productRows.map((row) => {
    const details = readCatalogDetails(row.catalog_details);
    const productCollections = (linksByProduct.get(row.id) ?? [])
      .map((link) => collectionsById.get(link.collection_id))
      .filter((collection): collection is StorefrontCollectionRow => Boolean(collection));

    return {
      node: {
        id: row.id,
        title: row.title,
        description: "",
        handle: row.handle,
        categoryId: row.category_id,
        categorySlug: row.category_id
          ? managedCategoriesById.get(row.category_id)?.slug
          : undefined,
        categoryName: row.category_id
          ? managedCategoriesById.get(row.category_id)?.name
          : undefined,
        vendor: row.brand_id ? brandsById.get(row.brand_id)?.name : undefined,
        vendorSlug: row.brand_id ? brandsById.get(row.brand_id)?.slug : undefined,
        vendorHidden: Boolean(row.brand_id && !brandsById.get(row.brand_id)),
        productType: row.product_type ?? undefined,
        tags: row.tags,
        condition: details.condition || undefined,
        catalogDetails: row.catalog_details ? details : undefined,
        variantConditions: resolvedVariantConditions(row.variants ?? [], details.condition),
        availableForSale: true,
        priceRange: { minVariantPrice: { amount: "0", currencyCode: "USD" } },
        images: { edges: [] },
        collections: {
          edges: productCollections.map((collection) => ({
            node: { handle: collection.handle, title: collection.title },
          })),
        },
        variants: { edges: [] },
        options: [],
      },
    };
  });

  const catalog = buildCatalogIndex(products);
  const categoryCounts = new Map<string, number>();
  for (const row of productRows) {
    if (!row.category_id) continue;
    categoryCounts.set(row.category_id, (categoryCounts.get(row.category_id) ?? 0) + 1);
  }
  const categories = managedCategories
    ? managedCategories.map((category) => ({
        slug: category.slug,
        label: category.name,
        labelAr: category.name_ar,
        count: categoryCounts.get(category.id) ?? 0,
        icon: categoryDefinition(category.slug)?.icon,
      }))
    : catalog.categories;
  // Retain only membership, never expose these zero-price stubs as product cards.
  const members = products.map(({ node }) => ({
    node: { id: node.id, categoryId: node.categoryId, productType: node.productType },
    brandSlug: catalog.brandOf.get(node.handle)?.slug,
    categorySlugs: catalog.categoryOf.get(node.handle) ?? [],
  }));
  return {
    categories,
    brands: catalog.brands,
    usedPhoneCount: usedPhoneProducts(products).length,
    members: managedCategories === null ? null : members,
  };
}

export async function fetchProductByHandle(handle: string): Promise<StoreProduct | null> {
  const normalized = handle.trim().toLowerCase();
  if (!normalized) return null;

  const readProduct = (columns: typeof STOREFRONT_CATEGORY_SELECT | "id,name,slug,is_active") =>
    publicProductQuery(columns).eq("handle", normalized).maybeSingle();

  // All relations use the public client's existing access rules. Keep the
  // top-level product even when it has no public category, brand, or media.
  let result = await readProduct(STOREFRONT_CATEGORY_SELECT);
  if (isMissingCategorySpecTemplate(result.error)) {
    result = await readProduct("id,name,slug,is_active");
  }
  if (result.error) throw storefrontReadError("product", result.error);
  if (!result.data) return null;

  const { variants, images, links, brand, category, ...row } = result.data;
  return buildProduct(
    row,
    variants,
    images,
    links.map(({ collection }) => collection),
    brand ?? undefined,
    category ? { spec_template: null, ...category } : undefined,
  );
}

function publicProductQuery(
  categoryColumns: typeof STOREFRONT_CATEGORY_SELECT | "id,name,slug,is_active",
) {
  return publicSupabase
    .from("store_products")
    .select(
      `${STOREFRONT_PRODUCT_SELECT},
       variants:store_product_variants(${STOREFRONT_VARIANT_SELECT}),
       images:store_product_images(${STOREFRONT_IMAGE_SELECT}),
       links:store_collection_products(collection:store_collections!inner(${STOREFRONT_COLLECTION_SELECT})),
       brand:cms_brands!store_products_brand_id_fkey(${STOREFRONT_BRAND_SELECT}),
       category:store_categories!store_products_category_id_fkey(${categoryColumns})`,
    )
    .eq("status", "active")
    .eq("variants.is_active", true)
    .eq("brand.is_visible", true)
    .eq("links.collection.is_active", true)
    .order("sort_order", { referencedTable: "variants" })
    .order("sort_order", { referencedTable: "images" })
    .order("sort_order", { referencedTable: "links" });
}

// Bounded IN lists keep REST URLs short. Embed the same public relations as
// product detail so each batch needs one round trip, even with collections.
async function readSectionBatch(ids: string[]) {
  const readBatch = (columns: typeof STOREFRONT_CATEGORY_SELECT | "id,name,slug,is_active") =>
    publicProductQuery(columns).in("id", ids);

  let result = await readBatch(STOREFRONT_CATEGORY_SELECT);
  if (isMissingCategorySpecTemplate(result.error)) {
    result = await readBatch("id,name,slug,is_active");
  }
  return assertResult(result, "section products").map(
    ({ variants, images, links, brand, category, ...row }) =>
      buildProduct(
        row,
        variants,
        images,
        links.map(({ collection }) => collection),
        brand ?? undefined,
        category ? { spec_template: null, ...category } : undefined,
      ),
  );
}

export async function fetchSectionProducts(ids: string[]) {
  const batchSize = 64;
  const byId = new Map<string, StoreProduct>();
  const queue = [...new Set(ids)];
  let next = 0;
  async function worker() {
    while (next < queue.length) {
      const start = next;
      next += batchSize;
      const batch = await readSectionBatch(queue.slice(start, next));
      for (const product of batch) byId.set(product.node.id, product);
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  return queue.map((id) => byId.get(id)).filter((item): item is StoreProduct => !!item);
}

export async function fetchCollections(first = 100): Promise<StoreCollection[]> {
  const collectionResult = await publicSupabase
    .from("store_collections")
    .select(STOREFRONT_COLLECTION_SELECT)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true })
    .limit(Math.max(0, first));

  const rows = assertResult(collectionResult, "collections");
  return rows.map(mapCollection);
}

/**
 * The picture of the first product that has one, in the order of the collection's
 * page. Apart from the collections themselves: every page of the store loads those.
 */
export async function fetchCollectionCovers(first = 100): Promise<StoreCollectionCovers> {
  const result = await publicSupabase
    .from("store_collections")
    // "!inner" skips products without a picture.
    .select(
      "id,cover:store_collection_products(product:store_products!inner(images:store_product_images!inner(url,thumbnail_url)))",
    )
    .eq("is_active", true)
    .eq("cover.product.status", "active")
    .order("sort_order", { referencedTable: "cover" })
    .order("product_id", { referencedTable: "cover" })
    .limit(1, { referencedTable: "cover" })
    .order("is_primary", { referencedTable: "cover.product.images", ascending: false })
    .order("sort_order", { referencedTable: "cover.product.images" })
    .limit(1, { referencedTable: "cover.product.images" })
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true })
    .limit(Math.max(0, first));

  const covers: StoreCollectionCovers = {};
  for (const { id, cover } of assertResult(result, "collection covers")) {
    const image = cover[0]?.product.images[0];
    if (image) covers[id] = { url: image.url, thumbnailUrl: image.thumbnail_url || undefined };
  }
  return covers;
}

const SMALL_COLLECTION_FAST_PATH_MAX = 12;

function mapCollection(row: StorefrontCollectionRow): StoreCollection {
  return {
    id: row.id,
    handle: row.handle,
    title: row.title,
    titleAr: row.title_ar?.trim() || undefined,
    description: row.description,
    isFeatured: row.is_featured,
    seoTitle: row.seo_title ?? undefined,
    seoDescription: row.seo_description ?? undefined,
    image: row.image_url ? { url: row.image_url, altText: row.title } : null,
  };
}

async function fetchSmallCollectionByHandle(
  handle: string,
  pageSize: number,
): Promise<{ collection: StoreCollection; products: StoreProduct[] } | null> {
  const normalizedHandle = handle.trim().toLowerCase();
  if (!normalizedHandle) return null;

  const collectionResult = await publicSupabase
    .from("store_collections")
    .select(STOREFRONT_COLLECTION_SELECT)
    .eq("handle", normalizedHandle)
    .eq("is_active", true)
    .maybeSingle();
  if (collectionResult.error) {
    throw storefrontReadError("collection", collectionResult.error);
  }

  const row = collectionResult.data as StorefrontCollectionRow | null;
  if (!row) return null;

  const collection = mapCollection(row);
  if (pageSize <= 0) return { collection, products: [] };

  const linkResult = await publicSupabase
    .from("store_collection_products")
    .select(STOREFRONT_COLLECTION_LINK_SELECT)
    .eq("collection_id", row.id)
    .order("sort_order", { ascending: true })
    .order("product_id", { ascending: true });
  const orderedLinks = assertResult(linkResult, "collection links");
  if (!orderedLinks.length) return { collection, products: [] };

  const linkedProductIds = [...new Set(orderedLinks.map((link) => link.product_id))];
  const productResult = await publicSupabase
    .from("store_products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .in("id", linkedProductIds)
    .eq("status", "active");
  const productRows = assertResult(productResult, "collection products");
  const productRowsById = new Map(productRows.map((product) => [product.id, product]));
  const selectedRows = orderedLinks
    .map((link) => productRowsById.get(link.product_id))
    .filter((product): product is StorefrontProductRow => Boolean(product))
    .slice(0, pageSize);

  if (!selectedRows.length) return { collection, products: [] };

  const activeProductIds = selectedRows.map((product) => product.id);
  const categoryIds = [
    ...new Set(
      selectedRows.map((product) => product.category_id).filter((id): id is string => Boolean(id)),
    ),
  ];
  const [variantResult, imageResult, productLinkResult, categoryResult] = await Promise.all([
    publicSupabase
      .from("store_product_variants")
      .select(STOREFRONT_VARIANT_SELECT)
      .in("product_id", activeProductIds)
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    publicSupabase
      .from("store_product_images")
      .select(STOREFRONT_IMAGE_SELECT)
      .in("product_id", activeProductIds)
      .order("sort_order", { ascending: true }),
    publicSupabase
      .from("store_collection_products")
      .select(STOREFRONT_COLLECTION_LINK_SELECT)
      .in("product_id", activeProductIds)
      .order("sort_order", { ascending: true }),
    categoryIds.length
      ? publicSupabase
          .from("store_categories")
          .select(STOREFRONT_CATEGORY_SELECT)
          .in("id", categoryIds)
      : Promise.resolve({ data: [] as StorefrontCategoryRow[], error: null }),
  ]);

  const variants = assertResult(variantResult, "collection product variants");
  const images = assertResult(imageResult, "collection product images");
  const productLinks = assertResult(productLinkResult, "collection product links");
  const categoryRows = categoryRowsOrEmpty(categoryResult, "collection product categories");
  const variantsByProduct = groupByProduct(variants);
  const imagesByProduct = groupByProduct(images);
  const linksByProduct = groupByProduct(productLinks);

  const relatedCollectionIds = [
    ...new Set(productLinks.map((link) => link.collection_id).filter((id) => id !== row.id)),
  ];
  let relatedCollections: StorefrontCollectionRow[] = [];
  if (relatedCollectionIds.length) {
    const relatedCollectionResult = await publicSupabase
      .from("store_collections")
      .select(STOREFRONT_COLLECTION_SELECT)
      .in("id", relatedCollectionIds)
      .eq("is_active", true);
    relatedCollections = assertResult(relatedCollectionResult, "related collections");
  }
  const collectionsById = new Map<string, StorefrontCollectionRow>([
    [row.id, row],
    ...relatedCollections.map((related) => [related.id, related] as const),
  ]);

  const brandIds = [
    ...new Set(
      selectedRows.map((product) => product.brand_id).filter((id): id is string => Boolean(id)),
    ),
  ];
  let brands: StorefrontBrandRow[] = [];
  if (brandIds.length) {
    const brandResult = await publicSupabase
      .from("cms_brands")
      .select(STOREFRONT_BRAND_SELECT)
      .in("id", brandIds)
      .eq("is_visible", true);
    brands = assertResult(brandResult, "collection product brands");
  }
  const brandsById = new Map(brands.map((brand) => [brand.id, brand]));
  const categoriesById = new Map(categoryRows.map((category) => [category.id, category]));

  const products = selectedRows.map((productRow) => {
    const productCollections = (linksByProduct.get(productRow.id) ?? [])
      .map((link) => collectionsById.get(link.collection_id))
      .filter((entry): entry is StorefrontCollectionRow => Boolean(entry));
    return buildProduct(
      productRow,
      variantsByProduct.get(productRow.id) ?? [],
      imagesByProduct.get(productRow.id) ?? [],
      productCollections,
      productRow.brand_id ? brandsById.get(productRow.brand_id) : undefined,
      productRow.category_id ? categoriesById.get(productRow.category_id) : undefined,
    );
  });

  return { collection, products };
}

export async function fetchCollectionByHandle(
  handle: string,
  pageSize = 48,
): Promise<{ collection: StoreCollection; products: StoreProduct[] } | null> {
  if (pageSize <= SMALL_COLLECTION_FAST_PATH_MAX) {
    return fetchSmallCollectionByHandle(handle, pageSize);
  }

  const snapshot = await loadSnapshot();
  const row = snapshot.collections.find(
    (collection) => collection.handle.toLowerCase() === handle.trim().toLowerCase(),
  );
  if (!row) return null;

  const productIds = snapshot.links
    .filter((link) => link.collection_id === row.id)
    .sort((a, b) => a.sort_order - b.sort_order || a.product_id.localeCompare(b.product_id))
    .map((link) => link.product_id);
  const byId = new Map(snapshot.products.map((entry) => [entry.row.id, entry.product]));
  const products = productIds
    .map((id) => byId.get(id))
    .filter((product): product is StoreProduct => Boolean(product))
    .slice(0, Math.max(0, pageSize));

  return { collection: mapCollection(row), products };
}

export type HomepageProductSource =
  "best_sellers" | "newest" | "manual" | "collection" | "brand" | "category";

/** Staff may write a name, a slug or an id. Only the slug is unique among them, so it goes first. */
function findBySlugOrName<T extends { id: string; name: string; slug: string }>(
  rows: T[],
  value: string,
) {
  return (
    rows.find((row) => row.slug.toLowerCase() === value) ??
    rows.find((row) => [row.id, row.name].some((entry) => entry.toLowerCase() === value))
  );
}

export async function fetchHomepageConfiguredProducts(config: {
  source: HomepageProductSource;
  sourceValue?: string;
  manualProductIds?: string[];
  count?: number;
}): Promise<StoreProduct[]> {
  const count = Math.min(10, Math.max(1, Math.trunc(config.count ?? 5)));
  const value = config.sourceValue?.trim() ?? "";

  if (config.source === "best_sellers") return fetchBestSellingProducts(count);
  if (config.source === "newest") return fetchNewestProducts(count);
  if (config.source === "manual") {
    return (await fetchProductsByIds(config.manualProductIds ?? [])).slice(0, count);
  }

  if (!value) return [];
  const normalized = value.toLowerCase();

  if (config.source === "brand") {
    const brandResult = await publicSupabase
      .from("cms_brands")
      .select("id,name,slug")
      .eq("is_visible", true);
    const brands = assertResult(brandResult, "homepage brand source");
    const brand = findBySlugOrName(brands, normalized);
    if (!brand) return [];

    const productResult = await publicSupabase
      .from("store_products")
      .select(STOREFRONT_PRODUCT_SELECT)
      .eq("status", "active")
      .eq("brand_id", brand.id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(count);
    return hydrateProductRows(assertResult(productResult, "homepage brand products"));
  }

  if (config.source === "category") {
    const categoryResult = await publicSupabase
      .from("store_categories")
      .select("id,name,slug")
      .eq("is_active", true);
    const categories = assertResult(categoryResult, "homepage category source");
    const category = findBySlugOrName(categories, normalized);
    if (!category) return [];

    const productResult = await publicSupabase
      .from("store_products")
      .select(STOREFRONT_PRODUCT_SELECT)
      .eq("status", "active")
      .eq("category_id", category.id)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(count);
    return hydrateProductRows(assertResult(productResult, "homepage category products"));
  }

  const collectionResult = await publicSupabase
    .from("store_collections")
    .select("id,title,handle")
    .eq("is_active", true);
  const collections = assertResult(collectionResult, "homepage collection source");
  const collection = collections.find((row) =>
    [row.id, row.title, row.handle].some((entry) => entry.toLowerCase() === normalized),
  );
  if (!collection) return [];

  const linkResult = await publicSupabase
    .from("store_collection_products")
    .select("product_id")
    .eq("collection_id", collection.id)
    .order("sort_order", { ascending: true });
  const links = assertResult(linkResult, "homepage collection products");
  return (await fetchProductsByIds(links.map((row) => row.product_id))).slice(0, count);
}

export async function fetchNewestProducts(first = 12) {
  if (first <= 0) return [];
  const productResult = await publicSupabase
    .from("store_products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .eq("status", "active")
    .order("created_at", { ascending: false })
    .order("sort_order", { ascending: true })
    .limit(first);
  return hydrateProductRows(assertResult(productResult, "newest products"));
}

export async function fetchBestSellingProducts(first = 12) {
  if (first <= 0) return [];
  const productResult = await publicSupabase
    .from("store_products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .eq("status", "active")
    .eq("best_seller", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false })
    .limit(first);
  return hydrateProductRows(assertResult(productResult, "best-selling products"));
}

export async function fetchProductsByVendor(vendor: string, first = 8) {
  const normalized = vendor.trim().toLowerCase();
  if (!normalized || first <= 0) return [];

  const brandResult = await publicSupabase
    .from("cms_brands")
    .select(STOREFRONT_BRAND_SELECT)
    .eq("is_visible", true);
  const brands = assertResult(brandResult, "vendor brands");
  const brand = brands.find((entry) => entry.name.trim().toLowerCase() === normalized);
  if (!brand) return [];

  const productQuery = publicSupabase
    .from("store_products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .eq("status", "active")
    .eq("brand_id", brand.id)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  const productResult =
    Number.isFinite(first) && first < Number.MAX_SAFE_INTEGER
      ? await productQuery.limit(first)
      : await productQuery;

  return hydrateProductRows(assertResult(productResult, "vendor products"));
}

export async function fetchAllProductsByVendor(vendor: string) {
  return fetchProductsByVendor(vendor, Number.MAX_SAFE_INTEGER);
}

export async function fetchProductsByIds(ids: string[]) {
  const normalizedIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  const order = new Map(normalizedIds.map((id, index) => [id, index]));
  if (!order.size) return [];

  const productResult = await publicSupabase
    .from("store_products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .in("id", normalizedIds)
    .eq("status", "active");
  const products = await hydrateProductRows(assertResult(productResult, "products by ids"));
  return products.sort(
    (a, b) =>
      (order.get(a.node.id) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b.node.id) ?? Number.MAX_SAFE_INTEGER),
  );
}

export async function fetchProductsByHandles(handles: string[]) {
  const normalizedHandles = [
    ...new Set(handles.map((handle) => handle.trim().toLowerCase()).filter(Boolean)),
  ];
  const order = new Map(normalizedHandles.map((handle, index) => [handle.toLowerCase(), index]));
  if (!order.size) return [];

  const productResult = await publicSupabase
    .from("store_products")
    .select(STOREFRONT_PRODUCT_SELECT)
    .in("handle", normalizedHandles)
    .eq("status", "active");
  const products = await hydrateProductRows(assertResult(productResult, "products by handles"));
  return products.sort(
    (a, b) =>
      (order.get(a.node.handle.toLowerCase()) ?? Number.MAX_SAFE_INTEGER) -
      (order.get(b.node.handle.toLowerCase()) ?? Number.MAX_SAFE_INTEGER),
  );
}

export async function fetchProductRecommendations(handle: string, first = 8) {
  const normalizedHandle = handle.trim().toLowerCase();
  if (!normalizedHandle || first <= 0) return [];

  const [snapshot, { rankProductRecommendations }] = await Promise.all([
    loadSnapshot(),
    import("@/lib/productRecommendations"),
  ]);
  const products = publicProducts(snapshot);
  const current = products.find((product) => product.node.handle === normalizedHandle);
  return current ? rankProductRecommendations(current, products, first) : [];
}

/** Starts (or reuses) the catalogue snapshot load so the first search answers instantly. */
export async function warmSearchIndex(): Promise<void> {
  await loadSnapshot();
}

export async function searchStorefront(term: string) {
  const normalized = term.trim();
  if (!normalized) {
    return { products: [] as StoreProduct[], collections: [] as StoreCollection[] };
  }

  const snapshot = await loadSnapshot();
  const products = publicProducts(snapshot)
    .map((product) => ({ product, score: productSearchScore(product, normalized) }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.product.node.title.localeCompare(b.product.node.title, "en", {
          numeric: true,
          sensitivity: "base",
        }),
    )
    .map((entry) => entry.product);

  const collections = (await fetchCollections(500))
    .map((collection) => ({
      collection,
      score: textSearchScore(normalized, collection.title, [
        collection.titleAr ?? "",
        collection.handle,
        collection.description,
      ]),
    }))
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.collection.title.localeCompare(b.collection.title, "en", {
          numeric: true,
          sensitivity: "base",
        }),
    )
    .map((entry) => entry.collection);

  return { products, collections };
}
