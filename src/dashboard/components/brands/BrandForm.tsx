import AiAssistPanel from "@/dashboard/components/ai/AiAssistPanel";
import BrandMark from "@/dashboard/components/brands/BrandMark";
import CatalogFormDialog, {
  FormField,
  FormSection,
} from "@/dashboard/components/catalog/CatalogFormDialog";
import CatalogSwitch from "@/dashboard/components/catalog/CatalogSwitch";
import PictureField, { useFilePreview } from "@/dashboard/components/catalog/PictureField";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import { normalizeBrandSlug, type CatalogBrand } from "@/dashboard/data/brands";
import { useLanguage } from "@/dashboard/i18n";
import type { ImageBackgroundRemovalOptions } from "@/dashboard/lib/imageProcessing";
import { typedSlug } from "@/dashboard/lib/catalogRecords";
import { toast } from "@/dashboard/lib/toast";
import { ChevronDown, Image as ImageIcon } from "lucide-react";
import { useState } from "react";

type EditorOptions = NonNullable<Parameters<ReturnType<typeof useSmartImageEditor>["editFile"]>[1]>;
const LOGO_EDITOR: EditorOptions = {
  title: "Adjust brand logo",
  preset: "logo",
  transparent: true,
  defaultFit: "contain",
};
const COVER_EDITOR: EditorOptions = {
  title: "Adjust brand cover",
  preset: "cover",
  transparent: true,
  defaultFit: "cover",
};
const PICTURE_TYPES = "image/png,image/jpeg,image/webp,image/avif";

export type BrandImageChange = {
  logoFile?: File;
  coverFile?: File;
  removeLogo?: boolean;
  removeCover?: boolean;
  logoBackgroundRemoval?: ImageBackgroundRemovalOptions;
};

export default function BrandForm({
  brand,
  brands,
  mode,
  onClose,
  onSave,
}: {
  brand: CatalogBrand;
  brands: CatalogBrand[];
  mode: "create" | "edit";
  onClose: () => void;
  onSave: (brand: CatalogBrand, imageChange: BrandImageChange) => Promise<boolean>;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [draft, setDraft] = useState<CatalogBrand>({ ...brand });
  const [saving, setSaving] = useState(false);
  const [pendingLogo, setPendingLogo] = useState<File | null>(null);
  const [pendingCover, setPendingCover] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [removeCover, setRemoveCover] = useState(false);
  const [removeLogoBackground, setRemoveLogoBackground] = useState(true);
  const [logoBackgroundTolerance, setLogoBackgroundTolerance] = useState(18);
  const [tried, setTried] = useState(false);
  const logoPreview = useFilePreview(pendingLogo);
  const coverPreview = useFilePreview(pendingCover);
  const imageEditor = useSmartImageEditor();
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(brand) ||
    Boolean(pendingLogo || pendingCover || removeLogo || removeCover);
  const patch = (next: Partial<CatalogBrand>) => setDraft((current) => ({ ...current, ...next }));

  const applyAiPatch = (values: Record<string, string>) => {
    let safeWebsite: string | undefined;
    if (values.website !== undefined) {
      try {
        const parsed = new URL(values.website.trim());
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          safeWebsite = parsed.toString();
        }
      } catch {
        // Keep the current website when AI returns an invalid URL.
      }
      if (!safeWebsite) {
        toast.info("AI website suggestion was not a valid HTTP(S) URL, so it was not applied.");
      }
    }

    patch({
      ...(values.name !== undefined ? { name: values.name } : {}),
      ...(values.slug !== undefined ? { slug: normalizeBrandSlug(values.slug) } : {}),
      ...(values.description !== undefined ? { description: values.description } : {}),
      ...(safeWebsite !== undefined ? { website: safeWebsite } : {}),
      ...(values.seoTitle !== undefined ? { seoTitle: values.seoTitle } : {}),
      ...(values.seoDescription !== undefined ? { seoDescription: values.seoDescription } : {}),
    });
  };

  const submit = async () => {
    if (saving) return;
    setTried(true);
    const name = draft.name.trim();
    if (!name) {
      toast.error("Brand name is required.");
      return;
    }

    const slug = normalizeBrandSlug(draft.slug || name);
    if (!slug) {
      toast.error("Enter a valid brand slug.");
      return;
    }

    const duplicate = brands.some(
      (item) => item.id !== draft.id && item.slug.toLowerCase() === slug.toLowerCase(),
    );
    if (duplicate) {
      toast.error("That brand slug is already in use.");
      return;
    }

    const order = Number(draft.order);
    if (!Number.isFinite(order) || order < 1) {
      toast.error("Sort order must be a positive number.");
      return;
    }

    const now = new Date().toISOString();
    setSaving(true);
    const saved = await onSave(
      {
        ...draft,
        name,
        slug,
        description: draft.description.trim(),
        active: Boolean(draft.active),
        featured: Boolean(draft.featured),
        order: Math.floor(order),
        logo: draft.logo?.trim() || undefined,
        coverImage: draft.coverImage?.trim() || undefined,
        website: draft.website?.trim() || undefined,
        seoTitle: draft.seoTitle?.trim() || undefined,
        seoDescription: draft.seoDescription?.trim() || undefined,
        createdAt: draft.createdAt || now,
        updatedAt: now,
      },
      {
        ...(pendingLogo ? { logoFile: pendingLogo } : {}),
        ...(pendingCover ? { coverFile: pendingCover } : {}),
        ...(removeLogo ? { removeLogo: true } : {}),
        ...(removeCover ? { removeCover: true } : {}),
        ...(pendingLogo
          ? {
              logoBackgroundRemoval: {
                enabled: removeLogoBackground,
                tolerance: logoBackgroundTolerance,
              },
            }
          : {}),
      },
    );
    setSaving(false);
    if (saved) onClose();
  };

  const editPicture = async (source: File | string, kind: "logo" | "cover") => {
    const options = kind === "logo" ? LOGO_EDITOR : COVER_EDITOR;
    try {
      const edited =
        source instanceof File
          ? await imageEditor.editFile(source, options)
          : await imageEditor.editUrl(source, options);
      if (!edited) return;
      if (kind === "logo") {
        setPendingLogo(edited);
        setRemoveLogo(false);
      } else {
        setPendingCover(edited);
        setRemoveCover(false);
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Unable to read image.");
    }
  };
  const logo = logoPreview || draft.logo || "";
  const cover = coverPreview || draft.coverImage || "";

  return (
    <CatalogFormDialog
      label={mode === "create" ? t("Create brand") : t("Edit brand")}
      title={mode === "create" ? draft.name || t("New brand") : draft.name || t("Brand")}
      closeLabel={t("Close brand form")}
      dirty={dirty}
      saving={saving}
      covered={imageEditor.isEditing}
      overlay={imageEditor.dialog}
      mark={<BrandMark brand={{ name: draft.name, logo }} size={44} />}
      tools={
        <AiAssistPanel
          entity="brand"
          query={draft.name}
          currentData={{
            name: draft.name,
            slug: draft.slug,
            description: draft.description,
            website: draft.website || "",
            seoTitle: draft.seoTitle || "",
            seoDescription: draft.seoDescription || "",
          }}
          fields={[
            {
              key: "name",
              label: "Brand name",
              description: "Official customer-facing brand name.",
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
              description: "Original factual brand description relevant to the catalog.",
              maxLength: 3000,
            },
            {
              key: "website",
              label: "Official website",
              description: "Official brand or manufacturer website only.",
              review: true,
              maxLength: 500,
            },
            {
              key: "seoTitle",
              label: "SEO title",
              description: "Natural brand search title for Space Call.",
              maxLength: 70,
            },
            {
              key: "seoDescription",
              label: "Meta description",
              description: "Natural useful brand search description.",
              maxLength: 180,
            },
          ]}
          context={{
            market: "Lebanon",
            store: "Space Call",
            entityId: draft.id,
            officialDomains: draft.website ? [draft.website] : [],
            existingBrands: brands.map((item) => ({ name: item.name, slug: item.slug })),
          }}
          onApply={applyAiPatch}
          compact
        />
      }
      saveLabel={mode === "create" ? t("Create Brand") : t("Save Brand")}
      savingLabel={t("Saving…")}
      onClose={onClose}
      onSave={() => void submit()}
      side={
        <>
          <FormSection title={t("Visibility")}>
            <div className="cb-switches">
              <CatalogSwitch
                title={t("Active")}
                description={
                  ar ? "بتبيّن بين علامات المتجر" : "Available for storefront brand browsing"
                }
                checked={draft.active}
                onChange={(active) => patch({ active })}
              />
              <CatalogSwitch
                title={t("Featured on Homepage")}
                description={ar ? "بتبيّن بأقسام الرئيسية" : "Show this brand in homepage sections"}
                checked={draft.featured}
                onChange={(featured) => patch({ featured })}
              />
            </div>
            {!draft.active && draft.featured ? (
              <p className="sc-notice">
                {t(
                  "Featured remains saved, but Hidden status takes precedence until the brand is active again.",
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
            label={t("Brand Name")}
            required
            invalid={tried && !draft.name.trim()}
            dir="auto"
            value={draft.name}
            onChange={(value) =>
              patch({
                name: value,
                // The link follows the name until it is written by hand.
                ...(!draft.slug.trim() ||
                (mode === "create" && draft.slug === normalizeBrandSlug(draft.name))
                  ? { slug: normalizeBrandSlug(value) }
                  : {}),
              })
            }
            placeholder={t("e.g. Apple")}
          />
          <FormField
            label={t("Slug")}
            dir="ltr"
            value={draft.slug}
            onChange={(value) => patch({ slug: typedSlug(value, normalizeBrandSlug) })}
            placeholder="apple"
          />
        </div>
        <FormField
          label={t("Description")}
          dir="auto"
          rows={3}
          value={draft.description}
          onChange={(description) => patch({ description })}
          placeholder={t("Describe this brand and the products Space Call carries.")}
        />
        <FormField
          label={t("Website")}
          dir="ltr"
          value={draft.website || ""}
          onChange={(website) => patch({ website })}
          placeholder="https://www.example.com"
        />
      </FormSection>

      <FormSection title={t("Brand identity")}>
        <PictureField
          title={t("Logo")}
          preview={<BrandMark brand={{ name: draft.name, logo }} size={72} />}
          hasPicture={Boolean((draft.logo || pendingLogo) && !removeLogo)}
          uploadLabel={
            pendingLogo
              ? t("Change selection")
              : draft.logo && !removeLogo
                ? t("Replace logo")
                : t("Upload logo")
          }
          adjustLabel={t("Adjust")}
          removeLabel={t("Remove logo")}
          accept={PICTURE_TYPES}
          disabled={saving}
          onFile={(file) => void editPicture(file, "logo")}
          onAdjust={() => {
            const source = pendingLogo ?? draft.logo;
            if (source) void editPicture(source, "logo");
          }}
          onRemove={() => {
            setPendingLogo(null);
            setRemoveLogo(true);
            patch({ logo: undefined });
          }}
        />
        {pendingLogo ? (
          <div className="cb-stack">
            <CatalogSwitch
              title={t("Remove white background")}
              description={
                ar
                  ? "بيشيل الأبيض اللي لازق بأطراف الصورة بس، وتفاصيل الشعار البيضا بتضل."
                  : "Keeps only white/off-white pixels connected to the image edges, so interior white logo details stay protected."
              }
              checked={removeLogoBackground}
              onChange={setRemoveLogoBackground}
            />
            {removeLogoBackground ? (
              <label className="cb-field">
                <span className="cb-range-label">
                  {t("Background tolerance")} <b>{logoBackgroundTolerance}</b>
                </span>
                <input
                  type="range"
                  min={4}
                  max={60}
                  step={1}
                  value={logoBackgroundTolerance}
                  onChange={(event) => setLogoBackgroundTolerance(Number(event.target.value))}
                  aria-label={t("Logo background removal tolerance")}
                />
                <small className="sc-muted">
                  {t(
                    "Lower is safer. Raise it only when the uploaded background is gray/off-white.",
                  )}
                </small>
              </label>
            ) : null}
            <ImageOptimizationPreview
              files={[pendingLogo]}
              resolution="1080"
              title={t("Logo compression preview")}
              compact
              backgroundRemoval={{
                enabled: removeLogoBackground,
                tolerance: logoBackgroundTolerance,
              }}
            />
          </div>
        ) : null}
        <PictureField
          wide
          title={t("Cover image")}
          preview={cover ? <img src={cover} alt="" /> : <ImageIcon aria-hidden="true" />}
          hasPicture={Boolean((draft.coverImage || pendingCover) && !removeCover)}
          uploadLabel={
            pendingCover
              ? t("Change selection")
              : draft.coverImage && !removeCover
                ? t("Replace")
                : t("Upload cover")
          }
          adjustLabel={t("Adjust")}
          removeLabel={t("Remove")}
          accept={PICTURE_TYPES}
          disabled={saving}
          onFile={(file) => void editPicture(file, "cover")}
          onAdjust={() => {
            const source = pendingCover ?? draft.coverImage;
            if (source) void editPicture(source, "cover");
          }}
          onRemove={() => {
            setPendingCover(null);
            setRemoveCover(true);
            patch({ coverImage: undefined });
          }}
        />
        {pendingCover ? (
          <ImageOptimizationPreview
            files={[pendingCover]}
            resolution="1920"
            title={t("Cover compression preview")}
            compact
          />
        ) : null}
        <p className="sc-muted">
          {t(
            "JPG, PNG, WebP and AVIF are optimized automatically. Brand logos can also remove edge-connected white backgrounds and save as transparent WebP.",
          )}
        </p>
        <details className="sc-fold">
          <summary>
            {t("Use image URLs instead")}
            <ChevronDown aria-hidden="true" />
          </summary>
          <div className="cb-two">
            <FormField
              label={t("Logo URL")}
              dir="ltr"
              value={draft.logo || ""}
              onChange={(value) => {
                setPendingLogo(null);
                setRemoveLogo(false);
                patch({ logo: value });
              }}
              placeholder="https://..."
            />
            <FormField
              label={t("Cover Image URL")}
              dir="ltr"
              value={draft.coverImage || ""}
              onChange={(value) => {
                setPendingCover(null);
                setRemoveCover(false);
                patch({ coverImage: value });
              }}
              placeholder="https://..."
            />
          </div>
        </details>
      </FormSection>

      <FormSection title={t("SEO")}>
        <FormField
          label={t("SEO Title")}
          dir="auto"
          value={draft.seoTitle || ""}
          onChange={(seoTitle) => patch({ seoTitle })}
          placeholder={draft.name ? draft.name + " | Space Call" : t("Brand | Space Call")}
        />
        <FormField
          label={t("Meta Description")}
          dir="auto"
          rows={3}
          value={draft.seoDescription || ""}
          onChange={(seoDescription) => patch({ seoDescription })}
          placeholder={t("Short search description for this brand.")}
        />
      </FormSection>
    </CatalogFormDialog>
  );
}
