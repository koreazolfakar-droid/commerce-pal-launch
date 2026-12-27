import { ProductDeviceSummary } from "@/components/product/ProductDeviceSummary";
import { categoryLabel, useLanguage } from "@/lib/i18n";
import { useWishlistToggle } from "@/hooks/useWishlistToggle";
import { createFileRoute, Link, notFound, useRouter } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Heart,
  Loader2,
  Minus,
  Plus,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import { CompareButton } from "@/components/CompareButton";
import { ProductGallery } from "@/components/product/ProductGallery";
import { ProductInformation } from "@/components/product/ProductInformation";
import { VariantPicker } from "@/components/product/VariantPicker";
import { ServicePackagePicker } from "@/components/product/ServicePackagePicker";
import { storefrontServicePackages } from "@/lib/servicePackages";
import { StoreLayout } from "@/components/StoreLayout";
import { Button } from "@/components/ui/button";
import { groupSpecs, parseDescription, splitSections, type SpecRow } from "@/lib/productContent";
import { productOptionKind } from "@/lib/productOptionDisplay";
import { buildProductHighlights, formatProductHighlight } from "@/lib/productPresentation";
import {
  buildDisplayOverview,
  buildDisplaySpecificationGroups,
  inferredBoxContents,
  reconcileVariantSpecifications,
} from "@/lib/productDetailDisplay";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { fetchProductByHandle } from "@/lib/storefrontData";
import { subscribeStorefrontRefresh } from "@/lib/nativeStore";
import { optionsForVariant, selectProductVariant } from "@/lib/productVariantSelection";
import { discountPercent, formatPrice, productPrimaryVariant } from "@/lib/productPricing";
import type { StoreProduct } from "@/lib/storeTypes";
import { primaryCategory, resolveBrand } from "@/lib/taxonomy";
import { cn } from "@/lib/utils";
import { imageForSelectedColour, imageShowsOtherColour } from "@/lib/variantImage";
import { productColorName } from "@/lib/productColorPalette";
import { deliveryEstimate } from "@/lib/storeCopy";
import { productAvailabilityWhatsAppUrl, productWhatsAppUrl } from "@/lib/whatsapp";
import {
  absoluteUrl,
  breadcrumbJsonLd,
  canonicalLink,
  jsonLd,
  productJsonLd,
  productMetaDescription,
  socialMeta,
} from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";
import { useCartStore } from "@/stores/cartStore";
import { useRecentlyViewedStore } from "@/stores/recentlyViewedStore";
import { useWishlistStore } from "@/stores/wishlistStore";

export const Route = createFileRoute("/product/$handle")({
  loader: async ({ params }) => {
    const product = await fetchProductByHandle(params.handle);
    if (!product) throw notFound({ routeId: Route.id });
    return { product };
  },
  head: ({ params, loaderData }) => {
    if (!loaderData) {
      return {
        meta: [
          { title: `Product unavailable — ${STORE_NAME}` },
          { name: "robots", content: "noindex, follow" },
        ],
      };
    }
    const product = loaderData.product;
    const title = product.node.title || "Product";
    const fullTitle = product.node.seoTitle?.trim() || `${title} — ${STORE_NAME}`;
    const description = product.node.seoDescription?.trim() || productMetaDescription(product);
    const image = product.node.images.edges[0]?.node.url;
    const path = `/product/${params.handle}`;
    return {
      meta: [
        { title: fullTitle },
        { name: "description", content: description },
        {
          name: "robots",
          content: product.node.noindex ? "noindex, follow" : "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1",
        },
        ...socialMeta({
          title: fullTitle,
          description,
          path,
          type: "product",
          ...(image ? { image } : {}),
        }),
      ],
      links: [canonicalLink(product.node.canonicalPath || path)],
      scripts: [
        jsonLd(productJsonLd(product)),
        jsonLd(
          breadcrumbJsonLd([
            { name: "Home", path: "/" },
            { name: "Shop", path: "/shop" },
            { name: title, path },
          ]),
        ),
      ],
    };
  },
  component: ProductPage,
  pendingComponent: ProductPending,
  notFoundComponent: ProductUnavailable,
  errorComponent: ProductLoadError,
  pendingMs: 200,
  pendingMinMs: 0,
});

function ProductPending() {
  const { language } = useLanguage();
  return (
    <StoreLayout>
      <div
        className="mx-auto grid w-full max-w-7xl gap-6 px-4 pb-6 pt-12 sm:px-5 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:gap-8 lg:px-8 xl:gap-12"
        role="status"
        aria-live="polite"
      >
        <span className="sr-only">
          {language === "ar" ? "جارٍ تحميل المنتج" : "Loading product"}
        </span>
        <div
          className="shimmer aspect-[4/3] self-start rounded-2xl bg-surface sm:aspect-square"
          aria-hidden="true"
        />
        <div
          className="space-y-4 rounded-2xl border border-border/70 bg-card p-4 sm:p-6"
          aria-hidden="true"
        >
          <div className="shimmer h-3 w-20 rounded bg-surface" />
          <div className="shimmer h-7 w-4/5 rounded bg-surface" />
          <div className="shimmer h-5 w-2/3 rounded bg-surface" />
          <div className="shimmer h-5 w-24 rounded bg-surface" />
          <div className="shimmer h-11 w-full rounded-xl bg-surface" />
        </div>
      </div>
    </StoreLayout>
  );
}

function ProductUnavailable() {
  return <ProductStatus />;
}

function ProductLoadError() {
  const router = useRouter();
  return <ProductStatus onRetry={() => void router.invalidate()} />;
}

function ProductStatus({ onRetry }: { onRetry?: () => void }) {
  const { t, language } = useLanguage();
  const ar = language === "ar";
  const title = onRetry
    ? ar
      ? "تعذّر تحميل المنتج"
      : "Unable to load this product"
    : ar
      ? "هذا المنتج غير متاح"
      : "This product is unavailable";

  return (
    <StoreLayout>
      <div className="mx-auto flex max-w-xl flex-col items-center gap-5 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <div className="flex flex-wrap justify-center gap-3">
          {onRetry && <Button onClick={onRetry}>{ar ? "حاول مجددًا" : "Try again"}</Button>}
          <Button asChild variant={onRetry ? "outline" : "default"}>
            <Link to="/shop">{t("shop")}</Link>
          </Button>
        </div>
      </div>
    </StoreLayout>
  );
}

// Suggestions can fail independently of the purchase experience.
const LazyProductFeedback = lazy(() => import("@/components/product/ProductFeedback"));

const LazyProductSuggestions = lazy(() =>
  import("@/components/product/ProductSuggestions").catch(() => ({ default: () => null })),
);

function DeferredProductSuggestions(props: {
  product: StoreProduct;
  brand: ReturnType<typeof resolveBrand>;
  category: ReturnType<typeof primaryCategory>;
}) {
  const marker = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(false);

  useEffect(() => {
    const element = marker.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setNearViewport(true);
        observer.disconnect();
      },
      { rootMargin: "0px 0px 480px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={marker} className="min-h-px">
      {nearViewport && (
        <Suspense fallback={null}>
          <LazyProductSuggestions {...props} />
        </Suspense>
      )}
    </div>
  );
}

function ProductPage() {
  const { product } = Route.useLoaderData();
  return (
    <StoreLayout>
      <ProductDetails key={product.node.handle} product={product} />
    </StoreLayout>
  );
}

function ProductDetails({ product }: { product: StoreProduct }) {
  const { t, language } = useLanguage();
  const router = useRouter();
  const { data: cms } = useQuery(cmsQueryOptions());
  const cmsStoreName = cms?.settings["site_name"];
  const cmsWhatsApp = cms?.settings["whatsapp_number"];
  const storeName =
    typeof cmsStoreName === "string" && cmsStoreName.trim() ? cmsStoreName.trim() : STORE_NAME;
  const whatsappNumber =
    typeof cmsWhatsApp === "string" && cmsWhatsApp.trim() ? cmsWhatsApp : undefined;
  const node = product.node;
  const displayTitle = language === "ar" && node.titleAr?.trim() ? node.titleAr : node.title;
  const variants = useMemo(() => node.variants.edges.map((edge) => edge.node), [node]);
  const images = useMemo(() => node.images.edges.map((edge) => edge.node), [node]);
  // Digital services sell packages; their cards replace the variant chips.
  const servicePackageGroups = useMemo(() => storefrontServicePackages(node), [node]);
  const productGalleryImages = useMemo(() => {
    const all = [...images];
    const known = new Set(images.map((image) => image.url));
    // Dashboard variants can have their own picture even if it is not in the
    // product-wide image list. Preserve both sources without duplicates.
    // Package card images stay on their cards instead of filling the gallery.
    for (const variant of servicePackageGroups ? [] : variants) {
      const image = variant.image;
      if (!image?.url || known.has(image.url)) continue;
      all.push({ url: image.url, altText: image.altText ?? displayTitle });
      known.add(image.url);
    }
    return all;
  }, [images, variants, displayTitle, servicePackageGroups]);

  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    () => productPrimaryVariant(product)?.id,
  );
  const [viewedImage, setViewedImage] = useState<string>();
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState<"cart" | "buy" | null>(null);

  const selectedVariant = useMemo(
    () =>
      variants.find((variant) => variant.id === selectedVariantId) ??
      productPrimaryVariant(product),
    [variants, selectedVariantId, product],
  );
  const selectedOptions = useMemo(() => optionsForVariant(selectedVariant), [selectedVariant]);
  // A selected package shows its own card image first.
  const galleryImages = useMemo(() => {
    const packageImage = servicePackageGroups ? selectedVariant?.image?.url : undefined;
    if (!packageImage || productGalleryImages.some((image) => image.url === packageImage)) {
      return productGalleryImages;
    }
    return [{ url: packageImage, altText: selectedVariant?.title ?? displayTitle }, ...productGalleryImages];
  }, [servicePackageGroups, selectedVariant, productGalleryImages, displayTitle]);
  // A variant without its own picture shows the product picture that names its colour.
  const preferredImage =
    viewedImage ??
    selectedVariant?.image?.url ??
    imageForSelectedColour(galleryImages, selectedVariant?.selectedOptions)?.url;
  const configuredDeliveryFee = Number(cms?.settings["delivery_fee"] ?? "2");
  const deliveryFeeLabel = formatPrice(
    Number.isFinite(configuredDeliveryFee) && configuredDeliveryFee >= 0 ? configuredDeliveryFee : 2,
    "USD",
  );
  const deliveryFacts =
    language === "ar"
      ? [
          deliveryEstimate(cms?.settings, "ar"),
          `رسوم التوصيل ${deliveryFeeLabel} لكل لبنان`,
          "الدفع نقداً عند الاستلام",
        ]
      : [
          deliveryEstimate(cms?.settings, "en"),
          `Delivery fee ${deliveryFeeLabel} anywhere in Lebanon`,
          "Pay in cash when it arrives",
        ];
  const selectedColourValue = selectedVariant?.selectedOptions?.find(
    (option) => productOptionKind(option.name) === "color",
  )?.value;
  const selectedColourName = selectedColourValue
    ? productColorName(selectedColourValue, language === "ar" ? "ar" : "en")
    : "";
  const activeImage = Math.max(
    0,
    galleryImages.findIndex((image) => image.url === preferredImage),
  );

  const addItem = useCartStore((state) => state.addItem);
  const cartLoading = useCartStore((state) => state.isLoading);
  const inCartQuantity = useCartStore(
    (state) => state.items.find((item) => item.variantId === selectedVariant?.id)?.quantity ?? 0,
  );
  const wishlisted = useWishlistStore((state) => state.handles.includes(node.handle));
  const toggleWishlist = useWishlistToggle();
  const addRecentlyViewed = useRecentlyViewedStore((state) => state.add);
  useEffect(() => {
    addRecentlyViewed(node.handle);
  }, [addRecentlyViewed, node.handle]);

  // Dashboard edits invalidate the native cache and re-run this route's direct
  // Supabase loader, including changes made in another tab of this browser.
  useEffect(() => {
    const unsubscribe = subscribeStorefrontRefresh(() => {
      void router.invalidate();
    });
    return () => {
      unsubscribe();
    };
  }, [router]);

  const handleOptionSelect = (name: string, value: string) => {
    const next = selectProductVariant(variants, selectedVariant, name, value);
    if (!next) return;
    setSelectedVariantId(next.id);
    setViewedImage(undefined);
    setQuantity(1);
  };

  const handlePackageSelect = (variantId: string) => {
    setSelectedVariantId(variantId);
    setViewedImage(undefined);
    setQuantity(1);
  };

  const handleShare = async () => {
    try {
      const url = window.location.href;
      if (navigator.share) await navigator.share({ title: displayTitle, url });
      else {
        await navigator.clipboard.writeText(url);
        toast.success(t("linkCopied"));
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      toast.error(t("shareFailed"));
    }
  };

  const handleAddToCart = async (checkout = false) => {
    if (!selectedVariant || pending !== null || cartLoading || !inStock) return;
    const variantId = selectedVariant.id;
    const before = useCartStore.getState().items.find((item) => item.variantId === variantId)?.quantity ?? 0;
    if (before >= maxQuantity) {
      if (checkout) await router.navigate({ to: "/checkout" });
      return;
    }
    setPending(checkout ? "buy" : "cart");
    try {
      const success = await addItem({
        product,
        variantId: selectedVariant.id,
        variantTitle: selectedVariant.title,
        price: selectedVariant.price,
        quantity,
        selectedOptions: selectedVariant.selectedOptions ?? [],
      });
      if (!success) {
        toast.error(t("addToCartFailed"), { position: "top-center" });
        return;
      }
      const after = useCartStore.getState().items.find((item) => item.variantId === variantId)?.quantity ?? 0;
      if (after > before) {
        toast.success(`${displayTitle}: ${t("addedToCart")}`, { position: "top-center" });
      }
      // "Buy now" means paying next: go straight to checkout, not the cart.
      if (checkout) {
        await router.navigate({ to: "/checkout" });
      }
    } catch {
      toast.error(t("addToCartFailed"));
    } finally {
      setPending(null);
    }
  };

  const price = selectedVariant?.price ?? node.priceRange.minVariantPrice;
  const priceLabel = formatPrice(price.amount, price.currencyCode);
  const compareAt = selectedVariant
    ? selectedVariant.compareAtPrice?.amount
    : node.compareAtPriceRange?.minVariantPrice.amount;
  const discount = discountPercent(price.amount, compareAt);
  const inStock = Boolean(selectedVariant?.availableForSale);
  const brand = resolveBrand(product);
  const category = primaryCategory(product);
  const busy = pending !== null || cartLoading;
  const isPhone = category?.slug === "smartphone" || category?.slug === "smartphones";
  const whatsappOrderUrl = productWhatsAppUrl({
    title: displayTitle,
    url: absoluteUrl(`/product/${node.handle}`),
    quantity,
    options: selectedVariant?.selectedOptions ?? [],
    whatsappNumber,
    storeName,
    language: language === "ar" ? "ar" : "en",
  });

  const availabilityUrl = productAvailabilityWhatsAppUrl({
    title: displayTitle,
    url: absoluteUrl(`/product/${node.handle}`),
    options: selectedVariant?.selectedOptions ?? [],
    whatsappNumber,
    storeName,
    language: language === "ar" ? "ar" : "en",
  });

  const content = useMemo(
    () =>
      splitSections(
        parseDescription(
          language === "ar" && node.descriptionAr?.trim() ? undefined : node.descriptionHtml,
          language === "ar" && node.descriptionAr?.trim() ? node.descriptionAr : node.description,
        ),
      ),
    [language, node.descriptionHtml, node.description, node.descriptionAr],
  );

  const specGroups = useMemo(() => {
    const structuredGroups = (node.specificationGroups ?? []).map((group) => ({
      title: language === "ar" ? group.titleAr || group.title : group.title,
      rows: group.rows.map((row) => ({
        label: language === "ar" ? row.labelAr || row.label : row.label,
        value: row.value,
      })),
    }));
    const structuredLabels = new Set(
      structuredGroups.flatMap((group) =>
        group.rows.map((row) => row.label.trim().toLocaleLowerCase()),
      ),
    );
    const fallbackRows: SpecRow[] = [
      ...content.specs,
      ...(selectedVariant?.selectedOptions ?? [])
        .filter((option) => option.value !== "Default Title")
        .map((option) => ({ label: option.name, value: option.value })),
      ...(node.productType ? [{ label: "Product type", value: node.productType }] : []),
      ...(node.vendor ? [{ label: "Brand", value: node.vendor }] : []),
      ...(selectedVariant?.sku ? [{ label: "SKU", value: selectedVariant.sku }] : []),
      ...(selectedVariant?.barcode ? [{ label: "Barcode", value: selectedVariant.barcode }] : []),
      ...(selectedVariant?.weight != null &&
      selectedVariant.weight > 0 &&
      selectedVariant.weightUnit
        ? [{ label: "Weight", value: `${selectedVariant.weight} ${selectedVariant.weightUnit}` }]
        : []),
    ].filter((row) => !structuredLabels.has(row.label.trim().toLocaleLowerCase()));

    return reconcileVariantSpecifications(
      buildDisplaySpecificationGroups(
        [...structuredGroups, ...groupSpecs(fallbackRows)],
        node.title,
        language,
      ),
      selectedVariant?.selectedOptions ?? [],
      language,
    );
  }, [
    content.specs,
    selectedVariant,
    node.productType,
    node.vendor,
    node.specificationGroups,
    node.title,
    language,
  ]);

  const highlights = useMemo(() => {
    const optionKeys = new Set<string>(
      (node.options ?? []).map((option) => productOptionKind(option.name)),
    );
    return buildProductHighlights(specGroups, node.title, 6)
      .filter((highlight) => !optionKeys.has(highlight.key === "ram" ? "memory" : highlight.key))
      .slice(0, 6);
  }, [specGroups, node.title, node.options]);

  const showSpecifications = (event: MouseEvent<HTMLAnchorElement>) => {
    const details = document.getElementById("product-specifications");
    if (!(details instanceof HTMLDetailsElement)) return;
    event.preventDefault();
    details.open = true;
    details.scrollIntoView({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      block: "start",
    });
    details.querySelector("summary")?.focus({ preventScroll: true });
  };

  const displayOverview = useMemo(
    () => buildDisplayOverview(content.overview, node.title, node.vendor, language),
    [content.overview, node.title, node.vendor, language],
  );
  const displayBox = useMemo(
    () => (content.box.length ? content.box : inferredBoxContents(node.title, language)),
    [content.box, node.title, language],
  );
  const maxQuantity =
    selectedVariant?.trackInventory && !selectedVariant.allowBackorder
      ? Math.max(0, Math.min(99, Math.trunc(selectedVariant.stockQuantity ?? 0)))
      : 99;

  useEffect(() => {
    setQuantity((current) => Math.max(1, Math.min(current, Math.max(1, maxQuantity))));
  }, [maxQuantity, selectedVariant?.id]);
  const lowStock =
    inStock &&
    Boolean(selectedVariant?.trackInventory) &&
    !selectedVariant?.allowBackorder &&
    maxQuantity > 0 &&
    maxQuantity <= 5;

  // On phones the inline buttons often sit below the first screen. A slim bar above
  // the bottom navigation offers the same action whenever they are out of view.
  const purchaseActionsRef = useRef<HTMLDivElement>(null);
  const [actionsInView, setActionsInView] = useState(true);
  useEffect(() => {
    const element = purchaseActionsRef.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setActionsInView(entry.isIntersecting), {
      // The bottom navigation and the bar itself cover the last 8rem of the screen.
      rootMargin: "-64px 0px -128px 0px",
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [inStock]);
  const showQuickBuy = inStock && !actionsInView;

  return (
    <>
      <div className="mx-auto max-w-7xl px-4 py-4 pb-6 sm:px-5 sm:pb-12 lg:px-8 lg:pt-7">
        <nav
          aria-label={language === "ar" ? "مسار التنقل" : "Breadcrumb"}
          className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground sm:text-sm"
        >
          <Link to="/" className="shrink-0 transition-colors hover:text-primary">
            {t("home")}
          </Link>
          <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 rtl:rotate-180" />
          <Link to="/shop" className="shrink-0 transition-colors hover:text-primary">
            {t("shop")}
          </Link>
          {category && (
            <>
              <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 rtl:rotate-180" />
              <Link
                to="/category/$slug"
                params={{ slug: category.slug }}
                className="min-w-0 truncate transition-colors hover:text-primary"
              >
                {categoryLabel(category, language)}
              </Link>
            </>
          )}
          <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 rtl:rotate-180" />
          <span aria-current="page" className="min-w-0 truncate text-foreground">
            {displayTitle}
          </span>
        </nav>

        <div
          data-testid="product-detail-canvas"
          className="mt-4 grid items-start gap-4 sm:mt-5 sm:gap-6 md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:gap-8 xl:gap-12"
        >
          <div className="min-w-0">
            <ProductGallery
              images={galleryImages}
              title={displayTitle}
              activeIndex={activeImage}
              onSelect={(index) => setViewedImage(galleryImages[index]?.url)}
            />
            {!servicePackageGroups &&
            imageShowsOtherColour(galleryImages[activeImage], selectedVariant?.selectedOptions) ? (
              <p
                data-testid="product-image-colour-note"
                className="mt-2 text-center text-xs text-muted-foreground"
              >
                {language === "ar"
                  ? `الصورة تُظهر لونًا آخر. اللون المختار: ${selectedColourName}`
                  : `This photo shows another colour. You picked: ${selectedColourName}`}
              </p>
            ) : null}
          </div>

          <div
            data-testid="product-buy-box"
            className="flex min-w-0 flex-col gap-3.5 rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:gap-4 sm:p-6 lg:p-7"
          >
            <div className="min-w-0">
              {brand && (
                <Link
                  to="/brand/$slug"
                  params={{ slug: brand.slug }}
                  className="text-sm font-medium text-muted-foreground transition-colors hover:text-primary hover:underline underline-offset-4"
                >
                  {brand.label}
                </Link>
              )}
              <h1 className="mt-1.5 max-w-3xl text-balance break-words text-[1.45rem] font-semibold leading-[1.24] tracking-[-0.025em] text-foreground sm:text-3xl lg:text-[2rem] lg:leading-[1.16]">
                {displayTitle}
              </h1>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border/60 pb-3.5 sm:pb-4">
              <div
                data-testid="product-price"
                className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1"
                aria-live="polite"
              >
                <bdi className="text-2xl font-bold tabular-nums tracking-tight text-foreground sm:text-3xl">
                  {priceLabel}
                </bdi>
                {discount !== null && compareAt && (
                  <del className="text-sm text-muted-foreground">
                    <bdi>{formatPrice(compareAt, price.currencyCode)}</bdi>
                  </del>
                )}
                {discount !== null && compareAt && (
                  <span className="text-sm font-medium text-destructive">
                    {language === "ar" ? "وفّر" : "Save"}{" "}
                    <bdi>
                      {formatPrice(
                        parseFloat(compareAt) - parseFloat(price.amount),
                        price.currencyCode,
                      )}
                    </bdi>
                  </span>
                )}
              </div>
              <p
                data-testid="product-stock-status"
                data-stock={!inStock ? "out" : lowStock ? "low" : "in"}
                className={cn(
                  "text-sm font-medium",
                  inStock && !lowStock ? "text-success" : "text-amber-700 dark:text-amber-400",
                )}
              >
                {!inStock
                  ? t("outOfStock")
                  : lowStock
                    ? language === "ar"
                      ? `متبقٍ ${maxQuantity} فقط`
                      : `Only ${maxQuantity} left`
                    : t("inStock")}
              </p>
            </div>

            {servicePackageGroups ? (
              <ServicePackagePicker
                groups={servicePackageGroups}
                selectedId={selectedVariant?.id}
                fallbackImage={images[0]?.url}
                language={language === "ar" ? "ar" : "en"}
                onSelect={handlePackageSelect}
              />
            ) : null}

            {servicePackageGroups ? null : (
              <VariantPicker
                className="min-w-0"
                compactSingleValues
                options={node.options ?? []}
                variants={variants}
                selected={selectedOptions}
                onSelect={handleOptionSelect}
              />
            )}

            <div ref={purchaseActionsRef} data-testid="product-purchase-actions" className="grid gap-2.5">
              {inStock ? (
                <>
                  <div className="flex min-w-0 items-stretch gap-2.5">
                    {maxQuantity > 1 && (
                      <div
                        data-testid="product-quantity"
                        role="group"
                        className="flex h-12 shrink-0 items-center rounded-xl border border-border/70 bg-surface/50"
                        aria-label={language === "ar" ? "الكمية" : "Quantity"}
                      >
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-11 rounded-xl"
                          onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                          disabled={busy || quantity <= 1}
                          aria-label={t("decreaseQuantity")}
                        >
                          <Minus className="h-4 w-4" />
                        </Button>
                        <span
                          className="w-6 text-center text-sm font-semibold tabular-nums"
                          aria-live="polite"
                        >
                          {quantity}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-11 rounded-xl"
                          onClick={() => setQuantity((value) => Math.min(maxQuantity, value + 1))}
                          disabled={busy || quantity >= maxQuantity}
                          aria-label={t("increaseQuantity")}
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                    {inCartQuantity >= maxQuantity ? (
                      // Everything in stock is already in the cart: the main action opens it.
                      <Button
                        asChild
                        size="lg"
                        className="press h-auto min-h-12 min-w-0 flex-1 gap-2 rounded-xl px-4 py-2 text-[15px] font-semibold"
                      >
                        <Link to="/cart" data-testid="product-view-cart">
                          <span className="truncate">
                            {language === "ar" ? "في سلتك · عرض السلة" : "In your cart · View cart"}
                          </span>
                        </Link>
                      </Button>
                    ) : (
                      <Button
                        size="lg"
                        data-testid="product-add-to-cart"
                        onClick={() => handleAddToCart()}
                        disabled={busy}
                        className="press h-auto min-h-12 min-w-0 flex-1 justify-between gap-3 rounded-xl px-4 py-2 text-[15px] font-semibold"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {pending === "cart" && (
                            <Loader2 aria-hidden className="h-4 w-4 shrink-0 animate-spin" />
                          )}
                          <span className="truncate">
                            {inCartQuantity > 0
                              ? language === "ar" ? "أضف المزيد" : "Add more"
                              : t("addToCart")}
                          </span>
                        </span>
                        {/* The price is read out once, next to the title; here it only helps the eye. */}
                        <bdi aria-hidden className="shrink-0 tabular-nums opacity-90">
                          {formatPrice(Number(price.amount) * quantity, price.currencyCode)}
                        </bdi>
                      </Button>
                    )}
                  </div>
                  <Button
                    size="lg"
                    variant="outline"
                    data-testid="product-buy-now"
                    onClick={() => handleAddToCart(true)}
                    disabled={busy}
                    className="press h-auto min-h-11 gap-1.5 rounded-xl border-border bg-card px-3 py-2 text-sm font-semibold"
                  >
                    {pending === "buy" && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
                    {language === "ar" ? "اشترِ الآن" : "Buy now"}
                  </Button>
                  {/* One line under the buttons: the delivery promise, or what is already in the cart. */}
                  <div role="status" aria-live="polite" aria-atomic="true" className="min-h-6">
                    {inCartQuantity > 0 ? (
                      <p
                        data-testid="product-in-cart"
                        className="flex flex-wrap items-center justify-center gap-x-2 text-center text-[13px] leading-6"
                      >
                        <span className="inline-flex items-center gap-1 font-semibold text-success">
                          <Check aria-hidden className="h-3.5 w-3.5 shrink-0" />
                          {language === "ar"
                            ? `تمت الإضافة إلى السلة (${inCartQuantity})`
                            : `Added to cart (${inCartQuantity})`}
                        </span>
                        <Link
                          to="/cart"
                          className="font-semibold text-foreground underline underline-offset-4"
                        >
                          {language === "ar" ? "عرض السلة" : "View cart"}
                        </Link>
                      </p>
                    ) : (
                      <p
                        data-testid="product-delivery-line"
                        className="flex items-center justify-center gap-1.5 text-pretty text-center text-[13px] leading-6 text-muted-foreground"
                      >
                        <Truck aria-hidden className="h-4 w-4 shrink-0" />
                        <span>
                          {/* Keep "2–5" on one line; a narrow phone breaks at the dot instead. */}
                          {deliveryEstimate(cms?.settings, language === "ar" ? "ar" : "en").replace(
                            /(\d)\s*([–-])\s*(\d)/g,
                            "$1\u2060$2\u2060$3",
                          )}{" "}
                          <span className="whitespace-nowrap">
                            {language === "ar" ? "· الدفع عند الاستلام" : "· Cash on delivery"}
                          </span>
                        </span>
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div
                    data-testid="product-unavailable"
                    className="border-s-2 border-amber-500 ps-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">
                        {language === "ar" ? "هذا المنتج غير متوفر حاليًا" : "Currently out of stock"}
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                        {language === "ar"
                          ? "راسلنا لنخبرك عند توفره أو نقترح عليك بديلًا مناسبًا."
                          : "Message us and we'll let you know when it's back or suggest a similar option."}
                      </p>
                    </div>
                  </div>
                  <Button
                    asChild
                    size="lg"
                    className="press h-auto min-h-12 gap-2 rounded-xl bg-success px-3 py-2 text-success-foreground hover:bg-success/90"
                  >
                    <a
                      href={availabilityUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      data-testid="product-availability-whatsapp"
                    >
                      {language === "ar" ? "اسأل عن التوفر عبر واتساب" : "Ask about availability on WhatsApp"}
                    </a>
                  </Button>
                </>
              )}
            </div>

            <ProductDeviceSummary node={node} variant={selectedVariant} language={language} />

            {highlights.length > 0 && (
              <section
                data-testid="product-key-features"
                aria-label={language === "ar" ? "أبرز المواصفات" : "Key product highlights"}
                className="min-w-0 border-t border-border/60 pt-4"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    {language === "ar" ? "أبرز المميزات" : "Key features"}
                  </h2>
                  {specGroups.length > 0 && (
                    <a
                      href="#product-specifications"
                      data-testid="product-specifications-link"
                      aria-controls="product-specifications"
                      onClick={showSpecifications}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {language === "ar" ? "عرض جميع المواصفات" : "View all specifications"}
                      <ChevronDown aria-hidden className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
                <dl className="grid grid-cols-2 gap-x-5">
                  {highlights.map((highlight) => (
                    <div key={highlight.key} className="min-w-0 border-t border-border/60 py-2.5">
                      <dt className="break-words text-xs leading-snug text-muted-foreground">
                        {language === "ar" ? highlight.labelAr : highlight.label}
                      </dt>
                      <dd
                        title={highlight.value}
                        className="mt-0.5 break-words text-sm font-semibold leading-snug text-foreground"
                      >
                        {formatProductHighlight(highlight.key, highlight.value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            {highlights.length === 0 && specGroups.length > 0 && (
              <a
                href="#product-specifications"
                data-testid="product-specifications-link"
                aria-controls="product-specifications"
                onClick={showSpecifications}
                className="-my-1 inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {language === "ar" ? "عرض جميع المواصفات" : "View all specifications"}
                <ChevronDown aria-hidden className="h-4 w-4" />
              </a>
            )}

            <div
              data-testid="product-secondary-actions"
              className="grid grid-cols-3 gap-2 border-t border-border/60 pt-2"
              role="group"
              aria-label={language === "ar" ? "إجراءات المنتج" : "Product actions"}
            >
              <Button
                variant="ghost"
                size="sm"
                onClick={() => toggleWishlist(node.handle)}
                aria-pressed={wishlisted}
                aria-label={wishlisted ? t("removeWishlist") : t("saveWishlist")}
                className="h-11 min-w-0 rounded-lg px-2 text-xs font-medium text-foreground/80 hover:bg-surface hover:text-foreground sm:text-sm"
              >
                <Heart
                  className={cn("h-4 w-4 shrink-0", wishlisted && "fill-primary text-primary")}
                />
                <span className="truncate sm:hidden">
                  {t(wishlisted ? "saved" : "wishlistShort")}
                </span>
                <span className="hidden truncate sm:inline">
                  {t(wishlisted ? "saved" : "saveWishlist")}
                </span>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleShare}
                aria-label={t("shareProduct")}
                className="h-11 min-w-0 rounded-lg px-2 text-xs font-medium text-foreground/80 hover:bg-surface hover:text-foreground sm:text-sm"
              >
                <span className="truncate sm:hidden">{t("shareShort")}</span>
                <span className="hidden truncate sm:inline">{t("shareProduct")}</span>
              </Button>
              <Button
                asChild
                variant="ghost"
                size="sm"
                className="h-11 min-w-0 rounded-lg px-2 text-xs font-medium text-foreground/80 hover:bg-surface hover:text-foreground sm:text-sm"
              >
                <a
                  href={whatsappOrderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={language === "ar" ? "اسأل عن المنتج" : "Ask a question"}
                >
                  <span className="sm:hidden">{language === "ar" ? "اسألنا" : "Ask us"}</span>
                  <span className="hidden sm:inline">
                    {language === "ar" ? "اسأل عن المنتج" : "Ask a question"}
                  </span>
                </a>
              </Button>
            </div>

            {isPhone && (
              <div className="-mt-2 flex justify-start">
                <CompareButton handle={node.handle} />
              </div>
            )}

          </div>
        </div>

        <ProductInformation
          key={node.handle}
          overview={displayOverview}
          specifications={specGroups}
          box={displayBox}
          shipping={content.shipping}
          language={language}
          deliveryFacts={deliveryFacts}
        />

        <Suspense fallback={null}>
          <LazyProductFeedback key={node.id} productId={node.id} language={language} />
        </Suspense>

        <DeferredProductSuggestions product={product} brand={brand} category={category} />
        {/* Room for the quick-buy bar so it never hides the end of the page. */}
        {inStock && <div aria-hidden className="h-20 lg:hidden" />}
      </div>

      {inStock && (
        <div
          data-testid="product-quick-buy"
          hidden={!showQuickBuy}
          className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 border-t bg-background/95 px-3 py-2.5 shadow-float backdrop-blur supports-[backdrop-filter]:bg-background/88 lg:hidden"
        >
          <div className="mx-auto flex w-full max-w-md items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs text-muted-foreground">
                <bdi>{displayTitle}</bdi>
              </p>
              <p className="text-base font-bold tabular-nums text-foreground">
                <bdi>{priceLabel}</bdi>
              </p>
            </div>
            {inCartQuantity >= maxQuantity ? (
              <Button asChild className="press min-h-12 shrink-0 gap-2 rounded-xl px-4 text-sm font-semibold">
                <Link to="/cart">
                  {language === "ar" ? "عرض السلة" : "View cart"}
                </Link>
              </Button>
            ) : (
              <Button
                onClick={() => handleAddToCart()}
                disabled={busy}
                className="press min-h-12 shrink-0 gap-2 rounded-xl px-4 text-sm font-semibold"
              >
                {pending === "cart" && <Loader2 aria-hidden className="h-4 w-4 animate-spin" />}
                {inCartQuantity > 0
                  ? language === "ar" ? "أضف المزيد" : "Add more"
                  : t("addToCart")}
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
