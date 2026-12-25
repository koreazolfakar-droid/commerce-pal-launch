import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("desktop header names each destination once", async () => {
  const header = await read("src/components/SiteHeader.tsx");
  // Service promises live in the home benefits row, not in every page's utility bar.
  assert.doesNotMatch(header, /const UTILITY = \[/);
  // The account button already covers sign-in and the account; "Help" covers support.
  assert.doesNotMatch(header, /\{t\("account"\)\}/);
  assert.doesNotMatch(header, /\{t\("support"\)\}/);
  assert.equal((header.match(/to="\/help"/g) ?? []).length, 1);
  assert.doesNotMatch(header, /Sparkles/);
});

test("home page states the service promises once and links each to its policy", async () => {
  const [home, rail, hero] = await Promise.all([
    read("src/routes/index.tsx"),
    read("src/components/TrustBenefitsRail.tsx"),
    read("src/components/HomeHero.tsx"),
  ]);
  assert.equal(existsSync(new URL("../src/components/WhyShop.tsx", import.meta.url)), false);
  assert.doesNotMatch(home, /WhyShop|Limited-time offers|sc-section-eyebrow/);
  assert.match(hero, /showBenefits \? \(/);
  for (const href of ["/shipping", "/returns"]) {
    assert.match(rail, new RegExp(`to: "${href}"`));
  }
  // Plain facts the checkout backs, with no decorative icons or unverified promises.
  assert.match(rail, /serviceCashOnDelivery/);
  assert.doesNotMatch(rail, /lucide-react|benefitWarranty|benefitFreeDelivery/);
});

test("section links are named for where they go instead of repeating View all", async () => {
  const [home, categories, brands, showcase, suggestions] = await Promise.all([
    read("src/routes/index.tsx"),
    read("src/components/HomeCategorySection.tsx"),
    read("src/components/TopBrands.tsx"),
    read("src/components/BrandShowcaseSections.tsx"),
    read("src/components/product/ProductSuggestions.tsx"),
  ]);
  for (const source of [categories, brands, showcase, suggestions]) {
    assert.doesNotMatch(source, /t\("viewAll"\)/);
  }
  assert.match(home, /Browse the store/);
  assert.match(home, /Everything new/);
  // Each section link shows "View all" beside its arrow, and its accessible name
  // starts with those words and adds the section, so screen readers still tell them apart.
  assert.match(showcase, /`View all \$\{title\}`/);
  assert.match(showcase, /`عرض الكل من \$\{title\}`/);
  assert.match(suggestions, /`Shop \$\{brand\.label\}`/);
});

test("product page and footer avoid repeated promises and buttons", async () => {
  const [product, footer] = await Promise.all([
    read("src/routes/product.$handle.tsx"),
    read("src/components/SiteFooter.tsx"),
  ]);
  assert.doesNotMatch(product, /PURCHASE_ASSURANCES|data-testid="product-assurances"/);
  // The price block already shows the saving, so the gallery carries no second badge.
  assert.doesNotMatch(product, /-\{discount\}%/);
  assert.doesNotMatch(footer, /Secure shopping and direct support/);
  assert.doesNotMatch(footer, /rounded-full bg-primary px-4 py-2/);
});

test("mobile chat lives under Account instead of a floating button or a nav slot", async () => {
  const [bottomNav, launcher, layout, accountHome] = await Promise.all([
    read("src/components/BottomNav.tsx"),
    read("src/components/support/SupportChatLauncher.tsx"),
    read("src/components/StoreLayout.tsx"),
    read("src/components/customer-account/AccountHome.tsx"),
  ]);
  // Search stays in the top bar and chat (sign-in only) opens from Account, so the
  // bottom bar keeps five shopping destinations and never repeats either.
  assert.doesNotMatch(bottomNav, /id: "search"/);
  assert.doesNotMatch(bottomNav, /id: "chat"/);
  assert.match(bottomNav, /id: "account",\s*to: "\/account"/);
  assert.match(accountHome, /chat\?\.setOpen\(true\)/);
  // Closing chat on mobile returns focus to the Account tab.
  assert.match(launcher, /\[data-nav-id="account"\]/);
  // The floating launcher is desktop-only and mounted on every page so the dialog exists.
  assert.match(launcher, /z-40 hidden h-14/);
  assert.match(launcher, /\(floating \? " lg:flex" : ""\)/);
  assert.match(
    layout,
    /<SupportChatLauncher floating=\{!onCartPage && !onProductPage && pathname !== "\/checkout"\} \/>/,
  );
});

test("mobile search follows the shopper into the sticky bar after scrolling", async () => {
  const topBar = await read("src/components/MobileTopBar.tsx");
  assert.match(topBar, /data-testid="mobile-sticky-search"/);
  assert.match(topBar, /new IntersectionObserver\(/);
  assert.match(topBar, /ref=\{inlineSearchRef\}/);
  assert.match(topBar, /inert=\{!stickySearch\}/);
  // The compact search takes the logo's place inside the bar instead of stacking a second bar.
  assert.match(topBar, /absolute inset-y-0 start-\[3\.75rem\] end-\[3\.75rem\]/);
  assert.doesNotMatch(topBar, /absolute inset-x-0 top-full/);
  assert.match(topBar, /onPointerDown=\{warmSearch\}/);
});

test("storefront avoids template-looking decoration", async () => {
  const [product, hero, header, i18n, showcase] = await Promise.all([
    read("src/routes/product.$handle.tsx"),
    read("src/components/HomeHero.tsx"),
    read("src/components/SiteHeader.tsx"),
    read("src/lib/i18n.tsx"),
    read("src/components/BrandShowcaseSections.tsx"),
  ]);
  // Text buttons and labels carry no decorative icons.
  assert.doesNotMatch(product, /FEATURE_ICONS|<Zap|<ShoppingBag|<Share2|<MessageCircle|<PackageX/);
  assert.doesNotMatch(header, /<Percent|<LifeBuoy/);
  // No uppercase eyebrow, no pill badges for price or stock.
  assert.doesNotMatch(product, /uppercase tracking-\[0\.08em\]/);
  assert.doesNotMatch(product, /rounded-full px-2\.5 py-1/);
  assert.match(product, /<dl className="grid grid-cols-2 gap-x-5">/);
  assert.doesNotMatch(hero, /bg-gradient-to-br/);
  assert.doesNotMatch(i18n, /Discover the collection|Curated combinations/);
  assert.doesNotMatch(showcase, /t\("brandSelection"\)/);
});

test("search dialog is full-screen on phones with recent searches and keyboard results", async () => {
  const [overlay, recent, warmup, header, root, csp] = await Promise.all([
    read("src/components/SearchOverlay.tsx"),
    read("src/lib/recentSearches.ts"),
    read("src/lib/searchWarmup.ts"),
    read("src/components/SiteHeader.tsx"),
    read("src/routes/__root.tsx"),
    read("src/lib/contentSecurityPolicy.ts"),
  ]);
  assert.match(overlay, /fixed inset-0 z-50 flex flex-col/);
  assert.match(overlay, /role="combobox"/);
  assert.match(overlay, /aria-activedescendant=/);
  assert.match(overlay, /role="listbox"/);
  assert.match(overlay, /readRecentSearches\(\)/);
  assert.match(overlay, /<Highlighted text=\{displayTitle\} query=\{query\} \/>/);
  assert.match(recent, /MAX_RECENT = 6/);
  assert.match(warmup, /warmSearchIndex\(\)/);
  assert.match(header, /onPointerDown=\{warmSearch\}/);
  // Fonts are served from this origin.
  assert.doesNotMatch(root + csp, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
});
