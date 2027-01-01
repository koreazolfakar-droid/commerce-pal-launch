import { Link } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { Fragment, useState } from "react";
import { toast } from "sonner";

import { ProductImage } from "@/components/ProductImage";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n";
import { productCardOptions } from "@/lib/productCardOptions";
import {
  discountBadge,
  discountPercent,
  formatPrice,
  productCompareAt,
  productPrimaryVariant,
} from "@/lib/productPricing";
import type { StoreProduct } from "@/lib/storeTypes";
import { cn } from "@/lib/utils";
import { useCartStore } from "@/stores/cartStore";

/** Wide card for a page whose only product would leave half a grid row empty. */
export function SingleProductCard({ product }: { product: StoreProduct }) {
  const { t, language } = useLanguage();
  const addItem = useCartStore((state) => state.addItem);
  const [isAdding, setIsAdding] = useState(false);

  const node = product.node;
  const title = language === "ar" && node.titleAr?.trim() ? node.titleAr : node.title;
  const variant = productPrimaryVariant(product);
  const image = node.images.edges[0]?.node;
  const price = variant?.price ?? node.priceRange.minVariantPrice;
  const compareAt = productCompareAt(product);
  const discount = discountPercent(price.amount, compareAt);
  const badge = discountBadge(discount);
  const options = productCardOptions(variant?.selectedOptions, language);
  const inStock = variant?.availableForSale ?? node.availableForSale ?? true;

  const handleAdd = async () => {
    if (!variant || isAdding) return;
    setIsAdding(true);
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
      setIsAdding(false);
    }
  };

  return (
    <article
      data-testid="single-product-card"
      className="max-w-2xl rounded-2xl border bg-card p-3.5 sm:p-5"
    >
      <div className="grid grid-cols-[2fr_3fr] items-center gap-3.5 sm:gap-6">
        <Link
          to="/product/$handle"
          params={{ handle: node.handle }}
          aria-hidden
          tabIndex={-1}
          className="relative block overflow-hidden rounded-xl"
        >
          <ProductImage
            url={image?.thumbnailUrl ?? image?.url}
            fallbackUrl={image?.url}
            alt=""
            size={480}
            sizes="(min-width: 640px) 260px, 40vw"
            eager
            className="aspect-square w-full !bg-image-stage"
            imageClassName={cn("!bg-image-stage !p-[5%]", !inStock && "opacity-60")}
          />
          {badge !== null ? (
            <span className="absolute start-2 top-2 rounded-md bg-destructive px-1.5 py-0.5 text-xs font-bold text-destructive-foreground">
              <bdi>-{badge}%</bdi>
            </span>
          ) : null}
        </Link>

        <div className="min-w-0">
          <Link
            to="/product/$handle"
            params={{ handle: node.handle }}
            className="rounded-sm transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <h2 dir="auto" className="break-words text-base font-semibold leading-snug sm:text-lg">
              {title}
            </h2>
          </Link>
          {options.length > 0 ? (
            <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
              {options.map((option, index) => (
                <Fragment key={option.name}>
                  {index > 0 ? " • " : null}
                  <bdi>{option.text}</bdi>
                </Fragment>
              ))}
            </p>
          ) : null}
          <p className="mt-2.5 flex flex-wrap items-baseline gap-x-2">
            <bdi className="text-xl font-bold tabular-nums tracking-tight sm:text-2xl">
              {formatPrice(price.amount, price.currencyCode)}
            </bdi>
            {discount !== null && compareAt ? (
              <del className="text-[13px] tabular-nums text-muted-foreground">
                <bdi>{formatPrice(compareAt, price.currencyCode)}</bdi>
              </del>
            ) : null}
          </p>
          {inStock ? (
            <p className="mt-2 flex items-center gap-1.5 text-[13px] font-medium text-success">
              <span aria-hidden className="h-2 w-2 rounded-full bg-success" />
              {t("inStock")}
            </p>
          ) : null}
        </div>
      </div>

      <Button
        type="button"
        onClick={handleAdd}
        disabled={isAdding || !variant || !inStock}
        className="press mt-3.5 h-12 w-full rounded-xl text-[15px] font-semibold sm:mt-5"
      >
        {isAdding ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : null}
        {inStock ? t("addToCart") : t("soldOut")}
      </Button>
    </article>
  );
}
