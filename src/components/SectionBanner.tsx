import { Link } from "@tanstack/react-router";
import { useState, type CSSProperties, type ReactNode } from "react";

import type { SectionBannerImages, SectionBannerType } from "@/lib/sectionBanners";
import { cn } from "@/lib/utils";

const focal = (x: number, y: number) => `${x}% ${y}%`;

/**
 * The banner image in its fixed frame: 96px high on phones, 160px from 768px.
 * The desktop image starts at 1024px, because on a tablet the mobile image
 * fits the frame better. `device` forces one layout for the dashboard preview.
 */
export function SectionBannerImage({
  images,
  alt,
  device,
  className,
  onError,
}: {
  images: SectionBannerImages;
  alt: string;
  device?: "mobile" | "desktop";
  className?: string;
  onError?: () => void;
}) {
  const [failedDesktopUrl, setFailedDesktopUrl] = useState("");
  const desktopUrl =
    device !== "mobile" && images.desktopImageUrl !== failedDesktopUrl
      ? images.desktopImageUrl
      : "";
  const mobileFocal = focal(images.imageFocalX, images.imageFocalY);
  const desktopFocal = desktopUrl ? focal(images.desktopFocalX, images.desktopFocalY) : mobileFocal;

  return (
    <picture
      data-section-banner-frame={device ?? "auto"}
      style={
        {
          "--banner-focal": device === "desktop" ? desktopFocal : mobileFocal,
          "--banner-focal-desktop": desktopFocal,
        } as CSSProperties
      }
      className={cn(
        "block w-full overflow-hidden rounded-[12px] bg-muted",
        device === "desktop"
          ? "h-[160px]"
          : device === "mobile"
            ? "h-[96px]"
            : "h-[96px] md:h-[160px]",
        className,
      )}
    >
      {desktopUrl ? (
        <source
          srcSet={desktopUrl}
          {...(device ? {} : { media: "(min-width: 1024px)" })}
          width={2400}
          height={320}
        />
      ) : null}
      <img
        // Remounts after a failed desktop image, so the mobile one gets its turn.
        key={desktopUrl || images.imageUrl}
        src={images.imageUrl}
        alt={alt}
        width={1200}
        height={300}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => (desktopUrl ? setFailedDesktopUrl(desktopUrl) : onError?.())}
        className="h-full w-full object-cover object-[var(--banner-focal)] lg:object-[var(--banner-focal-desktop)]"
      />
    </picture>
  );
}

/** The whole image is one link: to the product when there is one, else to the section page. */
export function SectionBanner({
  images,
  alt,
  sectionType,
  sectionSlug,
  productHandle,
}: {
  images: SectionBannerImages;
  alt: string;
  sectionType: SectionBannerType;
  sectionSlug: string;
  productHandle: string | null;
}) {
  const [failedUrl, setFailedUrl] = useState("");
  if (failedUrl === images.imageUrl) return null;

  const className =
    "block rounded-[12px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  const image: ReactNode = (
    <SectionBannerImage images={images} alt={alt} onError={() => setFailedUrl(images.imageUrl)} />
  );
  if (productHandle) {
    return (
      <Link to="/product/$handle" params={{ handle: productHandle }} className={className}>
        {image}
      </Link>
    );
  }
  if (sectionType === "deals") {
    return (
      <Link to="/shop" search={{ availability: "on-sale" }} className={className}>
        {image}
      </Link>
    );
  }
  return sectionType === "brand" ? (
    <Link to="/brand/$slug" params={{ slug: sectionSlug }} className={className}>
      {image}
    </Link>
  ) : (
    <Link to="/category/$slug" params={{ slug: sectionSlug }} className={className}>
      {image}
    </Link>
  );
}
