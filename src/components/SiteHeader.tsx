import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronDown,
  Grid2x2,
  Headphones,
  Laptop,
  Smartphone,
  Tablet,
  Tag,
  Watch,
  PlugZap,
  Heart,
  LifeBuoy,
  MapPin,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Truck,
  User,
} from "lucide-react";
import { lazy, Suspense, useState } from "react";

import { BrandLogo } from "@/components/BrandLogo";
import { CustomerAddressSelector } from "@/components/customer-account/CustomerAddressSelector";
import { CustomerAccountButton } from "@/components/customer-auth/CustomerAccountButton";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LanguageToggle } from "@/components/LanguageToggle";
import { applyCmsBrands, buildStoreBrands } from "@/lib/brandDirectory";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { importWithChunkRecovery } from "@/lib/lazyChunkRecovery";
import { useHydrated } from "@/hooks/useHydrated";
import { collectionsQueryOptions, navigationCatalogQueryOptions } from "@/lib/queries";
import { STORE_NAME } from "@/lib/storeConfig";
import { displayCollections, type CatalogFacet } from "@/lib/taxonomy";
import { useCartStore } from "@/stores/cartStore";
import { useWishlistStore } from "@/stores/wishlistStore";

const LazySearchOverlay = lazy(() =>
  importWithChunkRecovery("search-overlay", () =>
    import("@/components/SearchOverlay").then(({ SearchOverlay }) => ({ default: SearchOverlay })),
  ),
);

const UTILITY = [
  { icon: Truck, key: "freeDelivery" as const },
  { icon: ShieldCheck, key: "warranty" as const },
  { icon: RotateCcw, key: "returns" as const },
];

const NAV_ORDER: Array<{ label: string; slugs: string[] }> = [
  { label: "Smartphones", slugs: ["smartphones"] },
  { label: "Tablets", slugs: ["tablets"] },
  { label: "Laptops", slugs: ["laptops"] },
  { label: "Audio", slugs: ["audio", "headphones"] },
  { label: "Accessories", slugs: ["accessories", "cases", "chargers", "cables", "power-banks"] },
  { label: "Smart Home", slugs: ["smart-home", "tv-displays"] },
  { label: "Wearables", slugs: ["smartwatches", "wearables"] },
];

const NAV_ICONS: Record<string, typeof Smartphone> = {
  Smartphones: Smartphone,
  Tablets: Tablet,
  Laptops: Laptop,
  Audio: Headphones,
  Accessories: PlugZap,
  "Smart Home": Grid2x2,
  Wearables: Watch,
};

function orderedNav(categories: CatalogFacet[]) {
  const bySlug = new Map(categories.map((category) => [category.slug, category]));
  const nav: Array<{ label: string; slug: string }> = [];
  for (const entry of NAV_ORDER) {
    const match = entry.slugs.map((slug) => bySlug.get(slug)).find(Boolean);
    if (match) nav.push({ label: entry.label, slug: match.slug });
  }
  return nav;
}

/** Desktop header: utility bar, main bar with search, then category navigation. */
export function SiteHeader() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [brandsOpen, setBrandsOpen] = useState(false);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const { t, direction, language } = useLanguage();
  const hydrated = useHydrated();
  const wishlistCount = useWishlistStore((state) => state.handles.length);
  const cartCount = useCartStore((state) =>
    state.items.reduce((total, item) => total + item.quantity, 0),
  );

  const { data: catalog } = useQuery(navigationCatalogQueryOptions());
  const { data: collections } = useQuery(collectionsQueryOptions());
  const { data: cms } = useQuery(cmsQueryOptions());

  const cmsStoreName = cms?.settings["site_name"];
  const cmsLogoUrl = cms?.settings["logo_url"];
  const storeName =
    typeof cmsStoreName === "string" && cmsStoreName.trim() ? cmsStoreName.trim() : STORE_NAME;
  const logoUrl =
    typeof cmsLogoUrl === "string" && cmsLogoUrl.trim() ? cmsLogoUrl.trim() : "/logo.svg";

  const categories = hydrated ? (catalog?.categories ?? []) : [];
  const brands = hydrated
    ? applyCmsBrands(buildStoreBrands(catalog?.brands ?? [], collections), cms?.brands ?? [])
    : [];
  const collectionList = hydrated ? displayCollections(collections ?? []) : [];
  const nav = orderedNav(categories);

  return (
    <>
      <div className="bg-hero text-hero-muted">
        <div className="store-utility-bar mx-auto flex max-w-7xl items-center justify-between gap-6 px-4 py-2 text-[11px] font-medium">
          <ul className="flex items-center gap-5">
            <li>
              <CustomerAddressSelector variant="desktop" />
            </li>
            {UTILITY.map((item, index) => (
              <li key={index} className="flex items-center gap-1.5 whitespace-nowrap">
                <item.icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                {t(item.key)}
              </li>
            ))}
          </ul>
          <ul className="flex items-center gap-5 font-medium">
            <li>
              <Link
                to="/my-orders"
                className="flex items-center gap-1.5 whitespace-nowrap hover:text-primary"
              >
                <MapPin className="h-3.5 w-3.5" strokeWidth={1.7} /> {t("trackOrder")}
              </Link>
            </li>
            <li>
              <CustomerAccountButton variant="utility" />
            </li>
            <li>
              <Link
                to="/my-orders"
                className="flex items-center gap-1.5 whitespace-nowrap hover:text-primary"
              >
                <User className="h-3.5 w-3.5" strokeWidth={1.7} /> {t("account")}
              </Link>
            </li>
            <li>
              <Link
                to="/help"
                className="flex items-center gap-1.5 whitespace-nowrap hover:text-primary"
              >
                <LifeBuoy className="h-3.5 w-3.5" strokeWidth={1.7} /> {t("help")}
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur-xl">
        <div className="mx-auto grid max-w-7xl grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-5 px-4 py-2">
          <Link to="/" className="flex min-w-0 items-center gap-2.5">
            <img
              src={logoUrl}
              alt={storeName}
              width={54}
              height={36}
              loading="eager"
              fetchPriority="high"
              decoding="async"
              className="h-9 w-auto shrink-0 object-contain"
            />
            <span className="truncate text-[19px] font-bold tracking-tight">{storeName}</span>
          </Link>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label={t("search")}
            className="flex h-10 w-full items-center gap-2.5 rounded-md border bg-surface px-4 text-[13px] text-muted-foreground transition-colors hover:border-primary"
          >
            <Search className="h-4 w-4 shrink-0" />
            <span className="truncate">{t("search")}</span>
          </button>

          <div className="flex items-center justify-end gap-1">
            <LanguageToggle compact />
            <ThemeToggle />
            <Link
              to="/wishlist"
              aria-label={`Wishlist, ${wishlistCount} items`}
              className="press relative grid h-10 w-10 place-items-center rounded-md text-foreground transition-colors hover:bg-surface"
            >
              <Heart className="h-5 w-5" strokeWidth={1.8} />
              {wishlistCount > 0 && (
                <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold text-primary-foreground">
                  {wishlistCount}
                </span>
              )}
            </Link>
            <Button
              variant="outline"
              size="icon"
              className="press relative rounded-md"
              onClick={() => document.dispatchEvent(new CustomEvent("space-cell:open-cart"))}
              aria-label={`${t("openBag")}, ${cartCount}`}
            >
              <ShoppingBag className="h-5 w-5" />
              {cartCount > 0 && (
                <Badge className="absolute -top-2 -right-2 flex h-5 w-5 items-center justify-center rounded-full p-0 text-xs">
                  {cartCount}
                </Badge>
              )}
            </Button>
          </div>
        </div>

        <nav className="store-primary-nav border-t" aria-label="Primary">
          <div className="mx-auto flex max-w-7xl min-w-0 flex-wrap items-center gap-0.5 px-4 py-1">
            <Link
              to="/shop"
              activeOptions={{ exact: true }}
              activeProps={{ className: "bg-accent text-accent-foreground" }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3.5 py-2 text-[13px] font-semibold transition-colors hover:bg-surface"
            >
              <Grid2x2 className="h-3.5 w-3.5" /> {t("all")}
            </Link>

            {nav.map((item) => (
              <Link
                key={item.slug}
                to="/category/$slug"
                params={{ slug: item.slug }}
                activeProps={{ className: "bg-accent text-accent-foreground" }}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-[13px] font-semibold transition-colors hover:bg-surface"
              >
                {(() => {
                  const Icon = NAV_ICONS[item.label];
                  return Icon ? <Icon className="h-3.5 w-3.5" /> : null;
                })()}
                {(
                  {
                    Smartphones: t("smartphones"),
                    Tablets: t("tablets"),
                    Laptops: t("laptops"),
                    Audio: t("audio"),
                    Accessories: t("accessories"),
                    "Smart Home": t("smartHome"),
                    Wearables: t("wearables"),
                  } as Record<string, string>
                )[item.label] ?? item.label}
              </Link>
            ))}

            {brands.length > 0 && (
              <DropdownMenu dir={direction} open={brandsOpen} onOpenChange={setBrandsOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={brandsOpen}
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-3 py-2 text-[13px] font-semibold hover:bg-surface focus-within:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=open]:bg-accent"
                  >
                    <Tag className="h-4 w-4" aria-hidden="true" /> {t("brands")}
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64 rounded-2xl p-2">
                  {brands.map((brand) => (
                    <DropdownMenuItem key={brand.slug} asChild>
                      <a
                        href={brand.href || `/brand/${brand.slug}`}
                        className="flex min-w-0 items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] font-medium"
                      >
                        <BrandLogo
                          slug={brand.slug}
                          label={brand.label}
                          size={24}
                          {...(brand.image ? { imageUrl: brand.image } : {})}
                        />
                        <span className="min-w-0 flex-1 truncate">{brand.label}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {brand.count}
                        </span>
                      </a>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {categories.length > 0 && (
              <DropdownMenu dir={direction} open={categoriesOpen} onOpenChange={setCategoriesOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={categoriesOpen}
                    className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-3 py-2 text-[13px] font-semibold hover:bg-surface focus-within:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[state=open]:bg-accent"
                  >
                    {t("allCategories")}
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="grid w-[min(34rem,calc(100vw-2rem))] grid-cols-2 gap-1 rounded-2xl p-3"
                >
                  {categories.map((category) => (
                    <DropdownMenuItem key={category.slug} asChild>
                      <Link
                        to="/category/$slug"
                        params={{ slug: category.slug }}
                        className="flex min-w-0 items-center gap-2 rounded-xl px-3 py-2.5 text-[13px] font-medium"
                      >
                        {category.icon && (
                          <category.icon className="h-4 w-4 text-primary" aria-hidden="true" />
                        )}
                        <span className="min-w-0 flex-1 whitespace-normal break-words">
                          {categoryLabel(category, language)}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {category.count}
                        </span>
                      </Link>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            {collectionList.length > 0 && (
              <Link
                to="/collections"
                activeProps={{ className: "bg-accent text-accent-foreground" }}
                className="inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-3.5 py-2 text-[13px] font-semibold transition-colors hover:bg-surface"
              >
                {t("collections")}
              </Link>
            )}

            {hydrated && (catalog?.usedPhoneCount ?? 0) > 0 ? (
              <Link
                to="/used-phones"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-[13px] font-semibold transition-colors hover:bg-surface"
              >
                {t("usedPhones")}
              </Link>
            ) : null}

            <Link
              to="/shop"
              search={{ availability: "on-sale" } as never}
              className="ms-auto inline-flex shrink-0 items-center gap-1.5 rounded-md bg-accent px-3 py-2 text-[13px] font-semibold text-accent-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
            >
              <Sparkles className="h-3.5 w-3.5" /> {t("deals")}
            </Link>
            <Link
              to="/help"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-2 text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-surface"
            >
              <Headphones className="h-3.5 w-3.5" /> {t("support")}
            </Link>
          </div>
        </nav>
      </header>

      {searchOpen ? (
        <Suspense fallback={null}>
          <LazySearchOverlay open={searchOpen} onClose={() => setSearchOpen(false)} />
        </Suspense>
      ) : null}
    </>
  );
}
