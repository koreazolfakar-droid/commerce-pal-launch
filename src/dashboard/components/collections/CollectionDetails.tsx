import { useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import CollectionImageField from "./CollectionImageField";
import CollectionSearchPreview from "./CollectionSearchPreview";
import CollectionSwitch from "./CollectionSwitch";
import CollectionTextField from "./CollectionTextField";
import { useCollectionText } from "./useCollectionText";
import {
  SEO_VISIBLE_LENGTH,
  type CollectionFieldErrors,
  type CollectionInput,
  type CollectionTextField as FieldName,
} from "@/dashboard/lib/collectionForm";

function Section({
  title,
  text,
  area,
  children,
}: {
  title: string;
  text?: string;
  area: string;
  children: ReactNode;
}) {
  return (
    <section className="sc-col-section" data-area={area} aria-label={title}>
      <div className="sc-col-section-head">
        <h2 className="sc-catalog-card-title">{title}</h2>
        {text ? <p className="sc-catalog-card-sub">{text}</p> : null}
      </div>
      <div className="sc-col-section-body">{children}</div>
    </section>
  );
}

/** Everything that waits for "Save": texts, link, picture, visibility and the search listing. */
export default function CollectionDetails({
  form,
  saved,
  errors,
  showAllErrors,
  disabled,
  onChange,
}: {
  form: CollectionInput;
  saved: CollectionInput;
  errors: CollectionFieldErrors;
  /** After a refused save. Before it, a field reports its problem once staff leave it. */
  showAllErrors: boolean;
  disabled: boolean;
  onChange: (patch: Partial<CollectionInput>) => void;
}) {
  const { t, tr } = useCollectionText();
  const [visited, setVisited] = useState<FieldName[]>([]);
  const field = (name: FieldName) => ({
    name,
    value: form[name],
    onChange: (value: string) => onChange({ [name]: value }),
    onBlur: () => {
      if (form[name] !== saved[name]) {
        setVisited((current) => (current.includes(name) ? current : [...current, name]));
      }
    },
    error: showAllErrors || visited.includes(name) ? errors[name] : undefined,
  });

  return (
    <fieldset disabled={disabled} className="sc-col-editor">
      <div className="sc-col-main">
        <Section
          area="content"
          title={tr("Arabic and English content", "المحتوى بالعربية والإنكليزية")}
        >
          <div className="sc-col-pair">
            <CollectionTextField
              {...field("title")}
              label={t("Title")}
              required
              textLang="en"
              hint={tr(
                "The English store and search engines use it.",
                "للمتجر الإنكليزي ومحركات البحث.",
              )}
            />
            <CollectionTextField
              {...field("titleAr")}
              label={t("Arabic title")}
              textLang="ar"
              dir="rtl"
              hint={tr(
                "The Arabic store shows it. Without it, shoppers read the English title.",
                "يظهر في المتجر العربي. بدونه يقرأ الزبائن العنوان الإنكليزي.",
              )}
            />
          </div>
          <CollectionTextField
            {...field("description")}
            label={t("Description")}
            multiline
            hint={tr(
              "Shown under the title on the collection page, in both languages.",
              "يظهر تحت العنوان في صفحة المجموعة، باللغتين.",
            )}
          />
        </Section>

        <Section area="general" title={tr("General information", "معلومات عامة")}>
          <CollectionTextField
            {...field("handle")}
            label={t("Handle")}
            dir="ltr"
            required
            prefix="/collections/"
            placeholder="summer-offers"
            hint={tr(
              "The end of the page address: English letters, numbers and hyphens.",
              "آخر عنوان الصفحة: حروف إنكليزية وأرقام وشرطات.",
            )}
          />
          {form.handle.trim() !== saved.handle && !errors.handle ? (
            <p role="status" className="sc-col-warning">
              <AlertTriangle className="size-4" aria-hidden="true" />
              <span>
                {tr(
                  "The current address stops working after you save:",
                  "سيتوقف العنوان الحالي بعد الحفظ:",
                )}{" "}
                <bdi dir="ltr">/collections/{saved.handle}</bdi>{" "}
                {tr(
                  "Shared links and search results that use it will not open.",
                  "ولن تفتح الروابط المشاركة ونتائج البحث التي تستعمله.",
                )}
              </span>
            </p>
          ) : null}
        </Section>

        <Section area="media" title={tr("Image", "الصورة")}>
          <CollectionImageField
            value={form.imageUrl}
            title={tr(form.title, form.titleAr || form.title)}
            error={field("imageUrl").error}
            onChange={field("imageUrl").onChange}
            onBlur={field("imageUrl").onBlur}
          />
        </Section>

        <Section
          area="seo"
          title={tr("Search engine listing", "الظهور في محركات البحث")}
          text={tr(
            "What people read in search results and in shared links.",
            "ما يقرأه الناس في نتائج البحث وفي الروابط المشاركة.",
          )}
        >
          <CollectionSearchPreview input={form} />
          <CollectionTextField
            {...field("seoTitle")}
            label={t("SEO title")}
            visibleLength={SEO_VISIBLE_LENGTH.seoTitle}
          />
          <CollectionTextField
            {...field("seoDescription")}
            label={t("SEO description")}
            visibleLength={SEO_VISIBLE_LENGTH.seoDescription}
            multiline
          />
        </Section>
      </div>
      <div className="sc-col-aside">
        <Section area="visibility" title={tr("Visibility", "الظهور في المتجر")}>
          <CollectionSwitch
            label={t("Active")}
            checked={form.isActive}
            onChange={(isActive) => onChange({ isActive })}
            hint={
              form.isActive
                ? tr("Shoppers can open this collection.", "يستطيع الزبائن فتح هذه المجموعة.")
                : tr(
                    "Hidden: its page does not open in the store.",
                    "مخفية: لا تفتح صفحتها في المتجر.",
                  )
            }
          />
        </Section>

        <Section area="featured" title={tr("Featured placement", "العرض المميز")}>
          <CollectionSwitch
            label={t("Featured")}
            checked={form.isFeatured}
            onChange={(isFeatured) => onChange({ isFeatured })}
            hint={
              form.isFeatured && !form.isActive
                ? tr(
                    "Takes effect when the collection is active.",
                    "يسري عندما تصبح المجموعة نشطة.",
                  )
                : tr(
                    "Shown first on the store's Collections page.",
                    "تظهر أولاً في صفحة المجموعات في المتجر.",
                  )
            }
          />
        </Section>
      </div>
    </fieldset>
  );
}
