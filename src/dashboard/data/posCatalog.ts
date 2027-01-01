import { getDashboardRole } from "@/dashboard/data/catalog";
import type { PosCatalogItem } from "@/dashboard/data/billing";
import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { supabase } from "@/integrations/supabase/client";

/** A product as a tile at the register: what can be sold of it, ready for the cart. */
export type PosBrowseProduct = {
  id: string;
  title: string;
  titleAr: string | null;
  categoryId: string | null;
  bestSeller: boolean;
  imageUrl: string | null;
  items: PosCatalogItem[];
};
export type PosBrowseCategory = { id: string; name: string; nameAr: string | null };
export type PosBrowse = { products: PosBrowseProduct[]; categories: PosBrowseCategory[] };

/** An item that cannot be sold now; the same rule as the register's search list. */
export function posItemIsOut(
  item: Pick<PosCatalogItem, "trackInventory" | "allowBackorder" | "stock">,
) {
  return item.trackInventory && !item.allowBackorder && item.stock <= 0;
}

/**
 * Everything on sale, for the register's product tiles. Reads only what
 * pos_catalog_search would also return (active products, active variants);
 * the sale itself is still priced and checked by the database.
 */
export async function loadPosBrowse(): Promise<PosBrowse> {
  if (!(await getDashboardRole())) throw new Error("Staff access is required");
  const [products, variants, images, categories] = await Promise.all([
    loadAllRows(
      supabase
        .from("store_products")
        .select(
          "id,title,title_ar,category_id,currency,sku,barcode,serial_tracking,best_seller,status",
        )
        .eq("status", "active")
        .order("best_seller", { ascending: false })
        .order("title", { ascending: true }),
    ),
    loadAllRows(
      supabase
        .from("store_product_variants")
        .select(
          "id,product_id,title,sku,barcode,price,stock_quantity,track_inventory,allow_backorder,image_url,is_active,sort_order",
        )
        .eq("is_active", true)
        .order("sort_order", { ascending: true }),
    ),
    loadAllRows(
      supabase
        .from("store_product_images")
        .select("id,product_id,url,thumbnail_url,is_primary,sort_order")
        .order("sort_order", { ascending: true }),
    ),
    loadAllRows(
      supabase
        .from("store_categories")
        .select("id,name,name_ar,sort_order")
        .order("sort_order", { ascending: true }),
    ),
  ]);
  const failed = products.error ?? variants.error ?? images.error ?? categories.error;
  if (failed) throw new Error(failed.message);

  const pictures = new Map<string, { url: string; thumbnail: string }>();
  for (const image of [...(images.data ?? [])].sort(
    (a, b) => Number(b.is_primary) - Number(a.is_primary) || a.sort_order - b.sort_order,
  )) {
    if (!pictures.has(image.product_id))
      pictures.set(image.product_id, {
        url: image.url,
        thumbnail: image.thumbnail_url || image.url,
      });
  }
  const variantsOf = new Map<string, NonNullable<typeof variants.data>>();
  for (const variant of variants.data ?? []) {
    const list = variantsOf.get(variant.product_id);
    if (list) list.push(variant);
    else variantsOf.set(variant.product_id, [variant]);
  }

  const shown = (products.data ?? []).flatMap((product): PosBrowseProduct[] => {
    const own = variantsOf.get(product.id);
    if (!own?.length) return [];
    const picture = pictures.get(product.id);
    return [
      {
        id: product.id,
        title: product.title,
        titleAr: product.title_ar,
        categoryId: product.category_id,
        bestSeller: Boolean(product.best_seller),
        imageUrl: picture?.thumbnail ?? own.find((variant) => variant.image_url)?.image_url ?? null,
        items: own.map((variant) => ({
          productId: product.id,
          variantId: variant.id,
          title: product.title,
          titleAr: product.title_ar,
          variantTitle: variant.title ?? "",
          sku: variant.sku ?? product.sku,
          barcode: variant.barcode ?? product.barcode,
          price: Number(variant.price),
          currency: product.currency,
          stock: Number(variant.stock_quantity),
          trackInventory: Boolean(variant.track_inventory),
          allowBackorder: Boolean(variant.allow_backorder),
          serialTracking: Boolean(product.serial_tracking),
          imageUrl: variant.image_url ?? picture?.url ?? null,
          matchedSerial: null,
        })),
      },
    ];
  });
  const used = new Set(shown.map((product) => product.categoryId));
  return {
    products: shown,
    categories: (categories.data ?? [])
      .filter((category) => used.has(category.id))
      .map((category) => ({ id: category.id, name: category.name, nameAr: category.name_ar })),
  };
}
