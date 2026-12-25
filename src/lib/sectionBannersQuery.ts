import { queryOptions } from "@tanstack/react-query";

import { publicSupabase } from "@/integrations/supabase/publicClient";
import {
  bannerProductState,
  type BannerProductState,
  type SectionBannerImages,
  type SectionBannerType,
} from "@/lib/sectionBanners";

export type HomeSectionBanner = SectionBannerImages & {
  id: string;
  sectionType: SectionBannerType;
  sectionSlug: string;
  sortOrder: number;
  endsAt: string | null;
  productId: string | null;
  hideWhenOutOfStock: boolean;
  /** Null when there is no product, or when customers cannot open it. */
  product: { handle: string; title: string; titleAr: string | null } | null;
  productState: BannerProductState;
};

/** The brand sections wait for this read, so a slow answer counts as no banners. */
const READ_TIMEOUT_MS = 5_000;

/**
 * Reads the banners a visitor may see. Row level security already drops the ones
 * that are off or outside their dates, and hides products that are not active.
 */
async function fetchSectionBanners(): Promise<HomeSectionBanner[]> {
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
  const { data, error } = await publicSupabase
    .from("cms_section_banners")
    .select(
      `id,section_type,section_slug,image_url,desktop_image_url,image_focal_x,image_focal_y,
       desktop_focal_x,desktop_focal_y,product_id,sort_order,ends_at,hide_when_out_of_stock,
       product:store_products(handle,title,title_ar,status,track_inventory,allow_backorder,stock_quantity,
         variants:store_product_variants(is_active,track_inventory,allow_backorder,stock_quantity))`,
    )
    .order("sort_order", { ascending: true })
    .abortSignal(controller.signal);
  globalThis.clearTimeout(timeout);
  // The home page then shows its sections without banners, or keeps the last ones it read.
  if (error) throw error;

  return data.flatMap((row) =>
    row.image_url
      ? [
          {
            id: row.id,
            sectionType: row.section_type as SectionBannerType,
            sectionSlug: row.section_slug,
            imageUrl: row.image_url,
            desktopImageUrl: row.desktop_image_url ?? "",
            imageFocalX: row.image_focal_x,
            imageFocalY: row.image_focal_y,
            desktopFocalX: row.desktop_focal_x,
            desktopFocalY: row.desktop_focal_y,
            sortOrder: row.sort_order,
            endsAt: row.ends_at,
            productId: row.product_id,
            hideWhenOutOfStock: row.hide_when_out_of_stock,
            product: row.product
              ? {
                  handle: row.product.handle,
                  title: row.product.title,
                  titleAr: row.product.title_ar,
                }
              : null,
            productState: bannerProductState(row.product),
          },
        ]
      : [],
  );
}

export const sectionBannersQueryOptions = () =>
  queryOptions({
    queryKey: ["storefront", "section-banners"],
    queryFn: fetchSectionBanners,
    staleTime: 60_000,
    // Like the hero: an open page catches up when the customer comes back to it.
    refetchOnWindowFocus: true,
    retry: false,
  });
