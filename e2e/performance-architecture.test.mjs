import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("homepage keeps critical UI small and defers secondary work", async () => {
  const [home, categories] = await Promise.all([
    read("src/routes/index.tsx"),
    read("src/components/HomeCategorySection.tsx"),
  ]);

  assert.match(home, /HomeCategorySection/);
  assert.doesNotMatch(home, /import \{ BrandShowcase, BundleSection, CategorySection \}/);
  assert.match(home, /import\("@\/components\/BrandShowcaseSections"\)/);
  assert.match(home, /LazyProductRail/);
  assert.match(home, /LazyDealSpotlight/);
  assert.match(home, /requestIdleCallback/);
  assert.match(home, /enabled: secondaryQueriesReady/);
  assert.match(home, /const secondaryQueriesReady = catalogReady/);
  assert.match(
    home,
    /\.\.\.homepageCatalogQueryOptions\(\),\s*enabled: typeof window !== "undefined"/s,
  );
  assert.match(home, /\.\.\.collectionsQueryOptions\(\),\s*enabled: deferredWorkReady/s);
  assert.doesNotMatch(home, /<HomeHero[\s\S]*?products=\{products\}/);
  assert.match(home, /deferredWorkReady/);
  assert.match(home, /HOME_SECONDARY_IDLE_TIMEOUT_MS\s*=\s*2_500/);
  assert.match(home, /HOME_SECONDARY_FALLBACK_DELAY_MS\s*=\s*900/);
  assert.match(home, /navigationCatalogQueryOptions/);
  assert.match(home, /<HomeCategorySection categories=\{navigationCategories\}/);

  assert.match(categories, /data-testid="category-section"/);
  assert.match(categories, /loading="lazy"/);
  assert.match(categories, /width=\{128\}/);
  assert.match(categories, /height=\{128\}/);
});

test("router preloads only after navigation intent", async () => {
  const router = await read("src/router.tsx");
  assert.match(router, /defaultPreload:\s*"intent"/);
  assert.match(router, /defaultPreloadDelay:\s*20/);
  assert.match(router, /defaultPreloadStaleTime:\s*30_000/);
});

test("storefront internal navigation stays client-side", async () => {
  const [bottom, cmsControls, cartDrawer, siteHeader, home] = await Promise.all([
    read("src/components/BottomNav.tsx"),
    read("src/components/CmsStoreControls.tsx"),
    read("src/components/CartDrawer.tsx"),
    read("src/components/SiteHeader.tsx"),
    read("src/routes/index.tsx"),
  ]);

  assert.match(bottom, /to=\{destination\.to\}[\s\S]*?preload="intent"/);
  assert.match(cmsControls, /function isInternalStoreHref/);
  assert.match(cmsControls, /const safeHref = safeStoreHref\(item\.href\)/);
  assert.match(cmsControls, /<Link key=\{item\.id\} to=\{safeHref as never\} preload="intent"/);
  assert.doesNotMatch(cartDrawer, /href="\/cart(?:#whatsapp-checkout)?"/);
  assert.doesNotMatch(siteHeader, /href="\/help#(?:track-order|account-orders)"/);
  assert.match(home, /function CmsActionLink/);
  assert.match(home, /<Link to=\{href as never\} preload="intent"/);
});

test("root warms the primary storefront backend connection", async () => {
  const root = await read("src/routes/__root.tsx");
  assert.match(
    root,
    /rel:\s*"preconnect"[\s\S]*?href:\s*"https:\/\/rtwyankpxtffqqrasyzw\.supabase\.co"[\s\S]*?crossOrigin:\s*"anonymous"/,
  );
  assert.doesNotMatch(root, /preconnect"[\s\S]*?cdn\.shopify\.com/);
});

test("homepage LCP uses a stable Storage alias without runtime hero discovery", async () => {
  const [home, hero, heroScene, criticalHero] = await Promise.all([
    read("src/routes/index.tsx"),
    read("src/components/HomeHero.tsx"),
    read("src/components/HeroScene.tsx"),
    read("src/lib/criticalHero.ts"),
  ]);

  assert.doesNotMatch(home, /loader:\s*async/);
  assert.doesNotMatch(home, /fetchCriticalHeroSlide/);
  assert.match(home, /CRITICAL_HERO_MOBILE_URL/);
  assert.match(home, /CRITICAL_HERO_DESKTOP_URL/);
  assert.match(home, /cmsHeroSlides=\{cms\.heroSlides\}/);

  assert.match(hero, /<source media="\(max-width: 639px\)" srcSet=\{CRITICAL_HERO_MOBILE_URL\}/);
  assert.match(hero, /src=\{CRITICAL_HERO_DESKTOP_URL\}/);
  assert.match(hero, /loading="eager"/);
  assert.match(hero, /fetchPriority="high"/);

  assert.match(criticalHero, /hero\/current-desktop/);
  assert.match(criticalHero, /hero\/current-mobile/);
  assert.match(heroScene, /fetchPriority=\{priority \? "high" : "auto"\}/);
});

test("small storefront collections avoid hydrating the full native snapshot", async () => {
  const nativeStore = await read("src/lib/nativeStore.ts");

  assert.match(nativeStore, /SMALL_COLLECTION_FAST_PATH_MAX\s*=\s*12/);
  assert.match(nativeStore, /pageSize <= SMALL_COLLECTION_FAST_PATH_MAX/);
  assert.match(nativeStore, /fetchSmallCollectionByHandle\(handle, pageSize\)/);
  assert.match(nativeStore, /\.eq\("collection_id", row\.id\)/);
  assert.match(nativeStore, /\.in\("product_id", activeProductIds\)/);
});

test("homepage hero refresh never replays stale local fallback", async () => {
  const [hero, cms] = await Promise.all([
    read("src/components/HomeHero.tsx"),
    read("src/lib/cms.ts"),
  ]);

  assert.doesNotMatch(hero, /space-call-home-hero-refresh-fallback-v1/);
  assert.doesNotMatch(hero, /readStoredHero|storeHero|sessionStorage/);
  // Native default caching is implicit; Workers rejects an explicit default mode.
  assert.doesNotMatch(cms, /cache:\s*"(?:default|no-store)"/);
});

test("storefront disables decorative motion; only the hero rotates, and visitors can stop it", async () => {
  const [styles, hero, rotation, brands, ticker, home] = await Promise.all([
    read("src/styles.css"),
    read("src/components/HomeHero.tsx"),
    read("src/hooks/useHeroRotation.ts"),
    read("src/components/TopBrands.tsx"),
    read("src/home-ticker.css"),
    read("src/routes/index.tsx"),
  ]);

  assert.match(styles, /\.store-layout \*[\s\S]*?animation:\s*none !important/);
  assert.match(styles, /transition-duration:\s*0s !important/);
  // The owner asked for rotating banners. Behaviour is covered in a real browser
  // by hero-rotation-check.mjs; these are the safeguards it must keep.
  assert.match(hero, /Pause slideshow/);
  assert.match(rotation, /prefers-reduced-motion: reduce/);
  assert.match(rotation, /document\.hidden/);
  assert.match(
    styles,
    /@media \(prefers-reduced-motion: no-preference\)[\s\S]*?\.home-hero-layer\[data-state="entering"\]/,
  );
  assert.match(brands, /AUTO_SCROLL_ENABLED\s*=\s*false/);
  assert.doesNotMatch(ticker, /animation:\s*home-promo-ticker/);
  assert.doesNotMatch(home, /animate-pulse/);
});

test("native storefront data path avoids wildcard payloads", async () => {
  const nativeStore = await read("src/lib/nativeStore.ts");

  assert.doesNotMatch(nativeStore, /\.select\("\*"\)/);
  assert.match(nativeStore, /STOREFRONT_PRODUCT_SELECT/);
  assert.match(nativeStore, /STOREFRONT_VARIANT_SELECT/);
  assert.match(nativeStore, /STOREFRONT_IMAGE_SELECT/);
  assert.match(nativeStore, /STOREFRONT_COLLECTION_SELECT/);
  assert.match(nativeStore, /STOREFRONT_COLLECTION_LINK_SELECT/);
  assert.match(nativeStore, /STOREFRONT_BRAND_SELECT/);
  assert.match(
    nativeStore,
    /export async function fetchCollections[\s\S]*?\.from\("store_collections"\)[\s\S]*?\.limit\(Math\.max\(0, first\)\)/,
  );
  const collectionsStart = nativeStore.indexOf("export async function fetchCollections");
  const collectionsEnd = nativeStore.indexOf(
    "export async function fetchCollectionByHandle",
    collectionsStart,
  );
  assert.ok(collectionsStart >= 0 && collectionsEnd > collectionsStart);
  const collectionsSource = nativeStore.slice(collectionsStart, collectionsEnd);
  assert.doesNotMatch(collectionsSource, /loadSnapshot\(\)/);
});

test("shop bounds initial SSR catalog work and progressively renders the full catalog", async () => {
  const [shop, queries, catalogView] = await Promise.all([
    read("src/routes/shop.tsx"),
    read("src/lib/queries.ts"),
    read("src/components/CatalogView.tsx"),
  ]);

  assert.match(queries, /CATALOG_INITIAL_PAGE_SIZE\s*=\s*24/);
  assert.match(queries, /catalogPreviewQueryOptions/);
  assert.match(queries, /queryFn:\s*fetchCatalogPreviewIndex/);
  assert.match(queries, /fetchCatalogPreviewProducts\(CATALOG_INITIAL_PAGE_SIZE\)/);

  const loaderStart = shop.indexOf("loader: async");
  const loaderEnd = shop.indexOf("head:", loaderStart);
  assert.ok(loaderStart >= 0 && loaderEnd > loaderStart);
  const loaderSource = shop.slice(loaderStart, loaderEnd);
  assert.match(loaderSource, /ensureQueryData\(catalogPreviewQueryOptions\(\)\)/);
  assert.doesNotMatch(loaderSource, /ensureQueryData\(catalogQueryOptions\(\)\)/);

  assert.match(shop, /setTimeout\(\(\) => setFullCatalogEnabled\(true\), 700\)/);
  assert.match(shop, /fullCatalog \?\? previewCatalog/);
  assert.match(catalogView, /CATALOG_RENDER_PAGE_SIZE\s*=\s*24/);
  assert.match(catalogView, /products=\{visibleProducts\}/);
  assert.match(catalogView, /loadMoreProducts/);

  const nativeStore = await read("src/lib/nativeStore.ts");
  assert.match(nativeStore, /\/api\/catalog\/cards\?limit=/);
  assert.match(nativeStore, /fetchRustCatalogCards/);
  assert.match(nativeStore, /buildPreviewProduct/);
  const previewStart = nativeStore.indexOf("export async function fetchCatalogPreviewProducts");
  const previewEnd = nativeStore.indexOf(
    "export async function fetchCatalogProducts",
    previewStart,
  );
  assert.ok(previewStart >= 0 && previewEnd > previewStart);
  const previewSource = nativeStore.slice(previewStart, previewEnd);
  assert.doesNotMatch(previewSource, /hydrateProductRows\(/);

  const mobileCategoryRail = await read("src/components/MobileCategoryRail.tsx");
  assert.match(mobileCategoryRail, /navigationCatalogQueryOptions/);
  assert.doesNotMatch(mobileCategoryRail, /catalogQueryOptions\(\)/);
});

test("homepage hero preload is static, immediate and route-driven", async () => {
  const [cms, home] = await Promise.all([read("src/lib/cms.ts"), read("src/routes/index.tsx")]);

  assert.doesNotMatch(cms, /RUST_PUBLIC_CMS_URL|fetchCriticalHeroSlide/);
  assert.match(home, /CRITICAL_HERO_MOBILE_URL/);
  assert.match(home, /CRITICAL_HERO_DESKTOP_URL/);
  assert.match(home, /rel:\s*"preload"/);
  assert.match(home, /as:\s*"image"/);
  assert.match(home, /media:\s*"\(max-width: 639px\)"/);
  assert.match(home, /media:\s*"\(min-width: 640px\)"/);
});

test("homepage renders the stable hero image in first HTML without a logo placeholder", async () => {
  const [home, hero, root] = await Promise.all([
    read("src/routes/index.tsx"),
    read("src/components/HomeHero.tsx"),
    read("src/routes/__root.tsx"),
  ]);

  assert.doesNotMatch(home, /loader:\s*async/);
  assert.doesNotMatch(home, /Route\.useLoaderData\(\)/);
  assert.match(home, /const \{ data: cms = EMPTY_CMS \} = useQuery\(cmsQueryOptions\(\)\)/);
  assert.match(home, /<HomeHero cmsHeroSlides=\{cms\.heroSlides\} showBenefits=\{isLive\(coreSection\("trust"\)\)\} \/>/);

  assert.doesNotMatch(hero, /<img src="\/logo\.svg"/);
  assert.match(hero, /CRITICAL_HERO_MOBILE_URL/);
  assert.match(hero, /CRITICAL_HERO_DESKTOP_URL/);
  assert.match(hero, /data-testid="home-hero-media"/);
  assert.match(hero, /<picture/);
  assert.match(hero, /fetchPriority="high"/);

  assert.doesNotMatch(root, /HOME_HERO_DISCOVERY_SCRIPT/);
});

test("mobile startup keeps overlays, footer, and interactive brand rail out of the critical bundle", async () => {
  const [root, layout, deferredBrands, deferredFooter, categories, brandLogo, productImage] =
    await Promise.all([
      read("src/routes/__root.tsx"),
      read("src/components/StoreLayout.tsx"),
      read("src/components/DeferredTopBrands.tsx"),
      read("src/components/DeferredSiteFooter.tsx"),
      read("src/components/HomeCategorySection.tsx"),
      read("src/components/BrandLogo.tsx"),
      read("src/components/ProductImage.tsx"),
    ]);

  assert.match(root, /LazyCustomerAuthDialog/);
  assert.match(root, /LazyCustomerAddressHub/);
  assert.match(root, /if \(!authOpen && !addressBookOpen\) return null/);
  assert.doesNotMatch(root, /^import \{ CustomerAuthDialog \}/m);
  assert.doesNotMatch(root, /^import \{ CustomerAddressHub \}/m);

  assert.match(layout, /DeferredSiteFooter/);
  assert.doesNotMatch(layout, /^import \{ SiteFooter \}/m);

  assert.match(deferredBrands, /IntersectionObserver/);
  assert.match(deferredBrands, /import\("@\/components\/TopBrands"\)/);
  assert.match(deferredFooter, /IntersectionObserver/);
  assert.match(deferredFooter, /import\("@\/components\/SiteFooter"\)/);

  assert.match(categories, /fetchPriority="low"/);
  assert.match(brandLogo, /fetchPriority="low"/);
  assert.match(productImage, /fetchPriority=\{eager \? "high" : "low"\}/);
});

test("critical hero remains independent from the full CMS snapshot", async () => {
  const [cms, criticalHero, home] = await Promise.all([
    read("src/lib/cms.ts"),
    read("src/lib/criticalHero.ts"),
    read("src/routes/index.tsx"),
  ]);

  assert.doesNotMatch(cms, /fetchCriticalHeroSlide|\/rest\/v1\/cms_hero_slides/);
  assert.match(criticalHero, /CRITICAL_HERO_DESKTOP_OBJECT_PATH/);
  assert.match(criticalHero, /CRITICAL_HERO_MOBILE_OBJECT_PATH/);
  assert.match(home, /CRITICAL_HERO_DESKTOP_URL/);
  assert.match(home, /CRITICAL_HERO_MOBILE_URL/);
});

test("server no longer performs critical hero discovery work", async () => {
  const server = await read("src/server.ts");

  assert.doesNotMatch(server, /fetchCriticalHeroForDocument|getCriticalHeroForDocument/);
  assert.doesNotMatch(server, /data-space-call-critical-hero/);
  assert.doesNotMatch(server, /cms_hero_slides/);
});

test("global and mobile header logo do not compete with the hero", async () => {
  const [root, mobileTopBar] = await Promise.all([
    read("src/routes/__root.tsx"),
    read("src/components/MobileTopBar.tsx"),
  ]);

  assert.doesNotMatch(root, /rel:\s*"preload",\s*href:\s*"\/logo\.svg",\s*as:\s*"image"/);
  assert.match(mobileTopBar, /fetchPriority="low"/);
});
