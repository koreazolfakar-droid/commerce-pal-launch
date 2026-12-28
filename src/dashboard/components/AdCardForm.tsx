import { ImagePlus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "@/dashboard/lib/toast";

import { AdCardHeading } from "@/components/AdCardHeading";
import {
  Field,
  fromLocalInput,
  LAST_DATE,
  Switch,
  toLocalInput,
  useObjectUrl,
} from "@/dashboard/components/campaignFormFields";
import DashboardModal from "@/dashboard/components/DashboardModal";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import {
  AD_CARD_PLACE,
  AD_CARD_RESOLUTION,
  saveAdCard,
  uploadAdCardImage,
  type AdCardInput,
  type AdCardPage,
  type AdCardProductOption,
  type DashboardAdCard,
} from "@/dashboard/data/adCards";
import { SectionBannerVerificationRequiredError } from "@/dashboard/data/sectionBanners";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useLanguage } from "@/dashboard/i18n";
import { confirmDashboardDiscard } from "@/dashboard/lib/unsavedChanges";
import {
  AD_CARD_PLACEMENTS,
  AD_CARD_PRODUCTS,
  adCardTitle,
  type AdCardLinkType,
  type AdCardPlacement,
} from "@/lib/adCards";

type ImageField = "imageUrl" | "logoUrl";

const NEW_CARD: AdCardInput = {
  linkType: "brand",
  linkSlug: "",
  titleAr: "",
  titleEn: "",
  logoUrl: "",
  imageUrl: "",
  productIds: [],
  isEnabled: false,
  startsAt: null,
  endsAt: null,
  placement: "after_deals",
};

export default function AdCardForm({
  card,
  pages,
  products,
  onSaved,
  onClose,
}: {
  card: DashboardAdCard | null;
  pages: AdCardPage[];
  products: AdCardProductOption[];
  onSaved: (card: DashboardAdCard) => void;
  onClose: () => void;
}) {
  const { t, lang } = useLanguage();
  const [initial] = useState<AdCardInput>(() => {
    if (!card) return NEW_CARD;
    const { id: _id, ...input } = card;
    return input;
  });
  const [form, setForm] = useState(initial);
  // Three places while editing; the empty ones are dropped when the card is saved.
  const [places, setPlaces] = useState(() =>
    Array.from({ length: AD_CARD_PRODUCTS }, (_, place) => initial.productIds[place] ?? ""),
  );
  const [files, setFiles] = useState<Record<ImageField, File | null>>({
    imageUrl: null,
    logoUrl: null,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const editor = useSmartImageEditor();
  const imageUrl = useObjectUrl(files.imageUrl) || form.imageUrl;
  const logoUrl = useObjectUrl(files.logoUrl) || form.logoUrl;

  const productIds = places.filter(Boolean);
  const dirty = Boolean(
    files.imageUrl ||
    files.logoUrl ||
    JSON.stringify({ ...form, productIds }) !== JSON.stringify(initial),
  );
  const markSaved = useDashboardUnsavedChanges(dirty);

  const change = (patch: Partial<AdCardInput>) => {
    setError("");
    setForm((current) => ({ ...current, ...patch }));
  };
  const name = (page: AdCardPage) => (lang === "ar" && page.nameAr) || page.name;
  const page = pages.find((entry) => entry.type === form.linkType && entry.slug === form.linkSlug);
  const title = adCardTitle(form, lang);

  // Products of the chosen brand or collection first: they belong to the campaign.
  const productGroups = useMemo(() => {
    const options = products
      // A chosen product that was unpublished later stays visible in the list.
      .filter((product) => product.state !== "unpublished" || places.includes(product.id))
      .map((product) => ({
        id: product.id,
        label:
          ((lang === "ar" && product.titleAr) || product.title) +
          (product.state === "sold_out"
            ? ` (${t("Sold out")})`
            : product.state === "unpublished"
              ? ` (${t("Product not published")})`
              : ""),
        own: Boolean(page?.productIds.has(product.id)),
      }));
    return [
      { label: t("Products of this page"), options: options.filter((option) => option.own) },
      { label: t("Other products"), options: options.filter((option) => !option.own) },
    ].filter((group) => group.options.length);
  }, [lang, page, places, products, t]);
  const known = new Set(products.map((product) => product.id));

  const pickImage = async (file: File | undefined, field: ImageField) => {
    if (!file) return;
    const edited = await editor.editFile(file, {
      title: field === "imageUrl" ? t("Adjust the card picture") : t("Adjust the card logo"),
      preset: field === "imageUrl" ? "ad-card" : "logo",
      transparent: false,
    });
    if (!edited) return;
    setError("");
    setFiles((current) => ({ ...current, [field]: edited }));
  };

  const requestClose = () => {
    if (saving || !confirmDashboardDiscard()) return;
    markSaved();
    onClose();
  };

  const save = async () => {
    if (saving) return;
    const problem = !page
      ? "Choose a brand or collection"
      : form.isEnabled && !(form.titleAr.trim() || form.titleEn.trim())
        ? "Write the phrase before turning the card on."
        : form.isEnabled && !imageUrl
          ? "Add a picture before turning the card on."
          : form.startsAt && form.endsAt && Date.parse(form.endsAt) <= Date.parse(form.startsAt)
            ? "The end date must be after the start date."
            : "";
    setError(problem);
    if (problem) return;
    setSaving(true);
    try {
      let input = form;
      for (const field of ["imageUrl", "logoUrl"] as const) {
        const file = files[field];
        if (!file) continue;
        input = { ...input, [field]: await uploadAdCardImage(file, field) };
        // Kept in the form, so a retry after a failed save uploads nothing twice.
        setForm(input);
        setFiles((current) => ({ ...current, [field]: null }));
      }
      const saved = await saveAdCard(card?.id ?? null, {
        ...input,
        productIds: productIds.filter((id) => known.has(id)),
      });
      markSaved();
      toast.success(t("Card saved."));
      onSaved(saved);
    } catch (cause) {
      const message = t(cause instanceof Error ? cause.message : "Saving the ad card failed");
      setError(message);
      if (cause instanceof SectionBannerVerificationRequiredError) {
        toast.error(message);
        window.location.assign("/dashboard/login?mode=mfa");
      }
    } finally {
      setSaving(false);
    }
  };

  const imageButton = (field: ImageField, label: string, action: string) => (
    <label className="dashboard-button min-h-11 cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring">
      <ImagePlus className="size-4" aria-hidden="true" />
      <span aria-hidden="true">{action}</span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="sr-only"
        aria-label={label}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          void pickImage(file, field);
        }}
      />
    </label>
  );

  return (
    <DashboardModal
      title={card ? "Edit card" : "New card"}
      subtitle="The brand or collection, the phrase and the picture are required to turn it on."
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
            hint={t("When it is off, the whole card disappears and leaves no gap.")}
            checked={form.isEnabled}
            onChange={(isEnabled) => change({ isEnabled })}
          />

          <Field
            label={t("Place on the home page")}
            hint={t("From the top of the page to its end.")}
          >
            <select
              className="sc-sf-input min-h-11"
              value={form.placement}
              onChange={(event) => change({ placement: event.target.value as AdCardPlacement })}
            >
              {AD_CARD_PLACEMENTS.map((placement) => (
                <option key={placement} value={placement}>
                  {t(AD_CARD_PLACE[placement])}
                </option>
              ))}
            </select>
          </Field>

          <div className="space-y-3">
            <div className="sc-sf-label">{t("This is how it will look")}</div>
            <div className="ad-card !mt-0 !mb-3 max-w-[358px]" data-ad-card-preview>
              <div className="ad-card-header">
                <AdCardHeading
                  title={title || t("The phrase of the card")}
                  logoUrl={logoUrl || page?.logoUrl || ""}
                  linkType={form.linkType}
                  linkSlug={form.linkSlug}
                  linkName={page?.name ?? ""}
                />
              </div>
              {imageUrl ? (
                <div className="ad-card-picture !static !min-h-0">
                  <img src={imageUrl} alt="" className="!static !aspect-[2]" />
                </div>
              ) : (
                <div className="grid aspect-[2] place-items-center bg-muted text-[13px] text-muted-foreground">
                  {t("No image yet")}
                </div>
              )}
              <p className="m-0 px-3.5 py-3 text-[13px] text-muted-foreground">
                {t("The three products come here.")}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {imageButton(
                "imageUrl",
                t("Card picture"),
                imageUrl ? t("Change the image") : t("Add an image"),
              )}
              <span className="text-[13px] text-muted-foreground">
                {t("Best size")} <bdi dir="ltr">1600 × 800</bdi>
              </span>
            </div>
            {files.imageUrl ? (
              <ImageOptimizationPreview
                files={[files.imageUrl]}
                resolution={AD_CARD_RESOLUTION.imageUrl}
                title={t("Card picture compression preview")}
                compact
              />
            ) : null}
          </div>

          <Field
            label={t("Opens this brand or collection")}
            hint={
              form.linkSlug && !page
                ? t("This brand or collection no longer exists. Choose another one.")
                : page && !page.onStore
                  ? t("This page is hidden on the store, so the card will not show yet.")
                  : undefined
            }
          >
            <select
              className="sc-sf-input min-h-11"
              value={page ? `${page.type}:${page.slug}` : ""}
              onChange={(event) => {
                const [linkType, ...slug] = event.target.value.split(":");
                change({ linkType: linkType as AdCardLinkType, linkSlug: slug.join(":") });
              }}
            >
              <option value="" disabled>
                {t("Choose a brand or collection")}
              </option>
              {(["brand", "collection"] as const).map((type) => (
                <optgroup key={type} label={type === "brand" ? t("Brands") : t("Collections")}>
                  {pages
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

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("Phrase in Arabic")}>
              <input
                dir="rtl"
                className="sc-sf-input min-h-11"
                maxLength={80}
                value={form.titleAr}
                onChange={(event) => change({ titleAr: event.target.value })}
              />
            </Field>
            <Field label={t("Phrase in English")}>
              <input
                dir="ltr"
                className="sc-sf-input min-h-11"
                maxLength={80}
                value={form.titleEn}
                onChange={(event) => change({ titleEn: event.target.value })}
              />
            </Field>
          </div>
          <p className="!mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
            {t("With one language only, the same phrase is shown in both.")}
          </p>

          <div className="space-y-3">
            <div className="sc-sf-label">{t("The three products")}</div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              {t(
                "Leave a place on Automatic, and an in-stock product of the same brand or collection fills it. The same happens when a product you chose sells out.",
              )}
            </p>
            {places.map((value, place) => (
              <Field key={place} label={`${t("Product")} ${place + 1}`}>
                <select
                  className="sc-sf-input min-h-11"
                  value={value}
                  onChange={(event) => {
                    const id = event.target.value;
                    setError("");
                    setPlaces((current) =>
                      current.map((entry, index) => (index === place ? id : entry)),
                    );
                  }}
                >
                  <option value="">{t("Automatic")}</option>
                  {productGroups.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.options
                        .filter((option) => option.id === value || !places.includes(option.id))
                        .map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                  {value && !known.has(value) ? (
                    <option value={value}>{t("Archived product")}</option>
                  ) : null}
                </select>
              </Field>
            ))}
          </div>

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
            <div className="sc-sf-label">{t("Logo (optional)")}</div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              {t("Without it, a brand card shows the logo of the brand.")}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {imageButton(
                "logoUrl",
                t("Card logo"),
                logoUrl ? t("Change the logo") : t("Add a logo"),
              )}
              {logoUrl ? (
                <button
                  type="button"
                  className="dashboard-button min-h-11"
                  onClick={() => {
                    setFiles((current) => ({ ...current, logoUrl: null }));
                    change({ logoUrl: "" });
                  }}
                >
                  {t("Remove the logo")}
                </button>
              ) : null}
            </div>
            {files.logoUrl ? (
              <ImageOptimizationPreview
                files={[files.logoUrl]}
                resolution={AD_CARD_RESOLUTION.logoUrl}
                title={t("Card logo compression preview")}
                compact
              />
            ) : null}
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
