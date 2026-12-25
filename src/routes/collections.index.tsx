import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";

import { SiteFooter } from "@/components/SiteFooter";
import { StoreLayout } from "@/components/StoreLayout";
import { useLanguage } from "@/lib/i18n";
import { collectionsQueryOptions } from "@/lib/queries";
import { absoluteUrl, canonicalLink, jsonLd } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";

export const Route = createFileRoute("/collections/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(collectionsQueryOptions()),
  head: ({ loaderData }) => ({
    meta: [
      { title: `All Collections — ${STORE_NAME}` },
      {
        name: "description",
        content: `Browse every ${STORE_NAME} collection: smartphones, tablets, audio, chargers, cases and more.`,
      },
      { property: "og:title", content: `All Collections — ${STORE_NAME}` },
      {
        property: "og:description",
        content: `Browse every ${STORE_NAME} collection across phones, tablets, audio and accessories.`,
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: absoluteUrl("/collections") },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: `All Collections — ${STORE_NAME}` },
      {
        name: "twitter:description",
        content: `Browse every ${STORE_NAME} collection across phones, tablets, audio and accessories.`,
      },
    ],
    links: [canonicalLink("/collections")],
    scripts: loaderData
      ? [
          jsonLd({
            "@context": "https://schema.org",
            "@type": "ItemList",
            name: `${STORE_NAME} collections`,
            numberOfItems: loaderData.length,
            itemListElement: loaderData.map((collection, index) => ({
              "@type": "ListItem",
              position: index + 1,
              name: collection.title,
              url: absoluteUrl(`/collections/${collection.handle}`),
            })),
          }),
        ]
      : [],
  }),
  component: CollectionsIndex,
});

function CollectionsIndex() {
  const { data: collections } = useSuspenseQuery(collectionsQueryOptions());
  const { language } = useLanguage();
  const arabic = language === "ar";

  return (
    <StoreLayout footer={<SiteFooter />}>
      <section className="store-page-shell mx-auto w-full max-w-7xl px-4 py-6 sm:py-8">
        <h1 className="store-page-title">{arabic ? "كل المجموعات" : "All collections"}</h1>
        <p className="mt-2 text-muted-foreground">
          {arabic
            ? "تصفّح مجموعات المنتجات المتوفّرة في متجر Space Call."
            : "Browse published collections in the Space Call store."}
        </p>

        {!collections || collections.length === 0 ? (
          <p className="py-16 text-muted-foreground">
            {arabic ? "لا توجد مجموعات حالياً." : "No collections published yet."}
          </p>
        ) : (
          <div className="mt-8 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {collections.map((collection) => (
              <Link
                key={collection.id}
                to="/collections/$handle"
                params={{ handle: collection.handle }}
                className="flex flex-col overflow-hidden rounded-lg border bg-card shadow-card transition-shadow hover:shadow-card-hover"
              >
                <div className="aspect-4/3 bg-surface">
                  {collection.image && (
                    <img
                      src={collection.image.url}
                      alt={collection.image.altText ?? collection.title}
                      loading="lazy"
                      decoding="async"
                      width={480}
                      height={360}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>
                <div className="p-4">
                  <h2 className="truncate text-sm font-semibold">{collection.title}</h2>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </StoreLayout>
  );
}
