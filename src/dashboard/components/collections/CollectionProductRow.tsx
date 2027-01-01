import { useState, type CSSProperties } from "react";
import { Package } from "lucide-react";
import { Link } from "wouter";
import { useCollectionText } from "./useCollectionText";
import { useProductText } from "./useProductText";
import type { CollectionProduct } from "@/dashboard/data/collections";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import { formatMoney } from "@/dashboard/lib/format";

const STATUS_TONES: Record<string, PillTone> = { active: "good", draft: "warn" };

export function CollectionThumb({
  src,
  icon: Icon = Package,
  size = 40,
}: {
  src: string;
  icon?: typeof Package;
  size?: number;
}) {
  const [failed, setFailed] = useState("");
  return (
    <span
      className="sc-thumb sc-catalog-thumb"
      style={{ "--thumb": `${size}px` } as CSSProperties}
      aria-hidden="true"
    >
      {src && failed !== src ? (
        <img src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(src)} />
      ) : (
        <Icon />
      )}
    </span>
  );
}

/** Picture, name, SKU, price, stock and publication state: the same in the list and the picker. */
export default function CollectionProductSummary({
  product,
  linked = false,
  labelId,
}: {
  product: CollectionProduct;
  /** Opens the product editor from its name. */
  linked?: boolean;
  labelId?: string;
}) {
  const { tr } = useCollectionText();
  const text = useProductText();
  const name = text.name(product);
  const out = product.trackInventory && product.stockQuantity <= 0;
  return (
    <>
      <CollectionThumb src={product.imageUrl} />
      <div className="sc-col-product">
        {linked ? (
          <Link
            href={`/dashboard/products/${product.id}`}
            className="sc-col-product-name"
            id={labelId}
          >
            <bdi>{name}</bdi>
          </Link>
        ) : (
          <span className="sc-col-product-name" id={labelId}>
            <bdi>{name}</bdi>
          </span>
        )}
        <span className="sc-col-product-code">
          <bdi>{product.sku || tr("No SKU", "بلا SKU")}</bdi>
          {product.variantCount > 1 ? (
            <span>
              {tr(
                `${product.variantCount} variants`,
                product.variantCount === 2
                  ? "نسختين"
                  : `${product.variantCount} ${product.variantCount <= 10 ? "نسخ" : "نسخة"}`,
              )}
            </span>
          ) : null}
        </span>
      </div>
      <span className="sc-col-facts">
        <span className="sc-col-product-price">
          <bdi>{formatMoney(product.price, product.currency)}</bdi>
        </span>
        <span className="sc-col-product-stock" data-out={out}>
          {text.stock(product)}
        </span>
        <span className="sc-col-product-status">
          <Pill tone={STATUS_TONES[product.status] ?? "neutral"}>
            {text.status(product.status)}
          </Pill>
        </span>
      </span>
    </>
  );
}
