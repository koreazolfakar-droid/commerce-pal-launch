import { useCollectionText } from "./useCollectionText";
import type { CollectionInput } from "@/dashboard/lib/collectionForm";
import { collectionSeo } from "@/lib/collectionText";
import { SITE_URL } from "@/lib/storeConfig";

/** The title and description the store page really sends, also when the SEO fields are empty. */
export default function CollectionSearchPreview({ input }: { input: CollectionInput }) {
  const { tr } = useCollectionText();
  const seo = collectionSeo({ ...input, title: input.title.trim() || "—" });
  const generated = [
    !input.seoTitle.trim() && tr("title", "العنوان"),
    !input.seoDescription.trim() && tr("description", "الوصف"),
  ].filter(Boolean);
  return (
    <div className="sc-col-serp">
      <p className="sc-col-serp-caption">
        {tr("Preview of the search result", "معاينة نتيجة البحث")}
      </p>
      <div className="sc-col-serp-result">
        <p className="sc-col-serp-address" dir="ltr">
          {new URL(SITE_URL).host} › collections › {input.handle || "…"}
        </p>
        <p className="sc-col-serp-title" dir="auto">
          {seo.title}
        </p>
        <p className="sc-col-serp-text" dir="auto">
          {seo.description}
        </p>
      </div>
      {generated.length ? (
        <p className="sc-col-hint">
          {tr(
            `The store writes the ${generated.join(" and ")} itself while the field is empty.`,
            `يكتب المتجر ${generated.join(" و")} تلقائياً ما دام الحقل فارغاً.`,
          )}
        </p>
      ) : null}
    </div>
  );
}
