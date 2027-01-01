import { supabase } from "@/integrations/supabase/client";
import { getDashboardRole } from "@/dashboard/data/catalog";
import type { AdCardPlacement } from "@/lib/adCards";

/** Small facts from other tables that the home page's list says about its rows. */
export type HomepageFacts = {
  banners: number | null;
  adCards: { total: number; live: number; placement: AdCardPlacement | null } | null;
  categories: { name: string; nameAr: string }[] | null;
};

const running = (row: { starts_at: string | null; ends_at: string | null }, now: string) =>
  (!row.starts_at || Date.parse(row.starts_at) <= Date.parse(now)) &&
  (!row.ends_at || Date.parse(row.ends_at) > Date.parse(now));

/** Reads only. A fact that cannot be read is left out: the list works without it. */
export async function loadHomepageFacts(): Promise<HomepageFacts> {
  if (!(await getDashboardRole())) throw new Error("Dashboard authentication is required.");
  const [slides, cards, categories] = await Promise.all([
    supabase.from("cms_hero_slides").select("id,is_published,starts_at,ends_at"),
    supabase
      .from("cms_ad_cards")
      .select("id,is_enabled,starts_at,ends_at,placement")
      .order("sort_order"),
    supabase.from("store_categories").select("name,name_ar,is_active").order("sort_order"),
  ]);
  const now = new Date().toISOString();
  const live = (cards.data ?? []).filter((row) => row.is_enabled && running(row, now));
  return {
    banners: slides.error
      ? null
      : (slides.data ?? []).filter((row) => row.is_published && running(row, now)).length,
    adCards: cards.error
      ? null
      : {
          total: (cards.data ?? []).length,
          live: live.length,
          placement: ((live[0] ?? cards.data?.[0])?.placement as AdCardPlacement) ?? null,
        },
    categories: categories.error
      ? null
      : (categories.data ?? [])
          .filter((row) => row.is_active)
          .map((row) => ({ name: row.name, nameAr: row.name_ar ?? "" })),
  };
}
