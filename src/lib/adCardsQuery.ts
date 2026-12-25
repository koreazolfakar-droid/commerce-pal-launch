import { queryOptions } from "@tanstack/react-query";

import { publicSupabase } from "@/integrations/supabase/publicClient";
import type { AdCardLinkType } from "@/lib/adCards";

export type HomeAdCard = {
  id: string;
  linkType: AdCardLinkType;
  linkSlug: string;
  /** The brand or collection itself, for the logo and its description. */
  linkName: string;
  titleAr: string;
  titleEn: string;
  logoUrl: string;
  imageUrl: string;
  productIds: string[];
  endsAt: string | null;
};

const READ_TIMEOUT_MS = 5_000;

/**
 * Reads the cards a visitor may see. Row level security already drops the ones
 * that are off or outside their dates. A card of a brand or collection that is
 * hidden is dropped here, because its page would not open.
 */
async function fetchAdCards(): Promise<HomeAdCard[]> {
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
  const cards = await publicSupabase
    .from("cms_ad_cards")
    .select("id,link_type,link_slug,title_ar,title_en,logo_url,image_url,product_ids,ends_at")
    .order("sort_order", { ascending: true })
    .abortSignal(signal);
  if (cards.error) throw cards.error;

  const slugs = (type: AdCardLinkType) =>
    cards.data.filter((row) => row.link_type === type).map((row) => row.link_slug);
  const brandSlugs = slugs("brand");
  const collectionSlugs = slugs("collection");
  const [brands, collections] = await Promise.all([
    brandSlugs.length
      ? publicSupabase
          .from("cms_brands")
          .select("slug,name,logo_url")
          .eq("is_visible", true)
          .in("slug", brandSlugs)
          .abortSignal(signal)
      : null,
    collectionSlugs.length
      ? publicSupabase
          .from("store_collections")
          .select("handle,title")
          .eq("is_active", true)
          .in("handle", collectionSlugs)
          .abortSignal(signal)
      : null,
  ]);
  if (brands?.error) throw brands.error;
  if (collections?.error) throw collections.error;

  const pages = new Map<string, { name: string; logoUrl: string }>([
    ...(brands?.data ?? []).map(
      (row) => [`brand:${row.slug}`, { name: row.name, logoUrl: row.logo_url ?? "" }] as const,
    ),
    ...(collections?.data ?? []).map(
      (row) => [`collection:${row.handle}`, { name: row.title, logoUrl: "" }] as const,
    ),
  ]);

  return cards.data.flatMap((row) => {
    const page = pages.get(`${row.link_type}:${row.link_slug}`);
    if (!page || !row.image_url) return [];
    return [
      {
        id: row.id,
        linkType: row.link_type as AdCardLinkType,
        linkSlug: row.link_slug,
        linkName: page.name,
        titleAr: row.title_ar ?? "",
        titleEn: row.title_en ?? "",
        logoUrl: row.logo_url || page.logoUrl,
        imageUrl: row.image_url,
        productIds: row.product_ids,
        endsAt: row.ends_at,
      },
    ];
  });
}

export const adCardsQueryOptions = () =>
  queryOptions({
    queryKey: ["storefront", "ad-cards"],
    queryFn: fetchAdCards,
    staleTime: 60_000,
    // Like the hero: an open page catches up when the customer comes back to it.
    refetchOnWindowFocus: true,
    retry: false,
  });
