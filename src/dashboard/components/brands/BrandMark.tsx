import { Building2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { CatalogBrand } from "@/dashboard/data/brands";

/** A brand's logo on a white tile, its initials when it has none. */
export default function BrandMark({
  brand,
  size = 40,
}: {
  brand: Pick<CatalogBrand, "name" | "logo">;
  size?: number;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const [imageShape, setImageShape] = useState<"square" | "wide" | "tall">("square");

  useEffect(() => {
    setImageFailed(false);
    setImageShape("square");
  }, [brand.logo]);
  const initials = brand.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
  const logo = brand.logo && !imageFailed ? brand.logo : "";

  return (
    <span
      className={`cb-mark is-brand${logo ? " has-logo" : ""}`}
      style={{ "--mark": `${size}px` } as React.CSSProperties}
    >
      {logo ? (
        <img
          src={logo}
          loading="lazy"
          decoding="async"
          alt=""
          className={
            imageShape === "wide"
              ? "max-h-[52%] max-w-[90%]"
              : imageShape === "tall"
                ? "max-h-[82%] max-w-[62%]"
                : "max-h-[76%] max-w-[76%]"
          }
          onLoad={(event) => {
            const image = event.currentTarget;
            const ratio = image.naturalHeight > 0 ? image.naturalWidth / image.naturalHeight : 1;
            setImageShape(ratio >= 1.8 ? "wide" : ratio <= 0.78 ? "tall" : "square");
          }}
          onError={() => setImageFailed(true)}
        />
      ) : initials ? (
        <span aria-hidden="true">{initials}</span>
      ) : (
        <Building2 aria-hidden="true" />
      )}
    </span>
  );
}
