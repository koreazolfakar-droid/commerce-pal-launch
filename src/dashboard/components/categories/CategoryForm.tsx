import AiAssistPanel from "@/dashboard/components/ai/AiAssistPanel";
import CatalogFormDialog, {
  FormField,
  FormSection,
} from "@/dashboard/components/catalog/CatalogFormDialog";
import CatalogSwitch from "@/dashboard/components/catalog/CatalogSwitch";
import PictureField from "@/dashboard/components/catalog/PictureField";
import { CategoryIcon } from "@/dashboard/components/categories/CategoryIcon";
import CategoryMark from "@/dashboard/components/categories/CategoryMark";
import CategorySpecificationTemplateEditor from "@/dashboard/components/categories/CategorySpecificationTemplateEditor";
import {
  categoryIconName,
  categoryIconOptions,
} from "@/dashboard/components/categories/category-icons";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import {
  canonicalCategoryFamilySlug,
  normalizeCategorySlug,
  type CatalogCategory,
} from "@/dashboard/data/categories";
import { useLanguage } from "@/dashboard/i18n";
import {
  inspectProductImageSource,
  type ProductImageSourceInfo,
} from "@/dashboard/lib/imageProcessing";
import { typedSlug } from "@/dashboard/lib/catalogRecords";
import { toast } from "@/dashboard/lib/toast";
import { normalizeSpecificationTemplate } from "@/lib/productSpecifications";
import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";

export type CategoryImageChange = {
  file?: File;
  remove?: boolean;
};

type EditorOptions = NonNullable<Parameters<ReturnType<typeof useSmartImageEditor>["editFile"]>[1]>;
const PICTURE_EDITOR: EditorOptions = {
  title: "Adjust category image",
  preset: "square",
  transparent: true,
  defaultFit: "contain",
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export default function CategoryForm({
  category,
  categories,
  mode,
  onClose,
  onSave,
}: {
  category: CatalogCategory;
  categories: CatalogCategory[];
  mode: "create" | "edit";
  onClose: () => void;
  onSave: (category: CatalogCategory, imageChange: CategoryImageChange) => Promise<void>;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [draft, setDraft] = useState<CatalogCategory>({ ...category });
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  const [sourceInfo, setSourceInfo] = useState<ProductImageSourceInfo | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const imageEditor = useSmartImageEditor();
  const dirty = JSON.stringify(draft) !== JSON.stringify(category) || Boolean(pendingImage);

  useEffect(() => {
    if (!pendingImage) {
      setPreviewUrl("");
      return;
    }
    const next = URL.createObjectURL(pendingImage);
    setPreviewUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [pendingImage]);

  const patch = (next: Partial<CatalogCategory>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const applyAiPatch = (values: Record<string, string>) => {
    const suggestedIcon = values.icon?.trim();
    const icon =
      suggestedIcon && categoryIconOptions.includes(suggestedIcon) ? suggestedIcon : undefined;

    patch({
      ...(values.name !== undefined ? { name: values.name } : {}),
      ...(values.slug !== undefined ? { slug: normalizeCategorySlug(values.slug) } : {}),
      ...(values.description !== undefined ? { description: values.description } : {}),
      ...(icon ? { icon } : {}),
      ...(values.seoTitle !== undefined ? { seoTitle: values.seoTitle } : {}),
      ...(values.seoDescription !== undefined ? { seoDescription: values.seoDescription } : {}),
    });

    if (suggestedIcon && !icon) {
      toast.info("AI suggested an unsupported category icon, so the current icon was kept.");
    }
  };

  const keepPicture = async (edited: File | null) => {
    if (!edited) return;
    try {
      const info = await inspectProductImageSource(edited);
      setPendingImage(edited);
      setSourceInfo(info);
      setRemoveImage(false);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Unable to read image.");
    }
  };
  const editPicture = async (source: File | string) => {
    try {
      await keepPicture(
        source instanceof File
          ? await imageEditor.editFile(source, PICTURE_EDITOR)
          : await imageEditor.editUrl(source, PICTURE_EDITOR),
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Unable to read image.");
    }
  };

  const clearImage = () => {
    setPendingImage(null);
    setSourceInfo(null);
    setRemoveImage(true);
    patch({ image: undefined });
  };

  const submit = async () => {
    setTried(true);
    const name = draft.name.trim();
    if (!name) {
      toast.error("Category name is required.");
      return;
    }

    const slug = normalizeCategorySlug(draft.slug || name);
    if (!slug) {
      toast.error("Enter a valid category slug.");
      return;
    }

    const family = canonicalCategoryFamilySlug(slug);
    const duplicateFamily = categories.find(
      (item) => item.id !== draft.id && canonicalCategoryFamilySlug(item.slug) === family,
    );
    if (duplicateFamily) {
      toast.error(
        `Use the existing "${duplicateFamily.name}" category instead of creating a duplicate family.`,
      );
      return;
    }

    const order = Number(draft.order);
    if (!Number.isFinite(order) || order < 1) {
      toast.error("Sort order must be a positive number.");
      return;
    }

    const now = new Date().toISOString();
    setSaving(true);
    try {
      await onSave(
        {
          ...draft,
          name,
          slug,
          description: draft.description.trim(),
          icon: draft.icon || "LayoutGrid",
          order: Math.floor(order),
          featured: Boolean(draft.featured),
          active: Boolean(draft.active),
          image: draft.image?.trim() || undefined,
          seoTitle: draft.seoTitle?.trim() || undefined,
          seoDescription: draft.seoDescription?.trim() || undefined,
          specTemplate: normalizeSpecificationTemplate(draft.specTemplate),
          createdAt: draft.createdAt || now,
          updatedAt: now,
        },
        {
          ...(pendingImage ? { file: pendingImage } : {}),
          ...(removeImage ? { remove: true } : {}),
        },
      );
    } catch {
      // The parent shows the actionable Supabase/Storage error.
    } finally {
      setSaving(false);
    }
  };

  const activePreview = previewUrl || (!removeImage ? draft.image || "" : "");

  return (
    <CatalogFormDialog
      label={mode === "create" ? t("Create category") : t("Edit category")}
      title={mode === "create" ? draft.name || t("New category") : draft.name || t("Category")}
      closeLabel={t("Close category form")}
      dirty={dirty}
      saving={saving}
      covered={imageEditor.isEditing}
      overlay={imageEditor.dialog}
      mark={
        <CategoryMark
          category={{ image: activePreview, slug: draft.slug || draft.name || "category" }}
          size={44}
        />
      }
      tools={
        <AiAssistPanel
          entity="category"
          query={draft.name}
          currentData={{
            name: draft.name,
            slug: draft.slug,
            description: draft.description,
            icon: draft.icon || "",
            seoTitle: draft.seoTitle || "",
            seoDescription: draft.seoDescription || "",
          }}
          fields={[
            {
              key: "name",
              label: "Category name",
              description: "Clear customer-facing category name.",
              maxLength: 120,
            },
            {
              key: "slug",
              label: "Slug",
              description: "Short stable lowercase URL slug.",
              maxLength: 120,
            },
            {
              key: "description",
              label: "Description",
              description: "Useful category copy describing the products customers should expect.",
              maxLength: 3000,
            },
            {
              key: "icon",
              label: "Icon",
              description: "Choose only from the allowed dashboard icon names.",
              review: true,
              maxLength: 80,
            },
            {
              key: "seoTitle",
              label: "SEO title",
              description: "Natural category search title for Space Call.",
              maxLength: 70,
            },
            {
              key: "seoDescription",
              label: "Meta description",
              description: "Natural useful category search description.",
              maxLength: 180,
            },
          ]}
          context={{
            market: "Lebanon",
            store: "Space Call",
            entityId: draft.id,
            existingCategories: categories.map((item) => ({
              name: item.name,
              slug: item.slug,
            })),
            allowedIcons: categoryIconOptions,
          }}
          onApply={applyAiPatch}
          compact
        />
      }
      saveLabel={mode === "create" ? t("Create Category") : t("Save Category")}
      savingLabel={pendingImage ? t("Optimizing & saving...") : t("Saving...")}
      onClose={onClose}
      onSave={() => void submit()}
      side={
        <>
          <FormSection title={t("Visibility")}>
            <div className="cb-switches">
              <CatalogSwitch
                title={t("Active")}
                description={ar ? "بيبيّن بالمتجر" : "Visible in the storefront"}
                checked={draft.active}
                onChange={(active) => patch({ active })}
              />
              <CatalogSwitch
                title={t("Featured on Homepage")}
                description={
                  ar ? "بيبيّن بأقسام الرئيسية" : "Show this category in homepage sections"
                }
                checked={draft.featured}
                onChange={(featured) => patch({ featured })}
              />
            </div>
            {!draft.active && draft.featured ? (
              <p className="sc-notice">
                {t(
                  "Featured is preserved, but Hidden status takes precedence until the category is active again.",
                )}
              </p>
            ) : null}
          </FormSection>
          <FormSection title={ar ? "الترتيب" : "Order"}>
            <FormField
              label={t("Sort Order")}
              type="number"
              min={1}
              value={draft.order ? String(draft.order) : ""}
              onChange={(value) => patch({ order: Number(value) || 0 })}
            />
          </FormSection>
        </>
      }
    >
      <FormSection title={t("Basic information")}>
        <div className="cb-two">
          <FormField
            label={t("Category Name")}
            required
            invalid={tried && !draft.name.trim()}
            dir="auto"
            value={draft.name}
            onChange={(value) =>
              patch({
                name: value,
                // The link follows the name until it is written by hand.
                ...(!draft.slug.trim() ||
                (mode === "create" && draft.slug === normalizeCategorySlug(draft.name))
                  ? { slug: normalizeCategorySlug(value) }
                  : {}),
              })
            }
            placeholder={t("e.g. Smartphones")}
          />
          <FormField
            label={t("Arabic Name")}
            dir="rtl"
            value={draft.nameAr ?? ""}
            onChange={(value) => patch({ nameAr: value || undefined })}
            placeholder="مثال: هواتف ذكية"
          />
        </div>
        <FormField
          label={t("Slug")}
          dir="ltr"
          value={draft.slug}
          onChange={(value) => patch({ slug: typedSlug(value, normalizeCategorySlug) })}
          placeholder="smartphones"
          hint={ar ? "عنوان الصفحة بالمتجر، بالإنكليزي." : "The page's address in the store."}
        />
        <FormField
          label={t("Description")}
          dir="auto"
          rows={3}
          value={draft.description}
          onChange={(description) => patch({ description })}
          placeholder={t("Explain what customers will find in this category.")}
        />
      </FormSection>

      <FormSection title={t("Visual identity")}>
        <PictureField
          title={t("Storefront category image")}
          hint={
            activePreview
              ? ar
                ? "الصورة بتنحفظ WebP لحد 1080 بكسل. «رجوع للأصل» بترجّع رسمة المتجر."
                : "Saved and converted to WebP with a maximum 1080 px edge. Restoring brings back the store's own artwork."
              : `${t("Storefront default")}. ${
                  ar
                    ? "فيك تحط صورتك محلّها، وبتنحفظ WebP لحد 1080 بكسل."
                    : "Your own picture replaces it, converted to WebP with a maximum 1080 px edge."
                }`
          }
          preview={
            <CategoryMark
              category={{ image: activePreview, slug: draft.slug || draft.name || "category" }}
              size={96}
            />
          }
          hasPicture={Boolean(activePreview)}
          uploadLabel={activePreview ? t("Replace image") : t("Use custom image")}
          adjustLabel={t("Adjust image")}
          removeLabel={t("Restore default")}
          accept="image/jpeg,image/png,image/webp,image/avif"
          disabled={saving}
          onFile={(file) => void editPicture(file)}
          onAdjust={() => {
            const source = pendingImage ?? (!removeImage ? draft.image : undefined);
            if (source) void editPicture(source);
          }}
          onRemove={clearImage}
        />
        {sourceInfo ? (
          <p className="sc-notice" data-tone="good">
            <span className="grow">
              {t("Ready for WebP conversion")} · {t("Source:")}{" "}
              <bdi dir="ltr">
                {sourceInfo.width}×{sourceInfo.height} · {formatBytes(sourceInfo.bytes)}
              </bdi>
            </span>
          </p>
        ) : null}
        {pendingImage ? (
          <ImageOptimizationPreview
            files={[pendingImage]}
            resolution="1080"
            title={t("Category compression preview")}
            compact
          />
        ) : null}
        <details className="sc-fold">
          <summary>
            {t("Image URL (advanced)")}
            <ChevronDown aria-hidden="true" />
          </summary>
          <FormField
            label={t("Image URL (advanced)")}
            dir="ltr"
            value={removeImage ? "" : draft.image || ""}
            onChange={(value) => {
              setPendingImage(null);
              setSourceInfo(null);
              setRemoveImage(false);
              patch({ image: value });
            }}
            placeholder="https://..."
          />
        </details>
        <fieldset className="cb-icons">
          <legend>
            {t("Icon")}{" "}
            <span className="sc-muted">{t("Choose an icon suited to electronics retail.")}</span>
          </legend>
          <div>
            {categoryIconOptions.map((icon) => (
              <button
                key={icon}
                type="button"
                title={categoryIconName(icon, ar)}
                aria-pressed={draft.icon === icon}
                aria-label={ar ? `أيقونة ${categoryIconName(icon, ar)}` : `Use ${icon} icon`}
                onClick={() => patch({ icon })}
              >
                <CategoryIcon name={icon} />
              </button>
            ))}
          </div>
        </fieldset>
      </FormSection>

      <FormSection title={t("Product specifications")}>
        <CategorySpecificationTemplateEditor
          value={draft.specTemplate}
          categorySlug={draft.slug}
          categoryName={draft.name}
          onChange={(specTemplate) => patch({ specTemplate })}
        />
      </FormSection>

      <FormSection title={t("SEO")}>
        <FormField
          label={t("SEO Title")}
          dir="auto"
          value={draft.seoTitle || ""}
          onChange={(seoTitle) => patch({ seoTitle })}
          placeholder={draft.name ? draft.name + " | Space Call" : t("Category | Space Call")}
        />
        <FormField
          label={t("Meta Description")}
          dir="auto"
          rows={3}
          value={draft.seoDescription || ""}
          onChange={(seoDescription) => patch({ seoDescription })}
          placeholder={t("Short search description for this category.")}
        />
      </FormSection>
    </CatalogFormDialog>
  );
}
