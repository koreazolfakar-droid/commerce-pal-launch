import {
  discountPercent,
  formatPrice,
  productCompareAt,
  productPrimaryVariant,
} from "@/lib/productPricing";
import {
  isNewProduct,
  productCardOptions,
  productCardSummary,
  productLowStockCount,
} from "@/lib/productCardOptions";
import { useWishlistToggle } from "@/hooks/useWishlistToggle";
import { Link } from "@tanstack/react-router";
import { Heart, Loader2, Minus, Plus, ShoppingCart } from "lucide-react";
import { memo, useRef, useState } from "react";
import { toast } from "sonner";

import { ProductImage } from "@/components/ProductImage";
import { QuickViewButton } from "@/components/product/QuickViewButton";
import { BrandLogo } from "@/components/BrandLogo";
import type { StoreProduct } from "@/lib/storeTypes";
import { cn } from "@/lib/utils";
import { useCartStore } from "@/stores/cartStore";
import { useWishlistStore } from "@/stores/wishlistStore";
import { resolveBrand } from "@/lib/taxonomy";
import { useLanguage } from "@/lib/i18n";

/** Compact premium tile used by homepage product grids and rails. */
export const CompactProductCard = memo(function CompactProductCard({
  product,
  className,
  listItem = false,
  eager = false,
  market = false,
  borderless = false,
  recommendation = false,
}: {
  product: StoreProduct;
  className?: string;
  listItem?: boolean;
  eager?: boolean;
  /** The frameless home page card: grey stage, heart, and a "+" that becomes a quantity. */
  market?: boolean;
  borderless?: boolean;
  recommendation?: boolean;
}) {
  const { t, language } = useLanguage();
  const addItem = useCartStore((state) => state.addItem);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const cartItems = useCartStore((state) => state.items);
  const [isAdding, setIsAdding] = useState(false);
  const replacementAddButtonRef = useRef<HTMLButtonElement>(null);
  const wishlisted = useWishlistStore((state) => state.handles.includes(product.node.handle));
  const toggleWishlist = useWishlistToggle();

  const node = product.node;
  const displayTitle = language === "ar" && node.titleAr?.trim() ? node.titleAr : node.title;
  const variant = productPrimaryVariant(product);
  const image = node.images.edges[0]?.node;
  const price = variant?.price ?? node.priceRange.minVariantPrice;
  const compareAt = productCompareAt(product);
  const discount = discountPercent(price.amount, compareAt);
  // Colour names follow the shopper's language; "Default" placeholders never show.
  const cardOptions = productCardOptions(variant?.selectedOptions, language);
  const summary = productCardSummary(cardOptions);
  const inStock = variant?.availableForSale ?? node.availableForSale ?? true;
  const brand = resolveBrand(product);
  const cartQuantity = variant
    ? (cartItems.find((item) => item.variantId === variant.id)?.quantity ?? 0)
    : 0;

  const handleAdd = async () => {
    if (!variant || isAdding) return;
    setIsAdding(true);
    try {
      const success = await addItem({
        product,
        variantId: variant.id,
        variantTitle: variant.title,
        price: variant.price,
        quantity: 1,
        selectedOptions: variant.selectedOptions ?? [],
      });
      if (success) {
        toast.success(`${displayTitle}: ${t("addedToCart")}`, {
          position: "top-center",
        });
      } else {
        toast.error(t("addToCartFailed"), { position: "top-center" });
      }
    } finally {
      setIsAdding(false);
    }
  };

  const handleQuantityChange = async (nextQuantity: number) => {
    if (!variant || isAdding) return;
    setIsAdding(true);
    try {
      await updateQuantity(variant.id, nextQuantity);
    } finally {
      setIsAdding(false);
    }
  };

  /** Keeps keyboard focus stable when decrementing the final cart item back to the add button. */
  const handleDecrement = async (currentQuantity: number, trigger: HTMLButtonElement) => {
    const restoreFocus =
      currentQuantity === 1 &&
      typeof document !== "undefined" &&
      document.activeElement === trigger;

    await handleQuantityChange(currentQuantity - 1);

    if (restoreFocus && typeof window !== "undefined") {
      window.requestAnimationFrame(() => replacementAddButtonRef.current?.focus());
    }
  };

  const wishlistButton = (
    <button
      type="button"
      onClick={() => toggleWishlist(node.handle)}
      aria-label={
        language === "ar"
          ? `${wishlisted ? "إزالة" : "حفظ"} ${displayTitle}`
          : wishlisted
            ? `Remove ${displayTitle} from wishlist`
            : `Save ${displayTitle}`
      }
      aria-pressed={wishlisted}
      className={cn(
        "product-card-secondary-action product-action-button press absolute z-20 grid place-items-center rounded-full border border-border/65",
        "bg-background/95 text-muted-foreground shadow-sm backdrop-blur",
        "transition-[color,background-color,border-color,transform]",
        "hover:border-primary/35 hover:bg-background hover:text-primary",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "end-2.5 top-2.5 h-9 w-9",
      )}
    >
      <Heart
        aria-hidden
        className={cn("h-4 w-4", wishlisted && "fill-primary text-primary")}
        strokeWidth={1.9}
      />
    </button>
  );

  const addButton = (
    <button
      type="button"
      onClick={handleAdd}
      disabled={isAdding || !variant || !inStock}
      aria-label={language === "ar" ? `أضف ${displayTitle} إلى السلة` : `Add ${displayTitle} to bag`}
      className={cn(
        "product-card-primary-action product-action-button press relative grid shrink-0 place-items-center rounded-full bg-primary text-primary-foreground",
        "shadow-md transition-[opacity,transform,box-shadow]",
        "hover:scale-[1.03] hover:shadow-lg",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        "disabled:scale-100 disabled:opacity-40",
        "h-9 w-9",
      )}
    >
      {isAdding ? (
        <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
      ) : (
        <ShoppingCart
          aria-hidden
          className="h-4 w-4"
          strokeWidth={1.9}
        />
      )}
    </button>
  );

  if (borderless) {
    const currentPrice = formatPrice(price.amount, price.currencyCode);
    return (
      <article
        data-testid="product-card"
        role={listItem ? "listitem" : undefined}
        className={cn(
          "group flex h-full min-w-0 w-full flex-col",
          recommendation && "recommendation-card",
          className,
        )}
      >
        <div className={cn("relative min-w-0", !recommendation && "catalog-card-media", recommendation && "recommendation-card-media")}>
          <Link
            to="/product/$handle"
            params={{ handle: node.handle }}
            aria-label={displayTitle}
            className="block"
          >
            <ProductImage
              url={image?.thumbnailUrl ?? image?.url}
              fallbackUrl={image?.url}
              alt={image?.altText ?? displayTitle}
              size={320}
              sizes="(min-width: 1024px) 220px, (min-width: 640px) 24vw, 31vw"
              eager={eager}
              className="aspect-square w-full !bg-image-stage"
              imageClassName={cn(
                "!bg-image-stage !p-[7%] transition-[transform,filter,opacity] duration-200 group-hover:scale-[1.025]",
                !inStock && "blur-[2px] opacity-65 grayscale-[0.12]",
              )}
            />
          </Link>

          {!inStock && (
            <div className="pointer-events-none absolute inset-0 grid place-items-center">
              <span className="rounded-full bg-red-600/95 px-2 py-1 text-[11px] font-bold uppercase tracking-wide text-white">
                {t("soldOut")}
              </span>
            </div>
          )}

          {discount !== null && (
            <span
              className={cn(
                "absolute rounded-md bg-destructive px-1.5 py-0.5 text-[11px] font-bold text-destructive-foreground",
                recommendation ? "start-2 top-2 text-[11px]" : "start-0 top-0",
              )}
            >
              <bdi>-{discount}%</bdi>
            </span>
          )}
          <QuickViewButton product={product} />
        </div>

        <div
          className={cn(
            "flex min-w-0 flex-1 flex-col",
            recommendation ? "recommendation-card-body" : "pt-1.5 sm:pt-2",
          )}
        >
          <div className="flex min-h-4 items-center">
            {brand ? (
              <p
                className={cn(
                  "truncate font-medium leading-4 text-muted-foreground",
                  recommendation ? "text-xs" : "catalog-card-detail",
                )}
              >
                {brand.label}
              </p>
            ) : (
              <span className="invisible catalog-card-detail leading-4" aria-hidden="true">
                Brand
              </span>
            )}
          </div>

          {!recommendation && (
            <p className="mt-0.5 flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <bdi className="whitespace-nowrap text-[0.86rem] font-semibold leading-[1.2] tabular-nums tracking-tight text-foreground sm:text-[0.95rem]">
                {currentPrice}
              </bdi>
              {/* A "-10%" badge always shows the price it is cut from. */}
              {discount !== null && compareAt && (
                <del className="whitespace-nowrap text-[11px] tabular-nums text-muted-foreground sm:text-xs">
                  <bdi>{formatPrice(compareAt, price.currencyCode)}</bdi>
                </del>
              )}
            </p>
          )}

          <Link to="/product/$handle" params={{ handle: node.handle }} className="mt-1 min-w-0">
            <h3
              dir="auto"
              title={recommendation ? displayTitle : undefined}
              className={cn(
                "product-card-title line-clamp-2 break-words text-foreground",
                recommendation
                  ? "recommendation-card-title"
                  : "catalog-card-title",
              )}
            >
              {displayTitle}
            </h3>
          </Link>

          <p
            className={cn(
              "mt-0.5 min-h-4 truncate leading-4 text-muted-foreground",
              recommendation ? "text-xs" : "catalog-card-detail",
              !summary && (recommendation ? "hidden" : "invisible"),
            )}
            aria-hidden={!summary ? "true" : undefined}
          >
            {summary || "\u00a0"}
          </p>

          {recommendation && (
            <div className="recommendation-card-prices">
              <bdi className="font-bold tabular-nums tracking-tight text-foreground">
                {currentPrice}
              </bdi>
              {discount !== null && compareAt && (
                <del className="text-xs tabular-nums text-muted-foreground">
                  <bdi>{formatPrice(compareAt, price.currencyCode)}</bdi>
                </del>
              )}
            </div>
          )}

          <div
            className={cn(
              "mt-auto pt-1.5 flex min-h-9 items-center justify-between gap-2",
              !recommendation && "catalog-card-footer",
              recommendation && "recommendation-card-footer",
            )}
          >
            <span
              className={cn(
                "catalog-card-status inline-flex min-w-0 items-center gap-1.5 text-xs font-medium leading-4",
                inStock ? "text-success" : "text-destructive",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full",
                  inStock ? "bg-success" : "bg-destructive",
                )}
              />
              {inStock ? t("inStock") : t("outOfStock")}
            </span>

            {cartQuantity > 0 ? (
              <div
                className="inline-flex h-9 shrink-0 items-center overflow-hidden rounded-full border border-border/70 bg-background text-primary shadow-[0_1px_3px_rgba(0,0,0,0.05)]"
                aria-label={language === "ar" ? `كمية ${displayTitle}: ${cartQuantity}` : `${displayTitle} quantity ${cartQuantity}`}
              >
                <button
                  type="button"
                  onClick={(event) => void handleDecrement(cartQuantity, event.currentTarget)}
                  disabled={isAdding}
                  aria-label={language === "ar" ? `تقليل كمية ${displayTitle}` : `Decrease ${displayTitle} quantity`}
                  className="press grid h-full w-8 place-items-center transition-colors hover:bg-primary/10 disabled:opacity-40"
                >
                  <Minus aria-hidden className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
                <span className="min-w-5 px-0.5 text-center text-[11px] font-semibold tabular-nums">
                  {cartQuantity}
                </span>
                <button
                  type="button"
                  onClick={() => handleQuantityChange(cartQuantity + 1)}
                  disabled={isAdding || !inStock}
                  aria-label={language === "ar" ? `زيادة كمية ${displayTitle}` : `Increase ${displayTitle} quantity`}
                  className="press grid h-full w-8 place-items-center transition-colors hover:bg-primary/10 disabled:opacity-40"
                >
                  {isAdding ? (
                    <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus aria-hidden className="h-3.5 w-3.5" strokeWidth={2} />
                  )}
                </button>
              </div>
            ) : (
              <button
                ref={replacementAddButtonRef}
                type="button"
                onClick={handleAdd}
                disabled={isAdding || !variant || !inStock}
                aria-label={language === "ar" ? `أضف ${displayTitle} إلى السلة` : `Add ${displayTitle} to bag`}
                className="catalog-card-add press grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border/70 bg-background text-primary shadow-[0_1px_3px_rgba(0,0,0,0.05)] transition-[background-color,color,border-color,transform,box-shadow] hover:border-primary/35 hover:bg-primary/10 hover:shadow-sm active:scale-95 disabled:opacity-40"
              >
                {isAdding ? (
                  <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Plus aria-hidden className="h-4 w-4" strokeWidth={2} />
                )}
              </button>
            )}
          </div>
        </div>
    </article>
    );
  }

  if (market) {
    const arabic = language === "ar";
    const lowStock = inStock ? productLowStockCount(variant) : null;
    // One corner label, and only from data the product carries: a real saving first, then "new".
    const cornerBadge = !inStock
      ? null
      : discount !== null
        ? { kind: "discount", text: `-${discount}%` }
        : isNewProduct(node.createdAt)
          ? { kind: "new", text: arabic ? "جديد" : "New" }
          : null;
    const swatch = cardOptions.find((option) => option.swatch)?.swatch ?? null;
    return (
      <article
        data-testid="product-card"
        role={listItem ? "listitem" : undefined}
        className={cn("flex w-full min-w-0 flex-col", className)}
      >
        <div className="relative">
          <Link
            to="/product/$handle"
            params={{ handle: node.handle }}
            aria-label={displayTitle}
            className="block overflow-hidden rounded-[12px]"
          >
            <ProductImage
              url={image?.thumbnailUrl ?? image?.url}
              fallbackUrl={image?.url}
              alt={image?.altText ?? displayTitle}
              size={320}
              sizes="(min-width: 1024px) 240px, (min-width: 640px) 31vw, 44vw"
              eager={eager}
              className="aspect-[5/4] !bg-(--home-card-stage)"
              imageClassName={cn(
                "bg-transparent p-[9%] [mix-blend-mode:var(--home-card-blend)] sm:p-[9%]",
                !inStock && "opacity-45",
              )}
            />
          </Link>

          {cornerBadge && (
            <span
              data-card-badge={cornerBadge.kind}
              className={cn(
                "pointer-events-none absolute start-2 top-2 z-10 rounded-md px-1.5 py-0.5 text-[0.6875rem] font-semibold leading-4",
                cornerBadge.kind === "discount"
                  ? "bg-destructive text-destructive-foreground"
                  : "bg-foreground text-background",
              )}
            >
              <bdi>{cornerBadge.text}</bdi>
            </span>
          )}

          <button
            type="button"
            onClick={() => toggleWishlist(node.handle)}
            aria-label={
              arabic
                ? `${wishlisted ? "إزالة" : "حفظ"} ${displayTitle}`
                : wishlisted
                  ? `Remove ${displayTitle} from wishlist`
                  : `Save ${displayTitle}`
            }
            aria-pressed={wishlisted}
            className="press absolute end-0 top-0 z-20 grid size-11 place-items-center text-(--home-card-ink)"
          >
            <Heart
              aria-hidden
              className={cn("size-(--sc-icon-size)", wishlisted && "fill-primary text-primary")}
              strokeWidth={1.8}
            />
          </button>

          {/* The blue shape is 28px high, like the brand arrow; the buttons around it stay 44px to tap. */}
          {!inStock ? null : cartQuantity > 0 ? (
            <div
              role="group"
              className="absolute bottom-0.5 end-0.5 z-20 flex h-11 items-center text-primary-foreground before:absolute before:inset-2 before:-z-10 before:rounded-full before:bg-primary"
              aria-label={
                arabic
                  ? `كمية ${displayTitle}: ${cartQuantity}`
                  : `${displayTitle} quantity ${cartQuantity}`
              }
            >
              <button
                type="button"
                onClick={(event) => void handleDecrement(cartQuantity, event.currentTarget)}
                disabled={isAdding}
                aria-label={
                  arabic ? `تقليل كمية ${displayTitle}` : `Decrease ${displayTitle} quantity`
                }
                className="press grid size-11 place-items-center rounded-full"
              >
                <Minus aria-hidden className="size-(--sc-icon-size-sm)" strokeWidth={2.2} />
              </button>
              <span className="min-w-4 text-center text-(length:--sc-text-product) font-semibold tabular-nums">
                {cartQuantity}
              </span>
              <button
                type="button"
                onClick={() => handleQuantityChange(cartQuantity + 1)}
                disabled={isAdding}
                aria-label={
                  arabic ? `زيادة كمية ${displayTitle}` : `Increase ${displayTitle} quantity`
                }
                className="press grid size-11 place-items-center rounded-full"
              >
                {isAdding ? (
                  <Loader2 aria-hidden className="size-(--sc-icon-size-sm) animate-spin" />
                ) : (
                  <Plus aria-hidden className="size-(--sc-icon-size-sm)" strokeWidth={2.2} />
                )}
              </button>
            </div>
          ) : (
            <button
              ref={replacementAddButtonRef}
              type="button"
              onClick={handleAdd}
              disabled={isAdding || !variant}
              aria-label={arabic ? `أضف ${displayTitle} إلى السلة` : `Add ${displayTitle} to bag`}
              className="press absolute bottom-0.5 end-0.5 z-20 grid size-11 place-items-center rounded-full"
            >
              <span className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
                {isAdding ? (
                  <Loader2 aria-hidden className="size-(--sc-icon-size-sm) animate-spin" />
                ) : (
                  <Plus aria-hidden className="size-(--sc-icon-size-sm)" strokeWidth={2.2} />
                )}
              </span>
            </button>
          )}
        </div>

        <div
          className={cn(
            "flex flex-1 flex-col pt-2",
            inStock ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <Link to="/product/$handle" params={{ handle: node.handle }} tabIndex={-1}>
            {/* dir="auto": an English name on the Arabic page is cut at its own end, not its start. */}
            <h3
              dir="auto"
              className="product-card-title line-clamp-2 text-(length:--sc-text-product) font-semibold leading-[1.4] sm:text-sm"
            >
              {displayTitle}
            </h3>
          </Link>
          <p
            data-card-options
            className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs leading-[1.125rem] text-muted-foreground sm:text-[0.8125rem] sm:leading-5"
          >
            {inStock ? (
              <>
                {swatch && (
                  <span
                    aria-hidden
                    data-card-swatch
                    className="size-2.5 shrink-0 rounded-full ring-1 ring-black/15 ring-inset dark:ring-white/30"
                    style={{ backgroundColor: swatch }}
                  />
                )}
                <span className="min-w-0 truncate">
                  <bdi>{summary}</bdi>
                </span>
              </>
            ) : arabic ? (
              "نفد"
            ) : (
              "Sold out"
            )}
          </p>
          {/* Prices line up across the row, whether a name takes one line or two. */}
          <p className="mt-auto flex flex-wrap items-baseline gap-x-2 pt-1">
            <bdi className="product-card-price text-(length:--type-price) font-bold sm:text-base">
              {formatPrice(price.amount, price.currencyCode)}
            </bdi>
            {discount !== null && compareAt && (
              <del className="text-xs leading-none text-muted-foreground sm:text-[0.8125rem]">
                <bdi>{formatPrice(compareAt, price.currencyCode)}</bdi>
              </del>
            )}
            {lowStock !== null && (
              <span
                data-card-low-stock={lowStock}
                className="ms-auto text-[0.6875rem] font-medium leading-none text-amber-700 dark:text-amber-400"
              >
                {lowStock === 1
                  ? arabic
                    ? "آخر قطعة"
                    : "Last one"
                  : arabic
                    ? `متبقٍ ${lowStock} فقط`
                    : `Only ${lowStock} left`}
              </span>
            )}
          </p>
        </div>
      </article>
    );
  }

  return (
    <article
      data-testid="product-card"
      role={listItem ? "listitem" : undefined}
      className={cn(
        "sc-product-card group relative flex h-full min-w-0 w-full flex-col overflow-hidden rounded-2xl border border-border/75 bg-card shadow-card transition duration-300 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-card-hover",
        className,
      )}
    >
      <div className="product-card-media relative bg-image-stage">
        <Link
          to="/product/$handle"
          params={{ handle: node.handle }}
          aria-label={displayTitle}
          className="block"
        >
          <ProductImage
            url={image?.thumbnailUrl ?? image?.url}
            fallbackUrl={image?.url}
            alt={image?.altText ?? displayTitle}
            size={280}
            sizes="(min-width: 1024px) 240px, (min-width: 640px) 31vw, 44vw"
            eager={eager}
            imageClassName={cn(
              "transition-[transform,filter,opacity] duration-300 group-hover:scale-[1.045]",
              !inStock && "scale-[1.01] blur-[2px] opacity-70 grayscale-[0.12]",
            )}
          />
        </Link>

        {!inStock && (
          <>
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 z-[5] bg-black/20 backdrop-blur-[0.6px]"
            />
            <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center px-3">
              <span className="rounded-full border border-red-300/70 bg-red-600/95 px-3.5 py-1.5 text-[9px] font-extrabold uppercase tracking-[0.11em] text-white shadow-lg shadow-red-950/20 backdrop-blur-md sm:px-4 sm:py-2 sm:text-[10px]">
                {t("soldOut")}
              </span>
            </div>
          </>
        )}
        {discount !== null && (
          <span className="absolute start-2.5 top-2.5 z-20 rounded-full bg-destructive px-2 py-0.5 text-[9px] font-bold tracking-wide text-destructive-foreground">
            -{discount}%
          </span>
        )}

        <QuickViewButton product={product} />
        {wishlistButton}
      </div>

      <div className="product-card-body flex min-w-0 flex-1 flex-col gap-1 px-2.5 pb-2.5 pt-1 sm:px-3 sm:pb-3 sm:pt-1.5">
        <div className="flex min-h-4 min-w-0 items-center gap-1.5">
          {brand ? (
            <>
              <BrandLogo slug={brand.slug} label={brand.label} size={16} className="rounded" />
              <p className="truncate text-[10px] font-semibold text-muted-foreground sm:text-[11px]">
                {brand.label}
              </p>
            </>
          ) : (
            <span className="invisible text-[10px]" aria-hidden="true">
              Brand
            </span>
          )}
        </div>

        <Link to="/product/$handle" params={{ handle: node.handle }} className="min-w-0">
          <h3
            dir="auto"
            className="product-card-title break-words text-[0.82rem] font-semibold leading-[1.35] transition-colors group-hover:text-primary sm:text-sm">
            {displayTitle}
          </h3>
        </Link>

        <div className="mt-auto flex min-h-9 min-w-0 items-center justify-between gap-2 pt-0.5">
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <bdi className="product-card-price text-[0.95rem] font-bold tabular-nums tracking-tight sm:text-base">
                {formatPrice(price.amount, price.currencyCode)}
              </bdi>
              {discount !== null && compareAt && (
                <bdi className="truncate text-[10px] tabular-nums text-muted-foreground line-through sm:text-xs">
                  {formatPrice(compareAt, price.currencyCode)}
                </bdi>
              )}
            </div>
          </div>

          {addButton}
        </div>

        <p
          className={cn(
            "min-h-4 truncate text-[10px] leading-4 text-muted-foreground sm:text-xs",
            !summary && "invisible",
          )}
          aria-hidden={!summary ? "true" : undefined}
        >
          {summary || "\u00a0"}
        </p>
      </div>
    </article>
  );
});
