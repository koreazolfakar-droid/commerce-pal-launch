import { ChevronDown, ImagePlus } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { SectionBannerImage } from "@/components/SectionBanner";
import DashboardModal from "@/dashboard/components/DashboardModal";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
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

/** `datetime-local` works in the editor's own time zone, the database in UTC. */
function toLocalInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
function fromLocalInput(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
/** Without a limit browsers accept six digit years, and the time typed next lands in the year. */
const LAST_DATE = "9999-12-31T23:59";

function Switch({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-card p-3">
      <div className="min-w-0">
        <div className="text-sm font-medium text-foreground">{label}</div>
        <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className="grid size-11 shrink-0 place-items-center"
      >
        <span aria-hidden="true" className="sc-sf-switch" data-on={checked} />
      </button>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label className="block">
        <span className="sc-sf-label">{label}</span>
        {children}
      </label>
      {hint ? (
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function useObjectUrl(file: File | null) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!file) return setUrl("");
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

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
      form.sectionType !== "deals" && form.sectionSlug !== "" &&
      (form.sectionType === "brand" ? product.brandSlug : product.categorySlug) ===
        form.sectionSlug;
    const options = products
      // A linked product that was unpublished later stays visible in the list.
      .filter((product) => product.state !== "unpublished" || product.id === form.productId)
      .map((product) => ({ ...product, label: label(product), inSection: inSection(product) }));
    return [
      { label: t("Products of this section"), options: options.filter((o) => o.inSection) },
      { label: form.sectionType === "deals" ? (lang === "ar" ? "المنتجات" : "Products") : t("Other products"), options: options.filter((o) => !o.inSection) },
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
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="dashboard-button min-h-11 cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
          <ImagePlus className="size-4" aria-hidden="true" />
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
            className="dashboard-button min-h-11"
            onClick={() => {
              setFiles((current) => ({ ...current, desktop: null }));
              change({ desktopImageUrl: "", desktopFocalX: 50, desktopFocalY: 50 });
            }}
          >
            {t("Remove the desktop image")}
          </button>
        ) : null}
        <span className="text-[13px] text-muted-foreground">
          {t("Best size")} <bdi dir="ltr">{mobile ? "1200 × 300" : "2400 × 320"}</bdi>
        </span>
      </div>
    );
  };

  const focalFields = (device: Device) => {
    const { x, y } = FOCAL_FIELDS[device];
    return (
      <details className="group rounded-lg border border-border px-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[13px] font-medium text-foreground">
          {device === "mobile" ? t("Focus of the mobile image") : t("Focus of the desktop image")}
          <ChevronDown
            className="size-4 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="grid gap-3 pb-3 sm:grid-cols-2">
          {(
            [
              [x, t("Left to right")],
              [y, t("Top to bottom")],
            ] as const
          ).map(([field, label]) => (
            <label key={field} className="text-[13px] text-muted-foreground">
              {label}
              {/* 0 is the left edge of the picture in every language. */}
              <input
                type="range"
                dir="ltr"
                min={0}
                max={100}
                value={form[field]}
                onChange={(event) => change({ [field]: Number(event.target.value) })}
                className="block h-11 w-full accent-primary"
              />
            </label>
          ))}
        </div>
      </details>
    );
  };

  return (
    <DashboardModal
      title={banner ? "Edit banner" : "New banner"}
      subtitle="Only the section and the mobile image are required."
      size="lg"
      onClose={requestClose}
    >
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {/* The save sends the form as it was when it started, so it stays closed until then. */}
        <fieldset disabled={saving} className="min-w-0 space-y-5">
          <Switch
            label={t("Visible on the store")}
            hint={t(
              "When it is off, only the picture disappears. If the home page shows this section only because of its banner, the section goes too.",
            )}
            checked={form.isEnabled}
            onChange={(isEnabled) => change({ isEnabled })}
          />

          <div className="space-y-3">
            <div className="sc-sf-label">{t("This is how it will look")}</div>
            {mobileUrl ? (
              (["mobile", "desktop"] as const).map((device) => (
                <figure key={device} data-banner-preview={device} className="space-y-1.5">
                  <figcaption className="text-[13px] text-muted-foreground">
                    {device === "mobile" ? t("On a phone") : t("On a computer")}
                  </figcaption>
                  <div className="sc-sf-preview">
                    <SectionBannerImage
                      device={device}
                      images={{ ...form, imageUrl: mobileUrl, desktopImageUrl: desktopUrl }}
                      alt={section ? name(section) : ""}
                      className={PREVIEW_FRAME[device]}
                    />
                  </div>
                </figure>
              ))
            ) : (
              <div className="grid aspect-[380/96] max-w-[380px] place-items-center rounded-[12px] border border-dashed border-border text-[13px] text-muted-foreground">
                {t("No image yet")}
              </div>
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
          </div>

          <Field
            label={lang === "ar" ? "قسم الصفحة الرئيسية" : "Home section"}
            hint={
              section?.type === "deals"
                ? (lang === "ar" ? "تظهر الصورة عند وجود عروض في قسم عروض اليوم." : "Appears when today’s deals are shown on the home page.")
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
              className="sc-sf-input min-h-11"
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
              {sections.filter((entry) => entry.type === "deals").map((entry) => (
                <option key={entry.slug} value={`deals:${entry.slug}`}>{name(entry)}</option>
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
            hint={form.sectionType === "deals"
              ? (lang === "ar" ? "بدون اختيار منتج، تفتح الصورة كل العروض." : "Without a product, the picture opens all deals.")
              : t("Without a product, the picture opens the section page.")}
          >
            <select
              className="sc-sf-input min-h-11"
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

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Starts (optional)")}>
              <input
                type="datetime-local"
                className="sc-sf-input min-h-11"
                max={LAST_DATE}
                value={toLocalInput(form.startsAt)}
                onChange={(event) => change({ startsAt: fromLocalInput(event.target.value) })}
              />
            </Field>
            <Field label={t("Ends (optional)")}>
              <input
                type="datetime-local"
                className="sc-sf-input min-h-11"
                max={LAST_DATE}
                value={toLocalInput(form.endsAt)}
                onChange={(event) => change({ endsAt: fromLocalInput(event.target.value) })}
              />
            </Field>
          </div>

          <div className="space-y-3">
            <div className="sc-sf-label">{t("Desktop image (optional)")}</div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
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
            {mobileUrl ? focalFields("mobile") : null}
            {desktopUrl ? focalFields("desktop") : null}
          </div>
        </fieldset>

        <div className="sticky -bottom-5 -mx-5 -mb-5 flex flex-wrap items-center gap-3 border-t border-border bg-card px-5 py-3 sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6">
          {error ? (
            <p role="alert" className="w-full text-sm font-medium text-destructive">
              {t(error)}
            </p>
          ) : null}
          <span className="me-auto text-[13px] text-muted-foreground">
            {dirty ? t("Unsaved changes") : ""}
          </span>
          <button
            type="button"
            className="dashboard-button min-h-11"
            onClick={requestClose}
            disabled={saving}
          >
            {t("Cancel")}
          </button>
          <button
            type="submit"
            className="dashboard-button dashboard-button-primary min-h-11"
            disabled={saving}
          >
            {saving ? t("Saving…") : t("Save")}
          </button>
        </div>
      </form>
      {editor.dialog}
    </DashboardModal>
  );
}
