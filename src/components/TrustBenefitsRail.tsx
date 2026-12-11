import { Bike, CreditCard, RotateCcw, ShieldCheck } from "lucide-react";

import { useLanguage } from "@/lib/i18n";

const BENEFITS = [
  {
    icon: Bike,
    title: "benefitFreeDelivery",
    detail: "benefitEligibleOrders",
    iconTone: "border-sky-500/20 bg-sky-500/10 text-blue-600 dark:text-sky-400",
  },
  {
    icon: ShieldCheck,
    title: "benefitWarranty",
    detail: "benefitAuthentic",
    iconTone: "border-violet-500/20 bg-violet-500/10 text-violet-600 dark:text-violet-400",
  },
  {
    icon: RotateCcw,
    title: "benefitReturns",
    detail: "benefitReturnsPolicy",
    iconTone: "border-cyan-500/20 bg-cyan-500/10 text-cyan-700 dark:text-cyan-400",
  },
  {
    icon: CreditCard,
    title: "benefitSecurePayment",
    detail: "benefitEncryptedCheckout",
    iconTone: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  },
] as const;

export function TrustBenefitsRail() {
  const { t } = useLanguage();

  return (
    <section
      aria-label={t("shoppingBenefits")}
      data-testid="trust-benefits-rail"
      className="min-w-0"
    >
      <div className="sc-benefits-grid grid grid-cols-2 gap-2 py-0.5 sm:gap-2.5 lg:grid-cols-4 lg:gap-3">
        {BENEFITS.map((benefit) => (
          <article
            key={benefit.title}
            className="sc-benefit group flex min-h-[4.15rem] min-w-0 items-center gap-2.5 overflow-hidden rounded-2xl border border-border/65 bg-card px-3 py-2.5 shadow-sm transition-[border-color,box-shadow,transform] duration-150 hover:border-primary/20 lg:min-h-[4.75rem] lg:gap-3.5 lg:px-4"
          >
            <span
              className={`relative grid h-8.5 w-8.5 shrink-0 lg:h-10 lg:w-10 place-items-center overflow-hidden rounded-[0.7rem] border shadow-sm transition-colors duration-150 ${benefit.iconTone}`}
            >
              <span
                aria-hidden="true"
                className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-current opacity-[0.08]"
              />
              <benefit.icon
                className="relative z-10 h-[17px] w-[17px]"
                strokeWidth={2}
                aria-hidden="true"
              />
            </span>
            <div className="min-w-0 flex-1">
              <p className="line-clamp-1 text-[12px] font-extrabold leading-tight tracking-[-0.01em] lg:text-[13.5px]">
                {t(benefit.title)}
              </p>
              <p className="mt-0.5 line-clamp-1 text-[10px] leading-tight text-muted-foreground lg:text-[11.5px]">
                {t(benefit.detail)}
              </p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
