import type { StoreCollection } from "@/lib/storeTypes";
import { STORE_NAME } from "@/lib/storeConfig";

/** The name shoppers read. A collection without an Arabic name shows its English one. */
export function collectionTitle(
  collection: Pick<StoreCollection, "title" | "titleAr">,
  language: string,
) {
  return (language === "ar" && collection.titleAr?.trim()) || collection.title;
}

/**
 * What search engines get. The dashboard preview uses the same function, so it
 * shows the text of the real page also when the SEO fields are empty.
 */
export function collectionSeo(
  collection: Pick<StoreCollection, "title" | "description" | "seoTitle" | "seoDescription">,
) {
  const description = collection.description?.trim() ?? "";
  return {
    title: collection.seoTitle?.trim() || `${collection.title} in Lebanon | ${STORE_NAME}`,
    description:
      collection.seoDescription?.trim() ||
      (description.length >= 90
        ? description.slice(0, 155)
        : `Shop ${collection.title} in Lebanon at ${STORE_NAME} with live prices, current availability and direct Space Call checkout.`),
  };
}
