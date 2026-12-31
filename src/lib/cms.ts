import { getPublicSupabaseConfig } from "@/integrations/supabase/publicClient";

export type CmsJsonValue =
  string | number | boolean | null | CmsJsonValue[] | { [key: string]: CmsJsonValue };

export type CmsSettingValue = CmsJsonValue;
export type CmsLocale = "en" | "ar";

export type CmsHeroVisualConfig = Partial<import("./heroDesign").HeroVisualConfig>;

export type CmsHeroSlide = {
  id: string;
  title: string | null;
  title_en?: string | null;
  title_ar?: string | null;
  subtitle: string | null;
  subtitle_en?: string | null;
  subtitle_ar?: string | null;
  eyebrow?: string | null;
  eyebrow_en?: string | null;
  eyebrow_ar?: string | null;
  image_url: string;
  mobile_image_url: string | null;
  image_alt_en?: string | null;
  image_alt_ar?: string | null;
  mobile_image_alt_en?: string | null;
  mobile_image_alt_ar?: string | null;
  button_label: string | null;
  button_label_en?: string | null;
  button_label_ar?: string | null;
  target_type: "url" | "product" | "collection" | "none";
  target_value: string | null;
  secondary_button_label?: string | null;
  secondary_button_label_en?: string | null;
  secondary_button_label_ar?: string | null;
  secondary_target_type?: "url" | "product" | "collection" | "none";
  secondary_target_value?: string | null;
  sort_order: number;
  content_alignment?: "start" | "center" | "end";
  overlay_opacity?: number;
  button_style?: "primary" | "secondary" | "light" | "dark";
  secondary_button_style?: "primary" | "secondary" | "light" | "dark";
  content_theme?: "light" | "dark" | "glass";
  open_in_new_tab?: boolean;
  secondary_open_in_new_tab?: boolean;
  visual_config?: CmsHeroVisualConfig | null;
};

export type CmsSection = {
  id: string;
  page_slug: string;
  section_key: string;
  section_type: string;
  title: string | null;
  title_en?: string | null;
  title_ar?: string | null;
  subtitle: string | null;
  subtitle_en?: string | null;
  subtitle_ar?: string | null;
  content: { [key: string]: CmsJsonValue };
  content_en?: { [key: string]: CmsJsonValue } | null;
  content_ar?: { [key: string]: CmsJsonValue } | null;
  sort_order: number;
  is_visible: boolean;
};

export type CmsNavigationItem = {
  id: string;
  area: "header" | "bottom" | "footer" | "mobile_menu" | "trust";
  label: string;
  label_en?: string | null;
  label_ar?: string | null;
  icon_type: "lucide" | "image" | "svg" | "none";
  icon_value: string | null;
  href: string | null;
  sort_order: number;
  is_visible: boolean;
};

export type CmsBrand = {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  logo_scale?: number;
  logo_offset_x?: number;
  logo_offset_y?: number;
  href: string | null;
  sort_order: number;
  is_visible: boolean;
  is_featured?: boolean;
};

export type CmsSeoPage = {
  page_slug: string;
  title: string | null;
  title_en?: string | null;
  title_ar?: string | null;
  description: string | null;
  description_en?: string | null;
  description_ar?: string | null;
  og_image_url: string | null;
  canonical_url: string | null;
  robots: string;
  json_ld: { [key: string]: CmsJsonValue };
  is_public: boolean;
};

export type CmsSnapshot = {
  settings: Record<string, CmsSettingValue>;
  heroSlides: CmsHeroSlide[];
  sections: CmsSection[];
  navigation: CmsNavigationItem[];
  brands: CmsBrand[];
  seoPages: CmsSeoPage[];
};

export type CmsHeroState = {
  status: "loading" | "empty" | "success" | "error";
  slides: CmsHeroSlide[];
};

export const EMPTY_CMS: CmsSnapshot = {
  settings: {},
  heroSlides: [],
  sections: [],
  navigation: [],
  brands: [],
  seoPages: [],
};

const ARABIC_SCRIPT = /[\u0600-\u06ff]/;

const CMS_PUBLIC_READ_TIMEOUT_MS = 4_000;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeCmsSnapshot(value: unknown): CmsSnapshot {
  if (!isObject(value)) return EMPTY_CMS;

  return {
    settings: isObject(value.settings) ? (value.settings as Record<string, CmsSettingValue>) : {},
    heroSlides: Array.isArray(value.heroSlides) ? (value.heroSlides as CmsHeroSlide[]) : [],
    sections: Array.isArray(value.sections) ? (value.sections as CmsSection[]) : [],
    navigation: Array.isArray(value.navigation) ? (value.navigation as CmsNavigationItem[]) : [],
    brands: Array.isArray(value.brands) ? (value.brands as CmsBrand[]) : [],
    seoPages: Array.isArray(value.seoPages) ? (value.seoPages as CmsSeoPage[]) : [],
  };
}

/**
 * Public CMS snapshot.
 *
 * The storefront reads only through the public-cms Edge Function. Direct anon
 * table reads stay denied by RLS. CMS is resilient by design: a timeout,
 * deployment issue or malformed response returns EMPTY_CMS so storefront
 * commerce data can continue rendering without a fatal error.
 */
export async function fetchCmsSnapshot(): Promise<CmsSnapshot> {
  const { url, key } = getPublicSupabaseConfig();
  if (!url || !key) return EMPTY_CMS;

  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), CMS_PUBLIC_READ_TIMEOUT_MS);

  try {
    const response = await fetch(`${url}/functions/v1/public-cms`, {
      method: "GET",
      // Omit cache: Workers rejects an explicit "default" mode before sending.
      headers: {
        apikey: key,
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      console.warn(`[CMS] public-cms returned HTTP ${response.status}`);
      return EMPTY_CMS;
    }

    return normalizeCmsSnapshot(await response.json());
  } catch (error) {
    console.warn("[CMS] public-cms unavailable; storefront fallbacks remain active.", error);
    return EMPTY_CMS;
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

/**
 * Read hero slides independently from the cached public CMS snapshot. Each
 * request has a unique URL so a CDN response cached before a deletion cannot
 * put a deleted slide back into the storefront. The edge route also responds
 * with no-store for this narrowly scoped request.
 */
export async function fetchPublicHeroSlides(): Promise<CmsHeroState> {
  const { url, key } = getPublicSupabaseConfig();
  if (!url || !key) return { status: "error", slides: [] };

  const requestId =
    typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const endpoint = new URL(`${url}/functions/v1/public-cms`);
  endpoint.searchParams.set("scope", "hero");
  endpoint.searchParams.set("request", requestId);
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), CMS_PUBLIC_READ_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint.toString(), {
      method: "GET",
      headers: {
        apikey: key,
        Accept: "application/json",
        // Older gateways do not allow Cache-Control on a browser preflight.
        // Browser reads already have a unique request URL and a no-store response.
        ...(typeof window === "undefined" ? { "Cache-Control": "no-cache" } : {}),
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      console.warn(`[CMS] public hero read returned HTTP ${response.status}`);
      return { status: "error", slides: [] };
    }

    const payload: unknown = await response.json();
    if (!isObject(payload) || !Array.isArray(payload.heroSlides)) {
      console.warn("[CMS] public hero read returned an invalid response.");
      return { status: "error", slides: [] };
    }

    const seen = new Set<string>();
    const slides = payload.heroSlides
      .filter(
        (slide): slide is CmsHeroSlide =>
          isObject(slide) &&
          typeof slide.id === "string" &&
          Boolean(slide.id.trim()) &&
          typeof slide.image_url === "string" &&
          Boolean(slide.image_url.trim()),
      )
      .filter(({ id }) => {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((slide) => ({
        ...slide,
        image_url: slide.image_url.trim(),
        mobile_image_url: cleanText(slide.mobile_image_url) ?? null,
      }));
    if (payload.heroSlides.length && !slides.length) return { status: "error", slides: [] };
    return slides.length ? { status: "success", slides } : { status: "empty", slides: [] };
  } catch (error) {
    console.warn("[CMS] public hero read failed; no hero image will be shown.", error);
    return { status: "error", slides: [] };
  } finally {
    globalThis.clearTimeout(timeout);
  }
}

function cleanText(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function containsArabic(value: CmsJsonValue): boolean {
  if (typeof value === "string") return ARABIC_SCRIPT.test(value);
  if (Array.isArray(value)) return value.some(containsArabic);
  if (value && typeof value === "object") return Object.values(value).some(containsArabic);
  return false;
}

export function localizedCmsText(
  language: CmsLocale,
  english: unknown,
  arabic: unknown,
  legacy?: unknown,
) {
  const preferred = cleanText(language === "ar" ? arabic : english);
  if (preferred) return preferred;

  const fallback = cleanText(legacy);
  if (!fallback) return undefined;
  const isArabic = ARABIC_SCRIPT.test(fallback);
  return language === "ar" ? (isArabic ? fallback : undefined) : isArabic ? undefined : fallback;
}

export function localizeHeroSlide(slide: CmsHeroSlide, language: CmsLocale): CmsHeroSlide {
  return {
    ...slide,
    title: localizedCmsText(language, slide.title_en, slide.title_ar, slide.title) ?? null,
    subtitle:
      localizedCmsText(language, slide.subtitle_en, slide.subtitle_ar, slide.subtitle) ?? null,
    eyebrow: localizedCmsText(language, slide.eyebrow_en, slide.eyebrow_ar, slide.eyebrow) ?? null,
    button_label:
      localizedCmsText(
        language,
        slide.button_label_en,
        slide.button_label_ar,
        slide.button_label,
      ) ?? null,
    secondary_button_label:
      localizedCmsText(
        language,
        slide.secondary_button_label_en,
        slide.secondary_button_label_ar,
        slide.secondary_button_label,
      ) ?? null,
  };
}

export function localizeNavigationItem(
  item: CmsNavigationItem,
  language: CmsLocale,
): CmsNavigationItem | null {
  const label = localizedCmsText(language, item.label_en, item.label_ar, item.label);
  return label ? { ...item, label } : null;
}

export function localizeSection(section: CmsSection, language: CmsLocale): CmsSection {
  const localizedContent = language === "ar" ? section.content_ar : section.content_en;
  const legacyContentMatchesLanguage =
    language === "ar" ? containsArabic(section.content) : !containsArabic(section.content);

  return {
    ...section,
    title: localizedCmsText(language, section.title_en, section.title_ar, section.title) ?? null,
    subtitle:
      localizedCmsText(language, section.subtitle_en, section.subtitle_ar, section.subtitle) ??
      null,
    content: localizedContent ?? (legacyContentMatchesLanguage ? section.content : {}),
  };
}

export function cmsText(snapshot: CmsSnapshot, key: string) {
  const value = snapshot.settings[key];
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function cmsLocalizedSetting(snapshot: CmsSnapshot, key: string, language: CmsLocale) {
  const explicit = cmsText(snapshot, `${key}_${language}`);
  if (explicit) return explicit;
  return localizedCmsText(language, undefined, undefined, cmsText(snapshot, key));
}

export function cmsSeoPage(snapshot: CmsSnapshot, pageSlug: string, language: CmsLocale = "en") {
  const normalized = pageSlug.replace(/^\/+|\/+$/g, "") || "home";
  const page = snapshot.seoPages.find(
    (candidate) => candidate.is_public && candidate.page_slug === normalized,
  );
  if (!page) return undefined;

  return {
    ...page,
    title: localizedCmsText(language, page.title_en, page.title_ar, page.title) ?? null,
    description:
      localizedCmsText(language, page.description_en, page.description_ar, page.description) ??
      null,
  };
}
