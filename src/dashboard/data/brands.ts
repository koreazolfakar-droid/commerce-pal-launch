import { rpcArgs } from "@/dashboard/lib/rpcArgs";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import {
  getDashboardRole,
  listDashboardProducts,
  type DashboardProduct,
} from "@/dashboard/data/catalog";
import { broadcastStorefrontRefresh, invalidateNativeStoreCache } from "@/lib/nativeStore";
import { safeStoreHref } from "@/lib/safeUrl";
import {
  convertProductImageToWebp,
  getImageCompressionPreset,
  type ImageBackgroundRemovalOptions,
} from "@/dashboard/lib/imageProcessing";

type BrandRow = Tables<"cms_brands">;

export type CatalogBrand = {
  id: string;
  name: string;
  slug: string;
  description: string;
  active: boolean;
  featured: boolean;
  order: number;
  logo?: string;
  logoScale?: number;
  logoOffsetX?: number;
  logoOffsetY?: number;
  coverImage?: string;
  website?: string;
  seoTitle?: string;
  seoDescription?: string;
  createdAt?: string;
  updatedAt?: string;
};

function throwIfError(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

async function requireDashboardStaff() {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard authentication is required.");
  return role;
}

const BRAND_MEDIA_BUCKET = "cms-media";
const BRAND_MEDIA_PREFIX = "brands";
const MAX_BRAND_MEDIA_BYTES = 10 * 1024 * 1024;

function brandStoragePathFromUrl(url: string) {
  const marker = `/storage/v1/object/public/${BRAND_MEDIA_BUCKET}/`;
  const index = url.indexOf(marker);
  if (index < 0) return null;
  const path = decodeURIComponent(url.slice(index + marker.length));
  return path.startsWith(`${BRAND_MEDIA_PREFIX}/`) ? path : null;
}

export async function uploadDashboardBrandImage(
  source: File,
  kind: "logo" | "cover",
  backgroundRemoval?: ImageBackgroundRemovalOptions,
) {
  await requireDashboardStaff();
  const conversion = await convertProductImageToWebp(
    source,
    kind === "logo" ? "1080" : "1920",
    getImageCompressionPreset(),
    kind === "logo" ? backgroundRemoval : undefined,
  );
  if (conversion.file.size > MAX_BRAND_MEDIA_BYTES) {
    throw new Error("The optimized image must be 10 MB or smaller.");
  }

  const unique =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const objectPath = `${BRAND_MEDIA_PREFIX}/${kind}s/${unique}.webp`;
  const { error } = await supabase.storage
    .from(BRAND_MEDIA_BUCKET)
    .upload(objectPath, conversion.file, {
      cacheControl: "31536000",
      upsert: false,
      contentType: "image/webp",
    });
  throwIfError(error, `Uploading brand ${kind} failed`);
  const { data } = supabase.storage.from(BRAND_MEDIA_BUCKET).getPublicUrl(objectPath);
  return { url: data.publicUrl, conversion };
}

export async function removeDashboardBrandImage(url: string) {
  const objectPath = brandStoragePathFromUrl(url);
  if (!objectPath) return;
  await requireDashboardStaff();
  // Duplicated or merged brands may share an image URL. Fail closed on uncertain references.
  const [logos, covers] = await Promise.all([
    supabase.from("cms_brands").select("id").eq("logo_url", url).limit(1),
    supabase.from("cms_brands").select("id").eq("cover_image_url", url).limit(1),
  ]);
  if (logos.error || covers.error || logos.data?.length || covers.data?.length) return;
  const { error } = await supabase.storage.from(BRAND_MEDIA_BUCKET).remove([objectPath]);
  throwIfError(error, "Removing unused brand image failed");
}

function mapBrand(row: BrandRow): CatalogBrand {
  const safeWebsite = safeStoreHref(row.href);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    active: row.is_visible,
    featured: row.is_featured,
    order: row.sort_order,
    ...(row.logo_url ? { logo: row.logo_url } : {}),
    logoScale: Math.min(2.5, Math.max(0.5, Number(row.logo_scale ?? 1))),
    logoOffsetX: Math.min(50, Math.max(-50, Number(row.logo_offset_x ?? 0))),
    logoOffsetY: Math.min(50, Math.max(-50, Number(row.logo_offset_y ?? 0))),
    ...(row.cover_image_url ? { coverImage: row.cover_image_url } : {}),
    ...(safeWebsite ? { website: safeWebsite } : {}),
    ...(row.seo_title ? { seoTitle: row.seo_title } : {}),
    ...(row.seo_description ? { seoDescription: row.seo_description } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toBrandPayload(brand: CatalogBrand) {
  const rawWebsite = brand.website?.trim() ?? "";
  const safeWebsite = rawWebsite ? safeStoreHref(rawWebsite) : null;
  if (rawWebsite && !safeWebsite) {
    throw new Error(
      "Brand website must be a site path, #anchor, or a valid http(s) URL without embedded credentials.",
    );
  }

  return {
    name: brand.name.trim(),
    slug: normalizeBrandSlug(brand.slug || brand.name),
    description: brand.description.trim(),
    is_visible: brand.active,
    is_featured: brand.featured,
    sort_order: Math.max(0, Math.trunc(brand.order)),
    logo_url: brand.logo?.trim() || null,
    logo_scale: Math.min(2.5, Math.max(0.5, Number(brand.logoScale ?? 1))),
    logo_offset_x: Math.min(50, Math.max(-50, Number(brand.logoOffsetX ?? 0))),
    logo_offset_y: Math.min(50, Math.max(-50, Number(brand.logoOffsetY ?? 0))),
    cover_image_url: brand.coverImage?.trim() || null,
    href: safeWebsite,
    seo_title: brand.seoTitle?.trim() || null,
    seo_description: brand.seoDescription?.trim() || null,
  };
}

export function normalizeBrandSlug(value: string) {
  return value
    .normalize("NFKD")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function createUniqueBrandSlug(value: string, brands: CatalogBrand[], excludeId?: string) {
  const base = normalizeBrandSlug(value) || "brand";
  const used = new Set(
    brands.filter((brand) => brand.id !== excludeId).map((brand) => brand.slug.toLowerCase()),
  );
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}

export function productBelongsToBrand(product: DashboardProduct, brand: CatalogBrand) {
  return product.brandId === brand.id;
}

export function getProductsForBrand(products: DashboardProduct[], brand: CatalogBrand) {
  return products.filter((product) => productBelongsToBrand(product, brand));
}

export function getBrandProductCount(products: DashboardProduct[], brand: CatalogBrand) {
  return getProductsForBrand(products, brand).length;
}

export function countProductsAssignedToValidBrands(
  products: DashboardProduct[],
  brands: CatalogBrand[],
) {
  const valid = new Set(brands.map((brand) => brand.id));
  return products.filter((product) => product.brandId && valid.has(product.brandId)).length;
}

export async function loadBrandsWorkspace() {
  await requireDashboardStaff();
  const [brandResult, products] = await Promise.all([
    supabase
      .from("cms_brands")
      .select("*")
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true }),
    listDashboardProducts(),
  ]);
  throwIfError(brandResult.error, "Loading brands failed");
  return {
    brands: ((brandResult.data ?? []) as BrandRow[]).map(mapBrand),
    products,
  };
}

export async function createDashboardBrand(brand: CatalogBrand) {
  await requireDashboardStaff();
  const payload = toBrandPayload(brand);
  const { data, error } = await supabase.from("cms_brands").insert(payload).select("*").single();
  throwIfError(error, "Creating brand failed");
  if (!data) throw new Error("Creating brand returned no record.");
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
  return mapBrand(data as BrandRow);
}

export async function importDashboardBrands(brands: CatalogBrand[]) {
  await requireDashboardStaff();
  if (!brands.length || brands.length > 100) throw new Error("Import 1–100 brands.");
  const payload = brands.map((brand) => toBrandPayload({ ...brand, active: false, featured: false }));
  const { data, error } = await supabase.from("cms_brands").insert(payload).select("*");
  throwIfError(error, "Importing brands failed");
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
  return ((data ?? []) as BrandRow[]).map(mapBrand);
}

export async function updateDashboardBrand(brand: CatalogBrand) {
  await requireDashboardStaff();

  const { data: existing, error: existingError } = await supabase
    .from("cms_brands")
    .select("logo_url,cover_image_url")
    .eq("id", brand.id)
    .single();
  throwIfError(existingError, "Loading brand before update failed");

  const payload = toBrandPayload(brand);
  const { data, error } = await supabase
    .from("cms_brands")
    .update(payload)
    .eq("id", brand.id)
    .select("*")
    .single();
  throwIfError(error, "Updating brand failed");
  if (!data) throw new Error("Updating brand returned no record.");

  const previousLogo = existing?.logo_url ?? null;
  const previousCover = existing?.cover_image_url ?? null;
  if (previousLogo && previousLogo !== payload.logo_url) {
    await removeDashboardBrandImage(previousLogo).catch(() => undefined);
  }
  if (previousCover && previousCover !== payload.cover_image_url) {
    await removeDashboardBrandImage(previousCover).catch(() => undefined);
  }

  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
  return mapBrand(data as BrandRow);
}

export type BrandBulkPatch = { active: boolean } | { featured: boolean };

export async function updateDashboardBrandVisibility(brandIds: string[], patch: BrandBulkPatch) {
  await requireDashboardStaff();
  const ids = [...new Set(brandIds.filter(Boolean))];
  if (!ids.length) return [];
  const payload = "active" in patch ? { is_visible: patch.active } : { is_featured: patch.featured };
  const { data, error } = await supabase.from("cms_brands").update(payload).in("id", ids).select("*");
  throwIfError(error, "Updating brand visibility failed");
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
  return ((data ?? []) as BrandRow[]).map(mapBrand);
}

export async function assignProductsToDashboardBrand(productIds: string[], brandId: string | null) {
  await requireDashboardStaff();
  const ids = [...new Set(productIds.filter(Boolean))];
  if (!ids.length) return;
  const { error } = await supabase
    .from("store_products")
    .update({ brand_id: brandId })
    .in("id", ids);
  throwIfError(error, "Assigning products to brand failed");
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
}

export async function deleteDashboardBrand(brandId: string, destinationBrandId: string | null) {
  await requireDashboardStaff();

  const { data: media, error: mediaError } = await supabase
    .from("cms_brands")
    .select("logo_url,cover_image_url")
    .eq("id", brandId)
    .single();
  throwIfError(mediaError, "Loading brand before deletion failed");

  const { error } = await supabase.rpc(
    "delete_store_brand",
    rpcArgs(
      destinationBrandId
        ? { p_brand_id: brandId, p_destination_brand_id: destinationBrandId }
        : { p_brand_id: brandId },
    ),
  );
  throwIfError(error, "Deleting brand failed");

  const unusedMedia = [media?.logo_url, media?.cover_image_url].filter((url): url is string =>
    Boolean(url),
  );
  await Promise.all(
    unusedMedia.map((url) => removeDashboardBrandImage(url).catch(() => undefined)),
  );

  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
}

export async function reorderDashboardBrands(brands: CatalogBrand[]) {
  await requireDashboardStaff();
  const items = brands.map((brand, index) => ({
    id: brand.id,
    sort_order: index + 1,
  })) satisfies Json[];
  const { error } = await supabase.rpc(
    "reorder_store_brands",
    rpcArgs({
      p_items: items as Json,
    }),
  );
  throwIfError(error, "Saving brand order failed");
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
}

export async function refreshDashboardProducts() {
  return listDashboardProducts();
}
