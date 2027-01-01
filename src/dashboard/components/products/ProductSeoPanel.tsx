import type { Dispatch, SetStateAction } from "react";
import { useLanguage } from "@/dashboard/i18n";
import { EditorInput } from "@/dashboard/components/products/AdvancedProductFields";
import { Field, OptionalPanel } from "@/dashboard/components/products/ProductEditorFields";
import type { CatalogDetails } from "@/lib/advancedProduct";
import { SITE_URL } from "@/lib/storeConfig";
import { productFormExample } from "@/lib/productFormExamples";

export function ProductSeoPanel({
  id, defaultOpen, ar, form, update, productSlug, setProductSlug, canonicalUrl, setCanonicalUrl,
  catalogDetails, setCatalogDetails, existing, pendingImages, productTypeId, subtitle,
}: {
  id: string;
  /** Whether customers can see the product. */
  subtitle: string;
  defaultOpen: boolean;
  ar: boolean;
  form: { title: string; description: string; seoTitle: string; seoDescription: string; imageUrl: string };
  update: (key: "seoTitle" | "seoDescription", value: string) => void;
  productSlug: string;
  setProductSlug: (value: string) => void;
  canonicalUrl: string;
  setCanonicalUrl: (value: string) => void;
  catalogDetails: CatalogDetails;
  setCatalogDetails: Dispatch<SetStateAction<CatalogDetails>>;
  existing: { handle: string } | null;
  pendingImages: readonly { preview: string }[];
  /** Chosen product type, so the SEO examples fit it (not a phone for a cable). */
  productTypeId?: string | null;
}) {
  const { t } = useLanguage();
  return (
    <OptionalPanel
      id={id}
      title={ar ? "الظهور بالمتجر والـ SEO" : "SEO & Visibility"}
      subtitle={subtitle}
      action={ar ? "تعديل" : "Edit"}
      defaultOpen={defaultOpen}
    >
      <div className="space-y-4 p-5">
        <Field
          label={t("SEO title")}
          exampleKey="seoTitle"
          example={productFormExample("seoTitle", ar ? "ar" : "en", productTypeId)}
          value={form.seoTitle}
          onChange={(value) => update("seoTitle", value)}
        />
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-foreground">
            {t("SEO description")}
          </span>
          <textarea
            aria-label={t("SEO description")}
            value={form.seoDescription}
            onChange={(event) => update("seoDescription", event.target.value)}
            rows={4}
            placeholder={productFormExample("seoDescription", ar ? "ar" : "en", productTypeId)}
            className="w-full resize-y rounded-xl border border-border bg-card p-3 text-sm leading-6 text-foreground outline-none focus:border-primary placeholder:text-muted-foreground"
          />
          <span className="mt-1 block text-xs leading-5 text-muted-foreground">
            {ar ? "مثال: " : "Example: "}{productFormExample("seoDescription", ar ? "ar" : "en", productTypeId)}
          </span>
        </label>
        <EditorInput label={ar ? "رابط المنتج (Slug)" : "Product slug"} value={productSlug} maxLength={180} onChange={setProductSlug} />
        <EditorInput label={ar ? "الرابط الأساسي (اختياري)" : "Canonical URL (optional)"} value={canonicalUrl} maxLength={260} onChange={setCanonicalUrl} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={catalogDetails.noindex} onChange={(event) => {
            const noindex = event.target.checked;
            setCatalogDetails((current) => ({ ...current, noindex }));
          }} />
          {ar ? "إخفاء المنتج من فهرس محركات البحث" : "Exclude from search engine indexing"}
        </label>
        <div
          aria-label={t("Search engine preview")}
          className="min-w-0 rounded-lg border border-border bg-muted/30 p-4"
        >
          <p
            className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]"
            dir="ltr"
          >
            {SITE_URL}/product/
            {productSlug || existing?.handle ||
              (form.title
                .toLowerCase()
                .trim()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-|-$/g, "") ||
                "product")}
          </p>
          <p className="mt-1 break-words text-base font-semibold text-primary">
            {form.seoTitle.trim() || form.title.trim() || t("Product name")}
          </p>
          <p className="mt-1 break-words text-sm leading-6 text-muted-foreground">
            {form.seoDescription.trim() ||
              form.description.trim() ||
              t("Add a description to preview the search listing.")}
          </p>
          <p className="mt-3 text-xs text-muted-foreground">
            {t("SEO title")}: {form.seoTitle.length}/70 · {t("SEO description")}:{" "}
            {form.seoDescription.length}/180
          </p>
        </div>
        <div aria-label={ar ? "معاينة المشاركة" : "Open Graph preview"} className="overflow-hidden rounded-lg border border-border bg-muted/30">
          {pendingImages[0]?.preview || form.imageUrl ? <img src={pendingImages[0]?.preview || form.imageUrl}
            alt="" className="h-32 w-full bg-card object-contain" loading="lazy" /> : null}
          <div className="min-w-0 p-3">
            <p className="text-xs text-muted-foreground" dir="ltr">{new URL(SITE_URL).host}</p>
            <p className="break-words text-sm font-semibold">{form.seoTitle || form.title || t("Product name")}</p>
            <p className="line-clamp-2 break-words text-xs text-muted-foreground">{form.seoDescription || form.description}</p>
          </div>
        </div>
      </div>
    </OptionalPanel>
  );
}
