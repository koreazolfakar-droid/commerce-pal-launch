import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { uploadDashboardMediaImage } from "@/dashboard/data/media";
import { requireFreshStaff } from "@/dashboard/data/sectionBanners";
import { loadAllRows } from "@/dashboard/lib/loadAllRows";
import { rpcArgs } from "@/dashboard/lib/rpcArgs";
import type { AdCardLinkType, AdCardPlacement } from "@/lib/adCards";
import { isMerchandisingCollection } from "@/lib/homeMerchandising";
import { broadcastStorefrontRefresh } from "@/lib/nativeStore";
import {
  bannerProductState,
  type BannerProductRow,
  type BannerProductState,
} from "@/lib/sectionBanners";

export type AdCardInput = {
  linkType: AdCardLinkType;
  linkSlug: string;
  titleAr: string;
  titleEn: string;
  logoUrl: string;
  imageUrl: string;
  productIds: string[];
  isEnabled: boolean;
  startsAt: string | null;
  endsAt: string | null;
  placement: AdCardPlacement;
};

export type DashboardAdCard = AdCardInput & { id: string };

/** A brand or collection page that a card can open. */
export type AdCardPage = {
  type: AdCardLinkType;
  slug: string;
  name: string;
  nameAr: string;
  logoUrl: string;
  onStore: boolean;
  productIds: Set<string>;
};

export type AdCardProductOption = {
  id: string;
  title: string;
  titleAr: string;
  state: BannerProductState;
};

export type AdCardsWorkspace = {
  cards: DashboardAdCard[];
  pages: AdCardPage[];
  products: AdCardProductOption[];
};

/** Named after what stands above the card, in the words of the store. The page translates them. */
export const AD_CARD_PLACE: Record<AdCardPlacement, string> = {
  after_hero: "Under the hero",
  after_categories: "Under the categories",
  after_brands: "Under the brands",
  after_featured: "Under the best sellers",
  after_deals: "Under today’s deals",
  after_new_items: "Under new arrivals",
  after_brand_sections: "At the end, under the brand sections",
};

// Database errors that staff can act on, in words they know. The page translates them.
const KNOWN_ERRORS: [RegExp, string][] = [
  [
    /PGRST205|PGRST202|42P01/,
    "Ad cards are not set up in the database yet. Apply the ad cards migration first.",
  ],
  [
    /ad_cards_changed/,
    "The list changed in another window, so the new order was not saved. The latest list is shown now.",
  ],
  [/ad_card_link_not_found/, "This brand or collection no longer exists. Choose another one."],
  [/ad_card_product_not_found/, "One of the products no longer exists. Choose another one."],
  [/ad_card_not_found/, "This card no longer exists. Refresh the page."],
  [/_enabled_needs_image/, "Add a picture before turning the card on."],
  [/_enabled_needs_title/, "Write the phrase before turning the card on."],
  [/_schedule/, "The end date must be after the start date."],
];

function throwIfError(error: { message: string; code?: string } | null, label: string) {
  if (!error) return;
  const known = KNOWN_ERRORS.find(([pattern]) => pattern.test(`${error.code} ${error.message}`));
  throw new Error(known ? known[1] : `${label}: ${error.message}`);
}

function mapCard(row: Tables<"cms_ad_cards">): DashboardAdCard {
  return {
    id: row.id,
    linkType: row.link_type as AdCardLinkType,
    linkSlug: row.link_slug,
    titleAr: row.title_ar ?? "",
    titleEn: row.title_en ?? "",
    logoUrl: row.logo_url ?? "",
    imageUrl: row.image_url ?? "",
    productIds: row.product_ids,
    isEnabled: row.is_enabled,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    placement: row.placement as AdCardPlacement,
  };
}

export async function loadAdCardsWorkspace(): Promise<AdCardsWorkspace> {
  await requireFreshStaff();
  const [cards, brands, collections, products] = await Promise.all([
    supabase.from("cms_ad_cards").select("*").order("sort_order").order("created_at"),
    supabase.from("cms_brands").select("id,name,slug,logo_url,is_visible").order("name"),
    supabase
      .from("store_collections")
      .select("title,title_ar,handle,is_active,links:store_collection_products(product_id)")
      .order("title"),
    loadAllRows(
      supabase
        .from("store_products")
        .select(
          "id,title,title_ar,status,brand_id,track_inventory,allow_backorder,stock_quantity,variants:store_product_variants(is_active,track_inventory,allow_backorder,stock_quantity)",
        )
        .neq("status", "archived")
        .order("title"),
    ),
  ]);
  throwIfError(cards.error, "Loading ad cards failed");
  throwIfError(brands.error, "Loading brands failed");
  throwIfError(collections.error, "Loading collections failed");
  throwIfError(products.error, "Loading products failed");

  const rows = products.data ?? [];
  return {
    cards: (cards.data ?? []).map(mapCard),
    pages: [
      ...(brands.data ?? []).map((row): AdCardPage => ({
        type: "brand",
        slug: row.slug,
        name: row.name,
        nameAr: "",
        logoUrl: row.logo_url ?? "",
        onStore: row.is_visible,
        productIds: new Set(
          rows.filter((product) => product.brand_id === row.id).map((product) => product.id),
        ),
      })),
      ...(collections.data ?? [])
        .filter((row) => !isMerchandisingCollection(row.handle))
        .map((row): AdCardPage => ({
          type: "collection",
          slug: row.handle,
          name: row.title,
          nameAr: row.title_ar ?? "",
          logoUrl: "",
          onStore: row.is_active,
          productIds: new Set(row.links.map((link) => link.product_id)),
        })),
    ],
    products: rows.map((row): AdCardProductOption => ({
      id: row.id,
      title: row.title,
      titleAr: row.title_ar ?? "",
      state: bannerProductState(row as BannerProductRow),
    })),
  };
}

/** Adds a card when `id` is null, otherwise saves that card. */
export async function saveAdCard(id: string | null, input: AdCardInput) {
  await requireFreshStaff();
  const { data, error } = await supabase.rpc(
    "save_cms_ad_card",
    rpcArgs({
      p_card_id: id,
      p_link_type: input.linkType,
      p_link_slug: input.linkSlug,
      p_title_ar: input.titleAr,
      p_title_en: input.titleEn,
      p_logo_url: input.logoUrl || null,
      p_image_url: input.imageUrl || null,
      p_product_ids: input.productIds,
      p_is_enabled: input.isEnabled,
      p_starts_at: input.startsAt,
      p_ends_at: input.endsAt,
      p_placement: input.placement,
    }),
  );
  throwIfError(error, "Saving the ad card failed");
  broadcastStorefrontRefresh();
  return mapCard(data as Tables<"cms_ad_cards">);
}

export async function setAdCardEnabled(id: string, isEnabled: boolean) {
  await requireFreshStaff();
  const { data, error } = await supabase.rpc("set_cms_ad_card_enabled", {
    p_card_id: id,
    p_is_enabled: isEnabled,
  });
  throwIfError(error, "Changing the ad card failed");
  broadcastStorefrontRefresh();
  return mapCard(data as Tables<"cms_ad_cards">);
}

/** `ids` is the complete list in its new order. */
export async function reorderAdCards(ids: string[]) {
  await requireFreshStaff();
  const { error } = await supabase.rpc("reorder_cms_ad_cards", { p_ids: ids });
  throwIfError(error, "Saving the order failed");
  broadcastStorefrontRefresh();
}

export const AD_CARD_RESOLUTION = { imageUrl: "1920", logoUrl: "1080" } as const;

export async function uploadAdCardImage(file: File, field: keyof typeof AD_CARD_RESOLUTION) {
  await requireFreshStaff();
  const asset = await uploadDashboardMediaImage(file, "", {
    prefix: "ad-cards",
    resolution: AD_CARD_RESOLUTION[field],
  });
  return asset.url;
}
