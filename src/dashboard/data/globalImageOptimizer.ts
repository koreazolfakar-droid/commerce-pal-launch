import { getDashboardRole } from "@/dashboard/data/catalog";
import {
  replaceDashboardMediaAssetWithWebp,
  type DashboardMediaAsset,
} from "@/dashboard/data/media";
import { convertProductThumbnailToWebp } from "@/dashboard/lib/imageProcessing";
import { supabase } from "@/integrations/supabase/client";
import { invalidateNativeStoreCache } from "@/lib/nativeStore";

export type GlobalImageSource =
  "media" | "product" | "brand" | "category" | "hero" | "section_banner" | "ad_card";

export type GlobalLegacyImageAsset = {
  key: string;
  source: GlobalImageSource;
  recordId: string;
  field: string;
  label: string;
  url: string;
  mimeType: string;
  sizeBytes: number | null;
  bucketId?: string;
  objectPath?: string;
  fileName: string;
};

const OUTPUT_BUCKET = "cms-media";
const OUTPUT_PREFIX = "optimized";
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024;

function throwIfError(error: { message: string } | null, label: string) {
  if (error) throw new Error(`${label}: ${error.message}`);
}

/**
 * Section banner images. The table arrives with its own migration, so before
 * that there is nothing to track. Any other failure stops the caller: guessing
 * "no references" here could delete an image that a banner still uses.
 */
async function loadSectionBannerImages() {
  const { data, error } = await supabase
    .from("cms_section_banners")
    .select("id,section_slug,image_url,desktop_image_url")
    .limit(5000);
  if (error?.code === "PGRST205" || error?.code === "42P01") return [];
  throwIfError(error, "Loading section banner images failed");
  return data ?? [];
}

/** Ad card images, read with the same care as the section banners above. */
async function loadAdCardImages() {
  const { data, error } = await supabase
    .from("cms_ad_cards")
    .select("id,link_slug,image_url,logo_url")
    .limit(5000);
  if (error?.code === "PGRST205" || error?.code === "42P01") return [];
  throwIfError(error, "Loading ad card images failed");
  return data ?? [];
}

async function requireDashboardAdmin() {
  const role = await getDashboardRole();
  if (role !== "admin") throw new Error("Only dashboard admins can optimize existing media.");
}

function mimeFromUrl(url: string) {
  const clean = url.split("?")[0].toLowerCase();
  if (clean.endsWith(".png")) return "image/png";
  if (clean.endsWith(".webp")) return "image/webp";
  if (clean.endsWith(".avif")) return "image/avif";
  if (clean.endsWith(".jpg") || clean.endsWith(".jpeg")) return "image/jpeg";
  return "";
}

function fileNameFromUrl(url: string, fallback: string) {
  try {
    const value = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
    return value || fallback;
  } catch {
    return fallback;
  }
}

function asset(
  source: GlobalImageSource,
  recordId: string,
  field: string,
  label: string,
  url: string,
  extra: Partial<GlobalLegacyImageAsset> = {},
): GlobalLegacyImageAsset {
  return {
    key: `${source}:${recordId}:${field}`,
    source,
    recordId,
    field,
    label,
    url,
    mimeType: extra.mimeType ?? mimeFromUrl(url),
    sizeBytes: extra.sizeBytes ?? null,
    fileName: extra.fileName ?? fileNameFromUrl(url, `${source}-image`),
    ...(extra.bucketId ? { bucketId: extra.bucketId } : {}),
    ...(extra.objectPath ? { objectPath: extra.objectPath } : {}),
  };
}

export async function loadGlobalLegacyImageAssets(): Promise<GlobalLegacyImageAsset[]> {
  await requireDashboardAdmin();

  const [
    mediaResult,
    productImageResult,
    productResult,
    brandResult,
    categoryResult,
    heroResult,
    sectionBanners,
    adCards,
  ] = await Promise.all([
    supabase
      .from("cms_media_assets")
      .select("id,bucket_id,object_path,file_name,mime_type,size_bytes")
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase
      .from("store_product_images")
      .select("id,product_id,url")
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase.from("store_products").select("id,title").limit(1000),
    supabase.from("cms_brands").select("id,name,logo_url,cover_image_url").limit(1000),
    supabase.from("store_categories").select("id,name,image_url").limit(1000),
    supabase
      .from("cms_hero_slides")
      .select("id,title,title_en,image_url,mobile_image_url")
      .limit(1000),
    loadSectionBannerImages(),
    loadAdCardImages(),
  ]);

  throwIfError(mediaResult.error, "Loading media assets failed");
  throwIfError(productImageResult.error, "Loading product images failed");
  throwIfError(productResult.error, "Loading product names failed");
  throwIfError(brandResult.error, "Loading brand images failed");
  throwIfError(categoryResult.error, "Loading category images failed");
  throwIfError(heroResult.error, "Loading hero images failed");

  const productNames = new Map(
    (productResult.data ?? []).map((row) => [row.id, row.title || "Product"]),
  );
  const rows: GlobalLegacyImageAsset[] = [];

  for (const row of mediaResult.data ?? []) {
    const { data: publicUrl } = supabase.storage.from(row.bucket_id).getPublicUrl(row.object_path);
    if (!publicUrl.publicUrl) continue;
    rows.push(
      asset("media", row.id, "object_path", row.file_name || "Media asset", publicUrl.publicUrl, {
        mimeType: row.mime_type ?? "",
        sizeBytes: row.size_bytes,
        fileName: row.file_name,
        bucketId: row.bucket_id,
        objectPath: row.object_path,
      }),
    );
  }

  for (const row of productImageResult.data ?? []) {
    if (!row.url) continue;
    rows.push(
      asset("product", row.id, "url", productNames.get(row.product_id) ?? "Product image", row.url),
    );
  }

  for (const row of brandResult.data ?? []) {
    if (row.logo_url)
      rows.push(asset("brand", row.id, "logo_url", `${row.name} · Logo`, row.logo_url));
    if (row.cover_image_url) {
      rows.push(
        asset("brand", row.id, "cover_image_url", `${row.name} · Cover`, row.cover_image_url),
      );
    }
  }

  for (const row of categoryResult.data ?? []) {
    if (row.image_url) rows.push(asset("category", row.id, "image_url", row.name, row.image_url));
  }

  for (const row of heroResult.data ?? []) {
    const title = row.title_en || row.title || "Hero slide";
    if (row.image_url)
      rows.push(asset("hero", row.id, "image_url", `${title} · Desktop`, row.image_url));
    if (row.mobile_image_url) {
      rows.push(
        asset("hero", row.id, "mobile_image_url", `${title} · Mobile`, row.mobile_image_url),
      );
    }
  }

  for (const row of sectionBanners) {
    for (const [field, device] of [
      ["image_url", "Mobile"],
      ["desktop_image_url", "Desktop"],
    ] as const) {
      const url = row[field];
      if (url)
        rows.push(asset("section_banner", row.id, field, `${row.section_slug} · ${device}`, url));
    }
  }

  for (const row of adCards) {
    if (row.image_url)
      rows.push(asset("ad_card", row.id, "image_url", `${row.link_slug} · Picture`, row.image_url));
    if (row.logo_url)
      rows.push(asset("ad_card", row.id, "logo_url", `${row.link_slug} · Logo`, row.logo_url));
  }

  return rows;
}

export type ProductThumbnailBackfillProgress = {
  completed: number;
  total: number;
  sourceBytes: number;
  thumbnailBytes: number;
  currentLabel: string;
};

export type ProductThumbnailBackfillResult = {
  processed: number;
  skipped: number;
  remaining: number;
  failed: Array<{ imageId: string; error: string }>;
  sourceBytes: number;
  thumbnailBytes: number;
};

export async function backfillStorefrontProductThumbnails(
  limit = 24,
  onProgress?: (progress: ProductThumbnailBackfillProgress) => void,
): Promise<ProductThumbnailBackfillResult> {
  await requireDashboardAdmin();

  const safeLimit = Math.min(250, Math.max(1, Math.trunc(limit)));
  const { data: imageRows, error: imageError } = await supabase
    .from("store_product_images")
    .select("id,product_id,url,thumbnail_url,is_primary,sort_order,created_at")
    .eq("is_primary", true)
    .is("thumbnail_url", null)
    .order("created_at", { ascending: false })
    .limit(500);
  throwIfError(imageError, "Loading missing primary product thumbnails failed");

  const candidateRows = (imageRows ?? []).filter((row) => Boolean(row.url));
  const productIds = [...new Set(candidateRows.map((row) => row.product_id))];

  if (!productIds.length) {
    return {
      processed: 0,
      skipped: 0,
      remaining: 0,
      failed: [],
      sourceBytes: 0,
      thumbnailBytes: 0,
    };
  }

  const { data: products, error: productError } = await supabase
    .from("store_products")
    .select("id,title")
    .in("id", productIds)
    .eq("status", "active");
  throwIfError(productError, "Loading active products for thumbnail backfill failed");

  const productNames = new Map((products ?? []).map((row) => [row.id, row.title || "Product"]));
  const eligibleRows = candidateRows.filter((row) => productNames.has(row.product_id));
  const pending = eligibleRows.slice(0, safeLimit);
  const total = pending.length;
  let processed = 0;
  const skipped = candidateRows.length - eligibleRows.length;
  let sourceBytes = 0;
  let thumbnailBytes = 0;
  const failed: Array<{ imageId: string; error: string }> = [];

  for (let index = 0; index < pending.length; index += 1) {
    const row = pending[index];
    const label = productNames.get(row.product_id) ?? "Product";
    onProgress?.({
      completed: index,
      total,
      sourceBytes,
      thumbnailBytes,
      currentLabel: label,
    });

    let objectPath: string | null = null;
    try {
      const response = await fetch(row.url, {
        cache: "no-store",
        mode: "cors",
        credentials: "omit",
      });
      if (!response.ok) {
        throw new Error(`Source download failed (HTTP ${response.status}).`);
      }

      const blob = await response.blob();
      const mimeType = blob.type || mimeFromUrl(row.url);
      if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(mimeType)) {
        throw new Error(`Unsupported source format: ${mimeType || "unknown"}.`);
      }

      const source = new File([blob], `product-${row.id}`, {
        type: mimeType,
        lastModified: Date.now(),
      });
      const conversion = await convertProductThumbnailToWebp(source);
      if (!conversion.file.size) throw new Error("Generated thumbnail is empty.");

      objectPath = `products/${row.product_id}/thumbnails/${row.id}.webp`;
      const { error: uploadError } = await supabase.storage
        .from(OUTPUT_BUCKET)
        .upload(objectPath, conversion.file, {
          cacheControl: "31536000",
          upsert: true,
          contentType: "image/webp",
        });
      throwIfError(uploadError, "Uploading product card thumbnail failed");

      const { data: publicUrl } = supabase.storage.from(OUTPUT_BUCKET).getPublicUrl(objectPath);
      const { error: updateError } = await supabase
        .from("store_product_images")
        .update({ thumbnail_url: publicUrl.publicUrl })
        .eq("id", row.id)
        .eq("product_id", row.product_id)
        .is("thumbnail_url", null);
      throwIfError(updateError, "Saving product card thumbnail failed");

      sourceBytes += source.size;
      thumbnailBytes += conversion.file.size;
      processed += 1;
    } catch (cause) {
      if (objectPath) {
        await supabase.storage
          .from(OUTPUT_BUCKET)
          .remove([objectPath])
          .catch(() => undefined);
      }
      failed.push({
        imageId: row.id,
        error: cause instanceof Error ? cause.message : "Thumbnail generation failed.",
      });
    }

    onProgress?.({
      completed: index + 1,
      total,
      sourceBytes,
      thumbnailBytes,
      currentLabel: label,
    });
  }

  if (processed) invalidateNativeStoreCache();

  return {
    processed,
    skipped,
    remaining: Math.max(0, eligibleRows.length - processed),
    failed,
    sourceBytes,
    thumbnailBytes,
  };
}

export async function downloadGlobalLegacyImage(assetRow: GlobalLegacyImageAsset): Promise<File> {
  await requireDashboardAdmin();
  const response = await fetch(assetRow.url, { cache: "no-store", mode: "cors" });
  if (!response.ok) throw new Error(`Download failed (${response.status}).`);
  const blob = await response.blob();
  const mimeType = blob.type || assetRow.mimeType || mimeFromUrl(assetRow.url);
  if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(mimeType)) {
    throw new Error(`Unsupported legacy format: ${mimeType || "unknown"}.`);
  }
  return new File([blob], assetRow.fileName || "legacy-image", {
    type: mimeType,
    lastModified: Date.now(),
  });
}

async function uploadOptimizedFile(assetRow: GlobalLegacyImageAsset, output: File) {
  if (output.type !== "image/webp") throw new Error("Optimized output must be WebP.");
  if (output.size <= 0) throw new Error("Optimized output is empty.");
  if (output.size > MAX_OUTPUT_BYTES) throw new Error("Optimized image must be 10 MB or smaller.");

  const unique =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const day = new Date().toISOString().slice(0, 10);
  const objectPath = `${OUTPUT_PREFIX}/${assetRow.source}/${day}/${unique}.webp`;

  const { error } = await supabase.storage.from(OUTPUT_BUCKET).upload(objectPath, output, {
    cacheControl: "31536000",
    upsert: false,
    contentType: "image/webp",
  });
  throwIfError(error, "Uploading optimized image failed");
  const { data } = supabase.storage.from(OUTPUT_BUCKET).getPublicUrl(objectPath);
  return { objectPath, url: data.publicUrl };
}

export async function replaceGlobalLegacyImageWithWebp(
  assetRow: GlobalLegacyImageAsset,
  output: File,
): Promise<GlobalLegacyImageAsset> {
  await requireDashboardAdmin();

  if (assetRow.source === "media") {
    if (!assetRow.bucketId || !assetRow.objectPath) {
      throw new Error("Media storage metadata is incomplete.");
    }
    const saved = await replaceDashboardMediaAssetWithWebp(
      {
        id: assetRow.recordId,
        bucketId: assetRow.bucketId,
        objectPath: assetRow.objectPath,
        fileName: assetRow.fileName,
        mimeType: assetRow.mimeType,
        sizeBytes: assetRow.sizeBytes,
        altText: "",
        url: assetRow.url,
        createdAt: "",
        updatedAt: "",
      } satisfies DashboardMediaAsset,
      output,
    );
    return {
      ...assetRow,
      url: saved.url,
      mimeType: saved.mimeType,
      sizeBytes: saved.sizeBytes,
      fileName: saved.fileName,
    };
  }

  const uploaded = await uploadOptimizedFile(assetRow, output);
  let error: { message: string } | null = null;

  if (assetRow.source === "product") {
    ({ error } = await supabase
      .from("store_product_images")
      .update({ url: uploaded.url, thumbnail_url: null })
      .eq("id", assetRow.recordId));
  } else if (assetRow.source === "brand") {
    const payload =
      assetRow.field === "logo_url"
        ? { logo_url: uploaded.url }
        : { cover_image_url: uploaded.url };
    ({ error } = await supabase.from("cms_brands").update(payload).eq("id", assetRow.recordId));
  } else if (assetRow.source === "category") {
    ({ error } = await supabase
      .from("store_categories")
      .update({ image_url: uploaded.url })
      .eq("id", assetRow.recordId));
  } else if (assetRow.source === "hero") {
    const payload =
      assetRow.field === "mobile_image_url"
        ? { mobile_image_url: uploaded.url }
        : { image_url: uploaded.url };
    ({ error } = await supabase
      .from("cms_hero_slides")
      .update(payload)
      .eq("id", assetRow.recordId));
  } else if (assetRow.source === "section_banner") {
    const payload =
      assetRow.field === "desktop_image_url"
        ? { desktop_image_url: uploaded.url }
        : { image_url: uploaded.url };
    ({ error } = await supabase
      .from("cms_section_banners")
      .update(payload)
      .eq("id", assetRow.recordId));
  } else if (assetRow.source === "ad_card") {
    const payload =
      assetRow.field === "logo_url" ? { logo_url: uploaded.url } : { image_url: uploaded.url };
    ({ error } = await supabase.from("cms_ad_cards").update(payload).eq("id", assetRow.recordId));
  }

  if (error) {
    await supabase.storage
      .from(OUTPUT_BUCKET)
      .remove([uploaded.objectPath])
      .catch(() => undefined);
    throw new Error(`Updating ${assetRow.source} image reference failed: ${error.message}`);
  }

  invalidateNativeStoreCache();
  return {
    ...assetRow,
    url: uploaded.url,
    mimeType: "image/webp",
    sizeBytes: output.size,
    fileName: output.name,
    bucketId: OUTPUT_BUCKET,
    objectPath: uploaded.objectPath,
  };
}

export type SafeCleanupCandidate = {
  key: string;
  bucketId: string;
  objectPath: string;
  fileName: string;
  sizeBytes: number;
  mimeType: string;
  reason: string;
};

export type SafeCleanupScan = {
  candidates: SafeCleanupCandidate[];
  reclaimableBytes: number;
  scannedObjects: number;
  referencedObjects: number;
};

const CLEANUP_PREFIXES = [
  "products",
  "brands",
  "categories",
  "hero",
  "section-banners",
  "ad-cards",
  "library",
  "variants",
  "settings",
] as const;

function storageObjectPathFromPublicUrl(url?: string | null) {
  if (!url) return null;
  const marker = `/storage/v1/object/public/${OUTPUT_BUCKET}/`;
  const index = url.indexOf(marker);
  if (index < 0) return null;
  const raw = url
    .slice(index + marker.length)
    .split("?")[0]
    .split("#")[0];
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function addReferencedUrl(paths: Set<string>, url?: string | null) {
  const objectPath = storageObjectPathFromPublicUrl(url);
  if (objectPath) paths.add(objectPath);
}

async function loadAllKnownReferencedObjectPaths(): Promise<Set<string>> {
  const [
    mediaResult,
    productImagesResult,
    variantsResult,
    brandsResult,
    categoriesResult,
    heroResult,
    settingsResult,
    sectionBanners,
    adCards,
  ] = await Promise.all([
    supabase
      .from("cms_media_assets")
      .select("bucket_id,object_path")
      .eq("bucket_id", OUTPUT_BUCKET)
      .limit(5000),
    supabase.from("store_product_images").select("url,thumbnail_url").limit(5000),
    supabase.from("store_product_variants").select("image_url").limit(5000),
    supabase.from("cms_brands").select("logo_url,cover_image_url").limit(5000),
    supabase.from("store_categories").select("image_url").limit(5000),
    supabase.from("cms_hero_slides").select("image_url,mobile_image_url").limit(5000),
    supabase.from("cms_site_settings").select("key,value_text").eq("key", "logo_url").limit(10),
    loadSectionBannerImages(),
    loadAdCardImages(),
  ]);

  throwIfError(mediaResult.error, "Loading media references failed");
  throwIfError(productImagesResult.error, "Loading product image references failed");
  throwIfError(variantsResult.error, "Loading variant image references failed");
  throwIfError(brandsResult.error, "Loading brand image references failed");
  throwIfError(categoriesResult.error, "Loading category image references failed");
  throwIfError(heroResult.error, "Loading hero image references failed");
  throwIfError(settingsResult.error, "Loading settings image references failed");

  const referenced = new Set<string>();

  for (const row of mediaResult.data ?? []) {
    if (row.object_path) referenced.add(row.object_path);
  }
  for (const row of productImagesResult.data ?? []) {
    addReferencedUrl(referenced, row.url);
    addReferencedUrl(referenced, row.thumbnail_url);
  }
  for (const row of variantsResult.data ?? []) addReferencedUrl(referenced, row.image_url);
  for (const row of brandsResult.data ?? []) {
    addReferencedUrl(referenced, row.logo_url);
    addReferencedUrl(referenced, row.cover_image_url);
  }
  for (const row of categoriesResult.data ?? []) addReferencedUrl(referenced, row.image_url);
  for (const row of heroResult.data ?? []) {
    addReferencedUrl(referenced, row.image_url);
    addReferencedUrl(referenced, row.mobile_image_url);
  }
  for (const row of settingsResult.data ?? []) addReferencedUrl(referenced, row.value_text);
  for (const row of sectionBanners) {
    addReferencedUrl(referenced, row.image_url);
    addReferencedUrl(referenced, row.desktop_image_url);
  }
  for (const row of adCards) {
    addReferencedUrl(referenced, row.image_url);
    addReferencedUrl(referenced, row.logo_url);
  }

  return referenced;
}

type ListedStorageObject = {
  name: string;
  id?: string | null;
  metadata?: {
    size?: number | string | null;
    mimetype?: string | null;
  } | null;
};

async function listStorageFilesRecursive(prefix: string): Promise<
  Array<{
    objectPath: string;
    sizeBytes: number;
    mimeType: string;
  }>
> {
  const output: Array<{ objectPath: string; sizeBytes: number; mimeType: string }> = [];
  const queue = [prefix];

  while (queue.length) {
    const folder = queue.shift()!;
    let offset = 0;

    while (true) {
      const { data, error } = await supabase.storage.from(OUTPUT_BUCKET).list(folder, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      throwIfError(error, `Listing storage folder ${folder} failed`);

      const rows = (data ?? []) as ListedStorageObject[];
      for (const row of rows) {
        const path = folder ? `${folder}/${row.name}` : row.name;
        if (row.id) {
          const rawSize = row.metadata?.size;
          const sizeBytes =
            typeof rawSize === "number"
              ? rawSize
              : typeof rawSize === "string"
                ? Number(rawSize) || 0
                : 0;
          output.push({
            objectPath: path,
            sizeBytes,
            mimeType: row.metadata?.mimetype ?? mimeFromUrl(path),
          });
        } else {
          queue.push(path);
        }
      }

      if (rows.length < 100) break;
      offset += rows.length;
    }
  }

  return output;
}

function isLegacyOriginalCandidate(objectPath: string) {
  if (objectPath.startsWith(`${OUTPUT_PREFIX}/`)) return false;
  const lower = objectPath.toLowerCase();
  return (
    lower.endsWith(".jpg") ||
    lower.endsWith(".jpeg") ||
    lower.endsWith(".png") ||
    lower.endsWith(".avif") ||
    lower.endsWith(".webp")
  );
}

export async function scanSafeOldOriginals(): Promise<SafeCleanupScan> {
  await requireDashboardAdmin();

  const referenced = await loadAllKnownReferencedObjectPaths();
  const allFiles: Array<{ objectPath: string; sizeBytes: number; mimeType: string }> = [];

  for (const prefix of CLEANUP_PREFIXES) {
    const rows = await listStorageFilesRecursive(prefix);
    allFiles.push(...rows);
  }

  const candidates = allFiles
    .filter((row) => isLegacyOriginalCandidate(row.objectPath))
    .filter((row) => !referenced.has(row.objectPath))
    .map<SafeCleanupCandidate>((row) => ({
      key: `${OUTPUT_BUCKET}:${row.objectPath}`,
      bucketId: OUTPUT_BUCKET,
      objectPath: row.objectPath,
      fileName: row.objectPath.split("/").pop() || row.objectPath,
      sizeBytes: row.sizeBytes,
      mimeType: row.mimeType,
      reason:
        "No current dashboard/storefront database reference points to this managed storage object.",
    }))
    .sort((a, b) => b.sizeBytes - a.sizeBytes);

  return {
    candidates,
    reclaimableBytes: candidates.reduce((sum, item) => sum + item.sizeBytes, 0),
    scannedObjects: allFiles.length,
    referencedObjects: referenced.size,
  };
}

export async function deleteSafeOldOriginals(candidates: SafeCleanupCandidate[]): Promise<{
  deleted: number;
  reclaimedBytes: number;
  failed: Array<{ objectPath: string; error: string }>;
}> {
  await requireDashboardAdmin();
  if (!candidates.length) return { deleted: 0, reclaimedBytes: 0, failed: [] };

  // Re-read references immediately before destructive work so a recently reused
  // image cannot be deleted based on a stale scan result.
  const referenced = await loadAllKnownReferencedObjectPaths();
  const safeNow = candidates.filter(
    (item) =>
      item.bucketId === OUTPUT_BUCKET &&
      isLegacyOriginalCandidate(item.objectPath) &&
      !referenced.has(item.objectPath),
  );

  let deleted = 0;
  let reclaimedBytes = 0;
  const failed: Array<{ objectPath: string; error: string }> = [];

  for (const item of safeNow) {
    const { error } = await supabase.storage.from(item.bucketId).remove([item.objectPath]);
    if (error) {
      failed.push({ objectPath: item.objectPath, error: error.message });
      continue;
    }
    deleted += 1;
    reclaimedBytes += item.sizeBytes;
  }

  return { deleted, reclaimedBytes, failed };
}
