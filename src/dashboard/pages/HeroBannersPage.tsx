import "@/dashboard/styles/storefront.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { formatDateTime } from "@/dashboard/lib/format";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { HeroVisualEditor } from "@/dashboard/components/HeroVisualEditor";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  ChevronDown,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  Save,
  Smartphone,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { heroIsArtworkOnly } from "@/lib/heroDesign";
import { safeStoreHref } from "@/lib/safeUrl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import {
  createDashboardHeroSlide,
  DashboardHeroVerificationRequiredError,
  DEFAULT_HERO_VISUAL_CONFIG,
  deleteDashboardHeroSlide,
  ensureDashboardHeroSessionReady,
  getHeroScheduleState,
  listDashboardHeroLinkOptions,
  listDashboardHeroMedia,
  listDashboardHeroSlides,
  reorderDashboardHeroSlides,
  updateDashboardHeroSlide,
  uploadDashboardHeroImage,
  type DashboardHeroImageOptimization,
  type DashboardHeroInput,
  type DashboardHeroLinkOption,
  type DashboardHeroMediaAsset,
  type DashboardHeroSlide,
  type HeroAlignment,
  type HeroButtonStyle,
  type HeroImageTarget,
  type HeroTargetType,
  type HeroVisualConfig,
} from "@/dashboard/data/hero";

const EMPTY_FORM: DashboardHeroInput = {
  titleEn: "",
  titleAr: "",
  subtitleEn: "",
  subtitleAr: "",
  eyebrowEn: "",
  eyebrowAr: "",
  imageUrl: "",
  mobileImageUrl: "",
  imageAltEn: "",
  imageAltAr: "",
  mobileImageAltEn: "",
  mobileImageAltAr: "",
  buttonLabelEn: "",
  buttonLabelAr: "",
  targetType: "none",
  targetValue: "",
  secondaryButtonLabelEn: "",
  secondaryButtonLabelAr: "",
  secondaryTargetType: "none",
  secondaryTargetValue: "",
  isPublished: false,
  startsAt: "",
  endsAt: "",
  contentAlignment: "start",
  overlayOpacity: 20,
  buttonStyle: "primary",
  secondaryButtonStyle: "secondary",
  contentTheme: "light",
  openInNewTab: false,
  secondaryOpenInNewTab: false,
  visualConfig: { ...DEFAULT_HERO_VISUAL_CONFIG },
};

function toLocalInputValue(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function fromSlide(slide: DashboardHeroSlide): DashboardHeroInput {
  return {
    titleEn: slide.titleEn,
    titleAr: slide.titleAr,
    subtitleEn: slide.subtitleEn,
    subtitleAr: slide.subtitleAr,
    eyebrowEn: slide.eyebrowEn,
    eyebrowAr: slide.eyebrowAr,
    imageUrl: slide.imageUrl,
    mobileImageUrl: slide.mobileImageUrl,
    imageAltEn: slide.imageAltEn,
    imageAltAr: slide.imageAltAr,
    mobileImageAltEn: slide.mobileImageAltEn,
    mobileImageAltAr: slide.mobileImageAltAr,
    buttonLabelEn: slide.buttonLabelEn,
    buttonLabelAr: slide.buttonLabelAr,
    targetType: slide.targetType,
    targetValue: slide.targetValue,
    secondaryButtonLabelEn: slide.secondaryButtonLabelEn,
    secondaryButtonLabelAr: slide.secondaryButtonLabelAr,
    secondaryTargetType: slide.secondaryTargetType,
    secondaryTargetValue: slide.secondaryTargetValue,
    isPublished: slide.isPublished,
    startsAt: toLocalInputValue(slide.startsAt),
    endsAt: toLocalInputValue(slide.endsAt),
    contentAlignment: slide.contentAlignment,
    overlayOpacity: slide.overlayOpacity,
    buttonStyle: slide.buttonStyle,
    secondaryButtonStyle: slide.secondaryButtonStyle,
    contentTheme: slide.contentTheme,
    openInNewTab: slide.openInNewTab,
    secondaryOpenInNewTab: slide.secondaryOpenInNewTab,
    visualConfig: { ...slide.visualConfig },
  };
}

function statusBadge(slide: DashboardHeroSlide) {
  const state = getHeroScheduleState(slide);
  if (state === "live") return { label: "Live", tone: "success" };
  if (state === "scheduled") return { label: "Scheduled", tone: "info" };
  if (state === "expired") return { label: "Expired", tone: "warning" };
  return { label: "Draft", tone: undefined };
}

// Schedule states have no shared Arabic translation yet, so name them here.
const STATUS_AR: Record<string, string> = {
  Live: "منشور",
  Scheduled: "مجدول",
  Expired: "منتهي",
  Draft: "مسودة",
};

function statusText(label: string, lang: string, t: (key: string) => string) {
  return lang === "ar" ? (STATUS_AR[label] ?? t(label)) : t(label);
}

function targetHref(form: DashboardHeroInput) {
  if (form.targetType === "product" && form.targetValue) return `/product/${form.targetValue}`;
  if (form.targetType === "collection" && form.targetValue)
    return `/collections/${form.targetValue}`;
  if (form.targetType === "url" && form.targetValue) return form.targetValue;
  return "";
}

function secondaryTargetHref(form: DashboardHeroInput) {
  if (form.secondaryTargetType === "product" && form.secondaryTargetValue)
    return `/product/${form.secondaryTargetValue}`;
  if (form.secondaryTargetType === "collection" && form.secondaryTargetValue)
    return `/collections/${form.secondaryTargetValue}`;
  if (form.secondaryTargetType === "url" && form.secondaryTargetValue)
    return form.secondaryTargetValue;
  return "";
}

function isSafeHeroCustomUrl(value: string) {
  const href = safeStoreHref(value);
  return href !== null && !href.startsWith("#");
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function formatImageDimensions(info: DashboardHeroImageOptimization["source"]) {
  return info.width && info.height ? `${info.width} × ${info.height}px` : "Dimensions preserved";
}

function imageFormatLabel(mimeType: string) {
  return mimeType.replace("image/", "").replace("svg+xml", "SVG").toUpperCase();
}

function MediaLibraryModal({
  assets,
  onSelect,
  onClose,
}: {
  assets: DashboardHeroMediaAsset[];
  onSelect: (asset: DashboardHeroMediaAsset) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-950/50 p-4">
      <div role="dialog" aria-modal="true" aria-label={t("Hero media library")} className="max-h-[86vh] w-full max-w-4xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="sc-sf-dialog-title">{t("Hero media library")}</div>
            <div className="sc-sf-dialog-text">
              {t("Media storage")}: <span className="tabular-nums">{assets.length}</span>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={t("Close")}
            className="sc-sf-icon-button"
          >
            <X />
          </button>
        </div>
        <div className="max-h-[68vh] overflow-y-auto p-5">
          {assets.length ? (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {assets.map((asset) => (
                <button
                  key={asset.id}
                  onClick={() => onSelect(asset)}
                  className="overflow-hidden rounded-lg border border-border bg-card text-start transition hover:border-primary focus-visible:border-primary"
                >
                  <div className="aspect-[4/3] bg-slate-50">
                    <img
                      src={asset.url}
                      alt={asset.altText || asset.fileName}
                      className="size-full object-cover"
                    />
                  </div>
                  <div className="p-3">
                    <div className="truncate text-[13px] font-medium text-foreground" dir="ltr">
                      {asset.fileName}
                    </div>
                    <div className="mt-1 text-xs tabular-nums text-muted-foreground">
                      {asset.sizeBytes
                        ? `${(asset.sizeBytes / 1024 / 1024).toFixed(2)} MB`
                        : t("Stored media")}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-16 text-center text-sm text-muted-foreground">
              {t("No hero images uploaded yet.")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function HeroBannersPage() {
  const { t, lang } = useLanguage();
  const [slides, setSlides] = useState<DashboardHeroSlide[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<DashboardHeroInput>(EMPTY_FORM);
  const [language, setLanguage] = useState<"en" | "ar">("en");
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");
  const [products, setProducts] = useState<DashboardHeroLinkOption[]>([]);
  const [collections, setCollections] = useState<DashboardHeroLinkOption[]>([]);
  const [media, setMedia] = useState<DashboardHeroMediaAsset[]>([]);
  const [mediaTarget, setMediaTarget] = useState<"desktop" | "mobile" | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const actionLock = useRef(false);
  const loadVersion = useRef(0);
  const [uploading, setUploading] = useState<HeroImageTarget | null>(null);
  const [pendingHeroImages, setPendingHeroImages] = useState<
    Partial<Record<HeroImageTarget, File>>
  >({});
  const [pendingPreviewUrls, setPendingPreviewUrls] = useState<
    Partial<Record<HeroImageTarget, string>>
  >({});
  const [lastOptimizations, setLastOptimizations] = useState<
    Partial<Record<HeroImageTarget, DashboardHeroImageOptimization>>
  >({});
  const desktopFileRef = useRef<HTMLInputElement>(null);
  const mobileFileRef = useRef<HTMLInputElement>(null);
  const imageEditor = useSmartImageEditor();
  const formRef = useRef(form);

  useEffect(() => {
    formRef.current = form;
  }, [form]);

  const clearPendingHeroImages = useCallback((target?: HeroImageTarget) => {
    setPendingHeroImages((current) => {
      if (!target) return {};
      if (!current[target]) return current;
      const next = { ...current };
      delete next[target];
      return next;
    });
  }, []);

  const handleHeroActionError = useCallback((cause: unknown, fallback: string) => {
    if (cause instanceof DashboardHeroVerificationRequiredError) {
      toast.error(cause.message);
      window.location.assign("/dashboard/login?mode=mfa");
      return;
    }
    toast.error(cause instanceof Error ? cause.message : fallback);
  }, []);

  const selected = useMemo(
    () => slides.find((slide) => slide.id === selectedId) ?? null,
    [selectedId, slides],
  );

  const load = useCallback(async () => {
    const request = ++loadVersion.current;
    setLoading(true);
    setLoadError("");
    try {
      await ensureDashboardHeroSessionReady();
      const [nextSlides, links, nextMedia] = await Promise.all([
        listDashboardHeroSlides(),
        listDashboardHeroLinkOptions(),
        listDashboardHeroMedia(),
      ]);
      if (request !== loadVersion.current) return;
      setSlides(nextSlides);
      setProducts(links.products);
      setCollections(links.collections);
      setMedia(nextMedia);
      setSelectedId((current) => {
        if (current && nextSlides.some((slide) => slide.id === current)) return current;
        return nextSlides[0]?.id ?? null;
      });
      if (!nextSlides.length) setForm(EMPTY_FORM);
    } catch (cause) {
      if (request !== loadVersion.current) return;
      setLoadError(cause instanceof Error ? cause.message : "Unable to load hero banners.");
      handleHeroActionError(cause, "Unable to load hero banners.");
    } finally {
      if (request === loadVersion.current) setLoading(false);
    }
  }, [handleHeroActionError]);

  useEffect(() => {
    void load();
    return () => { loadVersion.current += 1; };
  }, [load]);

  useEffect(() => {
    if (selected) setForm(fromSlide(selected));
  }, [selected]);

  useEffect(() => {
    setLastOptimizations({});
  }, [selectedId]);

  useEffect(() => {
    const next: Partial<Record<HeroImageTarget, string>> = {};
    for (const target of ["desktop", "mobile"] as const) {
      const file = pendingHeroImages[target];
      if (file) next[target] = URL.createObjectURL(file);
    }
    setPendingPreviewUrls(next);
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url);
    };
  }, [pendingHeroImages]);

  const formDirty = useMemo(() => {
    if (!selected) return JSON.stringify(form) !== JSON.stringify(EMPTY_FORM);
    return JSON.stringify(form) !== JSON.stringify(fromSlide(selected));
  }, [form, selected]);
  const hasPendingHeroImages = Boolean(pendingHeroImages.desktop || pendingHeroImages.mobile);
  const dirty = formDirty || hasPendingHeroImages;
  useDashboardUnsavedChanges(dirty);
  const busy = loading || saving || uploading !== null || imageEditor.isEditing;

  const previewForm = useMemo<DashboardHeroInput>(
    () => ({
      ...form,
      imageUrl: pendingPreviewUrls.desktop || form.imageUrl,
      mobileImageUrl: pendingPreviewUrls.mobile || form.mobileImageUrl,
    }),
    [form, pendingPreviewUrls.desktop, pendingPreviewUrls.mobile],
  );

  const handleVisualEditorChange = useCallback((next: DashboardHeroInput) => {
    if (actionLock.current) return;
    setForm((current) => ({
      ...next,
      imageUrl: current.imageUrl,
      mobileImageUrl: current.mobileImageUrl,
    }));
  }, []);

  useEffect(() => {
    if (!dirty) return;
    const protect = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [dirty]);

  const newSlide = () => {
    if (busy || actionLock.current) {
      toast.info("Wait for the current Hero action to finish first.");
      return;
    }
    if (dirty && !window.confirm(localizeMessage("Discard unsaved Hero changes?"))) return;
    clearPendingHeroImages();
    setSelectedId(null);
    setForm(EMPTY_FORM);
    setLastOptimizations({});
    setLanguage("en");
  };

  const refresh = async () => {
    if (busy || actionLock.current) {
      toast.info("Wait for the current Hero action to finish first.");
      return;
    }
    if (dirty && !window.confirm(localizeMessage("Refresh and discard unsaved Hero changes?")))
      return;
    clearPendingHeroImages();
    setLastOptimizations({});
    await load();
  };

  const save = async () => {
    if (actionLock.current || saving || loading || imageEditor.isEditing) return;
    if (uploading !== null) {
      toast.info("Wait for the image upload to finish before saving.");
      return;
    }
    if (hasPendingHeroImages) {
      toast.error("Upload or cancel the pending Hero image before saving the slide.");
      return;
    }
    if (form.isPublished && !form.imageUrl.trim()) {
      toast.error("Upload a desktop image before publishing.");
      return;
    }
    if (form.startsAt && form.endsAt && new Date(form.endsAt) <= new Date(form.startsAt)) {
      toast.error("End time must be after start time.");
      return;
    }

    const primaryLabel = form.buttonLabelEn.trim() || form.buttonLabelAr.trim();
    if (form.targetType !== "none" && !form.targetValue.trim()) {
      toast.error("Choose a destination for the primary button.");
      return;
    }
    if (
      form.targetType === "url" &&
      form.targetValue.trim() &&
      !isSafeHeroCustomUrl(form.targetValue)
    ) {
      toast.error("Primary custom URL must be an internal /path or an HTTP(S) URL.");
      return;
    }
    if (form.isPublished && primaryLabel && form.targetType === "none") {
      toast.error("Choose a destination before publishing the primary button.");
      return;
    }
    if (
      form.isPublished &&
      form.targetType !== "none" &&
      !primaryLabel &&
      !heroIsArtworkOnly(form)
    ) {
      toast.error("Add a primary button label before publishing.");
      return;
    }

    const secondaryLabel = form.secondaryButtonLabelEn.trim() || form.secondaryButtonLabelAr.trim();
    if (form.secondaryTargetType !== "none" && !form.secondaryTargetValue.trim()) {
      toast.error("Choose a destination for the secondary button.");
      return;
    }
    if (
      form.secondaryTargetType === "url" &&
      form.secondaryTargetValue.trim() &&
      !isSafeHeroCustomUrl(form.secondaryTargetValue)
    ) {
      toast.error("Secondary custom URL must be an internal /path or an HTTP(S) URL.");
      return;
    }
    if (form.isPublished && secondaryLabel && form.secondaryTargetType === "none") {
      toast.error("Choose a destination before publishing the secondary button.");
      return;
    }
    if (form.isPublished && form.secondaryTargetType !== "none" && !secondaryLabel) {
      toast.error("Add a secondary button label before publishing.");
      return;
    }

    actionLock.current = true;
    setSaving(true);
    try {
      const saved = selectedId
        ? await updateDashboardHeroSlide(selectedId, form)
        : await createDashboardHeroSlide(form);
      if (!saved) throw new Error("Hero save returned no record.");
      toast.success(selectedId ? "Hero slide saved." : "Hero slide created.");
      await load();
      setSelectedId(saved.id);
      setForm(fromSlide(saved));
    } catch (cause) {
      handleHeroActionError(cause, "Hero save failed.");
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  const duplicate = async () => {
    if (!selected) return;
    if (busy || actionLock.current) {
      toast.info("Wait for the current Hero action to finish first.");
      return;
    }
    if (dirty) {
      toast.info("Save or discard unsaved Hero changes before duplicating.");
      return;
    }
    actionLock.current = true;
    setSaving(true);
    try {
      const copy = await createDashboardHeroSlide({
        ...fromSlide(selected),
        titleEn: selected.titleEn ? `${selected.titleEn} Copy` : "Hero Copy",
        isPublished: false,
        startsAt: "",
        endsAt: "",
      });
      if (!copy) throw new Error("Hero duplicate returned no record.");
      await load();
      clearPendingHeroImages();
      setSelectedId(copy.id);
      setForm(fromSlide(copy));
      toast.success("Hero duplicated as draft.");
    } catch (cause) {
      handleHeroActionError(cause, "Duplicate failed.");
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!selected) return;
    if (busy || actionLock.current) {
      toast.info("Wait for the current Hero action to finish first.");
      return;
    }
    const message = dirty
      ? "Delete this Hero slide? Unsaved changes will be discarded. Uploaded media stays in Media Library."
      : "Delete this Hero slide? Uploaded media stays in Media Library.";
    if (!window.confirm(localizeMessage(message))) return;
    actionLock.current = true;
    setSaving(true);
    try {
      await deleteDashboardHeroSlide(selected.id);
      clearPendingHeroImages();
      setLastOptimizations({});
      toast.success("Hero slide deleted.");
      await load();
    } catch (cause) {
      handleHeroActionError(cause, "Delete failed.");
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  const move = async (direction: -1 | 1) => {
    if (!selected) return;
    if (busy || actionLock.current) {
      toast.info("Wait for the current Hero action to finish first.");
      return;
    }
    if (dirty) {
      toast.info("Save or discard unsaved Hero changes before reordering slides.");
      return;
    }
    const ordered = [...slides].sort((a, b) => a.sortOrder - b.sortOrder);
    const index = ordered.findIndex((slide) => slide.id === selected.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ordered.length) return;
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    const next = ordered.map((slide, sortOrder) => ({ ...slide, sortOrder }));
    actionLock.current = true;
    setSaving(true);
    setSlides(next);
    try {
      await reorderDashboardHeroSlides(
        next.map((slide) => ({ id: slide.id, sortOrder: slide.sortOrder })),
      );
      toast.success("Hero order saved.");
    } catch (cause) {
      handleHeroActionError(cause, "Reorder failed.");
      await load();
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  const upload = async (file: File | undefined, target: HeroImageTarget) => {
    if (!file || uploading !== null || saving || loading || actionLock.current) return;
    let completed = false;
    actionLock.current = true;
    setUploading(target);
    try {
      const alt =
        target === "desktop"
          ? language === "ar"
            ? form.imageAltAr
            : form.imageAltEn
          : language === "ar"
            ? form.mobileImageAltAr
            : form.mobileImageAltEn;
      const result = await uploadDashboardHeroImage(file, alt, target);
      const { asset, optimization } = result;
      setMedia((current) => [asset, ...current.filter((item) => item.id !== asset.id)]);
      setLastOptimizations((current) => ({ ...current, [target]: optimization }));
      const currentForm = formRef.current;
      const nextForm: DashboardHeroInput =
        target === "desktop"
          ? {
              ...currentForm,
              imageUrl: asset.url,
              // A brand-new image-only hero should not silently remain a Draft.
              // Preserve an existing slide's explicit publish state when replacing artwork.
              isPublished: currentForm.imageUrl.trim() ? currentForm.isPublished : true,
            }
          : {
              ...currentForm,
              mobileImageUrl: asset.url,
              // The storefront requires image_url. If this is the first Hero artwork,
              // promote the mobile upload as the desktop fallback too.
              imageUrl: currentForm.imageUrl.trim() ? currentForm.imageUrl : asset.url,
              isPublished: currentForm.imageUrl.trim() ? currentForm.isPublished : true,
            };
      setForm(nextForm);

      const canAutoPersist =
        selectedId !== null &&
        selected !== null &&
        JSON.stringify(currentForm) === JSON.stringify(fromSlide(selected));
      let persisted = false;
      let persistenceFailed = false;
      if (selectedId && canAutoPersist) {
        try {
          const saved = await updateDashboardHeroSlide(selectedId, nextForm);
          if (!saved) throw new Error("Hero image save returned no record.");
          setSlides((current) => current.map((slide) => (slide.id === saved.id ? saved : slide)));
          setForm(fromSlide(saved));
          persisted = true;
        } catch (cause) {
          persistenceFailed = true;
          handleHeroActionError(cause, "Image uploaded, but saving the Hero slide failed.");
        }
      }

      completed = true;
      if (!persistenceFailed) {
        const summary =
          optimization.mode === "webp"
            ? `${target === "desktop" ? "Desktop" : "Mobile"} hero optimized to WebP · ${formatBytes(optimization.source.bytes)} → ${formatBytes(optimization.output.bytes)}.`
            : `${target === "desktop" ? "Desktop" : "Mobile"} hero uploaded in its original format. ${optimization.note}`;

        toast.success(
          persisted
            ? `${summary} Hero slide saved.`
            : `${summary} ${selectedId ? "Save the slide to publish this image." : "Create the slide to publish this image."}`,
        );
      }
    } catch (cause) {
      handleHeroActionError(cause, "Image upload failed.");
    } finally {
      actionLock.current = false;
      setUploading(null);
      if (desktopFileRef.current) desktopFileRef.current.value = "";
      if (mobileFileRef.current) mobileFileRef.current.value = "";
      if (completed) clearPendingHeroImages(target);
    }
  };

  const editHeroFile = async (file: File, target: HeroImageTarget) => {
    if (busy || actionLock.current) return;
    setPreviewMode(target);
    if (["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
      const edited = await imageEditor.editFile(file, {
        title: target === "desktop" ? "Adjust desktop hero" : "Adjust mobile hero",
        preset: target === "desktop" ? "hero-desktop" : "hero-mobile",
        transparent: true,
        defaultFit: "cover",
      });
      if (!edited) return;
      setPendingHeroImages((current) => ({ ...current, [target]: edited }));
      return;
    }
    await upload(file, target);
  };

  const adjustExistingHero = async (target: HeroImageTarget, url: string) => {
    if (!url || busy || actionLock.current) return;
    setPreviewMode(target);
    const edited = await imageEditor.editUrl(url, {
      title: target === "desktop" ? "Adjust existing desktop hero" : "Adjust existing mobile hero",
      preset: target === "desktop" ? "hero-desktop" : "hero-mobile",
      transparent: true,
      defaultFit: "cover",
    });
    if (!edited) return;
    setPendingHeroImages((current) => ({ ...current, [target]: edited }));
  };

  const chooseMedia = (asset: DashboardHeroMediaAsset) => {
    if (!mediaTarget || busy || actionLock.current) return;
    const target = mediaTarget;
    setPreviewMode(target);
    clearPendingHeroImages(target);
    setForm((current) =>
      target === "desktop"
        ? {
            ...current,
            imageUrl: asset.url,
            // Match direct uploads: first-time desktop artwork is ready to publish on Save.
            isPublished: current.imageUrl.trim() ? current.isPublished : true,
          }
        : {
            ...current,
            mobileImageUrl: asset.url,
            imageUrl: current.imageUrl.trim() ? current.imageUrl : asset.url,
            isPublished: current.imageUrl.trim() ? current.isPublished : true,
          },
    );
    setLastOptimizations((current) => ({ ...current, [target]: undefined }));
    setMediaTarget(null);
  };

  const activePreviewTarget: HeroImageTarget = previewMode;
  const activePreviewUrl =
    previewMode === "desktop" ? form.imageUrl : form.mobileImageUrl || form.imageUrl;
  const activePendingHeroImage = pendingHeroImages[activePreviewTarget];

  const linkOptions =
    form.targetType === "product" ? products : form.targetType === "collection" ? collections : [];
  const secondaryLinkOptions =
    form.secondaryTargetType === "product"
      ? products
      : form.secondaryTargetType === "collection"
        ? collections
        : [];

  const liveCount = slides.filter((slide) => getHeroScheduleState(slide) === "live").length;
  const scheduledCount = slides.filter(
    (slide) => getHeroScheduleState(slide) === "scheduled",
  ).length;
  const editorMode = selected ? "edit" : "create";
  const editorTitle = selected
    ? (lang === "ar"
        ? selected.titleAr || selected.titleEn
        : selected.titleEn || selected.titleAr) ||
      (lang === "ar" ? "شريحة بدون عنوان" : "Untitled hero")
    : lang === "ar"
      ? "إنشاء شريحة"
      : "Create hero slide";
  const editorSubtitle = selected
    ? lang === "ar"
      ? `آخر تحديث ${formatDateTime(selected.updatedAt, lang)}`
      : `Last updated ${formatDateTime(selected.updatedAt, lang)}`
    : lang === "ar"
      ? "مسودة جديدة. تبقى التغييرات هنا حتى تنشئ الشريحة."
      : "New draft. Changes stay here until you create the slide.";

  if (loading && !slides.length) {
    return (
      <div className="sc-sf">
        <div role="status" aria-busy="true" aria-label={lang === "ar" ? "جارٍ تحميل الشرائح" : "Loading slides"} className="grid min-h-[480px] place-items-center rounded-xl border border-border bg-card">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  return (
    <div className="sc-sf">
      {imageEditor.dialog}
      {loadError ? (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="min-w-0 flex-1 break-words">
            <p className="font-semibold">{lang === "ar" ? "تعذّر تحميل الشرائح. أعد المحاولة قبل إجراء تغييرات." : "Slides could not be loaded. Retry before making changes."}</p>
            <p className="mt-1 text-xs">{loadError}</p>
          </div>
          <button type="button" disabled={busy} onClick={() => void refresh()} className="min-h-10 rounded-lg border border-current px-3 disabled:opacity-50">{t("Retry")}</button>
        </div>
      ) : null}
      <fieldset disabled={loading || saving || uploading !== null || Boolean(loadError)} aria-busy={loading || saving || uploading !== null} className="m-0 min-w-0 border-0 p-0">
      <PageHeader
        eyebrow="Store content / CMS"
        title="Hero banners"
        description={lang === "ar" ? "بنرات الواجهة الرئيسية، مواعيد عرضها وروابطها وصورها باللغتين. تتبدّل الشرائح المنشورة تلقائيًا كل 5 ثوانٍ حسب ترتيبها." : "Hero banners, their schedule, links and images in both languages. Published slides rotate every 5 seconds, in this order."}
      >
        <button
          onClick={() => window.open("/", "_blank", "noopener,noreferrer")}
          className="dashboard-button"
        >
          <ExternalLink className="size-3.5" /> {t("View storefront")}
        </button>
        <button
          onClick={() => void refresh()}
          disabled={busy}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> {t("Refresh")}
        </button>
        <button
          onClick={newSlide}
          disabled={busy}
          className="dashboard-button dashboard-button-primary"
        >
          <Plus className="size-4" /> {t("New slide")}
        </button>
      </PageHeader>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="sc-sf-panel self-start">
          <div className="sc-sf-panel-head">
            <div className="min-w-0">
              <div className="sc-sf-panel-title">
                {t("Slides")}
                <span className="sc-list-tab-count">{slides.length}</span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5" aria-label={lang === "ar" ? "حالة الشرائح" : "Slide status"}>
                <span className="sc-sf-pill" data-tone="success">
                  {statusText("Live", lang, t)} <span className="tabular-nums">{liveCount}</span>
                </span>
                <span className="sc-sf-pill" data-tone="info">
                  {statusText("Scheduled", lang, t)} <span className="tabular-nums">{scheduledCount}</span>
                </span>
                <span className="sc-sf-pill" title={t("Media assets")}>
                  {lang === "ar" ? "صور المكتبة" : "Library images"} <span className="tabular-nums">{media.length}</span>
                </span>
              </div>
            </div>
            <button
              onClick={newSlide}
              aria-label={t("New slide")}
              title={t("New slide")}
              className="sc-sf-icon-button"
            >
              <Plus />
            </button>
          </div>
          <div className="flex gap-2 overflow-x-auto p-2.5 sm:p-3 xl:block xl:max-h-[760px] xl:overflow-y-auto xl:p-0">
            {slides.map((slide, index) => {
              const badge = statusBadge(slide);
              return (
                <button
                  key={slide.id}
                  onClick={() => {
                    if (busy || actionLock.current) {
                      toast.info("Wait for the current Hero action to finish first.");
                      return;
                    }
                      if (
                        dirty &&
                        !window.confirm(localizeMessage("Discard unsaved Hero changes?"))
                      )
                        return;
                    clearPendingHeroImages();
                    setLastOptimizations({});
                    setSelectedId(slide.id);
                    setForm(fromSlide(slide));
                  }}
                  aria-current={selectedId === slide.id ? "true" : undefined}
                  className={`sc-sf-slide grid w-full min-w-[196px] grid-cols-[52px_1fr] gap-2.5 border p-2.5 text-start transition sm:min-w-[230px] sm:grid-cols-[64px_1fr] sm:gap-3 sm:p-3 xl:min-w-0 xl:border-x-0 xl:border-b-0 xl:first:border-t-0 ${selectedId === slide.id ? "is-selected" : "border-border bg-card hover:bg-muted/50"}`}
                >
                  <div className="grid h-12 w-[52px] place-items-center overflow-hidden rounded-md border border-border bg-muted sm:h-14 sm:w-16">
                    {slide.imageUrl ? (
                      <img src={slide.imageUrl} alt="" className="size-full object-cover" />
                    ) : (
                      <ImageIcon className="size-5 text-slate-300" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold text-foreground">
                        {(lang === "ar"
                          ? slide.titleAr || slide.titleEn
                          : slide.titleEn || slide.titleAr) ||
                          (lang === "ar" ? `شريحة ${index + 1}` : `Slide ${index + 1}`)}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <span className="sc-sf-pill" data-tone={badge.tone}>
                        {statusText(badge.label, lang, t)}
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground">#{index + 1}</span>
                    </div>
                  </div>
                </button>
              );
            })}
            {!slides.length ? (
              <div className="min-w-full px-5 py-10 text-center">
                <div className="sc-sf-empty-title">{t("No hero slides yet.")}</div>
                <p className="sc-sf-empty-text">
                  {lang === "ar"
                    ? "أنشئ أول شريحة: صورة للكمبيوتر وأخرى للجوال، عنوان وزر."
                    : "Create the first slide: a desktop and a mobile image, a title and a button."}
                </p>
              </div>
            ) : null}
          </div>
        </aside>

        <div className="flex flex-col gap-4">
          <section className="order-1 rounded-xl border border-slate-200 bg-white p-3.5 sm:rounded-2xl sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="sc-sf-pill" data-tone={editorMode === "edit" ? undefined : "warning"}>
                    {editorMode === "edit" ? t("Editing slide") : t("New slide")}
                  </span>
                  {selected ? (
                    <span className="sc-sf-pill" data-tone={statusBadge(selected).tone}>
                      {statusText(statusBadge(selected).label, lang, t)}
                    </span>
                  ) : null}
                </div>
                <h2 className="truncate text-[17px] font-semibold text-foreground">
                  {editorTitle}
                </h2>
                <p className="mt-1 text-xs text-muted-foreground">{editorSubtitle}</p>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                {selected ? (
                  <>
                    <button
                      aria-label={t("Move slide up")}
                      onClick={() => void move(-1)}
                      disabled={busy || dirty}
                      title={t("Move slide up")}
                      className="dashboard-button justify-center px-2.5"
                    >
                      <ArrowUp className="size-4" />
                    </button>
                    <button
                      aria-label={t("Move slide down")}
                      onClick={() => void move(1)}
                      disabled={busy || dirty}
                      title={t("Move slide down")}
                      className="dashboard-button justify-center px-2.5"
                    >
                      <ArrowDown className="size-4" />
                    </button>
                    <button
                      onClick={() => void duplicate()}
                      disabled={busy || dirty}
                      className="dashboard-button justify-center"
                    >
                      <Copy className="size-3.5" /> {t("Duplicate")}
                    </button>
                    <button
                      onClick={() => void remove()}
                      disabled={busy}
                      className="dashboard-button justify-center text-destructive"
                    >
                      <Trash2 className="size-3.5" /> {t("Delete")}
                    </button>
                  </>
                ) : null}
                <button
                  onClick={() => void save()}
                  disabled={busy || hasPendingHeroImages || !formDirty}
                  className="dashboard-button dashboard-button-primary order-first col-span-2 w-full justify-center sm:order-none sm:col-auto sm:w-auto"
                >
                  {saving ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Save className="size-3.5" />
                  )}
                  {editorMode === "edit" ? t("Save changes") : t("Create slide")}
                </button>
              </div>
            </div>
          </section>

          <section className="order-2 rounded-xl border border-slate-200 bg-white p-3.5 sm:rounded-2xl sm:p-5 xl:order-2">
            <div className="mb-3 text-[13px] font-bold text-[#14203a] sm:mb-4">
              {t("Design & live preview")}
            </div>
            <div className="mb-3 grid grid-cols-2 gap-2 sm:flex sm:justify-between">
              <div className="flex rounded-xl bg-slate-100 p-1">
                <button
                  onClick={() => setPreviewMode("desktop")}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[10px] font-bold ${previewMode === "desktop" ? "bg-white shadow-sm" : "text-slate-500"}`}
                >
                  <Monitor className="size-3.5" /> {t("Desktop")}
                </button>
                <button
                  onClick={() => setPreviewMode("mobile")}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-[10px] font-bold ${previewMode === "mobile" ? "bg-white shadow-sm" : "text-slate-500"}`}
                >
                  <Smartphone className="size-3.5" /> {t("Mobile")}
                </button>
              </div>
              <div className="flex rounded-xl bg-slate-100 p-1">
                <button
                  onClick={() => setLanguage("en")}
                  className={`rounded-lg px-3 py-2 text-[10px] font-bold ${language === "en" ? "bg-white shadow-sm" : "text-slate-500"}`}
                >
                  {t("EN")}
                </button>
                <button
                  onClick={() => setLanguage("ar")}
                  className={`rounded-lg px-3 py-2 text-[10px] font-bold ${language === "ar" ? "bg-white shadow-sm" : "text-slate-500"}`}
                >
                  {t("AR")}
                </button>
              </div>
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
              <button
                type="button"
                onClick={() =>
                  (activePreviewTarget === "desktop"
                    ? desktopFileRef.current
                    : mobileFileRef.current
                  )?.click()
                }
                disabled={uploading !== null}
                className="flex min-h-10 flex-1 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-3 text-[10px] font-bold text-white disabled:opacity-50 sm:flex-none"
              >
                {uploading === activePreviewTarget ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="size-3.5" />
                )}
                {activePreviewUrl ? t("Replace image") : t("Upload image")}
              </button>
              <button
                type="button"
                onClick={() => setMediaTarget(activePreviewTarget)}
                disabled={uploading !== null}
                className="flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600 disabled:opacity-50"
              >
                <ImageIcon className="size-3.5" /> {t("Library")}
              </button>
              {activePreviewUrl ? (
                <button
                  type="button"
                  onClick={() => void adjustExistingHero(activePreviewTarget, activePreviewUrl)}
                  disabled={uploading !== null}
                  className="flex min-h-10 items-center justify-center rounded-lg border border-indigo-200 bg-white px-3 text-[10px] font-bold text-indigo-600 disabled:opacity-50"
                >
                  {t("Adjust")}
                </button>
              ) : null}
            </div>

            {activePendingHeroImage ? (
              <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[10px] font-bold text-amber-900">
                      {previewMode === "desktop" ? t("Desktop") : t("Mobile")} {t("image ready")}
                    </div>
                    <div className="mt-0.5 text-[9px] leading-4 text-amber-700">
                      {t("Review the Hero above, then confirm the upload.")}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-2 py-1 text-[8px] font-bold text-amber-700">
                    {t("Not uploaded yet")}
                  </span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void upload(activePendingHeroImage, activePreviewTarget)}
                    disabled={uploading !== null}
                    className="min-h-11 rounded-lg bg-[#14203a] px-3 text-[10px] font-bold text-white disabled:opacity-50"
                  >
                    {uploading === activePreviewTarget ? t("Uploading…") : t("Confirm upload")}
                  </button>
                  <button
                    type="button"
                    onClick={() => clearPendingHeroImages(activePreviewTarget)}
                    disabled={uploading !== null}
                    className="min-h-11 rounded-lg border border-amber-200 bg-white px-3 text-[10px] font-bold text-amber-800 disabled:opacity-50"
                  >
                    {t("Cancel")}
                  </button>
                </div>
              </div>
            ) : null}

            <HeroVisualEditor
              key={selectedId ?? "new"}
              form={previewForm}
              onChange={handleVisualEditorChange}
              mode={previewMode}
              language={language}
            />
          </section>
          <details className="group order-3 overflow-hidden rounded-2xl border border-slate-200 bg-white xl:order-3">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
              <div>
                <div className="text-[13px] font-bold text-[#14203a]">{t("Content")}</div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {t("Title, subtitle and bilingual button labels.")}
                </div>
              </div>
              <ChevronDown className="size-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-slate-100 p-4 sm:p-5">
              <div className="mb-5 flex gap-2 rounded-xl bg-slate-100 p-1">
                <button
                  onClick={() => setLanguage("en")}
                  className={`flex-1 rounded-lg px-3 py-2 text-[10px] font-bold ${language === "en" ? "bg-white text-[#14203a] shadow-sm" : "text-slate-500"}`}
                >
                  {t("English")}
                </button>
                <button
                  onClick={() => setLanguage("ar")}
                  className={`flex-1 rounded-lg px-3 py-2 text-[10px] font-bold ${language === "ar" ? "bg-white text-[#14203a] shadow-sm" : "text-slate-500"}`}
                >
                  العربية
                </button>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Eyebrow text")}
                  </span>
                  <input
                    dir={language === "ar" ? "rtl" : "ltr"}
                    value={language === "ar" ? form.eyebrowAr : form.eyebrowEn}
                    onChange={(e) =>
                      setForm((current) =>
                        language === "ar"
                          ? { ...current, eyebrowAr: e.target.value }
                          : { ...current, eyebrowEn: e.target.value },
                      )
                    }
                    placeholder={language === "ar" ? "مثال: وصل حديثاً" : t("e.g. New arrival")}
                    className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Title")}
                  </span>
                  <input
                    dir={language === "ar" ? "rtl" : "ltr"}
                    value={language === "ar" ? form.titleAr : form.titleEn}
                    onChange={(e) =>
                      setForm((current) =>
                        language === "ar"
                          ? { ...current, titleAr: e.target.value }
                          : { ...current, titleEn: e.target.value },
                      )
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
                <label className="block lg:col-span-2">
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Subtitle")}
                  </span>
                  <textarea
                    dir={language === "ar" ? "rtl" : "ltr"}
                    value={language === "ar" ? form.subtitleAr : form.subtitleEn}
                    onChange={(e) =>
                      setForm((current) =>
                        language === "ar"
                          ? { ...current, subtitleAr: e.target.value }
                          : { ...current, subtitleEn: e.target.value },
                      )
                    }
                    className="min-h-20 w-full rounded-xl border border-slate-200 p-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Primary button label")}
                  </span>
                  <input
                    dir={language === "ar" ? "rtl" : "ltr"}
                    value={language === "ar" ? form.buttonLabelAr : form.buttonLabelEn}
                    onChange={(e) =>
                      setForm((current) =>
                        language === "ar"
                          ? { ...current, buttonLabelAr: e.target.value }
                          : { ...current, buttonLabelEn: e.target.value },
                      )
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Secondary button label")}
                  </span>
                  <input
                    dir={language === "ar" ? "rtl" : "ltr"}
                    value={
                      language === "ar" ? form.secondaryButtonLabelAr : form.secondaryButtonLabelEn
                    }
                    onChange={(e) =>
                      setForm((current) =>
                        language === "ar"
                          ? { ...current, secondaryButtonLabelAr: e.target.value }
                          : { ...current, secondaryButtonLabelEn: e.target.value },
                      )
                    }
                    placeholder={language === "ar" ? "اختياري" : t("Optional")}
                    className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                </label>
              </div>
            </div>
          </details>

          <details
            open={hasPendingHeroImages || undefined}
            className="group order-4 overflow-hidden rounded-2xl border border-slate-200 bg-white xl:order-4"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
              <div>
                <div className="text-[13px] font-bold text-[#14203a]">{t("Media")}</div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {t("Desktop and mobile Hero images, upload and optimization.")}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {hasPendingHeroImages ? (
                  <span className="rounded-full bg-amber-50 px-2 py-1 text-[9px] font-bold text-amber-700">
                    {t("Upload pending")}
                  </span>
                ) : null}
                <ChevronDown className="size-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </div>
            </summary>
            <div className="border-t border-slate-100 p-4 sm:p-5">
              <div className="grid gap-4 lg:grid-cols-2">
                {(["desktop", "mobile"] as const).map((target) => {
                  const isDesktop = target === "desktop";
                  const url = isDesktop ? form.imageUrl : form.mobileImageUrl;
                  const pendingPreviewUrl = pendingPreviewUrls[target];
                  const displayUrl = pendingPreviewUrl || url;
                  const alt = isDesktop
                    ? language === "ar"
                      ? form.imageAltAr
                      : form.imageAltEn
                    : language === "ar"
                      ? form.mobileImageAltAr
                      : form.mobileImageAltEn;
                  const optimization = lastOptimizations[target];
                  return (
                    <div
                      key={target}
                      className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 sm:p-5"
                    >
                      <div className="mb-4 flex items-center justify-between">
                        <div>
                          <div className="flex items-center gap-2 text-[12px] font-bold text-[#14203a]">
                            {isDesktop ? (
                              <Monitor className="size-4" />
                            ) : (
                              <Smartphone className="size-4" />
                            )}{" "}
                            {isDesktop ? t("Desktop image") : t("Mobile image")}
                          </div>
                          <div className="mt-1 text-[10px] text-slate-400">
                            {isDesktop
                              ? t("Required when published · 16:9 landscape")
                              : t("Optional mobile-specific crop · 16:9 landscape")}
                          </div>
                          <div className="mt-1 text-[9px] font-semibold text-emerald-600">
                            {t("JPG / PNG / WebP / AVIF → WebP · max")}{" "}
                            {isDesktop ? "1920" : "1080"} {t("px")}
                          </div>
                        </div>
                      </div>
                      <div className="relative mb-3 grid aspect-[16/9] w-full max-w-[220px] overflow-hidden rounded-xl bg-slate-100">
                        {displayUrl ? (
                          <img src={displayUrl} alt={alt} className="size-full object-cover" />
                        ) : (
                          <div className="grid place-items-center">
                            <ImageIcon className="size-7 text-slate-300" />
                          </div>
                        )}
                        {pendingPreviewUrl ? (
                          <div className="absolute bottom-2 start-2 rounded-full bg-slate-950/75 px-2.5 py-1 text-[9px] font-bold text-white backdrop-blur">
                            {t("Ready to upload")}
                          </div>
                        ) : null}
                      </div>
                      <input
                        ref={isDesktop ? desktopFileRef : mobileFileRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/heic,image/heif"
                        className="hidden"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.currentTarget.value = "";
                          if (!file) return;
                          void editHeroFile(file, target);
                        }}
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          onClick={() =>
                            (isDesktop ? desktopFileRef.current : mobileFileRef.current)?.click()
                          }
                          disabled={uploading !== null}
                          className="flex h-9 items-center gap-2 rounded-xl bg-indigo-50 px-3 text-[10px] font-bold text-indigo-700 disabled:opacity-50"
                        >
                          {uploading === target ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <UploadCloud className="size-3.5" />
                          )}{" "}
                          {t("Upload")}
                        </button>
                        <button
                          onClick={() => setMediaTarget(target)}
                          disabled={uploading !== null}
                          className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[10px] font-bold text-slate-600 disabled:opacity-50"
                        >
                          <ImageIcon className="size-3.5" /> {t("Library")}
                        </button>
                        {url ? (
                          <button
                            type="button"
                            onClick={() => void adjustExistingHero(target, url)}
                            disabled={uploading !== null}
                            className="h-9 rounded-xl border border-indigo-200 px-3 text-[10px] font-bold text-indigo-600 disabled:opacity-50"
                          >
                            {t("Adjust")}
                          </button>
                        ) : null}
                        {url ? (
                          <button
                            type="button"
                            disabled={uploading !== null}
                            onClick={() => {
                              setForm((current) =>
                                isDesktop
                                  ? { ...current, imageUrl: "" }
                                  : { ...current, mobileImageUrl: "" },
                              );
                              setLastOptimizations((current) => ({
                                ...current,
                                [target]: undefined,
                              }));
                              setPendingHeroImages((current) => {
                                const next = { ...current };
                                delete next[target];
                                return next;
                              });
                            }}
                            className="h-9 rounded-xl border border-rose-100 px-3 text-[10px] font-bold text-rose-500 disabled:opacity-50"
                          >
                            {t("Remove")}
                          </button>
                        ) : null}
                      </div>
                      {pendingHeroImages[target] ? (
                        <div className="mt-3 space-y-2">
                          <ImageOptimizationPreview
                            files={[pendingHeroImages[target]!]}
                            resolution={isDesktop ? "1920" : "1080"}
                            title={
                              isDesktop
                                ? t("Desktop hero compression preview")
                                : t("Mobile hero compression preview")
                            }
                            compact
                            busy={uploading === target}
                            confirmLabel={isDesktop ? "Upload desktop hero" : "Upload mobile hero"}
                            onConfirm={() => void upload(pendingHeroImages[target], target)}
                            onCancel={() => clearPendingHeroImages(target)}
                          />
                        </div>
                      ) : null}

                      {optimization ? (
                        <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50/60 p-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[10px] font-bold text-emerald-700">
                              {optimization.mode === "webp"
                                ? t("Real WebP optimization complete")
                                : t("Original format preserved")}
                            </span>
                            <span className="rounded-full bg-white px-2 py-1 text-[9px] font-bold text-slate-500">
                              {imageFormatLabel(optimization.output.mimeType)}
                            </span>
                          </div>
                          <div className="mt-2 grid gap-2 text-[9px] text-slate-600 sm:grid-cols-2">
                            <div className="rounded-lg bg-white/80 p-2">
                              <span className="block font-bold text-slate-400">{t("Before")}</span>
                              <span className="mt-0.5 block font-semibold">
                                {formatImageDimensions(optimization.source)} ·{" "}
                                {formatBytes(optimization.source.bytes)} ·{" "}
                                {imageFormatLabel(optimization.source.mimeType)}
                              </span>
                            </div>
                            <div className="rounded-lg bg-white/80 p-2">
                              <span className="block font-bold text-slate-400">{t("After")}</span>
                              <span className="mt-0.5 block font-semibold">
                                {formatImageDimensions(optimization.output)} ·{" "}
                                {formatBytes(optimization.output.bytes)} ·{" "}
                                {imageFormatLabel(optimization.output.mimeType)}
                              </span>
                            </div>
                          </div>
                          <div className="mt-2 text-[9px] font-medium text-emerald-700">
                            {optimization.note}
                          </div>
                        </div>
                      ) : null}
                      <label className="mt-3 block">
                        <span className="mb-1.5 block text-[10px] font-bold text-slate-500">
                          {t("Alt text (")} {language.toUpperCase()})
                        </span>
                        <input
                          value={alt}
                          disabled={uploading === target}
                          onChange={(e) =>
                            setForm((current) => {
                              if (isDesktop)
                                return language === "ar"
                                  ? { ...current, imageAltAr: e.target.value }
                                  : { ...current, imageAltEn: e.target.value };
                              return language === "ar"
                                ? { ...current, mobileImageAltAr: e.target.value }
                                : { ...current, mobileImageAltEn: e.target.value };
                            })
                          }
                          className="h-9 w-full rounded-xl border border-slate-200 px-3 text-[11px] disabled:bg-slate-50 disabled:opacity-60"
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
            </div>
          </details>

          <details className="group order-5 xl:order-5 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
              <div>
                <div className="text-[13px] font-bold text-[#14203a]">{t("Link & CTA")}</div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {t("Primary and optional secondary destinations.")}
                </div>
              </div>
              <ChevronDown className="size-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-slate-100 p-4 sm:p-5">
              <div className="grid gap-4 lg:grid-cols-3">
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Target type")}
                  </span>
                  <select
                    value={form.targetType}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        targetType: e.target.value as HeroTargetType,
                        targetValue: "",
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="none">{t("No link")}</option>
                    <option value="product">{t("Product")}</option>
                    <option value="collection">{t("Collection")}</option>
                    <option value="url">{t("Custom URL")}</option>
                  </select>
                </label>
                <label className="lg:col-span-2">
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Destination")}
                  </span>
                  {form.targetType === "product" || form.targetType === "collection" ? (
                    <select
                      value={form.targetValue}
                      onChange={(e) =>
                        setForm((current) => ({ ...current, targetValue: e.target.value }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                    >
                      <option value="">
                        {t("Choose")} {form.targetType}
                      </option>
                      {linkOptions.map((option) => (
                        <option
                          key={option.id}
                          value={option.value}
                          disabled={option.status !== "active"}
                        >
                          {option.label} · {option.status}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={form.targetValue}
                      onChange={(e) =>
                        setForm((current) => ({ ...current, targetValue: e.target.value }))
                      }
                      disabled={form.targetType === "none"}
                      placeholder={t("/shop or https://...")}
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[11px] disabled:bg-slate-50"
                    />
                  )}
                </label>
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Button style")}
                  </span>
                  <select
                    value={form.buttonStyle}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        buttonStyle: e.target.value as HeroButtonStyle,
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="primary">{t("Primary")}</option>
                    <option value="secondary">{t("Secondary")}</option>
                    <option value="light">{t("Light")}</option>
                    <option value="dark">{t("Dark")}</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 self-end rounded-xl border border-slate-100 bg-slate-50 px-3 py-3 text-[11px] font-semibold text-slate-600">
                  <input
                    type="checkbox"
                    checked={form.openInNewTab}
                    onChange={(e) =>
                      setForm((current) => ({ ...current, openInNewTab: e.target.checked }))
                    }
                  />
                  {t("Open in new tab")}
                </label>
                <div className="self-end rounded-xl bg-slate-50 px-3 py-3 text-[10px] text-slate-500">
                  {t("Resolved path:")} {targetHref(form) || t("No destination")}
                </div>
              </div>

              <div className="my-5 border-t border-slate-100" />
              <div className="mb-3 text-[11px] font-bold text-slate-500">
                {t("Secondary CTA (optional)")}
              </div>
              <div className="grid gap-4 lg:grid-cols-3">
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Target type")}
                  </span>
                  <select
                    value={form.secondaryTargetType}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        secondaryTargetType: e.target.value as HeroTargetType,
                        secondaryTargetValue: "",
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="none">{t("No second button")}</option>
                    <option value="product">{t("Product")}</option>
                    <option value="collection">{t("Collection")}</option>
                    <option value="url">{t("Custom URL")}</option>
                  </select>
                </label>
                <label className="lg:col-span-2">
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Destination")}
                  </span>
                  {form.secondaryTargetType === "product" ||
                  form.secondaryTargetType === "collection" ? (
                    <select
                      value={form.secondaryTargetValue}
                      onChange={(e) =>
                        setForm((current) => ({ ...current, secondaryTargetValue: e.target.value }))
                      }
                      className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                    >
                      <option value="">
                        {t("Choose")} {form.secondaryTargetType}
                      </option>
                      {secondaryLinkOptions.map((option) => (
                        <option
                          key={option.id}
                          value={option.value}
                          disabled={option.status !== "active"}
                        >
                          {option.label} · {option.status}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      value={form.secondaryTargetValue}
                      onChange={(e) =>
                        setForm((current) => ({ ...current, secondaryTargetValue: e.target.value }))
                      }
                      disabled={form.secondaryTargetType === "none"}
                      placeholder={t("/shop or https://...")}
                      className="h-10 w-full rounded-xl border border-slate-200 px-3 text-[11px] disabled:bg-slate-50"
                    />
                  )}
                </label>
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Button style")}
                  </span>
                  <select
                    value={form.secondaryButtonStyle}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        secondaryButtonStyle: e.target.value as HeroButtonStyle,
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="secondary">{t("Secondary")}</option>
                    <option value="primary">{t("Primary")}</option>
                    <option value="light">{t("Light")}</option>
                    <option value="dark">{t("Dark")}</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 self-end rounded-xl border border-slate-100 bg-slate-50 px-3 py-3 text-[11px] font-semibold text-slate-600">
                  <input
                    type="checkbox"
                    checked={form.secondaryOpenInNewTab}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        secondaryOpenInNewTab: e.target.checked,
                      }))
                    }
                  />
                  {t("Open in new tab")}
                </label>
                <div className="self-end rounded-xl bg-slate-50 px-3 py-3 text-[10px] text-slate-500">
                  {t("Resolved path:")} {secondaryTargetHref(form) || t("No destination")}
                </div>
              </div>
            </div>
          </details>

          <details className="group order-6 xl:order-6 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
              <div>
                <div className="text-[13px] font-bold text-[#14203a]">
                  {t("Publishing & schedule")}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {form.isPublished ? t("Published") : t("Draft")}{" "}
                  {t("· optional start and end dates.")}
                </div>
              </div>
              <ChevronDown className="size-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-slate-100 p-4 sm:p-5">
              <div className="grid gap-4 lg:grid-cols-3">
                <label className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <input
                    type="checkbox"
                    checked={form.isPublished}
                    onChange={(e) =>
                      setForm((current) => ({ ...current, isPublished: e.target.checked }))
                    }
                  />
                  <span>
                    <span className="block text-[11px] font-bold text-slate-700">
                      {t("Published")}
                    </span>
                    <span className="text-[9px] text-slate-400">
                      {t("Subject to schedule dates")}
                    </span>
                  </span>
                </label>
                <label>
                  <span className="sc-sf-label">{t("Starts at")}</span>
                  <input
                    type="datetime-local"
                    value={form.startsAt}
                    onChange={(e) =>
                      setForm((current) => ({ ...current, startsAt: e.target.value }))
                    }
                    dir="ltr"
                    className="sc-sf-input tabular-nums"
                  />
                  {lang === "ar" && form.startsAt ? (
                    // The browser draws this field in its own (English) date format.
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {formatDateTime(form.startsAt, lang)}
                    </span>
                  ) : null}
                </label>
                <label>
                  <span className="sc-sf-label">{t("Ends at")}</span>
                  <input
                    type="datetime-local"
                    value={form.endsAt}
                    onChange={(e) => setForm((current) => ({ ...current, endsAt: e.target.value }))}
                    dir="ltr"
                    className="sc-sf-input tabular-nums"
                  />
                  {lang === "ar" && form.endsAt ? (
                    // The browser draws this field in its own (English) date format.
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {formatDateTime(form.endsAt, lang)}
                    </span>
                  ) : null}
                </label>
              </div>
            </div>
          </details>

          <details className="group order-7 xl:order-7 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-4 sm:p-5 [&::-webkit-details-marker]:hidden">
              <div>
                <div className="text-[13px] font-bold text-[#14203a]">
                  {t("Advanced appearance")}
                </div>
                <div className="mt-0.5 text-[10px] text-slate-400">
                  {t("Overlay, alignment, sizing and positioning controls.")}
                </div>
              </div>
              <ChevronDown className="size-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="border-t border-slate-100 p-4 sm:p-5">
              <div className="mb-4 grid gap-4 sm:grid-cols-2">
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Content alignment")}
                  </span>
                  <select
                    value={form.contentAlignment}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        contentAlignment: e.target.value as HeroAlignment,
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="start">{t("Start")}</option>
                    <option value="center">{t("Center")}</option>
                    <option value="end">{t("End")}</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1.5 flex justify-between text-[11px] font-bold text-slate-600">
                    <span>{t("Overlay opacity")}</span>
                    <span>{form.overlayOpacity}%</span>
                  </span>
                  <input
                    type="range"
                    min="0"
                    max="90"
                    step="5"
                    value={form.overlayOpacity}
                    onChange={(e) =>
                      setForm((current) => ({ ...current, overlayOpacity: Number(e.target.value) }))
                    }
                    className="w-full"
                  />
                </label>
              </div>

              <div className="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Vertical position")}
                  </span>
                  <select
                    value={form.visualConfig.vertical}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        visualConfig: {
                          ...current.visualConfig,
                          vertical: e.target.value as HeroVisualConfig["vertical"],
                        },
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="top">{t("Top")}</option>
                    <option value="center">{t("Center")}</option>
                    <option value="bottom">{t("Bottom")}</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Title size")}
                  </span>
                  <select
                    value={form.visualConfig.titleSize}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        visualConfig: {
                          ...current.visualConfig,
                          titleSize: e.target.value as HeroVisualConfig["titleSize"],
                        },
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="compact">{t("Compact")}</option>
                    <option value="standard">{t("Standard")}</option>
                    <option value="large">{t("Large")}</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Content width")}
                  </span>
                  <select
                    value={form.visualConfig.contentWidth}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        visualConfig: {
                          ...current.visualConfig,
                          contentWidth: e.target.value as HeroVisualConfig["contentWidth"],
                        },
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="narrow">{t("Narrow")}</option>
                    <option value="standard">{t("Standard")}</option>
                    <option value="wide">{t("Wide")}</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1.5 block text-[11px] font-bold text-slate-600">
                    {t("Button shape")}
                  </span>
                  <select
                    value={form.visualConfig.buttonRadius}
                    onChange={(e) =>
                      setForm((current) => ({
                        ...current,
                        visualConfig: {
                          ...current.visualConfig,
                          buttonRadius: e.target.value as HeroVisualConfig["buttonRadius"],
                        },
                      }))
                    }
                    className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[11px]"
                  >
                    <option value="soft">{t("Soft")}</option>
                    <option value="rounded">{t("Rounded")}</option>
                    <option value="pill">{t("Pill")}</option>
                  </select>
                </label>
              </div>
            </div>
          </details>
        </div>
      </div>

      {dirty ? (
        <div className="dashboard-bottom-float fixed bottom-[calc(76px+env(safe-area-inset-bottom))] left-1/2 z-50 flex w-[calc(100%-24px)] max-w-sm -translate-x-1/2 items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xl lg:bottom-5 lg:w-auto lg:max-w-none">
          <span className="text-[11px] font-semibold text-slate-600">
            {hasPendingHeroImages ? t("Hero image ready to upload") : t("Unsaved Hero changes")}
          </span>
          <button
            onClick={() => void save()}
            disabled={busy || hasPendingHeroImages}
            className="rounded-lg bg-[#5968ea] px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-50"
          >
            {t("Save")}
          </button>
        </div>
      ) : null}

      {mediaTarget ? (
        <MediaLibraryModal
          assets={media}
          onSelect={chooseMedia}
          onClose={() => setMediaTarget(null)}
        />
      ) : null}
      </fieldset>
    </div>
  );
}
