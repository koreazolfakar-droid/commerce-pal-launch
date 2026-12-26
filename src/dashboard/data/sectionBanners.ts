import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { getDashboardMfaStatus, getDashboardRole } from "@/dashboard/data/catalog";
import { uploadDashboardMediaImage } from "@/dashboard/data/media";
import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { rpcArgs } from "@/dashboard/lib/rpcArgs";
import { broadcastStorefrontRefresh } from "@/lib/nativeStore";
import {
  bannerProductState,
  type BannerProductRow,
  type BannerProductState,
  type SectionBannerImages,
  type SectionBannerType,
} from "@/lib/sectionBanners";

export type SectionBannerInput = SectionBannerImages & {
  sectionType: SectionBannerType;
  sectionSlug: string;
  productId: string | null;
  isEnabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  hideWhenOutOfStock: boolean;
};

export type DashboardSectionBanner = SectionBannerInput & { id: string };

export type BannerSection = {
  type: SectionBannerType;
  slug: string;
  name: string;
  nameAr: string;
  /** Visible in the store and with at least one published product. */
  onStore: boolean;
};

export type BannerProduct = {
  id: string;
  title: string;
  titleAr: string;
  state: BannerProductState;
  brandSlug: string | null;
  categorySlug: string | null;
};

export type SectionBannersWorkspace = {
  banners: DashboardSectionBanner[];
  sections: BannerSection[];
  products: BannerProduct[];
};

export class SectionBannerVerificationRequiredError extends Error {
  constructor() {
    super("Dashboard verification expired. Verify again, then repeat this action.");
    this.name = "SectionBannerVerificationRequiredError";
  }
}

// Database errors that staff can act on, in words they know. The page translates them.
const KNOWN_ERRORS: [RegExp, string][] = [
  [
    /PGRST205|PGRST202|42P01/,
    "Section banners are not set up in the database yet. Apply the section banners migration first.",
  ],
  [
    /section_banners_changed/,
    "The list changed in another window, so the new order was not saved. The latest list is shown now.",
  ],
  [/section_not_found/, "This brand or category no longer exists. Choose another section."],
  [/section_banner_not_found/, "This banner no longer exists. Refresh the page."],
  [/cms_section_banners_section_key/, "This section already has a banner."],
  [/_enabled_needs_image/, "Add a mobile image before turning the banner on."],
  [/_schedule/, "The end date must be after the start date."],
];

function throwIfError(error: { message: string; code?: string } | null, label: string) {
  if (!error) return;
  const known = KNOWN_ERRORS.find(([pattern]) => pattern.test(`${error.code} ${error.message}`));
  throw new Error(known ? known[1] : `${label}: ${error.message}`);
}

export async function requireFreshStaff() {
  if (!(await getDashboardRole())) throw new Error("Dashboard authentication is required.");
  if (!(await getDashboardMfaStatus())?.ready) throw new SectionBannerVerificationRequiredError();
}

function mapBanner(row: Tables<"cms_section_banners">): DashboardSectionBanner {
  return {
    id: row.id,
    sectionType: row.section_type as SectionBannerType,
    sectionSlug: row.section_slug,
    imageUrl: row.image_url ?? "",
    desktopImageUrl: row.desktop_image_url ?? "",
    imageFocalX: row.image_focal_x,
    imageFocalY: row.image_focal_y,
    desktopFocalX: row.desktop_focal_x,
    desktopFocalY: row.desktop_focal_y,
    productId: row.product_id,
    isEnabled: row.is_enabled,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    hideWhenOutOfStock: row.hide_when_out_of_stock,
  };
}

export async function loadSectionBannersWorkspace(): Promise<SectionBannersWorkspace> {
  await requireFreshStaff();
  const [banners, brands, categories, products] = await Promise.all([
    supabase.from("cms_section_banners").select("*").order("sort_order").order("created_at"),
    supabase.from("cms_brands").select("id,name,slug,is_visible").order("name"),
    supabase.from("store_categories").select("id,name,name_ar,slug,is_active").order("name"),
    loadAllRows(
      supabase
        .from("store_products")
        .select(
          "id,title,title_ar,status,brand_id,category_id,track_inventory,allow_backorder,stock_quantity,variants:store_product_variants(is_active,track_inventory,allow_backorder,stock_quantity)",
        )
        .neq("status", "archived")
        .order("title"),
    ),
  ]);
  throwIfError(banners.error, "Loading section banners failed");
  throwIfError(brands.error, "Loading brands failed");
  throwIfError(categories.error, "Loading categories failed");
  throwIfError(products.error, "Loading products failed");

  const brandSlugs = new Map((brands.data ?? []).map((row) => [row.id, row.slug]));
  const categorySlugs = new Map((categories.data ?? []).map((row) => [row.id, row.slug]));
  const bannerProducts = (products.data ?? []).map((row): BannerProduct => ({
    id: row.id,
    title: row.title,
    titleAr: row.title_ar ?? "",
    state: bannerProductState(row as BannerProductRow),
    brandSlug: brandSlugs.get(row.brand_id ?? "") ?? null,
    categorySlug: categorySlugs.get(row.category_id ?? "") ?? null,
  }));
  const published = bannerProducts.filter((product) => product.state !== "unpublished");
  const stockedBrands = new Set(published.map((product) => product.brandSlug));
  const stockedCategories = new Set(published.map((product) => product.categorySlug));

  return {
    banners: (banners.data ?? []).map(mapBanner),
    sections: [
      { type: "deals", slug: "deals", name: "Today’s deals", nameAr: "عروض اليوم", onStore: true },
      ...(brands.data ?? []).map((row): BannerSection => ({
        type: "brand",
        slug: row.slug,
        name: row.name,
        nameAr: "",
        onStore: row.is_visible && stockedBrands.has(row.slug),
      })),
      ...(categories.data ?? []).map((row): BannerSection => ({
        type: "category",
        slug: row.slug,
        name: row.name,
        nameAr: row.name_ar ?? "",
        onStore: row.is_active && stockedCategories.has(row.slug),
      })),
    ],
    products: bannerProducts,
  };
}

/** Adds a banner when `id` is null, otherwise saves that banner. */
export async function saveSectionBanner(id: string | null, input: SectionBannerInput) {
  await requireFreshStaff();
  const { data, error } = await supabase.rpc(
    "save_cms_section_banner",
    rpcArgs({
      p_banner_id: id,
      p_section_type: input.sectionType,
      p_section_slug: input.sectionSlug,
      p_image_url: input.imageUrl || null,
      p_desktop_image_url: input.desktopImageUrl || null,
      p_image_focal_x: input.imageFocalX,
      p_image_focal_y: input.imageFocalY,
      p_desktop_focal_x: input.desktopFocalX,
      p_desktop_focal_y: input.desktopFocalY,
      p_product_id: input.productId,
      p_is_enabled: input.isEnabled,
      p_starts_at: input.startsAt,
      p_ends_at: input.endsAt,
      p_hide_when_out_of_stock: input.hideWhenOutOfStock,
    }),
  );
  throwIfError(error, "Saving the section banner failed");
  broadcastStorefrontRefresh();
  return mapBanner(data as Tables<"cms_section_banners">);
}

export async function setSectionBannerEnabled(id: string, isEnabled: boolean) {
  await requireFreshStaff();
  const { data, error } = await supabase.rpc("set_cms_section_banner_enabled", {
    p_banner_id: id,
    p_is_enabled: isEnabled,
  });
  throwIfError(error, "Changing the section banner failed");
  broadcastStorefrontRefresh();
  return mapBanner(data as Tables<"cms_section_banners">);
}

/** `ids` is the complete list in its new order. */
export async function reorderSectionBanners(ids: string[]) {
  await requireFreshStaff();
  const { error } = await supabase.rpc("reorder_cms_section_banners", { p_ids: ids });
  throwIfError(error, "Saving the order failed");
  broadcastStorefrontRefresh();
}

export const SECTION_BANNER_RESOLUTION = { mobile: "1440", desktop: "2560" } as const;

export async function uploadSectionBannerImage(file: File, device: "mobile" | "desktop") {
  await requireFreshStaff();
  const asset = await uploadDashboardMediaImage(file, "", {
    prefix: "section-banners",
    resolution: SECTION_BANNER_RESOLUTION[device],
  });
  return asset.url;
}
