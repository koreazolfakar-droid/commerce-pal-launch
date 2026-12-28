import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Headphones,
  Laptop,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Truck,
} from "lucide-react";

import { StoreLayout } from "@/components/StoreLayout";
import { cmsQueryOptions } from "@/lib/cmsQuery";
import { useLanguage } from "@/lib/i18n";
import {
  absoluteUrl,
  breadcrumbJsonLd,
  canonicalLink,
  jsonLd,
  languageAlternateLinks,
  organizationJsonLd,
  socialMeta,
} from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";
import { generalWhatsAppUrl } from "@/lib/whatsapp";

const title = `${STORE_NAME} لبنان | متجر هواتف وإلكترونيات أونلاين`;
const description = `${STORE_NAME} لبنان متجر إلكترونيات للهواتف الذكية والتابلت واللابتوبات والسماعات والإكسسوارات، مع عرض التوفر والأسعار ودعم قبل وبعد الطلب.`;

export const Route = createFileRoute("/ar")({
  head: () => ({
    meta: [
      { title },
      { name: "description", content: description },
      { name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1" },
      ...socialMeta({ title, description, path: "/ar" }),
      { property: "og:locale", content: "ar_LB" },
    ],
    links: [canonicalLink("/ar"), ...languageAlternateLinks({ path: "/", arabicPath: "/ar" })],
    scripts: [
      jsonLd({
        "@context": "https://schema.org",
        "@type": "WebPage",
        "@id": `${absoluteUrl("/ar")}#webpage`,
        url: absoluteUrl("/ar"),
        name: title,
        description,
        inLanguage: "ar-LB",
        about: { "@id": `${absoluteUrl("/")}#organization` },
      }),
      jsonLd(
        breadcrumbJsonLd([
          { name: "الرئيسية", path: "/" },
          { name: "العربية", path: "/ar" },
        ]),
      ),
      jsonLd(organizationJsonLd()),
    ],
  }),
  component: ArabicLandingPage,
});

function ArabicLandingPage() {
  const { setLanguage } = useLanguage();
  const { data: cms } = useQuery(cmsQueryOptions());
  const cmsStoreName = cms?.settings["site_name"];
  const cmsWhatsApp = cms?.settings["whatsapp_number"];
  const storeName =
    typeof cmsStoreName === "string" && cmsStoreName.trim() ? cmsStoreName.trim() : STORE_NAME;
  const whatsappNumber =
    typeof cmsWhatsApp === "string" && cmsWhatsApp.trim() ? cmsWhatsApp : undefined;
  const whatsappHref = generalWhatsAppUrl(whatsappNumber, storeName);

  useEffect(() => {
    setLanguage("ar");
  }, [setLanguage]);

  const categories = [
    { label: "الهواتف الذكية", slug: "smartphones", icon: Smartphone },
    { label: "اللابتوبات", slug: "laptops", icon: Laptop },
    { label: "السماعات والصوتيات", slug: "headphones", icon: Headphones },
  ];

  return (
    <StoreLayout>
      <section dir="rtl" lang="ar" className="store-page-shell mx-auto w-full max-w-6xl px-4 py-8 pb-28 sm:py-12">
        <section className="rounded-xl border border-border bg-card p-5 sm:p-8">
          <p className="text-sm font-medium text-muted-foreground">{storeName} · لبنان</p>
          <h1 className="mt-2 max-w-2xl text-2xl font-bold leading-[1.35] sm:text-4xl">
            هواتف وإلكترونيات مع توصيل لكل لبنان
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
            الدفع عند الاستلام، مع ضمان وإمكانية إرجاع. عندك سؤال قبل الطلب؟ راسلنا على واتساب.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link
              to="/shop"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
            >
              تصفّح المنتجات <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-border px-5 text-sm font-medium transition-colors hover:bg-surface"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" /> واتساب
            </a>
          </div>
        </section>

        <section className="mt-8" aria-labelledby="arabic-categories">
          <h2 id="arabic-categories" className="text-lg font-bold">
            تسوّق حسب الفئة
          </h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {categories.map(({ label, slug, icon: Icon }) => (
              <Link
                key={slug}
                to="/category/$slug"
                params={{ slug }}
                className="flex min-h-[56px] items-center gap-3.5 rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:bg-surface"
              >
                <Icon
                  className="h-[18px] w-[18px] shrink-0 text-muted-foreground"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <span className="text-[15px] font-medium">{label}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="mt-8 grid gap-2 md:grid-cols-3" aria-label="مزايا التسوق">
          <article className="rounded-xl border border-border bg-card p-4">
            <Truck className="h-5 w-5 text-muted-foreground" strokeWidth={1.8} aria-hidden="true" />
            <h2 className="mt-3 text-[15px] font-semibold">معلومات التوصيل</h2>
            <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
              اعرف تفاصيل التوصيل لمنطقتك قبل الطلب.
            </p>
            <Link
              to="/shipping"
              className="mt-2 inline-flex min-h-11 items-center text-[13px] font-medium text-primary hover:underline"
            >
              تفاصيل الشحن
            </Link>
          </article>
          <article className="rounded-xl border border-border bg-card p-4">
            <ShieldCheck
              className="h-5 w-5 text-muted-foreground"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <h2 className="mt-3 text-[15px] font-semibold">الضمان والإرجاع</h2>
            <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
              اقرأ شروط الضمان والإرجاع قبل الشراء.
            </p>
            <Link
              to="/warranty"
              className="mt-2 inline-flex min-h-11 items-center text-[13px] font-medium text-primary hover:underline"
            >
              معلومات الضمان
            </Link>
          </article>
          <article className="rounded-xl border border-border bg-card p-4">
            <MessageCircle
              className="h-5 w-5 text-muted-foreground"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <h2 className="mt-3 text-[15px] font-semibold">مساعدة قبل الشراء</h2>
            <p className="mt-1 text-[13px] leading-6 text-muted-foreground">
              لست متأكداً أي جهاز يناسبك؟ اسألنا عن المواصفات والتوفر.
            </p>
            <Link
              to="/help"
              className="mt-2 inline-flex min-h-11 items-center text-[13px] font-medium text-primary hover:underline"
            >
              مركز المساعدة
            </Link>
          </article>
        </section>
      </section>
    </StoreLayout>
  );
}
