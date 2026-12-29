import type { CatalogDetails, ProductCondition } from "@/lib/advancedProduct";

/**
 * Canonical Space Call storefront data shapes.
 *
 * These types describe the Supabase-native commerce model consumed by the UI.
 * They intentionally carry no external commerce runtime dependency.
 */
export interface StoreProductNode {
  id: string;
  title: string;
  titleAr?: string;
  description: string;
  descriptionAr?: string;
  descriptionHtml?: string;
  handle: string;
  vendor?: string;
  vendorSlug?: string;
  vendorHidden?: boolean;
  /** Immutable Dashboard category assignment; productType is a separate, editable label. */
  categoryId?: string | null;
  /** Slug of the active managed category, resolved through the category ID. */
  categorySlug?: string;
  categoryName?: string;
  productType?: string;
  condition?: ProductCondition;
  catalogDetails?: CatalogDetails;
  variantConditions?: ProductCondition[];
  noindex?: boolean;
  canonicalPath?: string;
  seoTitle?: string;
  seoDescription?: string;
  availableForSale?: boolean;
  createdAt?: string;
  updatedAt?: string;
  tags?: string[];
  specificationGroups?: Array<{
    title: string;
    titleAr?: string;
    rows: Array<{ label: string; labelAr?: string; value: string }>;
  }>;
  priceRange: { minVariantPrice: { amount: string; currencyCode: string } };
  compareAtPriceRange?: { minVariantPrice: { amount: string; currencyCode: string } };
  images: {
    edges: Array<{
      node: { url: string; thumbnailUrl?: string; altText: string | null };
    }>;
  };
  collections?: { edges: Array<{ node: { handle: string; title: string } }> };
  variants: {
    edges: Array<{
      node: {
        id: string;
        title: string;
        price: { amount: string; currencyCode: string };
        compareAtPrice?: { amount: string; currencyCode: string } | null;
        availableForSale: boolean;
        condition?: ProductCondition;
        catalogDetails?: CatalogDetails;
        warrantyOverride?: boolean;
        trackInventory?: boolean;
        allowBackorder?: boolean;
        stockQuantity?: number;
        sku?: string | null;
        barcode?: string | null;
        weight?: number | null;
        weightUnit?: string | null;
        image?: { url: string; altText: string | null } | null;
        selectedOptions: Array<{ name: string; value: string }>;
      };
    }>;
  };
  options: Array<{ name: string; values: string[] }>;
}

export interface StoreProduct {
  node: StoreProductNode;
}

export interface StoreCollection {
  id: string;
  handle: string;
  title: string;
  titleAr?: string;
  description: string;
  /** Staff picked it. It is only here at all because it is active too. */
  isFeatured: boolean;
  seoTitle?: string;
  seoDescription?: string;
  image: { url: string; altText: string | null } | null;
}

/** By collection id: a picture of its products, for a collection without its own. */
export type StoreCollectionCovers = Record<string, { url: string; thumbnailUrl?: string }>;
