import { forwardRef, type ComponentPropsWithoutRef } from "react";
import { Link } from "@tanstack/react-router";

type BrandLinkProps = ComponentPropsWithoutRef<"a"> & { slug: string };

// Radix's asChild passes its ref and handlers to the actual interactive element.
// Keep CMS campaigns (including external destinations and hashes) intact.
export const BrandLink = forwardRef<HTMLAnchorElement, BrandLinkProps>(
  function BrandLink({ slug, href, ...props }, ref) {
    if (href && href !== `/brand/${slug}`) {
      return <a {...props} ref={ref} href={href} />;
    }
    return <Link {...props} ref={ref} to="/brand/$slug" params={{ slug }} />;
  },
);
