import "./ad-card.css";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowRight, Loader2, Plus } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { BrandLogo } from "@/components/BrandLogo";
import { ProductImage } from "@/components/ProductImage";
import {
  AD_CARD_PRODUCTS,
  AD_CARDS_ON_PAGE,
  adCardEnded,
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

/** The logo and the phrase, shared with the dashboard preview. */
export function AdCardHeading({
  title,
  logoUrl,
  linkSlug,
  linkName,
  linkType,
}: LinkTarget & { title: string; logoUrl: string; linkName: string }) {
  return (
    <>
      {logoUrl || linkType === "brand" ? (
        <span className="ad-card-logo" aria-hidden="true">
          <BrandLogo
            slug={linkType === "brand" ? linkSlug : ""}
            label={linkName}
            imageUrl={logoUrl}
            size={36}
            frameless
          />
        </span>
      ) : null}
      <h2 className="ad-card-title">
        <bdi>{title}</bdi>
      </h2>
      <span className="ad-card-arrow" aria-hidden="true">
        <ArrowRight className="size-4 rtl:rotate-180" />
      </span>
    </>
  );
}

function AdCardProduct({ product }: { product: StoreProduct }) {
  const { t, language } = useLanguage();
  const addItem = useCartStore((state) => state.addItem);
  const [adding, setAdding] = useState(false);
  const { node } = product;
  const title = (language === "ar" && node.titleAr?.trim()) || node.title;
  const image = node.images.edges[0]?.node;
  const variant = productPrimaryVariant(product);
  const price = variant?.price ?? node.priceRange.minVariantPrice;
  const compareAt = productCompareAt(product);
  const discount = discountPercent(price.amount, compareAt);

  const add = async () => {
    if (!variant || adding) return;
    setAdding(true);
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
      setAdding(false);
    }
  };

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
            imageClassName="bg-transparent p-[9%] [mix-blend-mode:var(--home-card-blend)] sm:p-[9%]"
          />
        </Link>
        {discount ? (
          <span className="ad-card-badge">
            <bdi>-{discount}%</bdi>
          </span>
        ) : null}
        <button
          type="button"
          onClick={() => void add()}
          disabled={adding || !variant}
          aria-label={language === "ar" ? `أضف ${title} إلى السلة` : `Add ${title} to bag`}
          className="press absolute bottom-0 end-0 z-10 grid size-11 place-items-center rounded-full"
        >
          <span className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
            {adding ? (
              <Loader2 aria-hidden className="size-(--sc-icon-size-sm) animate-spin" />
            ) : (
              <Plus aria-hidden className="size-(--sc-icon-size-sm)" strokeWidth={2.2} />
            )}
          </span>
        </button>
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
        <h3 className="ad-card-product-title">
          <bdi>{title}</bdi>
        </h3>
      </Link>
    </li>
  );
}

function AdCard({ card }: { card: HomeAdCard }) {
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
  if (failedUrl === card.imageUrl || (!loading && !products.length)) return null;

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

/** The live cards, at most two. A card that ends while the page is open leaves it. */
export function AdCards({ cards }: { cards: HomeAdCard[] }) {
  const [now, setNow] = useState(() => Date.now());
  const live = cards.filter((card) => !adCardEnded(card, now)).slice(0, AD_CARDS_ON_PAGE);
  const nextEnd = Math.min(
    ...live.flatMap((card) => (card.endsAt ? [Date.parse(card.endsAt)] : [])),
  );

  useEffect(() => {
    if (!Number.isFinite(nextEnd)) return;
    // Browsers fire at once for a delay above 24.8 days.
    const delay = Math.min(Math.max(nextEnd - Date.now(), 0), 2 ** 31 - 1);
    const timer = window.setTimeout(() => setNow(Date.now()), delay);
    return () => window.clearTimeout(timer);
  }, [nextEnd, now]);

  return live.map((card) => <AdCard key={card.id} card={card} />);
}
