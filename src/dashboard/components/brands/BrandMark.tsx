import { Building2 } from "lucide-react";
import { useState } from "react";
import type { CatalogBrand } from "@/dashboard/data/brands";

export default function BrandMark({
  brand,
  className = "size-11",
}: {
  brand: CatalogBrand;
  className?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const initials = brand.name
    .split(/\\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return (
    <span
      className={
        "grid shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-100 bg-white text-[12px] font-black text-slate-600 shadow-sm sm:text-[11px] " +
        className
      }
    >
      {brand.logo && !imageFailed ? (
        <img
          src={brand.logo}
          loading="lazy"
          decoding="async"
          alt={`${brand.name} logo`}
          className="h-[96%] w-[96%] object-contain"
          onError={() => setImageFailed(true)}
        />
      ) : initials ? (
        initials
      ) : (
        <Building2 className="size-4" />
      )}
    </span>
  );
}
