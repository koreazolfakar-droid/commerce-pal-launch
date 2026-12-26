import "./ad-card.css";
import { ArrowRight } from "lucide-react";

import { BrandLogo } from "@/components/BrandLogo";
import type { AdCardLinkType } from "@/lib/adCards";

/** The logo and the phrase, shared with the dashboard preview. */
export function AdCardHeading({
  title,
  logoUrl,
  linkSlug,
  linkName,
  linkType,
}: {
  title: string;
  logoUrl: string;
  linkType: AdCardLinkType;
  linkSlug: string;
  linkName: string;
}) {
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
