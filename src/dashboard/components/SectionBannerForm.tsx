import { ImagePlus, Loader2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";

import { SectionBannerImage } from "@/components/SectionBanner";
import {
  Field,
  fromLocalInput,
  LAST_DATE,
  Switch,
  toLocalInput,
  useObjectUrl,
} from "@/dashboard/components/campaignFormFields";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import Dialog from "@/dashboard/components/page/Dialog";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import { Fold } from "@/dashboard/components/store-content/StoreParts";
import {
  SECTION_BANNER_RESOLUTION,
  SectionBannerVerificationRequiredError,
  saveSectionBanner,
  uploadSectionBannerImage,
  type BannerProduct,
  type BannerSection,
  type DashboardSectionBanner,
  type SectionBannerInput,
} from "@/dashboard/data/sectionBanners";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { confirmDashboardDiscard } from "@/dashboard/lib/unsavedChanges";
import type { SectionBannerType } from "@/lib/sectionBanners";

type Device = "mobile" | "desktop";

const NEW_BANNER: SectionBannerInput = {
  sectionType: "brand",
  sectionSlug: "",
  imageUrl: "",
  desktopImageUrl: "",
  imageFocalX: 50,
  imageFocalY: 50,
  desktopFocalX: 50,
  desktopFocalY: 50,
  productId: null,
  isEnabled: false,
  startsAt: null,
  endsAt: null,
  hideWhenOutOfStock: true,
};

const FOCAL_FIELDS = {
  mobile: { x: "imageFocalX", y: "imageFocalY" },
  desktop: { x: "desktopFocalX", y: "desktopFocalY" },
} as const;

// The store shows a 96px strip in a 380px column on phones, and a 160px strip
// in a 1248px column on computers. The preview keeps those exact proportions.
const PREVIEW_FRAME = {
  mobile: "h-auto max-w-[380px] aspect-[380/96]",
  desktop: "h-auto aspect-[1248/160] rounded-[8px]",
};

export default function SectionBannerForm({
  banner,
  sections,
  products,
  onSaved,
  onClose,
}: {
  banner: DashboardSectionBanner | null;
  /** The sections this banner may use: those without a banner, and its own. */
  sections: BannerSection[];
  products: BannerProduct[];
  onSaved: (banner: DashboardSectionBanner) => void;
  onClose: () => void;
}) {
  const { t, lang } = useLanguage();
  const formId = useId();
  const [initial] = useState<SectionBannerInput>(() => {
    if (!banner) return NEW_BANNER;
    const { id: _id, ...input } = banner;
    return input;
  });
  const [form, setForm] = useState(initial);
  const [files, setFiles] = useState<Record<Device, File | null>>({ mobile: null, desktop: null });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const editor = useSmartImageEditor();
  const mobileUrl = useObjectUrl(files.mobile) || form.imageUrl;
  const desktopUrl = useObjectUrl(files.desktop) || form.desktopImageUrl;

  const dirty = Boolean(
    files.mobile || files.desktop || JSON.stringify(form) !== JSON.stringify(initial),
  );
  const markSaved = useDashboardUnsavedChanges(dirty);

  const change = (patch: Partial<SectionBannerInput>) => {
    setError("");
    setForm((current) => ({ ...current, ...patch }));
  };
  const name = (section: BannerSection) => (lang === "ar" && section.nameAr) || section.name;
  const section = sections.find(
    (entry) => entry.type === form.sectionType && entry.slug === form.sectionSlug,
  );

  // Products of the chosen section first: they are the likely choice.
  const productGroups = useMemo(() => {
    const label = (product: BannerProduct) =>
      ((lang === "ar" && product.titleAr) || product.title) +
      (product.state === "sold_out" ? ` (${t("Sold out")})` : "");
    const inSection = (product: BannerProduct) =>
      form.sectionType !== "deals" &&
      form.sectionSlug !== "" &&
      (form.sectionType === "brand" ? product.brandSlug : product.categorySlug) ===
        form.sectionSlug;
    const options = products
      // A linked product that was unpublished later stays visible in the list.
      .filter((product) => product.state !== "unpublished" || product.id === form.productId)
      .map((product) => ({ ...product, label: label(product), inSection: inSection(product) }));
    return [
      { label: t("Products of this section"), options: options.filter((o) => o.inSection) },
      {
        label:
          form.sectionType === "deals"
            ? lang === "ar"
              ? "المنتجات"
              : "Products"
            : t("Other products"),
        options: options.filter((o) => !o.inSection),
      },
    ].filter((group) => group.options.length);
  }, [form.productId, form.sectionSlug, form.sectionType, lang, products, t]);
  const linkedProduct = products.find((product) => product.id === form.productId);

  const pickImage = async (file: File | undefined, device: Device) => {
    if (!file) return;
    const edited = await editor.editFile(file, {
      title: device === "mobile" ? t("Adjust the mobile banner") : t("Adjust the desktop banner"),
      preset: device === "mobile" ? "section-banner-mobile" : "section-banner-desktop",
      transparent: false,
    });
    if (!edited) return;
    setFiles((current) => ({ ...current, [device]: edited }));
    const { x, y } = FOCAL_FIELDS[device];
    change({ [x]: 50, [y]: 50 });
  };

  /** The dialog itself stays open while saving; what was changed is asked about first. */
  const requestClose = () => {
    if (saving || !confirmDashboardDiscard()) return;
    markSaved();
    onClose();
  };

  const save = async () => {
    if (saving) return;
    const problem = !section
      ? "Choose a section"
      : form.isEnabled && !mobileUrl
        ? "Add a mobile image before turning the banner on."
        : form.startsAt && form.endsAt && Date.parse(form.endsAt) <= Date.parse(form.startsAt)
          ? "The end date must be after the start date."
          : "";
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      let input = form;
      for (const device of ["mobile", "desktop"] as const) {
        const file = files[device];
        if (!file) continue;
        const url = await uploadSectionBannerImage(file, device);
        input = { ...input, [device === "mobile" ? "imageUrl" : "desktopImageUrl"]: url };
        // Kept in the form, so a retry after a failed save uploads nothing twice.
        setForm(input);
        setFiles((current) => ({ ...current, [device]: null }));
      }
      const saved = await saveSectionBanner(banner?.id ?? null, input);
      markSaved();
      toast.success(t("Banner saved."));
      onSaved(saved);
    } catch (cause) {
      const message = t(
        cause instanceof Error ? cause.message : "Saving the section banner failed",
      );
      setError(message);
      if (cause instanceof SectionBannerVerificationRequiredError) {
        toast.error(message);
        window.location.assign("/dashboard/login?mode=mfa");
      }
    } finally {
      setSaving(false);
    }
  };

  const imageField = (device: Device) => {
    const mobile = device === "mobile";
    const hasImage = Boolean(mobile ? mobileUrl : desktopUrl);
    return (
      <div className="st-picks">
        <label className="sc-btn is-tall st-pick">
          <ImagePlus aria-hidden="true" />
          <span aria-hidden="true">
            {mobile
              ? hasImage
                ? t("Change the image")
                : t("Add an image")
              : hasImage
                ? t("Change the desktop image")
                : t("Add a desktop image")}
          </span>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            className="sr-only"
            aria-label={mobile ? t("Mobile image") : t("Desktop image")}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void pickImage(file, device);
            }}
          />
        </label>
        {!mobile && hasImage ? (
          <button
            type="button"
            className="sc-btn is-tall is-ghost is-danger"
            onClick={() => {
              setFiles((current) => ({ ...current, desktop: null }));
              change({ desktopImageUrl: "", desktopFocalX: 50, desktopFocalY: 50 });
            }}
          >
            {t("Remove the desktop image")}
          </button>
        ) : null}
        <span className="sc-muted">
          {t("Best size")} <bdi dir="ltr">{mobile ? "1200 × 300" : "2400 × 320"}</bdi>
        </span>
      </div>
    );
  };

  const focalFields = (device: Device) => {
    const { x, y } = FOCAL_FIELDS[device];
    return (
      <Fold
        title={
          device === "mobile" ? t("Focus of the mobile image") : t("Focus of the desktop image")
        }
      >
        <div className="st-fields is-two">
          {(
            [
              [x, t("Left to right")],
              [y, t("Top to bottom")],
            ] as const
          ).map(([field, label]) => (
            <label key={field} className="st-field">
              <span>
                {label}
                <bdi className="tabular-nums">{form[field]}%</bdi>
              </span>
              {/* 0 is the left edge of the picture in every language. */}
              <input
                type="range"
                dir="ltr"
                min={0}
                max={100}
                value={form[field]}
                onChange={(event) => change({ [field]: Number(event.target.value) })}
              />
            </label>
          ))}
        </div>
      </Fold>
    );
  };

  return (
    <Dialog
      wide
      title={banner ? t("Edit banner") : t("New banner")}
      subtitle={t("Only the section and the mobile image are required.")}
      closeLabel={t("Close dialog")}
      busy={saving}
      typed={dirty}
      onClose={requestClose}
      footer={
        <>
          <span className="st-foot-state">
            {error ? <span role="alert">{localizeMessage(error)}</span> : dirty ? t("Unsaved changes") : ""}
          </span>
          <button type="button" className="sc-btn is-tall" onClick={requestClose} disabled={saving}>
            {t("Cancel")}
          </button>
          <button
            type="submit"
            form={formId}
            className="sc-btn is-tall is-primary"
            disabled={saving}
          >
            {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {saving ? t("Saving…") : t("Save")}
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {/* The save sends the form as it was when it started, so it stays closed until then. */}
        <fieldset disabled={saving} className="st-campaign">
          <div className="st-stack">
            <Switch
              label={t("Visible on the store")}
              hint={t(
                "When it is off, only the picture disappears. If the home page shows this section only because of its banner, the section goes too.",
              )}
              checked={form.isEnabled}
              onChange={(isEnabled) => change({ isEnabled })}
            />
            <Field
              label={lang === "ar" ? "قسم الصفحة الرئيسية" : "Home section"}
              hint={
                section?.type === "deals"
                  ? lang === "ar"
                    ? "تظهر الصورة عند وجود عروض في قسم عروض اليوم."
                    : "Appears when today’s deals are shown on the home page."
                  : form.sectionSlug && !section
                    ? t("This brand or category no longer exists. Choose another section.")
                    : section && !section.onStore
                      ? t(
                          "This section has no published products or is hidden, so it will not show yet.",
                        )
                      : undefined
              }
            >
              <select
                value={section ? `${section.type}:${section.slug}` : ""}
                onChange={(event) => {
                  const [sectionType, ...slug] = event.target.value.split(":");
                  change({
                    sectionType: sectionType as SectionBannerType,
                    sectionSlug: slug.join(":"),
                  });
                }}
              >
                <option value="" disabled>
                  {t("Choose a section")}
                </option>
                {sections
                  .filter((entry) => entry.type === "deals")
                  .map((entry) => (
                    <option key={entry.slug} value={`deals:${entry.slug}`}>
                      {name(entry)}
                    </option>
                  ))}
                {(["brand", "category"] as const).map((type) => (
                  <optgroup
                    key={type}
                    label={type === "brand" ? t("Brand sections") : t("Category sections")}
                  >
                    {sections
                      .filter((entry) => entry.type === type)
                      .map((entry) => (
                        <option key={entry.slug} value={`${type}:${entry.slug}`}>
                          {name(entry)}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </Field>

            <Field
              label={t("Open a product (optional)")}
              hint={
                form.sectionType === "deals"
                  ? lang === "ar"
                    ? "بدون اختيار منتج، تفتح الصورة كل العروض."
                    : "Without a product, the picture opens all deals."
                  : t("Without a product, the picture opens the section page.")
              }
            >
              <select
                value={form.productId ?? ""}
                onChange={(event) => change({ productId: event.target.value || null })}
              >
                <option value="">{t("No product")}</option>
                {productGroups.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.options.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
                {form.productId && !linkedProduct ? (
                  <option value={form.productId}>{t("Archived product")}</option>
                ) : null}
              </select>
            </Field>
            {form.productId ? (
              <Switch
                label={t("Turn it off when the product sells out")}
                hint={t("The section and its products stay on the store.")}
                checked={form.hideWhenOutOfStock}
                onChange={(hideWhenOutOfStock) => change({ hideWhenOutOfStock })}
              />
            ) : null}

            <div className="st-fields is-two">
              <Field label={t("Starts (optional)")}>
                <input
                  type="datetime-local"
                  max={LAST_DATE}
                  value={toLocalInput(form.startsAt)}
                  onChange={(event) => change({ startsAt: fromLocalInput(event.target.value) })}
                />
              </Field>
              <Field label={t("Ends (optional)")}>
                <input
                  type="datetime-local"
                  max={LAST_DATE}
                  value={toLocalInput(form.endsAt)}
                  onChange={(event) => change({ endsAt: fromLocalInput(event.target.value) })}
                />
              </Field>
            </div>

            <section className="st-group">
              <h3>{t("Desktop image (optional)")}</h3>
              <p className="sc-muted">
                {t("Without it, computers show the mobile image, cropped to a wider strip.")}
              </p>
              {imageField("desktop")}
              {files.desktop ? (
                <ImageOptimizationPreview
                  files={[files.desktop]}
                  resolution={SECTION_BANNER_RESOLUTION.desktop}
                  title={t("Desktop banner compression preview")}
                  compact
                />
              ) : null}
            </section>
          </div>

          <section className="st-preview-panel st-stack st-campaign-side">
            <h2 className="st-label">{t("This is how it will look")}</h2>
            {mobileUrl ? (
              (["mobile", "desktop"] as const).map((device) => (
                <figure key={device} data-banner-preview={device} className="st-figure">
                  <figcaption className="sc-muted">
                    {device === "mobile" ? t("On a phone") : t("On a computer")}
                  </figcaption>
                  <SectionBannerImage
                    device={device}
                    images={{ ...form, imageUrl: mobileUrl, desktopImageUrl: desktopUrl }}
                    alt={section ? name(section) : ""}
                    className={PREVIEW_FRAME[device]}
                  />
                </figure>
              ))
            ) : (
              <div className="st-no-picture aspect-[380/96]">{t("No image yet")}</div>
            )}
            {imageField("mobile")}
            {files.mobile ? (
              <ImageOptimizationPreview
                files={[files.mobile]}
                resolution={SECTION_BANNER_RESOLUTION.mobile}
                title={t("Mobile banner compression preview")}
                compact
              />
            ) : null}
            {mobileUrl || desktopUrl ? (
              <div className="st-folds">
                {mobileUrl ? focalFields("mobile") : null}
                {desktopUrl ? focalFields("desktop") : null}
              </div>
            ) : null}
          </section>
        </fieldset>
      </form>
      {editor.dialog}
    </Dialog>
  );
}
