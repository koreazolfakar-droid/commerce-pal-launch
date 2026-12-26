import { queryOptions } from "@tanstack/react-query";

import { publicSupabase } from "@/integrations/supabase/publicClient";
import type { AdCardLinkType, AdCardPlacement } from "@/lib/adCards";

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
  placement: AdCardPlacement;
};

const READ_TIMEOUT_MS = 5_000;
/** The page itself waits for this read, so it gives up early and leaves it to the browser. */
const SERVER_READ_TIMEOUT_MS = 800;

/**
 * Reads the cards a visitor may see. Row level security already drops the ones
 * that are off or outside their dates. A card of a brand or collection that is
 * hidden is dropped here, because its page would not open.
 */
async function fetchAdCards(timeout = READ_TIMEOUT_MS): Promise<HomeAdCard[]> {
  const signal = AbortSignal.timeout(timeout);
  const cards = await publicSupabase
    .from("cms_ad_cards")
    .select(
      "id,link_type,link_slug,title_ar,title_en,logo_url,image_url,product_ids,ends_at,placement",
    )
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
        placement: row.placement as AdCardPlacement,
      },
    ];
  });
}

/**
 * The cards of the page the server sends: one that stands near the top would
 * push the page down if it came later. Null means that the browser asks itself.
 */
export async function fetchAdCardsOnServer(): Promise<HomeAdCard[] | null> {
  if (typeof window !== "undefined") return null;
  return fetchAdCards(SERVER_READ_TIMEOUT_MS).catch(() => null);
}

export const adCardsQueryOptions = () =>
  queryOptions({
    queryKey: ["storefront", "ad-cards"],
    queryFn: () => fetchAdCards(),
    staleTime: 60_000,
    // Like the hero: an open page catches up when the customer comes back to it.
    refetchOnWindowFocus: true,
    retry: false,
  });
