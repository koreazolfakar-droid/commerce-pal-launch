import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";

import { BottomNav } from "@/components/BottomNav";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { collectionTitle } from "@/lib/collectionText";
import { useLanguage } from "@/lib/i18n";
import { collectionsQueryOptions } from "@/lib/queries";
import { absoluteUrl, canonicalLink, jsonLd } from "@/lib/seo";
import { STORE_NAME } from "@/lib/storeConfig";
import type { StoreCollection } from "@/lib/storeTypes";
import { displayCollections } from "@/lib/taxonomy";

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
  const { t } = useLanguage();
  // Staff mark these in the dashboard. They stay in the full list below too.
  const featured = displayCollections(collections).filter((collection) => collection.isFeatured);

  return (
    <div className="min-h-screen bg-background pb-20 lg:pb-0">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-10">
        <h1 className="text-3xl font-bold tracking-tight">{t("allCollections")}</h1>
        <p className="mt-2 text-muted-foreground">{t("allCollectionsDetail")}</p>

        {collections.length === 0 ? (
          <p className="py-16 text-muted-foreground">{t("noCollections")}</p>
        ) : (
          <>
            {featured.length > 0 && (
              <section aria-labelledby="featured-collections" className="mt-8">
                <h2 id="featured-collections" className="text-xl font-bold">
                  {t("featuredCollections")}
                </h2>
                <CollectionGrid collections={featured} />
              </section>
            )}
            <section aria-labelledby="every-collection" className="mt-8">
              <h2
                id="every-collection"
                className={featured.length ? "text-xl font-bold" : "sr-only"}
              >
                {t("allCollections")}
              </h2>
              <CollectionGrid collections={collections} />
            </section>
          </>
        )}
      </main>
      <SiteFooter />
      <BottomNav />
    </div>
  );
}

function CollectionGrid({ collections }: { collections: StoreCollection[] }) {
  const { language } = useLanguage();
  return (
    <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
      {collections.map((collection) => {
        const title = collectionTitle(collection, language);
        return (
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
                  alt={title}
                  loading="lazy"
                  decoding="async"
                  width={480}
                  height={360}
                  className="h-full w-full object-cover"
                />
              )}
            </div>
            <div className="p-4">
              <h3 className="truncate text-sm font-semibold">
                <bdi>{title}</bdi>
              </h3>
            </div>
          </Link>
        );
      })}
    </div>
  );
}
