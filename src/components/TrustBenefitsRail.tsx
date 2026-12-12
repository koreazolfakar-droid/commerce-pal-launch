import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";

import { localizeSection } from "@/lib/cms";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { useLanguage } from "@/lib/i18n";

/*
 * Three plain facts about ordering from the store, each linking to the page
 * that explains it. Only claims the checkout and policies actually back.
 */
const SERVICES = [
  { label: "serviceDelivery", to: "/shipping" },
  { label: "serviceCashOnDelivery", to: "/shipping" },
  { label: "serviceReturnsWarranty", to: "/returns" },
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
    <section aria-label={label} data-testid="trust-benefits-rail" className="sc-service-row min-w-0">
      <ul className="grid grid-cols-3 divide-x divide-border border-y rtl:divide-x-reverse">
        {SERVICES.map((service) => (
          <li key={service.label} className="min-w-0">
            <Link
              to={service.to}
              className="flex h-full min-h-12 min-w-0 items-center justify-center px-2 py-2.5 text-center text-[12px] font-medium leading-tight text-foreground/80 transition-colors hover:text-primary sm:text-sm"
            >
              {t(service.label)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
