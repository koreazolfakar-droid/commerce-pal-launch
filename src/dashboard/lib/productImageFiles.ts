/**
 * Safe clean-up of product image files in storage.
 *
 * "Duplicate product" copies image rows (url, thumbnail_url) and variant image_url
 * as-is, so two products can point at the same storage file. A file may only be
 * removed when no row still uses it; when that cannot be checked, the file is kept
 * (an orphaned file costs a few KB, a removed shared file breaks another product).
 *
 * Pure module (no imports) so it can be tested with `node --test`.
 */

export type ProductImageFileCleanupResult =
  | "removed"
  | "kept-in-use"
  | "kept-unverified"
  | "not-owned";

export type ProductImageFileCleanupDeps = {
  /** Storage object path for a URL this app owns, or null for any other URL. */
  storagePath: (url: string) => string | null;
  /**
   * How many rows still reference the exact URL (store_product_images.url,
   * store_product_images.thumbnail_url, store_product_variants.image_url).
   * Return null when any lookup failed.
   */
  countReferences: (url: string) => Promise<number | null>;
  /** Removes the object; throws on failure. */
  removeObject: (path: string) => Promise<void>;
};

export async function removeProductImageFileIfUnused(
  url: string | null | undefined,
  deps: ProductImageFileCleanupDeps,
): Promise<ProductImageFileCleanupResult> {
  if (!url || !url.trim()) return "not-owned";
  const path = deps.storagePath(url);
  if (!path) return "not-owned";

  let references: number | null;
  try {
    references = await deps.countReferences(url);
  } catch {
    references = null;
  }
  if (references === null || !Number.isFinite(references) || references < 0) {
    return "kept-unverified";
  }
  if (references > 0) return "kept-in-use";

  await deps.removeObject(path);
  return "removed";
}
