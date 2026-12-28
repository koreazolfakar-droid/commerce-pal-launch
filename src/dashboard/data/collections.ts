import { getDashboardRole } from "@/dashboard/data/catalog";
import {
  CollectionError,
  collectionError,
  isUnanswered,
  type DatabaseAnswer,
} from "@/dashboard/lib/collectionErrors";
import {
  changedCollectionFields,
  collectionInput,
  storedCollectionInput,
  type CollectionInput,
} from "@/dashboard/lib/collectionForm";
import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { rpcArgs } from "@/dashboard/lib/rpcArgs";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { broadcastStorefrontRefresh, invalidateNativeStoreCache } from "@/lib/nativeStore";

type CollectionRow = Tables<"store_collections">;

export type DashboardCollectionInput = CollectionInput;
export type DashboardCollection = CollectionInput & {
  id: string;
  sortOrder: number;
  /** Changes with every saved edit of the fields. A save names the version it started from. */
  version: number;
  createdAt: string;
  updatedAt: string;
};
export type DashboardCollectionListItem = DashboardCollection & { productCount: number };
export type DashboardCollectionRow = DashboardCollectionListItem & {
  /** Picture of the first product that has one, for a collection without its own. */
  coverUrl: string;
};

export type CollectionProduct = {
  id: string;
  title: string;
  titleAr: string;
  status: string;
  publishedAt: string | null;
  sku: string;
  price: number;
  currency: string;
  stockQuantity: number;
  trackInventory: boolean;
  variantCount: number;
  imageUrl: string;
  isMember: boolean;
  /** Place in the collection, counted from 1. Null when the product is not in it. */
  position: number | null;
};
export type CollectionProductQuery = {
  membership: "all" | "in" | "out";
  search?: string;
  brandId?: string;
  categoryId?: string;
  status?: string;
  offset?: number;
  limit?: number;
};
/** Both lists are complete, so a change can be undone by storing `previousIds` again. */
export type CollectionProductsChange = { changed: boolean; previousIds: string[]; ids: string[] };

async function requireDashboardStaff() {
  const role = await getDashboardRole();
  if (!role) throw new Error("Dashboard authentication is required.");
  return role;
}

const RETRY_DELAY_MS = 700;

/**
 * Every request here is safe to repeat: the database answers the second copy of a
 * change it already stored with the stored state. So a lost answer is asked for
 * once more, and only then reported as unconfirmed.
 */
async function answer<T extends DatabaseAnswer>(send: () => PromiseLike<T>, action: string) {
  let result = await send();
  if (isUnanswered(result)) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    result = await send();
  }
  if (result.error) throw collectionError(result, action);
  return result;
}

function storefrontChanged() {
  invalidateNativeStoreCache();
  broadcastStorefrontRefresh();
}

function mapCollection(row: CollectionRow): DashboardCollection {
  return {
    id: row.id,
    handle: row.handle,
    title: row.title,
    titleAr: row.title_ar ?? "",
    description: row.description,
    imageUrl: row.image_url ?? "",
    sortOrder: row.sort_order,
    version: row.version,
    isActive: row.is_active,
    isFeatured: row.is_featured,
    seoTitle: row.seo_title ?? "",
    seoDescription: row.seo_description ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const WITH_COUNT = "*, products:store_collection_products(count)" as const;
type CountedRow = CollectionRow & { products: { count: number }[] };
const mapCounted = ({ products, ...row }: CountedRow): DashboardCollectionListItem => ({
  ...mapCollection(row),
  productCount: products[0]?.count ?? 0,
});

// "!inner" skips products without a picture, never the collection itself.
const WITH_COVER =
  `${WITH_COUNT}, cover:store_collection_products(product:store_products!inner(images:store_product_images!inner(url, thumbnail_url)))` as const;

export async function listDashboardCollections(): Promise<DashboardCollectionRow[]> {
  await requireDashboardStaff();
  const { data, error } = await loadAllRows(
    supabase
      .from("store_collections")
      .select(WITH_COVER)
      .order("sort_order", { referencedTable: "cover" })
      .order("product_id", { referencedTable: "cover" })
      .limit(1, { referencedTable: "cover" })
      .order("is_primary", { referencedTable: "cover.product.images", ascending: false })
      .order("sort_order", { referencedTable: "cover.product.images" })
      .limit(1, { referencedTable: "cover.product.images" })
      .order("sort_order", { ascending: true })
      .order("title", { ascending: true }),
  );
  if (error) throw new Error(`Loading collections failed: ${error.message}`);
  return (data ?? []).map(({ cover, ...row }) => {
    const image = cover[0]?.product.images[0];
    return { ...mapCounted(row), coverUrl: image?.thumbnail_url || image?.url || "" };
  });
}

/** The collection alone. Its products are read page by page with `listCollectionProducts`. */
export async function getDashboardCollection(
  id: string,
): Promise<DashboardCollectionListItem | null> {
  await requireDashboardStaff();
  const { data, error } = await supabase
    .from("store_collections")
    .select(WITH_COUNT)
    .eq("id", id)
    .maybeSingle();
  // An address that is not an id cannot be a collection.
  if (error?.code === "22P02") return null;
  if (error) throw new Error(`Loading collection failed: ${error.message}`);
  return data ? mapCounted(data) : null;
}

type ProductPayload = {
  id: string;
  title: string;
  title_ar: string | null;
  status: string;
  published_at: string | null;
  sku: string | null;
  price: number | null;
  currency: string;
  stock_quantity: number;
  track_inventory: boolean;
  variant_count: number;
  image_url: string | null;
  is_member: boolean;
  position: number | null;
};

/** One page of the catalog, searched and counted in the database. */
export async function listCollectionProducts(
  collectionId: string,
  query: CollectionProductQuery,
): Promise<{ total: number; items: CollectionProduct[] }> {
  await requireDashboardStaff();
  const { data } = await answer(
    () =>
      supabase.rpc(
        "search_collection_products",
        rpcArgs({
          p_collection_id: collectionId,
          p_search: query.search?.trim() || null,
          p_brand_id: query.brandId || null,
          p_category_id: query.categoryId || null,
          p_status: query.status || null,
          p_membership: query.membership,
          p_limit: query.limit ?? 25,
          p_offset: query.offset ?? 0,
        }),
      ),
    "Loading products failed",
  );
  const page = data as unknown as { total: number; items: ProductPayload[] };
  return {
    total: page.total,
    items: page.items.map((row) => ({
      id: row.id,
      title: row.title,
      titleAr: row.title_ar ?? "",
      status: row.status,
      publishedAt: row.published_at,
      sku: row.sku ?? "",
      price: Number(row.price ?? 0),
      currency: row.currency,
      stockQuantity: row.stock_quantity,
      trackInventory: row.track_inventory,
      variantCount: row.variant_count,
      imageUrl: row.image_url ?? "",
      isMember: row.is_member,
      position: row.position,
    })),
  };
}

const profileArgs = (input: CollectionInput) => ({
  p_title: input.title,
  p_handle: input.handle,
  p_title_ar: input.titleAr || null,
  p_description: input.description,
  p_image_url: input.imageUrl || null,
  p_is_active: input.isActive,
  p_is_featured: input.isFeatured,
  p_seo_title: input.seoTitle || null,
  p_seo_description: input.seoDescription || null,
});

/**
 * `id` names this draft. When an earlier attempt was stored but its answer was
 * lost, trying again with the same id returns that collection instead of adding
 * a second one, and what staff changed in between is saved on top of it.
 */
export async function createDashboardCollection(
  input: CollectionInput,
  id: string = crypto.randomUUID(),
): Promise<DashboardCollection> {
  await requireDashboardStaff();
  const { data } = await answer(
    () => supabase.rpc("create_store_collection", rpcArgs({ ...profileArgs(input), p_id: id })),
    "Creating collection failed",
  );
  const created = data as unknown as CollectionRow | null;
  if (!created?.id) throw new Error("Creating collection returned no row.");
  storefrontChanged();
  const stored = mapCollection(created);
  const wanted = storedCollectionInput(input);
  if (wanted.handle && changedCollectionFields(collectionInput(stored), wanted).length) {
    return updateDashboardCollection(stored.id, wanted, stored.version);
  }
  return mapCollection(created);
}

/** `expectedVersion` refuses the save when someone else saved the fields meanwhile. */
export async function updateDashboardCollection(
  id: string,
  input: CollectionInput,
  expectedVersion: number,
): Promise<DashboardCollection> {
  await requireDashboardStaff();
  const { data } = await answer(
    () =>
      supabase.rpc(
        "update_store_collection",
        rpcArgs({
          p_collection_id: id,
          ...profileArgs(input),
          p_expected_version: expectedVersion,
        }),
      ),
    "Updating collection failed",
  );
  const updated = data as unknown as CollectionRow | null;
  if (!updated?.id) throw new Error("Updating collection returned no row.");
  storefrontChanged();
  return mapCollection(updated);
}

export async function deleteDashboardCollection(id: string): Promise<void> {
  await requireDashboardStaff();
  let sent = 0;
  try {
    await answer(() => {
      sent += 1;
      return supabase.rpc("delete_store_collection", rpcArgs({ p_collection_id: id }));
    }, "Deleting collection failed");
  } catch (cause) {
    // The first request deleted it and only its answer was lost.
    const alreadyGone = sent > 1 && cause instanceof CollectionError && cause.code === "missing";
    if (!alreadyGone) throw cause;
  }
  storefrontChanged();
}

function productsChange(data: unknown): CollectionProductsChange {
  const change = data as {
    changed: boolean;
    previous_product_ids: string[];
    product_ids: string[];
  };
  storefrontChanged();
  return {
    changed: change.changed,
    previousIds: change.previous_product_ids,
    ids: change.product_ids,
  };
}

/** Adds at the end. Products that are already in the collection keep their place. */
export async function addCollectionProducts(id: string, productIds: string[]) {
  await requireDashboardStaff();
  const { data } = await answer(
    () =>
      supabase.rpc(
        "add_store_collection_products",
        rpcArgs({ p_collection_id: id, p_product_ids: productIds }),
      ),
    "Adding products failed",
  );
  return productsChange(data);
}

export async function removeCollectionProducts(id: string, productIds: string[]) {
  await requireDashboardStaff();
  const { data } = await answer(
    () =>
      supabase.rpc(
        "remove_store_collection_products",
        rpcArgs({ p_collection_id: id, p_product_ids: productIds }),
      ),
    "Removing products failed",
  );
  return productsChange(data);
}

/** Next to a product staff can see, or to a place counted from 1. */
export type CollectionProductTarget = { before: string } | { after: string } | { position: number };

export async function moveCollectionProduct(
  id: string,
  productId: string,
  target: CollectionProductTarget,
) {
  await requireDashboardStaff();
  const { data } = await answer(
    () =>
      supabase.rpc(
        "move_store_collection_product",
        rpcArgs({
          p_collection_id: id,
          p_product_id: productId,
          ...("before" in target ? { p_before_product_id: target.before } : {}),
          ...("after" in target ? { p_after_product_id: target.after } : {}),
          ...("position" in target ? { p_position: target.position } : {}),
        }),
      ),
    "Moving the product failed",
  );
  return productsChange(data);
}

/**
 * Stores a complete list. Only for a new collection and for Undo: name the list
 * you expect there, and a colleague's change is refused instead of overwritten.
 */
export async function saveDashboardCollectionProducts(
  id: string,
  productIds: string[],
  expectedProductIds: string[] | null = null,
) {
  await requireDashboardStaff();
  const { data } = await answer(
    () =>
      supabase.rpc(
        "set_store_collection_products",
        rpcArgs({
          p_collection_id: id,
          p_product_ids: productIds,
          p_expected_product_ids: expectedProductIds,
        }),
      ),
    "Saving collection products failed",
  );
  return productsChange(data);
}

/** `expectedIds` is the order staff saw. The complete list is stored, or nothing. */
export async function reorderDashboardCollections(
  collections: Array<{ id: string; sortOrder: number }>,
  expectedIds: string[],
): Promise<void> {
  await requireDashboardStaff();
  await answer(
    () =>
      supabase.rpc(
        "reorder_store_collections",
        rpcArgs({
          p_items: collections.map((item) => ({ id: item.id, sort_order: item.sortOrder })),
          p_expected_ids: expectedIds,
        }),
      ),
    "Reordering collections failed",
  );
  storefrontChanged();
}
