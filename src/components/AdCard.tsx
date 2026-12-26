import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Loader2, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { AdCardHeading } from "@/components/AdCardHeading";
import { ProductImage } from "@/components/ProductImage";
import {
  AD_CARD_PRODUCTS,
  adCardTitle,
  pickAdCardProducts,
  type AdCardLinkType,
} from "@/lib/adCards";
import type { HomeAdCard } from "@/lib/adCardsQuery";
import { isHomepageMerchandise } from "@/lib/homeMerchandising";
import { useLanguage } from "@/lib/i18n";
import {
  discountPercent,
  formatPrice,
  productCompareAt,
  productInStock,
  productPrimaryVariant,
} from "@/lib/productPricing";
import { homepageConfiguredProductsQueryOptions } from "@/lib/queries";
import type { StoreProduct } from "@/lib/storeTypes";
import { useCartStore } from "@/stores/cartStore";

const STEPPER_IDLE_MS = 3000;

type LinkTarget = { linkType: AdCardLinkType; linkSlug: string };

function AdCardLink({
  linkType,
  linkSlug,
  ...props
}: LinkTarget & {
  className: string;
  children: ReactNode;
  tabIndex?: number;
  "aria-hidden"?: boolean;
}) {
  return linkType === "brand" ? (
    <Link to="/brand/$slug" params={{ slug: linkSlug }} {...props} />
  ) : (
    <Link to="/collections/$handle" params={{ handle: linkSlug }} {...props} />
  );
}

function AdCardProduct({ product }: { product: StoreProduct }) {
  const { t, language } = useLanguage();
  const addItem = useCartStore((state) => state.addItem);
  const updateQuantity = useCartStore((state) => state.updateQuantity);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const cornerButton = useRef<HTMLButtonElement>(null);
  const stepper = useRef<HTMLDivElement>(null);
  const { node } = product;
  const title = (language === "ar" && node.titleAr?.trim()) || node.title;
  const image = node.images.edges[0]?.node;
  const variant = productPrimaryVariant(product);
  const price = variant?.price ?? node.priceRange.minVariantPrice;
  const compareAt = productCompareAt(product);
  const discount = discountPercent(price.amount, compareAt);
  const quantity = useCartStore(
    (state) => state.items.find((item) => item.variantId === variant?.id)?.quantity ?? 0,
  );

  const add = async () => {
    if (!variant || busy) return;
    setOpen(false);
    setBusy(true);
    try {
      const added = await addItem({
        product,
        variantId: variant.id,
        variantTitle: variant.title,
        price: variant.price,
        quantity: 1,
        selectedOptions: variant.selectedOptions ?? [],
      });
      if (added) toast.success(`${title}: ${t("addedToCart")}`, { position: "top-center" });
      else toast.error(t("addToCartFailed"), { position: "top-center" });
    } finally {
      setBusy(false);
    }
  };

  /** Back to the small mark in the corner; a keyboard goes on from there. */
  const close = (focused = stepper.current?.contains(document.activeElement)) => {
    setOpen(false);
    if (focused) window.requestAnimationFrame(() => cornerButton.current?.focus());
  };

  const change = async (next: number) => {
    if (!variant || busy) return;
    setBusy(true);
    try {
      await updateQuantity(variant.id, next);
    } finally {
      setBusy(false);
    }
    if (next === 0) close(true);
  };

  // The quantity covers a part of the picture, so it leaves when it is not used.
  useEffect(() => {
    if (!open || busy) return;
    const timer = window.setTimeout(() => {
      if (!stepper.current?.querySelector(":focus-visible")) close();
    }, STEPPER_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [open, busy, quantity]);

  return (
    <li className="ad-card-product" data-testid="ad-card-product">
      <div className="relative">
        <Link
          to="/product/$handle"
          params={{ handle: node.handle }}
          aria-label={title}
          className="block overflow-hidden rounded-[12px]"
        >
          <ProductImage
            url={image?.thumbnailUrl ?? image?.url}
            fallbackUrl={image?.url}
            alt={image?.altText ?? title}
            size={320}
            sizes="(min-width: 1024px) 180px, 31vw"
            className="!bg-(--home-card-stage)"
            imageClassName="bg-transparent p-[2%] [mix-blend-mode:var(--home-card-blend)] sm:p-[2%]"
          />
        </Link>
        {discount ? (
          <span className="ad-card-badge">
            <bdi>-{discount}%</bdi>
          </span>
        ) : null}
        {/* A small mark in the corner of the picture: a +, then the number in the bag, which opens the quantity. */}
        {open && quantity > 0 ? (
          <div
            ref={stepper}
            role="group"
            onKeyDown={(event) => {
              if (event.key === "Escape") close();
            }}
            onBlur={(event) => {
              const next = event.relatedTarget;
              if (next && !event.currentTarget.contains(next)) setOpen(false);
            }}
            aria-label={
              language === "ar" ? `كمية ${title}: ${quantity}` : `${title} quantity ${quantity}`
            }
            className="ad-card-quantity"
          >
            <button
              type="button"
              onClick={() => void change(quantity - 1)}
              disabled={busy}
              aria-label={language === "ar" ? `تقليل كمية ${title}` : `Decrease ${title} quantity`}
              className="press"
            >
              <Minus aria-hidden className="size-(--sc-icon-size-sm)" strokeWidth={2.2} />
            </button>
            <span>{quantity}</span>
            <button
              autoFocus
              type="button"
              onClick={() => void change(quantity + 1)}
              disabled={busy}
              aria-label={language === "ar" ? `زيادة كمية ${title}` : `Increase ${title} quantity`}
              className="press"
            >
              {busy ? (
                <Loader2 aria-hidden className="size-(--sc-icon-size-sm) animate-spin" />
              ) : (
                <Plus aria-hidden className="size-(--sc-icon-size-sm)" strokeWidth={2.2} />
              )}
            </button>
          </div>
        ) : (
          <button
            ref={cornerButton}
            type="button"
            onClick={() => (quantity > 0 ? setOpen(true) : void add())}
            disabled={busy || !variant}
            aria-label={
              quantity > 0
                ? language === "ar"
                  ? `تعديل كمية ${title}: ${quantity}`
                  : `Change ${title} quantity: ${quantity}`
                : language === "ar"
                  ? `أضف ${title} إلى السلة`
                  : `Add ${title} to bag`
            }
            className="press ad-card-add"
          >
            <span>
              {busy ? (
                <Loader2 aria-hidden className="size-3.5 animate-spin" />
              ) : quantity > 0 ? (
                quantity
              ) : (
                <Plus aria-hidden className="size-3.5" strokeWidth={2.2} />
              )}
            </span>
          </button>
        )}
      </div>
      <p className="ad-card-price">
        <bdi>{formatPrice(price.amount, price.currencyCode)}</bdi>
        {discount && compareAt ? (
          <del>
            <bdi>{formatPrice(compareAt, price.currencyCode)}</bdi>
          </del>
        ) : null}
      </p>
      <Link to="/product/$handle" params={{ handle: node.handle }} tabIndex={-1}>
        {/* dir="auto": an English name on the Arabic page is cut at its own end, not its start. */}
        <h3 dir="auto" className="ad-card-product-title">
          {title}
        </h3>
      </Link>
    </li>
  );
}

export function AdCard({ card, onBlocked }: { card: HomeAdCard; onBlocked: (id: string) => void }) {
  const { language } = useLanguage();
  const [failedUrl, setFailedUrl] = useState("");
  const chosen = useQuery({
    ...homepageConfiguredProductsQueryOptions({
      source: "manual",
      manualProductIds: card.productIds,
      count: AD_CARD_PRODUCTS,
    }),
    enabled: card.productIds.length > 0,
  });
  const sellable = (product: StoreProduct) =>
    productInStock(product) && isHomepageMerchandise(product);
  const chosenAnswered = card.productIds.length === 0 || !chosen.isPending;
  // The brand or collection is asked only when a place is free.
  const needsOthers =
    chosenAnswered && (chosen.data ?? []).filter(sellable).length < AD_CARD_PRODUCTS;
  const others = useQuery({
    ...homepageConfiguredProductsQueryOptions({
      source: card.linkType,
      sourceValue: card.linkSlug,
      count: 10,
    }),
    enabled: needsOthers,
  });

  const loading = !chosenAnswered || (needsOthers && others.isPending);
  const products = loading
    ? []
    : pickAdCardProducts(card.productIds, chosen.data ?? [], others.data ?? [], {
        id: (product) => product.node.id,
        inStock: sellable,
      });
  const blocked = failedUrl === card.imageUrl || (!loading && !products.length);
  useEffect(() => {
    if (blocked) onBlocked(card.id);
  }, [blocked, card.id, onBlocked]);
  if (blocked) return null;

  const title = adCardTitle(card, language);
  const target = { linkType: card.linkType, linkSlug: card.linkSlug };
  return (
    <section className="ad-card" data-ad-card={card.id}>
      <AdCardLink {...target} className="ad-card-header">
        <AdCardHeading {...target} title={title} logoUrl={card.logoUrl} linkName={card.linkName} />
      </AdCardLink>
      <div className="ad-card-body">
        {/* The header already names this link for keyboards and screen readers. */}
        <AdCardLink {...target} className="ad-card-picture" tabIndex={-1} aria-hidden>
          <img
            data-ad-card-picture
            src={card.imageUrl}
            alt=""
            width={1600}
            height={800}
            loading="lazy"
            decoding="async"
            draggable={false}
            onError={() => setFailedUrl(card.imageUrl)}
          />
        </AdCardLink>
        <ul className="ad-card-products" aria-busy={loading}>
          {loading
            ? Array.from({ length: AD_CARD_PRODUCTS }, (_, place) => (
                <li key={place} className="ad-card-product" aria-hidden="true">
                  <div className="aspect-square animate-pulse rounded-[12px] bg-muted motion-reduce:animate-none" />
                  <p className="ad-card-price invisible">0</p>
                  <p className="ad-card-product-title invisible">0</p>
                </li>
              ))
            : products.map((product) => <AdCardProduct key={product.node.id} product={product} />)}
        </ul>
      </div>
    </section>
  );
}
