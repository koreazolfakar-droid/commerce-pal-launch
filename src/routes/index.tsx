import { useLanguage } from "@/lib/i18n";
import { safeStoreHref } from "@/lib/safeUrl";
import { lazy, Suspense, useEffect, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Timer } from "lucide-react";

import { HomeCategorySection } from "@/components/HomeCategorySection";
import { HomeHero } from "@/components/HomeHero";
import { BrandRailSkeleton, HomeCategorySkeleton, ProductRailSkeleton } from "@/components/LoadingSkeletons";
import { DeferredTopBrands } from "@/components/DeferredTopBrands";
import { StoreLayout } from "@/components/StoreLayout";
import { applyCmsBrands, buildStoreBrands } from "@/lib/brandDirectory";
import {
  cmsText,
  EMPTY_CMS,
  fetchPublicHeroSlides,
  localizeSection,
  type CmsSection,
} from "@/lib/cms";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { importWithChunkRecovery } from "@/lib/lazyChunkRecovery";
import {
  newestQueryOptions,
  homepageCatalogQueryOptions,
  homepageConfiguredProductsQueryOptions,
  navigationCatalogQueryOptions,
  collectionsQueryOptions,
} from "@/lib/queries";
import { AdCard } from "@/components/AdCard";
import { SectionBanner } from "@/components/SectionBanner";
import { useLiveAdCards } from "@/hooks/useLiveAdCards";
import { readySoon, type AdCardPlacement } from "@/lib/adCards";
import {
  AD_CARDS_GRACE_MS,
  adCardsQueryOptions,
  fetchAdCardsOnServer,
  type HomeAdCard,
} from "@/lib/adCardsQuery";
import { sectionBannerView } from "@/lib/sectionBanners";
import { sectionBannersQueryOptions } from "@/lib/sectionBannersQuery";
import type { HomepageProductSource } from "@/lib/storefrontData";
import { findFacetMerchandising, isHomepageMerchandise } from "@/lib/homeMerchandising";
import { productDiscountPercent, productInStock } from "@/lib/productPricing";
import { readDealsConfig, dealsVisible } from "@/lib/homeDeals";
import {
  canonicalLink,
  jsonLd,
  languageAlternateLinks,
  organizationJsonLd,
  SITE_NAME,
  socialMeta,
  websiteJsonLd,
} from "@/lib/seo";

const LazyDealSpotlight = lazy(() =>
  importWithChunkRecovery("deal-spotlight", () =>
    import("@/components/DealSpotlight").then((module) => ({ default: module.DealSpotlight })),
  ),
);
const LazyProductRail = lazy(() =>
  importWithChunkRecovery("product-rail", () =>
    import("@/components/ProductRail").then((module) => ({ default: module.ProductRail })),
  ),
);
const LazyRecentlyViewed = lazy(() =>
  importWithChunkRecovery("recently-viewed", () =>
    import("@/components/HomeSections").then((module) => ({ default: module.RecentlyViewed })),
  ),
);
const LazyBundleSection = lazy(() =>
  importWithChunkRecovery("bundle-section", () =>
    import("@/components/BrandShowcaseSections").then((module) => ({
      default: module.BundleSection,
    })),
  ),
);
const LazyBrandShowcase = lazy(() =>
  importWithChunkRecovery("brand-showcase", () =>
    import("@/components/BrandShowcaseSections").then((module) => ({
      default: module.BrandShowcase,
    })),
  ),
);

const HOME_SECONDARY_IDLE_TIMEOUT_MS = 2_500;
const HOME_SECONDARY_FALLBACK_DELAY_MS = 900;

type IdleCapableWindow = Window & {
  requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/**
 * Keep below-the-fold JavaScript and secondary catalogue requests out of the
 * startup critical path. They become available as soon as the browser reaches
 * an idle window, with a short fallback for browsers without requestIdleCallback.
 */
function useDeferredHomepageWork() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let idleRequestId: number | null = null;
    let fallbackTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
    const idleWindow = window as IdleCapableWindow;
    const activate = () => {
      if (!cancelled) setReady(true);
    };

    if (typeof idleWindow.requestIdleCallback === "function") {
      idleRequestId = idleWindow.requestIdleCallback(activate, {
        timeout: HOME_SECONDARY_IDLE_TIMEOUT_MS,
      });
    } else {
      fallbackTimer = globalThis.setTimeout(activate, HOME_SECONDARY_FALLBACK_DELAY_MS);
    }

    return () => {
      cancelled = true;
      if (idleRequestId !== null) idleWindow.cancelIdleCallback?.(idleRequestId);
      if (fallbackTimer !== null) globalThis.clearTimeout(fallbackTimer);
    };
  }, []);

  return ready;
}

function takeUniqueProducts<T extends { node: { id: string } }>(
  products: T[],
  seenProductIds: Set<string>,
  limit = 10,
) {
  const unique: T[] = [];
  for (const product of products) {
    if (seenProductIds.has(product.node.id)) continue;
    seenProductIds.add(product.node.id);
    unique.push(product);
    if (unique.length >= limit) break;
  }
  return unique;
}

export const Route = createFileRoute("/")({
  loader: async () => {
    // Read next to the hero. Cards that are not there soon after it come later, in the browser.
    const adCards = fetchAdCardsOnServer();
    return {
      heroState: await fetchPublicHeroSlides(),
      adCards: await readySoon(adCards, AD_CARDS_GRACE_MS),
    };
  },
  staleTime: 0,
  head: ({ loaderData }) => {
    const title = `${SITE_NAME} Lebanon | Official Online Electronics Store`;
    const description = `${SITE_NAME} Lebanon is an online electronics store for smartphones, tablets, laptops, headphones, smartwatches and accessories with live availability and direct Space Call checkout.`;
    const currentHero =
      loaderData?.heroState.status === "success" ? loaderData.heroState.slides[0] : undefined;
    const desktopHeroUrl = currentHero?.image_url;
    const mobileHeroUrl = currentHero?.mobile_image_url || desktopHeroUrl;

    return {
      meta: [
        { title },
        { name: "description", content: description },
        { name: "application-name", content: SITE_NAME },
        { name: "apple-mobile-web-app-title", content: SITE_NAME },
        {
          name: "robots",
          content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
        },
        ...socialMeta({
          title,
          description,
          path: "/",
          ...(desktopHeroUrl ? { image: desktopHeroUrl } : {}),
        }),
      ],
      links: [
        ...(mobileHeroUrl
          ? [
              {
                rel: "preload" as const,
                as: "image" as const,
                href: mobileHeroUrl,
                media: "(max-width: 639px)",
                fetchPriority: "high" as const,
              },
            ]
          : []),
        ...(desktopHeroUrl
          ? [
              {
                rel: "preload" as const,
                as: "image" as const,
                href: desktopHeroUrl,
                media: "(min-width: 640px)",
                fetchPriority: "high" as const,
              },
            ]
          : []),
        canonicalLink("/"),
        ...languageAlternateLinks({ path: "/", arabicPath: "/ar" }),
      ],
      scripts: [jsonLd(websiteJsonLd()), jsonLd(organizationJsonLd())],
    };
  },
  component: Index,
});

function SectionHeader({
  title,
  subtitle,
  href = "/shop",
  linkLabel,
  action,
}: {
  title: string;
  subtitle?: string | undefined;
  href?: string;
  linkLabel?: string;
  action?: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <div className="home-section-header sc-section-head">
      <div className="min-w-0">
        <h2 className="text-xl font-bold tracking-tight">{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {action ?? (
        <Link
          to={href as "/shop"}
          className="sc-view-all inline-flex shrink-0 items-center gap-1 text-xs font-bold text-primary hover:underline"
        >
          {linkLabel ?? t("viewAll")} <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
        </Link>
      )}
    </div>
  );
}

function SectionFallback() {
  return <ProductRailSkeleton />;
}

function DealsCountdown({ endDate }: { endDate: string }) {
  const { t } = useLanguage();
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const end = endDate ? Date.parse(endDate + "T23:59:59.999Z") : NaN;
      setLeft(Number.isFinite(end) ? Math.max(0, end - now.getTime()) : null);
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [endDate]);
  if (left === null || left <= 0) return null;
  const total = Math.max(0, Math.floor(left / 1000));
  const parts = [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60];
  return (
    <div className="flex shrink-0 items-center gap-2 rounded-full border bg-card px-3 py-1.5 shadow-card">
      <Timer className="h-3.5 w-3.5 text-primary" />
      <span className="hidden text-[11px] font-semibold text-muted-foreground sm:inline">
        {t("todayEnds")}
      </span>
      <span className="flex items-center gap-1 font-mono text-xs font-bold tabular-nums">
        {parts.map((part, i) => (
          <span key={i} className="rounded-md bg-accent px-1.5 py-0.5 text-accent-foreground">
            {String(part).padStart(2, "0")}
          </span>
        ))}
      </span>
    </div>
  );
}

function cmsBuilderState(section: CmsSection) {
  const content =
    section.content && typeof section.content === "object" && !Array.isArray(section.content)
      ? (section.content as Record<string, unknown>)
      : {};
  const builder =
    content["builder"] &&
    typeof content["builder"] === "object" &&
    !Array.isArray(content["builder"])
      ? (content["builder"] as Record<string, unknown>)
      : {};

  return builder;
}

function cmsSectionIsScheduled(section: CmsSection) {
  const builder = cmsBuilderState(section);
  const startDate = typeof builder["startDate"] === "string" ? builder["startDate"] : "";
  const endDate = typeof builder["endDate"] === "string" ? builder["endDate"] : "";
  const today = new Date().toISOString().slice(0, 10);
  return (!startDate || today >= startDate) && (!endDate || today <= endDate);
}

function cmsManualProductIds(section?: CmsSection) {
  if (!section) return [];

  const builder = cmsBuilderState(section);
  const settings =
    builder["settings"] &&
    typeof builder["settings"] === "object" &&
    !Array.isArray(builder["settings"])
      ? (builder["settings"] as Record<string, unknown>)
      : {};

  if (settings["source"] !== "manual") return [];

  const configured = Array.isArray(settings["manualProductIds"])
    ? settings["manualProductIds"].filter((id): id is string => typeof id === "string")
    : typeof settings["sourceValue"] === "string"
      ? settings["sourceValue"].split(",")
      : [];

  return [...new Set(configured.map((id) => id.trim()).filter(Boolean))].slice(0, 10);
}

function cmsFeaturedProductConfig(section?: CmsSection) {
  const builder = section ? cmsBuilderState(section) : {};
  const settings =
    builder["settings"] &&
    typeof builder["settings"] === "object" &&
    !Array.isArray(builder["settings"])
      ? (builder["settings"] as Record<string, unknown>)
      : {};
  const allowed = new Set<HomepageProductSource>([
    "best_sellers",
    "newest",
    "manual",
    "collection",
    "brand",
    "category",
  ]);
  const requestedSource =
    typeof settings["source"] === "string" ? settings["source"] : "best_sellers";
  const source: HomepageProductSource = allowed.has(requestedSource as HomepageProductSource)
    ? (requestedSource as HomepageProductSource)
    : "best_sellers";
  const manualProductIds = source === "manual" ? cmsManualProductIds(section) : [];
  const sourceValue =
    source === "collection" && typeof settings["collection"] === "string"
      ? settings["collection"].trim()
      : typeof settings["sourceValue"] === "string"
        ? settings["sourceValue"].trim()
        : "";
  const rawCount = Number(settings["count"] ?? (manualProductIds.length || 5));
  const count = Math.min(10, Math.max(1, Number.isFinite(rawCount) ? Math.trunc(rawCount) : 5));

  return { source, sourceValue, manualProductIds, count };
}

function cmsSectionDeviceClass(section?: CmsSection) {
  if (!section) return "";
  const builder = cmsBuilderState(section);
  const mobile = builder["showOnMobile"] !== false;
  const tablet = builder["showOnTablet"] !== false;
  const desktop = builder["showOnDesktop"] !== false;
  return [
    mobile ? "" : "max-sm:hidden",
    tablet ? "" : "sm:max-lg:hidden",
    desktop ? "" : "lg:hidden",
  ]
    .filter(Boolean)
    .join(" ");
}

function safeCmsHref(value: unknown) {
  // safeStoreHref rejects "//host", "/\\host", control characters and encoded
  // separators; the home section buttons stay limited to paths, anchors and https.
  const href = safeStoreHref(value);
  if (!href) return undefined;
  if (href.startsWith("/") || href.startsWith("#") || href.startsWith("https://")) return href;
  return undefined;
}

function CmsActionLink({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: React.ReactNode;
}) {
  if (href.startsWith("/") && !href.startsWith("//")) {
    return (
      <Link to={href as never} preload="intent" className={className}>
        {children}
      </Link>
    );
  }

  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}

function CmsBuilderSection({ section }: { section: CmsSection }) {
  const { language } = useLanguage();
  const localized = localizeSection(section, language);
  const builder = cmsBuilderState(section);
  const settings =
    builder["settings"] &&
    typeof builder["settings"] === "object" &&
    !Array.isArray(builder["settings"])
      ? (builder["settings"] as Record<string, unknown>)
      : {};
  const type =
    typeof builder["type"] === "string"
      ? builder["type"]
      : typeof section.content["builderType"] === "string"
        ? section.content["builderType"]
        : section.section_type;
  const displayTitle = localized.title || section.title || "";
  const displaySubtitle = localized.subtitle || section.subtitle || "";
  const description = typeof builder["description"] === "string" ? builder["description"] : "";
  const eyebrow = typeof builder["eyebrow"] === "string" ? builder["eyebrow"] : "";
  const buttonText = typeof builder["buttonText"] === "string" ? builder["buttonText"] : "";
  const secondaryButtonText =
    typeof builder["secondaryButtonText"] === "string" ? builder["secondaryButtonText"] : "";
  const buttonLink = safeCmsHref(builder["buttonLink"]);
  const secondaryButtonLink = safeCmsHref(builder["secondaryButtonLink"]);
  const media = typeof settings["media"] === "string" ? settings["media"] : "";
  const background = typeof builder["background"] === "string" ? builder["background"] : "surface";
  const alignment = typeof builder["alignment"] === "string" ? builder["alignment"] : "left";
  const dark = background === "navy" || background === "purple";
  const alignmentClass =
    alignment === "center"
      ? "items-center text-center"
      : alignment === "right"
        ? "items-end text-right"
        : "items-start text-left";

  if (type === "announcement") {
    return (
      <section className="rounded-lg bg-slate-950 px-4 py-3 text-center text-sm font-semibold text-white">
        {displayTitle || description}
        {buttonText && buttonLink ? (
          <CmsActionLink
            href={buttonLink}
            className="ms-2 font-bold text-indigo-200 hover:underline"
          >
            {buttonText}
          </CmsActionLink>
        ) : null}
      </section>
    );
  }

  const faqItems = Array.isArray(settings["items"])
    ? settings["items"].filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object" && !Array.isArray(item),
      )
    : [];

  return (
    <section
      className={`relative overflow-hidden rounded-lg border p-5 shadow-card sm:p-8 ${
        background === "navy"
          ? "border-slate-800 bg-slate-950 text-white"
          : background === "purple"
            ? "border-violet-900 bg-violet-800 text-white"
            : background === "mist"
              ? "bg-surface"
              : "bg-card"
      }`}
      data-cms-section={section.section_key}
    >
      {media ? (
        <img
          src={media}
          alt=""
          loading="lazy"
          decoding="async"
          className="absolute inset-y-0 end-0 h-full w-[42%] object-cover opacity-80"
        />
      ) : null}
      <div className={`relative z-10 flex max-w-2xl flex-col gap-3 ${alignmentClass}`}>
        {eyebrow ? (
          <div
            className={`text-xs font-semibold uppercase tracking-[.06em] ${dark ? "text-indigo-200" : "text-primary"}`}
          >
            {eyebrow}
          </div>
        ) : null}
        {displayTitle ? (
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">{displayTitle}</h2>
        ) : null}
        {displaySubtitle ? (
          <p
            className={`text-sm font-semibold ${dark ? "text-white/80" : "text-muted-foreground"}`}
          >
            {displaySubtitle}
          </p>
        ) : null}
        {description ? (
          <p
            className={`max-w-xl text-sm leading-6 ${dark ? "text-white/75" : "text-muted-foreground"}`}
          >
            {description}
          </p>
        ) : null}
        {(buttonText && buttonLink) || (secondaryButtonText && secondaryButtonLink) ? (
          <div className="mt-1 flex flex-wrap gap-2">
            {buttonText && buttonLink ? (
              <CmsActionLink
                href={buttonLink}
                className={`rounded-full px-5 py-2.5 text-xs font-bold ${
                  dark ? "bg-white text-slate-950" : "bg-primary text-primary-foreground"
                }`}
              >
                {buttonText}
              </CmsActionLink>
            ) : null}
            {secondaryButtonText && secondaryButtonLink ? (
              <CmsActionLink
                href={secondaryButtonLink}
                className={`rounded-full border px-5 py-2.5 text-xs font-bold ${
                  dark ? "border-white/30 text-white" : "border-border"
                }`}
              >
                {secondaryButtonText}
              </CmsActionLink>
            ) : null}
          </div>
        ) : null}
      </div>

      {type === "faq" && faqItems.length ? (
        <div className="relative z-10 mt-6 space-y-2">
          {faqItems.map((item, index) => {
            const question = typeof item["question"] === "string" ? item["question"] : "";
            const answer = typeof item["answer"] === "string" ? item["answer"] : "";
            if (!question && !answer) return null;
            return (
              <details
                key={`${section.id}-faq-${index}`}
                className="rounded-lg border bg-background/85 p-4"
              >
                <summary className="cursor-pointer text-sm font-bold">{question}</summary>
                {answer ? <p className="mt-2 text-sm text-muted-foreground">{answer}</p> : null}
              </details>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

const NO_AD_CARDS: HomeAdCard[] = [];

function Index() {
  const { t, language } = useLanguage();
  const { heroState, adCards: sentAdCards } = Route.useLoaderData();
  const deferredWorkReady = useDeferredHomepageWork();
  const { data: cms = EMPTY_CMS } = useQuery(cmsQueryOptions());
  const homeSections = cms.sections.filter((section) => section.page_slug === "home");
  const featuredMerchSection = homeSections.find(
    (section) => section.section_key === "featured_products",
  );
  const featuredProductConfig = cmsFeaturedProductConfig(featuredMerchSection);
  const dealsConfig = readDealsConfig(featuredMerchSection ? cmsBuilderState(featuredMerchSection)["settings"] : undefined);
  const [dealsDay, setDealsDay] = useState(() => new Date().toISOString().slice(0, 10));
  useEffect(() => {
    const tick = () => setDealsDay(new Date().toISOString().slice(0, 10));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  const { data: navigationCatalog } = useQuery(navigationCatalogQueryOptions());
  const {
    data: catalog,
    isError: catalogFailed,
    refetch: retryCatalog,
  } = useQuery({
    ...homepageCatalogQueryOptions(),
    enabled: typeof window !== "undefined",
  });
  const { data: collections = [] } = useQuery({
    ...collectionsQueryOptions(),
    enabled: deferredWorkReady,
  });
  // Read next to the catalogue, so the sections already know their order when they appear.
  // They wait for the first answer only: a failed read is pending again each time it is retried.
  const { data: sectionBanners = [], isFetched: sectionBannersAnswered } = useQuery({
    ...sectionBannersQueryOptions(),
    enabled: typeof window !== "undefined",
  });
  const { data: adCards = NO_AD_CARDS } = useQuery({
    ...adCardsQueryOptions(),
    enabled: typeof window !== "undefined",
    initialData: sentAdCards ?? undefined,
  });
  const { live: liveAdCards, block: blockAdCard } = useLiveAdCards(adCards);
  // Not loaded lazily: React would take a card that came with the page away for a
  // moment when the language changes to the stored one, and the page would jump.
  const adCardsAt = (...placements: AdCardPlacement[]) => {
    const cards = placements.flatMap((placement) =>
      liveAdCards.filter((card) => card.placement === placement),
    );
    return cards.length
      ? cards.map((card) => <AdCard key={card.id} card={card} onBlocked={blockAdCard} />)
      : null;
  };
  const dealsBanner = sectionBanners.find(
    (banner) => banner.sectionType === "deals" && banner.sectionSlug === "deals",
  );
  const dealsBannerView = dealsBanner && sectionBannerView(dealsBanner, dealsBanner.productState);
  const dealsTarget = dealsBannerView?.opensProduct ? dealsBanner?.product : null;
  const catalogReady = Boolean(catalog);
  // Start curated rails once the catalog has loaded, rather than waiting for
  // the browser's idle window; avoid competing with the first product request.
  const secondaryQueriesReady = catalogReady;
  const { data: newItems = [] } = useQuery({
    ...newestQueryOptions(),
    enabled: secondaryQueriesReady,
  });
  const { data: configuredFeaturedProducts = [] } = useQuery({
    ...homepageConfiguredProductsQueryOptions(featuredProductConfig),
    enabled: secondaryQueriesReady,
  });

  const { data: manuallySelectedDeals = [] } = useQuery({
    ...homepageConfiguredProductsQueryOptions({ source: "manual", sourceValue: "", manualProductIds: dealsConfig.ids, count: Math.max(1, dealsConfig.ids.length) }),
    enabled: secondaryQueriesReady && dealsConfig.manual && dealsConfig.ids.length > 0 && dealsVisible(dealsConfig, dealsDay),
  });

  const products = catalog?.products ?? [];
  const merchandiseProducts = products.filter(isHomepageMerchandise);
  const homepageCatalog = catalog
    ? {
        ...catalog,
        products: merchandiseProducts,
        categories: navigationCatalog?.categories ?? catalog.categories,
        brands: navigationCatalog?.brands ?? catalog.brands,
      }
    : null;
  const navigationCategories = navigationCatalog?.categories ?? catalog?.categories ?? [];
  const navigationBrands = navigationCatalog?.brands ?? catalog?.brands ?? [];
  const navigationReady = Boolean(navigationCatalog || catalog);
  const brands = applyCmsBrands(buildStoreBrands(navigationBrands, collections), cms.brands);
  const brandFeatureFlagsAvailable = cms.brands.some(
    (brand) => typeof brand.is_featured === "boolean",
  );
  const bannerBrandSlugs = new Set(
    sectionBanners.flatMap((banner) =>
      banner.sectionType === "brand" ? [banner.sectionSlug] : [],
    ),
  );
  const showcaseBrands = brandFeatureFlagsAvailable
    ? brands.filter(
        (brand) =>
          brand.featured === true ||
          bannerBrandSlugs.has(brand.slug) ||
          Boolean(findFacetMerchandising(collections, "brand", brand.slug)),
      )
    : brands;

  const seenHomepageProductIds = new Set<string>();
  const eligibleDeals = (dealsConfig.manual ? manuallySelectedDeals : merchandiseProducts)
    .filter(isHomepageMerchandise)
    .filter((product) => productInStock(product) && productDiscountPercent(product) !== null);
  const manualDeals = dealsConfig.manual && dealsVisible(dealsConfig, dealsDay)
    ? takeUniqueProducts(eligibleDeals, seenHomepageProductIds)
    : [];
  const best = takeUniqueProducts(
    configuredFeaturedProducts.filter(isHomepageMerchandise),
    seenHomepageProductIds,
  );
  const deals = !dealsVisible(dealsConfig, dealsDay)
    ? []
    : dealsConfig.manual
      ? manualDeals
      : takeUniqueProducts(eligibleDeals, seenHomepageProductIds, dealsConfig.count);
  const latest = takeUniqueProducts(newItems.filter(isHomepageMerchandise), seenHomepageProductIds);

  const sectionByKey = new Map(homeSections.map((section) => [section.section_key, section]));
  const coreKeys = new Set(["hero", "categories", "brands", "featured_products", "trust"]);
  const coreSection = (key: string) => sectionByKey.get(key);
  const isLive = (section: CmsSection | undefined, fallbackVisible = true) =>
    section ? section.is_visible && cmsSectionIsScheduled(section) : fallbackVisible;
  const orderOf = (key: string, fallback: number) => coreSection(key)?.sort_order ?? fallback;

  const featuredSection = coreSection("featured_products");
  const localizedFeaturedSection = featuredSection
    ? localizeSection(featuredSection, language)
    : undefined;
  const featuredTitle =
    localizedFeaturedSection?.title?.trim() ||
    (featuredProductConfig.source === "best_sellers"
      ? t("bestSellers")
      : featuredProductConfig.source === "newest"
        ? t("newItems")
        : t("featured"));
  // Only an editor-written subtitle is shown; the section title already says enough.
  const featuredSubtitle = localizedFeaturedSection?.subtitle?.trim() || undefined;

  const blocks: Array<{
    key: string;
    order: number;
    section?: CmsSection;
    visible: boolean;
    node: React.ReactNode;
  }> = [
    {
      key: "hero",
      order: orderOf("hero", 10),
      section: coreSection("hero"),
      visible: isLive(coreSection("hero")),
      // The service promises sit directly under the hero; the "trust" CMS
      // section only decides whether they are shown.
      node: (
        <HomeHero heroState={heroState} showBenefits={isLive(coreSection("trust"))} />
      ),
    },
    {
      key: "categories",
      order: orderOf("categories", 15),
      section: coreSection("categories"),
      visible: isLive(coreSection("categories")),
      node: navigationReady ? (
        <HomeCategorySection categories={navigationCategories} collections={collections} />
      ) : (
        <HomeCategorySkeleton />
      ),
    },
    {
      key: "brands",
      order: orderOf("brands", 20),
      section: coreSection("brands"),
      visible: isLive(coreSection("brands")),
      node: navigationReady ? <DeferredTopBrands brands={brands} /> : <BrandRailSkeleton />,
    },
    {
      key: "featured_products",
      order: orderOf("featured_products", 30),
      section: featuredSection,
      visible: isLive(featuredSection),
      node: catalogReady ? (
        <>
          {best.length > 0 ? (
            <section data-testid="best-sellers">
              <SectionHeader
                title={featuredTitle}
                subtitle={featuredSubtitle}
                linkLabel={language === "ar" ? "تصفّح المتجر" : "Browse the store"}
              />
              <Suspense fallback={<SectionFallback />}>
                <LazyProductRail products={best} storageKey="space-cell-home-best-sellers-view" />
              </Suspense>
            </section>
          ) : null}

          {adCardsAt("after_featured")}

          {deals.length > 0 ? (
            <section id="deals" className="sc-deals-panel scroll-mt-24" data-testid="deals-section">
              <SectionHeader
                title={t("todaysDeals")}
                action={
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                    {dealsConfig.countdown && dealsConfig.endDate ? <DealsCountdown endDate={dealsConfig.endDate} /> : null}
                    <Link
                      to="/shop"
                      search={{ availability: "on-sale" }}
                      className="sc-view-all inline-flex shrink-0 items-center gap-1 text-xs font-bold text-primary hover:underline"
                    >
                      {t("allDeals")} <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                    </Link>
                  </div>
                }
              />
              {dealsBanner && dealsBannerView?.visible && (
                <SectionBanner
                  images={dealsBanner}
                  alt={dealsTarget
                    ? (language === "ar" && dealsTarget.titleAr?.trim()) || dealsTarget.title
                    : t("todaysDeals")}
                  sectionType="deals"
                  sectionSlug="deals"
                  productHandle={dealsTarget?.handle ?? null}
                />
              )}
              <Suspense fallback={<SectionFallback />}>
                {dealsConfig.layout === "grid" ? (
                  <LazyDealSpotlight products={deals} />
                ) : (
                  <LazyProductRail products={deals} storageKey="space-cell-home-deals-view" />
                )}
              </Suspense>
            </section>
          ) : null}

          {adCardsAt("after_deals")}

          {latest.length > 0 ? (
            <section data-testid="new-items">
              <SectionHeader
                title={t("newItems")}
                action={
                  <Link
                    to="/shop"
                    search={{ sort: "newest" }}
                    className="sc-view-all inline-flex min-h-11 items-center gap-1 text-xs font-bold text-primary hover:underline"
                  >
                    {language === "ar" ? "كل الجديد" : "Everything new"}{" "}
                    <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                  </Link>
                }
              />
              <Suspense fallback={<SectionFallback />}>
                <LazyProductRail products={latest} storageKey="space-cell-home-new-items-view" />
              </Suspense>
            </section>
          ) : null}

          {adCardsAt("after_new_items")}

          {deferredWorkReady ? (
            <Suspense fallback={<SectionFallback />}>
              <LazyBundleSection collections={collections} />
              {homepageCatalog && sectionBannersAnswered ? (
                <LazyBrandShowcase
                  catalog={homepageCatalog}
                  collections={collections}
                  brands={showcaseBrands}
                  banners={sectionBanners}
                  excludedProductIds={seenHomepageProductIds}
                />
              ) : (
                <SectionFallback />
              )}
              {adCardsAt("after_brand_sections")}
            </Suspense>
          ) : null}
        </>
      ) : catalogFailed ? (
        <div className="rounded-xl border border-border bg-card p-4 text-sm" role="alert">
          <p>
            {language === "ar"
              ? "تعذّر تحميل المنتجات حاليًا."
              : "Products could not be loaded right now."}
          </p>
          <button
            type="button"
            onClick={() => void retryCatalog()}
            className="mt-2 min-h-11 font-semibold text-primary hover:underline"
          >
            {language === "ar" ? "حاول مجددًا" : "Try again"}
          </button>
        </div>
      ) : (
        <ProductRailSkeleton />
      ),
    },
    {
      key: "recently_viewed",
      order: 35,
      visible: deferredWorkReady,
      node: (
        <Suspense fallback={null}>
          <LazyRecentlyViewed />
        </Suspense>
      ),
    },
    ...homeSections
      .filter((section) => !coreKeys.has(section.section_key))
      .map((section) => ({
        key: section.section_key,
        order: section.sort_order,
        section,
        visible: section.is_visible && cmsSectionIsScheduled(section),
        node: <CmsBuilderSection section={section} />,
      })),
  ];

  // A card keeps its place even when the section above it is hidden.
  for (const [key, order, node] of [
    ["ad_cards_hero", orderOf("hero", 10), adCardsAt("after_hero")],
    ["ad_cards_categories", orderOf("categories", 15), adCardsAt("after_categories")],
    ["ad_cards_brands", orderOf("brands", 20), adCardsAt("after_brands")],
    [
      "ad_cards_products",
      orderOf("featured_products", 30),
      isLive(featuredSection)
        ? null
        : adCardsAt("after_featured", "after_deals", "after_new_items", "after_brand_sections"),
    ],
  ] as const) {
    blocks.push({ key, order: order + 0.5, visible: node !== null, node });
  }

  const orderedBlocks = blocks
    .filter((block) => block.visible)
    .sort((a, b) => a.order - b.order || a.key.localeCompare(b.key));

  return (
    <StoreLayout>
      <h1 className="sr-only">{t("homeTitle")}</h1>
      <div className="home-page">
        {orderedBlocks.map((block) => (
          <div key={block.key} className={cmsSectionDeviceClass(block.section)}>
            {block.node}
          </div>
        ))}
      </div>
    </StoreLayout>
  );
}
