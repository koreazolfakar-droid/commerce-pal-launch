import { useEffect, useMemo, useRef, useState } from "react";

import { brandLogoSources, brandMonogram } from "@/lib/brands";
import { clampLogoOffset, clampLogoScale } from "@/lib/brandLogoDisplay";
import { cdnImage, cdnSrcSet } from "@/lib/image";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  slug: string;
  label: string;
  size?: number;
  className?: string;
  imageUrl?: string;
  wordmark?: boolean;
  frameless?: boolean;
  normalizeForRail?: boolean;
  logoScale?: number;
  logoOffsetX?: number;
  logoOffsetY?: number;
};

const PADDED_SQUARE_WORDMARKS = new Set(["ugreen"]);

function safeImageSource(value?: string) {
  const source = value?.trim();
  if (!source) return undefined;

  // Never allow escaped/raw markup to become an image source. This protects
  // against merchant-managed fields accidentally containing an inline <svg> string.
  if (/<\s*svg\b|<\/?[a-z][^>]*>/i.test(source)) return undefined;

  if (/^(?:https?:\/\/|\/|data:image\/|blob:)/i.test(source)) return source;
  return undefined;
}

function normalizeBrandKey(slug: string, label: string) {
  return (slug || label)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Returns a restrained optical scale so mixed brand artwork reads at a consistent rail size. */
function railOpticalScale(slug: string, label: string) {
  const key = normalizeBrandKey(slug, label);

  // Corrections only ever shrink. Wide artwork already fills its clipped slot,
  // so enlarging it would cut off the first and last letters.
  const knownScale: Record<string, number> = {
    apple: 0.88,
    xiaomi: 0.96,
    samsung: 1,
    anker: 1,
    lenovo: 0.98,
    oneplus: 0.96,
    sony: 0.92,
    huawei: 0.95,
    dell: 0.92,
  };
  return knownScale[key] ?? 1;
}

export function BrandLogo({ size = 40, ...props }: BrandLogoProps) {
  // Reset loading/error state when a card is reused for a different brand or source.
  return (
    <LogoImage
      key={`${props.slug}:${props.label}:${props.imageUrl ?? ""}:${size}:${props.wordmark ?? false}:${props.frameless ?? false}:${props.normalizeForRail ?? false}`}
      {...props}
      size={size}
    />
  );
}

function LogoImage({
  slug,
  label,
  size = 40,
  className,
  imageUrl,
  wordmark = false,
  frameless = false,
  normalizeForRail = false,
  logoScale = 1,
  logoOffsetX = 0,
  logoOffsetY = 0,
}: BrandLogoProps) {
  const merchantSource = safeImageSource(imageUrl);
  const sources = useMemo(() => {
    // Tiny card badges already display the brand name beside this mark. Avoid
    // downloading a 500–1600px raster logo merely to paint a 16px decoration;
    // the monogram fallback is crisp, local and hydration-stable at that size.
    const builtIn =
      size <= 20 && !wordmark
        ? []
        : (brandLogoSources(slug, label, size * 2)
            .map(safeImageSource)
            .filter(Boolean) as string[]);
    const merchant = safeImageSource(imageUrl);

    // Managed storefront artwork is the merchant-controlled source of truth. A curated local logo
    // remains a resilient fallback when no managed image exists or the remote image
    // fails to load, but it must never prevent a merchant logo update from showing.
    const ordered = merchant ? [merchant, ...builtIn] : builtIn;

    return [...new Set(ordered)];
  }, [imageUrl, slug, label, size, wordmark]);
  const [attempt, setAttempt] = useState(0);
  const [loadedSource, setLoadedSource] = useState<string>();
  const [imageAspectRatio, setImageAspectRatio] = useState(1);
  const imgRef = useRef<HTMLImageElement>(null);
  const source = sources[attempt];
  const loaded = Boolean(source && loadedSource === source);

  const captureNaturalSize = (img: HTMLImageElement) => {
    if (img.naturalWidth > 0 && img.naturalHeight > 0) {
      setImageAspectRatio(img.naturalWidth / img.naturalHeight);
    }
  };

  const brandKey = normalizeBrandKey(slug, label);
  const paddedSquareMerchantWordmark = Boolean(
    normalizeForRail &&
    wordmark &&
    merchantSource &&
    source === merchantSource &&
    PADDED_SQUARE_WORDMARKS.has(brandKey) &&
    imageAspectRatio >= 0.85 &&
    imageAspectRatio <= 1.15,
  );
  const opticalScale = normalizeForRail ? railOpticalScale(slug, label) : 1;
  const displayScale = (paddedSquareMerchantWordmark ? Math.max(opticalScale, 1.08) : opticalScale) * clampLogoScale(logoScale);
  const displayOffsetX = clampLogoOffset(logoOffsetX);
  const displayOffsetY = clampLogoOffset(logoOffsetY);
  const compactLabelLength = label.replace(/[^a-z0-9]/gi, "").length;
  const normalizedWordmarkRatio = paddedSquareMerchantWordmark
    ? 2.8
    : Math.min(2.8, Math.max(2.05, 1.7 + Math.min(compactLabelLength, 10) * 0.12));
  const frameWidth = wordmark ? size * (normalizeForRail ? normalizedWordmarkRatio : 2.6) : size;
  const requestedWidth = Math.max(64, Math.ceil(frameWidth * 2));
  const renderedSource = source ? (cdnImage(source, requestedWidth) ?? source) : undefined;
  const renderedSrcSet = source ? cdnSrcSet(source, requestedWidth) : undefined;

  // Catch cached loads/errors which happened before hydration attached the handlers.
  useEffect(() => {
    const img = imgRef.current;
    if (!img || !source || !img.complete) return;
    if (img.naturalWidth > 0) {
      captureNaturalSize(img);
      setLoadedSource(source);
    } else {
      setAttempt((value) => value + 1);
    }
  }, [source]);

  return (
    <span
      style={{ width: frameWidth, height: size }}
      className={cn(
        "relative inline-grid shrink-0 place-items-center",
        frameless
          ? normalizeForRail
            ? "overflow-hidden rounded-none bg-transparent"
            : "overflow-visible rounded-none bg-transparent"
          : normalizeForRail
            ? "overflow-hidden rounded-md bg-white"
            : wordmark
              ? "overflow-visible rounded-md bg-white"
              : "overflow-hidden rounded-md bg-white",
        className,
      )}
    >
      {!loaded && (
        <span
          style={{
            fontSize: wordmark ? 13 : Math.max(10, size * 0.34),
          }}
          className={cn(
            "absolute inset-0 grid place-items-center text-center font-semibold leading-tight",
            frameless ? "bg-transparent text-foreground" : "bg-white text-black",
          )}
        >
          {wordmark ? label : brandMonogram(label)}
        </span>
      )}
      {source && renderedSource && (
        <img
          ref={imgRef}
          key={source}
          src={renderedSource}
          srcSet={renderedSrcSet}
          sizes={`${Math.round(frameWidth)}px`}
          alt={`${label} logo`}
          width={Math.round(frameWidth)}
          height={size}
          loading="lazy"
          fetchPriority="low"
          decoding="async"
          draggable={false}
          style={{
            width: "100%",
            height: "100%",
            opacity: loaded ? 1 : 0,
            transform: `translate(${displayOffsetX}%, ${displayOffsetY}%) scale(${displayScale})`,
            transformOrigin: "center",
          }}
          onLoad={(event) => {
            captureNaturalSize(event.currentTarget);
            setLoadedSource(source);
          }}
          onError={() => setAttempt((value) => value + 1)}
          className={cn(
            "relative min-h-0 min-w-0 transition-[opacity,transform] duration-150",
            paddedSquareMerchantWordmark ? "object-cover" : "object-contain",
          )}
        />
      )}
    </span>
  );
}
