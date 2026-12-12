import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RotateCcw, ShieldCheck, Truck } from "lucide-react";

import { localizeSection } from "@/lib/cms";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { useLanguage } from "@/lib/i18n";

/*
 * The store's three service promises, stated once on the home page. Each one
 * opens the policy page that backs it, so the row is useful rather than
 * decorative.
 */
const BENEFITS = [
  { icon: Truck, title: "benefitFreeDelivery", detail: "benefitEligibleOrders", to: "/shipping" },
  { icon: ShieldCheck, title: "benefitWarranty", detail: "benefitAuthentic", to: "/warranty" },
  { icon: RotateCcw, title: "benefitReturns", detail: "benefitReturnsPolicy", to: "/returns" },
] as const;

export function TrustBenefitsRail() {
  const { t, language } = useLanguage();
  const { data: cms } = useQuery(cmsQueryOptions());
  const section = cms?.sections.find(
    (item) => item.page_slug === "home" && item.section_key === "trust",
  );
  const label =
    (section ? localizeSection(section, language).title?.trim() : "") || t("shoppingBenefits");

  return (
    <section
      aria-label={label}
      data-testid="trust-benefits-rail"
      className="sc-service-row min-w-0"
    >
      <ul className="grid grid-cols-3 divide-x divide-border rounded-lg border bg-card rtl:divide-x-reverse">
        {BENEFITS.map((benefit) => (
          <li key={benefit.title} className="min-w-0">
            <Link
              to={benefit.to}
              className="flex h-full min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-2 py-3 text-center transition-colors hover:bg-surface sm:flex-row sm:justify-start sm:gap-3 sm:px-5 sm:text-start"
            >
              <benefit.icon
                className="size-[18px] shrink-0 text-muted-foreground"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0">
                <span className="block text-[12px] font-semibold leading-tight sm:text-sm">
                  {t(benefit.title)}
                </span>
                <span className="mt-0.5 hidden text-xs leading-tight text-muted-foreground sm:block">
                  {t(benefit.detail)}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
