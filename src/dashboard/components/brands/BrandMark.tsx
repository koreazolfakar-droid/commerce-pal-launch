import { Building2 } from "lucide-react";
import { useState } from "react";
import type { CatalogBrand } from "@/dashboard/data/brands";
import { brandLogoDisplay } from "@/lib/brandLogoDisplay";

/** A brand's logo on a white tile at its saved zoom and place, its initials when it has none. */
export default function BrandMark({
  brand,
  size = 40,
}: {
  brand: Pick<CatalogBrand, "name" | "logo" | "logoScale" | "logoOffsetX" | "logoOffsetY">;
  size?: number;
}) {
  const [failedLogo, setFailedLogo] = useState<string | null>(null);
  const { logoScale, logoOffsetX, logoOffsetY } = brandLogoDisplay(brand);
  const initials = brand.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
  const logo = brand.logo;
  const shown = Boolean(logo) && failedLogo !== logo;

  return (
    <span
      className={`cb-mark is-brand${shown ? " has-logo" : ""}`}
      style={{ "--mark": `${size}px` } as React.CSSProperties}
    >
      {logo && failedLogo !== logo ? (
        <img
          src={logo}
          loading="lazy"
          decoding="async"
          alt=""
          className="h-[96%] w-[96%] object-contain"
          style={{
            transform: `translate(${logoOffsetX}%, ${logoOffsetY}%) scale(${logoScale})`,
          }}
          onError={() => setFailedLogo(logo)}
        />
      ) : initials ? (
        <span aria-hidden="true">{initials}</span>
      ) : (
        <Building2 aria-hidden="true" />
      )}
    </span>
  );
}
