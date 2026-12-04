import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  CheckCircle2,
  ExternalLink,
  FileText,
  HelpCircle,
  LockKeyhole,
  MessageCircle,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Truck,
  type LucideIcon,
} from "lucide-react";
import { StoreLayout } from "@/components/StoreLayout";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { INFO_PAGES, POLICY_PAGES, POLICY_LINKS, type InfoPageName } from "@/lib/infoPages";
import { useLanguage, type Language } from "@/lib/i18n";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import type { ShopPolicies } from "@/lib/policies";
import { shopPoliciesQueryOptions } from "@/lib/queries";
import content from "@/lib/storefrontInfo/content.json";
import { STORE_NAME } from "@/lib/storeConfig";
import { generalWhatsAppUrl } from "@/lib/whatsapp";

type LocalizedText = { en: string; ar: string };
type GuideCard = {
  icon: string;
  title: LocalizedText;
  body: LocalizedText;
  bullets?: { en: string[]; ar: string[] };
};
type PageGuide = {
  intro: LocalizedText;
  cards?: GuideCard[];
  note?: LocalizedText;
};

const PAGE_ICONS: Record<InfoPageName, LucideIcon> = {
  about: BadgeCheck,
  faq: HelpCircle,
  contact: MessageCircle,
  help: HelpCircle,
  shipping: Truck,
  returns: RotateCcw,
  warranty: ShieldCheck,
  privacy: LockKeyhole,
  terms: FileText,
};

type RelatedLink = {
  to: string;
  en: string;
  ar: string;
};

const SHOP_DISCOVERY_LINKS: RelatedLink[] = [
  { to: "/shop", en: "Shop electronics", ar: "تصفّح الإلكترونيات" },
  { to: "/categories", en: "Browse categories", ar: "تصفّح الفئات" },
  { to: "/brands", en: "Browse brands", ar: "تصفّح العلامات التجارية" },
];

const SUPPORT_DISCOVERY_LINKS: RelatedLink[] = [
  { to: "/help", en: "Help center", ar: "مركز المساعدة" },
  { to: "/faq", en: "Frequently asked questions", ar: "الأسئلة الشائعة" },
  { to: "/contact", en: "Contact Space Call", ar: "تواصل مع Space Call" },
];

const POLICY_DISCOVERY_LINKS: RelatedLink[] = [
  { to: "/shipping", en: "Shipping information", ar: "معلومات الشحن" },
  { to: "/returns", en: "Returns guidance", ar: "إرشادات الإرجاع" },
  { to: "/warranty", en: "Warranty guidance", ar: "إرشادات الضمان" },
  { to: "/privacy", en: "Privacy policy", ar: "سياسة الخصوصية" },
  { to: "/terms", en: "Terms of service", ar: "شروط الخدمة" },
];

function relatedLinksForPage(page: InfoPageName): RelatedLink[] {
  const currentPath = `/${page}`;
  const links =
    page === "about" || page === "contact" || page === "help" || page === "faq"
      ? [...SHOP_DISCOVERY_LINKS, ...SUPPORT_DISCOVERY_LINKS, ...POLICY_DISCOVERY_LINKS]
      : [...POLICY_DISCOVERY_LINKS, ...SUPPORT_DISCOVERY_LINKS, ...SHOP_DISCOVERY_LINKS];

  return links.filter((link) => link.to !== currentPath).slice(0, 7);
}

const GUIDE_ICONS: Record<string, LucideIcon> = {
  BadgeCheck,
  CheckCircle2,
  FileText,
  LockKeyhole,
  MessageCircle,
  PackageCheck,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Truck,
};

const PAGE_GUIDES: Partial<Record<InfoPageName, PageGuide>> = content.pages;

function copy(language: Language, value: LocalizedText) {
  return value[language];
}

function GuideSection({ guide, language }: { guide: PageGuide; language: Language }) {
  return (
    <section className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        {guide.cards?.map((card) => {
          const Icon = GUIDE_ICONS[card.icon] ?? FileText;
          return (
            <article
              key={card.title.en}
              className="rounded-lg border bg-card p-5 shadow-card sm:p-6"
            >
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg font-semibold tracking-tight">
                {copy(language, card.title)}
              </h2>
              <p className="mt-2 text-sm leading-7 text-muted-foreground">
                {copy(language, card.body)}
              </p>
              {card.bullets?.[language]?.length ? (
                <ul className="mt-3 space-y-2 text-sm leading-6 text-muted-foreground">
                  {card.bullets[language].map((item) => (
                    <li key={item} className="flex gap-2">
                      <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-primary" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>
          );
        })}
      </div>
      {guide.note ? (
        <p className="rounded-lg border border-primary/15 bg-primary/[0.045] px-5 py-4 text-sm leading-7 text-muted-foreground">
          {copy(language, guide.note)}
        </p>
      ) : null}
    </section>
  );
}

export function InfoPage({
  page,
  initialPolicies,
}: {
  page: InfoPageName;
  initialPolicies?: ShopPolicies;
}) {
  const { t, direction, language } = useLanguage();
  const { data: policies, isPending } = useQuery({
    ...shopPoliciesQueryOptions(),
    initialData: initialPolicies,
  });
  const { data: cms } = useQuery(cmsQueryOptions());
  const cmsStoreName = cms?.settings["site_name"];
  const cmsWhatsApp = cms?.settings["whatsapp_number"];
  const storeName =
    typeof cmsStoreName === "string" && cmsStoreName.trim() ? cmsStoreName.trim() : STORE_NAME;
  const whatsappNumber =
    typeof cmsWhatsApp === "string" && cmsWhatsApp.trim() ? cmsWhatsApp : undefined;
  const whatsappHref = generalWhatsAppUrl(whatsappNumber, storeName);
  const policy =
    page in POLICY_PAGES ? policies?.[POLICY_PAGES[page as keyof typeof POLICY_PAGES]] : null;
  const contactPage = page === "help" || page === "contact";
  const policyBackedPage = page in POLICY_PAGES;
  const guide = PAGE_GUIDES[page];
  const PageIcon = PAGE_ICONS[page];
  return (
    <StoreLayout>
      <article dir={direction} className="mx-auto w-full max-w-5xl space-y-8 px-4 py-8 sm:py-14">
        <header className="overflow-hidden rounded-lg border bg-card p-6 shadow-card sm:p-8">
          <span className="grid h-12 w-12 place-items-center rounded-lg bg-primary text-primary-foreground shadow-sm">
            <PageIcon className="h-6 w-6" aria-hidden="true" />
          </span>
          <h1 className="mt-5 text-3xl font-bold tracking-[-0.025em] sm:text-4xl">
            {t(INFO_PAGES[page])}
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground sm:text-base sm:leading-8">
            {copy(language, content.pages[page].intro)}
          </p>
        </header>

        {guide?.cards ? <GuideSection guide={guide} language={language} /> : null}

        {contactPage && (
          <div className="grid gap-5 md:grid-cols-2">
            <section className="rounded-lg border bg-card p-6 shadow-card">
              <h2 className="text-xl font-semibold">{t("contactTitle")}</h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">
                {t("immediateSupport")}
              </p>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground"
              >
                <MessageCircle className="h-5 w-5" />
                {t("contactWhatsApp")}
              </a>
            </section>
            <section
              id="account-orders"
              className="relative scroll-mt-28 rounded-lg border bg-card p-6 shadow-card"
            >
              <span
                id="track-order"
                className="pointer-events-none absolute -top-28 start-0"
                aria-hidden="true"
              />
              <h2 className="text-xl font-semibold">{t("accountOrders")}</h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">
                {t("accountDescription")}
              </p>
              <Link
                to="/my-orders"
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground"
              >
                <PackageCheck className="h-4 w-4" aria-hidden="true" />
                {t("myOrders")}
              </Link>
              <p className="mt-3 rounded-xl bg-surface px-4 py-3 text-sm leading-6 text-muted-foreground">
                {language === "ar"
                  ? "للمساعدة في طلب حالي أو متابعة حالة التوصيل، تواصل مباشرة مع Space Call عبر واتساب مع رقم الطلب."
                  : "For help with an existing order or delivery status, contact Space Call directly on WhatsApp with your order number."}
              </p>
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl border px-5 py-3 text-sm font-bold hover:bg-accent"
              >
                <MessageCircle className="h-4 w-4" />
                {t("contactWhatsApp")}
              </a>
            </section>
          </div>
        )}

        {page === "faq" && (
          <Accordion
            type="single"
            collapsible
            className="rounded-lg border bg-card px-5 shadow-card"
          >
            {content.faq.map((item, index) => (
              <AccordionItem key={item.q.en} value={`faq-${index}`}>
                <AccordionTrigger className="text-start text-base leading-relaxed">
                  {copy(language, item.q)}
                </AccordionTrigger>
                <AccordionContent className="text-base leading-8 text-muted-foreground">
                  {copy(language, item.a)}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        )}

        {policyBackedPage && (
          <section className="space-y-4 rounded-lg border bg-card p-5 shadow-card sm:p-7">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-lg font-semibold">
                  {language === "ar" ? "السياسة الرسمية للمتجر" : "Published store policy"}
                </h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  {language === "ar"
                    ? "عندما يتم نشر سياسة مفصلة من لوحة Space Call، يتم عرضها هنا باعتبارها مرجع هذه الصفحة."
                    : "When a detailed policy is published from the Space Call dashboard, it is shown here as the reference for this page."}
                </p>
              </div>
            </div>

            {policy?.body.trim() ? (
              <>
                <div
                  className="policy-content rounded-lg border bg-background p-5 sm:p-7"
                  dangerouslySetInnerHTML={{ __html: policy.body }}
                />
                {policy.url ? (
                  <a
                    href={policy.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 text-sm font-semibold text-primary underline"
                  >
                    {t("viewPolicy")}
                    <ExternalLink className="h-4 w-4" />
                  </a>
                ) : null}
              </>
            ) : isPending ? (
              <div className="rounded-xl bg-surface px-4 py-4 text-sm leading-7 text-muted-foreground">
                <p>{t("policyLoading")}</p>
              </div>
            ) : (
              <div className="rounded-lg border border-primary/15 bg-primary/[0.035] p-5 sm:p-6">
                <h3 className="text-base font-semibold text-foreground">
                  {language === "ar" ? "تفاصيل السياسة والدعم" : "Policy details & support"}
                </h3>
                <p className="mt-2 text-sm leading-7 text-muted-foreground">
                  {language === "ar"
                    ? "لا توجد حالياً سياسة تفصيلية منشورة من لوحة Space Call لهذه الصفحة. المعلومات العملية أعلاه توضّح طريقة التعامل الحالية، وإذا كانت لديك حالة خاصة تتعلق بطلب أو منتج فتواصل معنا قبل الشراء لتأكيد الشروط التي تنطبق عليها."
                    : "A detailed policy has not been published from the Space Call dashboard for this page yet. The practical guidance above explains the current process; if a specific condition matters for an order or product, contact us before purchasing so the applicable terms can be confirmed."}
                </p>
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl border bg-background px-4 py-2.5 text-sm font-semibold text-foreground hover:border-primary/30 hover:text-primary"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  {t("contactWhatsApp")}
                </a>
              </div>
            )}
          </section>
        )}

        {page === "warranty" ? (
          <section className="rounded-lg border border-primary/15 bg-primary/[0.04] p-5 sm:p-6">
            <h2 className="text-lg font-semibold">
              {language === "ar" ? "هل تحتاج تأكيد الضمان؟" : "Need warranty confirmation?"}
            </h2>
            <p className="mt-2 text-sm leading-7 text-muted-foreground">
              {language === "ar"
                ? "أرسل اسم المنتج أو رابط صفحته إلى الدعم، وسنساعدك في معرفة معلومات الضمان المتاحة لهذا المنتج قبل الشراء أو عند طلب الخدمة."
                : "Send the product name or page link to support and we can help confirm the warranty information available for that item before purchase or when requesting service."}
            </p>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-primary-foreground"
            >
              <MessageCircle className="h-4 w-4" /> {t("contactWhatsApp")}
            </a>
          </section>
        ) : null}

        {(page === "help" || page === "faq") && (
          <section>
            <h2 className="text-xl font-semibold">{t("policiesTitle")}</h2>
            <div className="mt-4 flex flex-wrap gap-3">
              {POLICY_LINKS.map((name) => (
                <Link
                  key={name}
                  to={`/${name}`}
                  preload="intent"
                  className="rounded-xl border bg-card px-4 py-3 text-sm font-semibold hover:bg-accent"
                >
                  {t(INFO_PAGES[name])}
                </Link>
              ))}
            </div>
          </section>
        )}

        <section
          aria-labelledby="info-page-discovery"
          className="rounded-lg border bg-card p-5 shadow-card sm:p-7"
        >
          <h2 id="info-page-discovery" className="text-xl font-semibold tracking-tight">
            {language === "ar" ? "اكتشف المزيد من Space Call" : "Explore more from Space Call"}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-7 text-muted-foreground">
            {language === "ar"
              ? "انتقل مباشرةً إلى كتالوج الإلكترونيات والفئات والعلامات التجارية، أو استخدم صفحات المساعدة للحصول على معلومات واضحة قبل الطلب وبعده."
              : "Continue to the electronics catalogue, categories and brands, or use the support pages for clear information before and after an order."}
          </p>
          <nav
            aria-label={language === "ar" ? "روابط ذات صلة" : "Related links"}
            className="mt-4 flex flex-wrap gap-2.5"
          >
            {relatedLinksForPage(page).map((link) => (
              <Link
                key={link.to}
                to={link.to as never}
                preload="intent"
                className="inline-flex min-h-10 items-center rounded-xl border bg-background px-3.5 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/30 hover:text-primary"
              >
                {language === "ar" ? link.ar : link.en}
              </Link>
            ))}
          </nav>
        </section>
      </article>
    </StoreLayout>
  );
}
