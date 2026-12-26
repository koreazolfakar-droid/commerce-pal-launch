import { ChevronDown, Truck } from "lucide-react";

import { cdnImage } from "@/lib/image";
import { productCardOptions, productCardSummary } from "@/lib/productCardOptions";
import { formatPrice } from "@/lib/productPricing";
import { productCountLabel } from "@/lib/storeCopy";
import { cartLineImage } from "@/lib/variantImage";
import { cn } from "@/lib/utils";
import type { CartItem } from "@/stores/cartStore";

interface CheckoutOrderSummaryProps {
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  currency: string;
  language: "ar" | "en";
  deliveryNote: string;
  /** "panel" is the desktop side column; "collapsible" folds above the form on phones. */
  variant: "panel" | "collapsible";
  className?: string;
}

/** What the shopper is about to order, before they fill in the delivery form. */
export function CheckoutOrderSummary({
  items,
  subtotal,
  deliveryFee,
  currency,
  language,
  deliveryNote,
  variant,
  className,
}: CheckoutOrderSummaryProps) {
  const ar = language === "ar";
  const count = items.reduce((sum, item) => sum + item.quantity, 0);
  const total = subtotal + deliveryFee;
  const copy = ar
    ? {
        title: "ملخص الطلب",
        show: "عرض المنتجات",
        quantity: "الكمية",
        subtotal: "مجموع المنتجات",
        delivery: "رسوم التوصيل",
        free: "مجاني",
        total: "الإجمالي",
      }
    : {
        title: "Order summary",
        show: "Show items",
        quantity: "Qty",
        subtotal: "Items subtotal",
        delivery: "Delivery fee",
        free: "Free",
        total: "Total",
      };

  const lines = (
    <ul className="divide-y" aria-label={copy.title}>
      {items.map((item) => {
        const image = cartLineImage(item.product, item.variantId, item.selectedOptions);
        const title =
          ar && item.product.node.titleAr?.trim()
            ? item.product.node.titleAr
            : item.product.node.title;
        const options = productCardSummary(productCardOptions(item.selectedOptions, language));
        return (
          <li
            key={item.variantId}
            className="flex items-center gap-3 py-2.5"
            data-testid="checkout-summary-line"
          >
            <span className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg border bg-image-stage">
              {image ? (
                <img
                  src={cdnImage(image.thumbnailUrl ?? image.url, 120)}
                  alt=""
                  className="h-full w-full object-contain p-1.5"
                  loading="lazy"
                  decoding="async"
                  width={56}
                  height={56}
                />
              ) : null}
              <span className="absolute -end-0.5 -top-0.5 grid min-w-5 place-items-center rounded-full bg-foreground px-1 text-[10px] font-bold leading-5 text-background">
                {item.quantity}
              </span>
            </span>
            <span className="min-w-0 flex-1">
              <span dir="auto" className="line-clamp-2 block text-[13px] font-semibold leading-5">
                {title}
              </span>
              {options ? (
                <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                  <bdi>{options}</bdi>
                  <span className="sr-only">
                    {" "}
                    {copy.quantity} {item.quantity}
                  </span>
                </span>
              ) : null}
            </span>
            <bdi className="shrink-0 text-[13px] font-semibold tabular-nums">
              {formatPrice(Number(item.price.amount) * item.quantity, item.price.currencyCode)}
            </bdi>
          </li>
        );
      })}
    </ul>
  );

  const totals = (
    <dl className="space-y-1.5 border-t pt-3 text-[13px]">
      <div className="flex items-center justify-between gap-3">
        <dt className="text-muted-foreground">{copy.subtotal}</dt>
        <dd className="tabular-nums">
          <bdi>{formatPrice(subtotal, currency)}</bdi>
        </dd>
      </div>
      <div className="flex items-start justify-between gap-3">
        <dt className="text-muted-foreground">
          {copy.delivery}
          <span className="mt-0.5 flex items-center gap-1.5 text-[11px]">
            <Truck aria-hidden className="h-3.5 w-3.5 shrink-0" />
            {deliveryNote}
          </span>
        </dt>
        <dd className="tabular-nums">
          <bdi>{deliveryFee === 0 ? copy.free : formatPrice(deliveryFee, currency)}</bdi>
        </dd>
      </div>
      <div className="flex items-center justify-between gap-3 border-t pt-2 text-sm font-extrabold">
        <dt>{copy.total}</dt>
        <dd className="tabular-nums">
          <bdi>{formatPrice(total, currency)}</bdi>
        </dd>
      </div>
    </dl>
  );

  if (variant === "collapsible") {
    return (
      <details
        data-testid="checkout-summary"
        className={cn("group rounded-lg border bg-card shadow-card", className)}
      >
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-bold [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2">
            {copy.show}
            <span className="text-xs font-medium text-muted-foreground">
              ({productCountLabel(count, language)})
            </span>
            <ChevronDown
              aria-hidden
              className="h-4 w-4 transition-transform group-open:rotate-180"
            />
          </span>
          <bdi className="tabular-nums">{formatPrice(total, currency)}</bdi>
        </summary>
        <div className="px-3.5 pb-3.5">
          {lines}
          {totals}
        </div>
      </details>
    );
  }

  return (
    <aside
      data-testid="checkout-summary"
      aria-label={copy.title}
      className={cn("rounded-lg border bg-card p-4 shadow-card", className)}
    >
      <h2 className="flex items-baseline justify-between gap-2 text-sm font-extrabold">
        {copy.title}
        <span className="text-xs font-medium text-muted-foreground">
          {productCountLabel(count, language)}
        </span>
      </h2>
      <div className="mt-1">{lines}</div>
      {totals}
    </aside>
  );
}
