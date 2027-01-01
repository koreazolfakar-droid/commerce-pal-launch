import "@/dashboard/styles/store-content.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { formatDate, formatDateTime } from "@/dashboard/lib/format";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { HeroVisualEditor } from "@/dashboard/components/HeroVisualEditor";
import { Field, LAST_DATE, Switch } from "@/dashboard/components/campaignFormFields";
import { useCatalogRecord } from "@/dashboard/components/catalog/useCatalogRecord";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import {
  Fold,
  RowPicture,
  RowsSkeleton,
  RowSwitch,
  StoreLoadError,
} from "@/dashboard/components/store-content/StoreParts";
import { useConfirm } from "@/dashboard/components/store-content/useConfirm";
import { useRowDrag } from "@/dashboard/components/store-content/useRowDrag";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  Crop,
  ExternalLink,
  Image as ImageIcon,
  Images,
  Loader2,
  Monitor,
  Plus,
  RefreshCw,
  Smartphone,
  Trash2,
  UploadCloud,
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

/** `?item=new` on phones: the empty form stands in for the list. */
const NEW_ITEM = "new";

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

const STATUS: Record<ReturnType<typeof getHeroScheduleState>, { label: string; tone: PillTone }> = {
  live: { label: "Live", tone: "good" },
  scheduled: { label: "Scheduled", tone: "info" },
  expired: { label: "Expired", tone: "warn" },
  draft: { label: "Draft", tone: "neutral" },
};
const statusBadge = (slide: DashboardHeroSlide) => STATUS[getHeroScheduleState(slide)];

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

/** What stops these values from being saved, in the words of the message. */
function heroProblem(form: DashboardHeroInput) {
  if (form.isPublished && !form.imageUrl.trim()) {
    return "Upload a desktop image before publishing.";
  }
  if (form.startsAt && form.endsAt && new Date(form.endsAt) <= new Date(form.startsAt)) {
    return "End time must be after start time.";
  }

  const primaryLabel = form.buttonLabelEn.trim() || form.buttonLabelAr.trim();
  if (form.targetType !== "none" && !form.targetValue.trim()) {
    return "Choose a destination for the primary button.";
  }
  if (
    form.targetType === "url" &&
    form.targetValue.trim() &&
    !isSafeHeroCustomUrl(form.targetValue)
  ) {
    return "Primary custom URL must be an internal /path or an HTTP(S) URL.";
  }
  if (form.isPublished && primaryLabel && form.targetType === "none") {
    return "Choose a destination before publishing the primary button.";
  }
  if (form.isPublished && form.targetType !== "none" && !primaryLabel && !heroIsArtworkOnly(form)) {
    return "Add a primary button label before publishing.";
  }

  const secondaryLabel = form.secondaryButtonLabelEn.trim() || form.secondaryButtonLabelAr.trim();
  if (form.secondaryTargetType !== "none" && !form.secondaryTargetValue.trim()) {
    return "Choose a destination for the secondary button.";
  }
  if (
    form.secondaryTargetType === "url" &&
    form.secondaryTargetValue.trim() &&
    !isSafeHeroCustomUrl(form.secondaryTargetValue)
  ) {
    return "Secondary custom URL must be an internal /path or an HTTP(S) URL.";
  }
  if (form.isPublished && secondaryLabel && form.secondaryTargetType === "none") {
    return "Choose a destination before publishing the secondary button.";
  }
  if (form.isPublished && form.secondaryTargetType !== "none" && !secondaryLabel) {
    return "Add a secondary button label before publishing.";
  }
  return "";
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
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
    <Dialog
      wide
      title={t("Hero media library")}
      subtitle={
        <>
          {t("Media storage")}: <span className="tabular-nums">{assets.length}</span>
        </>
      }
      onClose={onClose}
    >
      {assets.length ? (
        <ul className="st-assets is-choice">
          {assets.map((asset) => (
            <li key={asset.id}>
              <button type="button" onClick={() => onSelect(asset)} className="st-asset-open">
                <span className="st-asset-picture">
                  <img src={asset.url} alt={asset.altText} loading="lazy" decoding="async" />
                </span>
                <span className="st-asset-name" dir="ltr">
                  {asset.fileName}
                </span>
                <span className="sc-muted">
                  {asset.sizeBytes ? (
                    <bdi dir="ltr">{(asset.sizeBytes / 1024 / 1024).toFixed(2)} MB</bdi>
                  ) : (
                    t("Stored media")
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sc-empty">{t("No hero images uploaded yet.")}</p>
      )}
    </Dialog>
  );
}

export default function HeroBannersPage() {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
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
  const [confirm, confirmDialog] = useConfirm();
  const record = useCatalogRecord(
    false,
    (id) => id === NEW_ITEM || slides.some((slide) => slide.id === id),
  );
  const firstItem = useRef(record.item);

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
        // The address can name the slide to open first (a refresh, a shared link).
        const wanted = firstItem.current;
        firstItem.current = "";
        if (wanted === NEW_ITEM) return null;
        return (nextSlides.find((slide) => slide.id === wanted) ?? nextSlides[0])?.id ?? null;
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
    return () => {
      loadVersion.current += 1;
    };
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

  // Back and Forward move between slides on phones; typed changes are never thrown away for it.
  const seenItem = useRef(record.item);
  useEffect(() => {
    if (seenItem.current === record.item) return;
    seenItem.current = record.item;
    if (!record.open || dirty) return;
    const next = record.item === NEW_ITEM ? null : record.item;
    if (next === selectedId) return;
    setSelectedId(next);
    if (!next) setForm(EMPTY_FORM);
  }, [dirty, record.item, record.open, selectedId]);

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
    record.select(NEW_ITEM);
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
    const problem = heroProblem(form);
    if (problem) {
      toast.error(problem);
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
      if (record.open) record.select(saved.id);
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
      if (record.open) record.select(copy.id);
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
    const sure = await confirm({
      title: ar ? "حذف البنر؟" : "Delete slide?",
      description: message,
      confirmLabel: t("Delete"),
      destructive: true,
    });
    if (!sure || actionLock.current) return;
    actionLock.current = true;
    setSaving(true);
    try {
      await deleteDashboardHeroSlide(selected.id);
      clearPendingHeroImages();
      setLastOptimizations({});
      toast.success("Hero slide deleted.");
      if (record.open) record.close();
      await load();
    } catch (cause) {
      handleHeroActionError(cause, "Delete failed.");
    } finally {
      actionLock.current = false;
      setSaving(false);
    }
  };

  const saveOrder = async (ordered: DashboardHeroSlide[]) => {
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

  const mayReorder = () => {
    if (busy || actionLock.current) {
      toast.info("Wait for the current Hero action to finish first.");
      return false;
    }
    if (dirty) {
      toast.info("Save or discard unsaved Hero changes before reordering slides.");
      return false;
    }
    return true;
  };

  const move = async (direction: -1 | 1) => {
    if (!selected || !mayReorder()) return;
    const ordered = [...slides].sort((a, b) => a.sortOrder - b.sortOrder);
    const index = ordered.findIndex((slide) => slide.id === selected.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ordered.length) return;
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    await saveOrder(ordered);
  };

  /** A slide dragged onto another one takes its place. */
  const moveTo = async (sourceId: string, targetId: string) => {
    if (!mayReorder()) return;
    const ordered = [...slides].sort((a, b) => a.sortOrder - b.sortOrder);
    const from = ordered.findIndex((slide) => slide.id === sourceId);
    const to = ordered.findIndex((slide) => slide.id === targetId);
    if (from < 0 || to < 0 || from === to) return;
    ordered.splice(to, 0, ...ordered.splice(from, 1));
    await saveOrder(ordered);
  };

  /** The switch of one row: the same checks as Save, and nothing else of the slide changes. */
  const togglePublished = async (slide: DashboardHeroSlide) => {
    if (busy || actionLock.current) {
      toast.info("Wait for the current Hero action to finish first.");
      return;
    }
    if (dirty && slide.id === selectedId) {
      toast.info("Save or discard unsaved Hero changes before changing this switch.");
      return;
    }
    const next = {
      ...fromSlide(slide),
      startsAt: slide.startsAt,
      endsAt: slide.endsAt,
      isPublished: !slide.isPublished,
    };
    const problem = next.isPublished ? heroProblem(next) : "";
    if (problem) {
      toast.error(problem);
      return;
    }
    actionLock.current = true;
    setSaving(true);
    try {
      const saved = await updateDashboardHeroSlide(slide.id, next);
      if (!saved) throw new Error("Hero save returned no record.");
      setSlides((current) => current.map((entry) => (entry.id === saved.id ? saved : entry)));
      toast.success("Hero slide saved.");
    } catch (cause) {
      handleHeroActionError(cause, "Hero save failed.");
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
        const device = target === "desktop" ? t("Desktop image") : t("Mobile image");
        const sizes = `${formatBytes(optimization.source.bytes)} → ${formatBytes(optimization.output.bytes)}`;
        const summary =
          optimization.mode === "webp"
            ? ar
              ? `${device}: صارت WebP · \u2066${sizes}\u2069.`
              : `${target === "desktop" ? "Desktop" : "Mobile"} hero optimized to WebP · ${sizes}.`
            : ar
              ? `${device}: انرفعت بصيغتها الأصلية. ${localizeMessage(optimization.note)}`
              : `${target === "desktop" ? "Desktop" : "Mobile"} hero uploaded in its original format. ${optimization.note}`;
        const next = persisted
          ? ar
            ? "والبنر انحفظ."
            : "Hero slide saved."
          : selectedId
            ? ar
              ? "احفظ البنر لتظهر هالصورة."
              : "Save the slide to publish this image."
            : ar
              ? "أنشئ البنر لتظهر هالصورة."
              : "Create the slide to publish this image.";

        toast.success(`${summary} ${next}`);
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
      (lang === "ar" ? "بنر بلا عنوان" : "Untitled hero")
    : lang === "ar"
      ? "بنر جديد"
      : "Create hero slide";
  const editorSubtitle = selected
    ? lang === "ar"
      ? `آخر تحديث ${formatDateTime(selected.updatedAt, lang)}`
      : `Last updated ${formatDateTime(selected.updatedAt, lang)}`
    : lang === "ar"
      ? "مسودة جديدة. التعديلات بتضل هون لحد ما تنشئ البنر."
      : "New draft. Changes stay here until you create the slide.";

  const pageBusy = loading || saving || uploading !== null;
  /** Opens the editor on phones, and only marks the row where the list stays beside it. */
  const openSlide = (slide: DashboardHeroSlide) => {
    if (slide.id !== selectedId) {
      if (busy || actionLock.current) {
        toast.info("Wait for the current Hero action to finish first.");
        return;
      }
      if (dirty && !window.confirm(localizeMessage("Discard unsaved Hero changes?"))) return;
      clearPendingHeroImages();
      setLastOptimizations({});
      setSelectedId(slide.id);
      setForm(fromSlide(slide));
    }
    record.select(slide.id);
  };
  const drag = useRowDrag((source, target) => void moveTo(source, target), busy || dirty);
  const slideName = (slide: DashboardHeroSlide, index: number) =>
    (ar ? slide.titleAr || slide.titleEn : slide.titleEn || slide.titleAr) ||
    (ar ? `بنر ${index + 1}` : `Slide ${index + 1}`);
  /** When a slide starts or ends, in a few words; nothing for one that always shows. */
  const scheduleNote = (slide: DashboardHeroSlide) => {
    const state = getHeroScheduleState(slide);
    if (state === "scheduled") return `${ar ? "من" : "From"} ${formatDate(slide.startsAt, lang)}`;
    if (state === "expired") return `${ar ? "خلص" : "Ended"} ${formatDate(slide.endsAt, lang)}`;
    if (state === "live" && slide.endsAt)
      return `${ar ? "لحد" : "Until"} ${formatDate(slide.endsAt, lang)}`;
    return "";
  };
  const linkStatus = (status: string) =>
    ({
      active: ar ? "نشط" : "active",
      draft: ar ? "مسودة" : "draft",
      archived: ar ? "مؤرشف" : "archived",
    })[status] ?? status;

  /** One text of the banner in the language that is being written. */
  const written = (
    name:
      | "eyebrow"
      | "title"
      | "subtitle"
      | "buttonLabel"
      | "secondaryButtonLabel"
      | "imageAlt"
      | "mobileImageAlt",
  ) => {
    const key = `${name}${language === "ar" ? "Ar" : "En"}` as const;
    return {
      dir: language === "ar" ? ("rtl" as const) : ("ltr" as const),
      value: form[key],
      onChange: (event: { target: { value: string } }) =>
        setForm((current) => ({ ...current, [key]: event.target.value })),
    };
  };
  const setVisual = (patch: Partial<HeroVisualConfig>) =>
    setForm((current) => ({ ...current, visualConfig: { ...current.visualConfig, ...patch } }));

  const languageSwitch = (
    <div className="sc-seg" role="group" aria-label={ar ? "لغة النص" : "Text language"}>
      <button type="button" aria-pressed={language === "ar"} onClick={() => setLanguage("ar")}>
        العربية
      </button>
      <button type="button" aria-pressed={language === "en"} onClick={() => setLanguage("en")}>
        {t("English")}
      </button>
    </div>
  );

  const linkFields = (which: "primary" | "secondary") => {
    const first = which === "primary";
    const type = first ? form.targetType : form.secondaryTargetType;
    const value = first ? form.targetValue : form.secondaryTargetValue;
    const options = first ? linkOptions : secondaryLinkOptions;
    const setValue = (next: string) =>
      setForm((current) =>
        first ? { ...current, targetValue: next } : { ...current, secondaryTargetValue: next },
      );
    return (
      <div className="st-fields is-two">
        <Field label={t("Target type")}>
          <select
            value={type}
            onChange={(e) => {
              const next = e.target.value as HeroTargetType;
              setForm((current) =>
                first
                  ? { ...current, targetType: next, targetValue: "" }
                  : { ...current, secondaryTargetType: next, secondaryTargetValue: "" },
              );
            }}
          >
            <option value="none">{first ? t("No link") : t("No second button")}</option>
            <option value="product">{t("Product")}</option>
            <option value="collection">{t("Collection")}</option>
            <option value="url">{t("Custom URL")}</option>
          </select>
        </Field>
        <Field label={t("Button style")}>
          <select
            value={first ? form.buttonStyle : form.secondaryButtonStyle}
            onChange={(e) => {
              const next = e.target.value as HeroButtonStyle;
              setForm((current) =>
                first
                  ? { ...current, buttonStyle: next }
                  : { ...current, secondaryButtonStyle: next },
              );
            }}
          >
            <option value="primary">{t("Primary")}</option>
            <option value="secondary">{t("Secondary")}</option>
            <option value="light">{t("Light")}</option>
            <option value="dark">{t("Dark")}</option>
          </select>
        </Field>
        <Field
          wide
          label={t("Destination")}
          hint={
            <>
              {t("Resolved path:")}{" "}
              <bdi dir="ltr">{(first ? targetHref(form) : secondaryTargetHref(form)) || null}</bdi>
              {(first ? targetHref(form) : secondaryTargetHref(form)) ? null : t("No destination")}
            </>
          }
        >
          {type === "product" || type === "collection" ? (
            <select value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="">
                {type === "product"
                  ? ar
                    ? "اختار المنتج"
                    : "Choose product"
                  : ar
                    ? "اختار المجموعة"
                    : "Choose collection"}
              </option>
              {options.map((option) => (
                <option key={option.id} value={option.value} disabled={option.status !== "active"}>
                  {option.label} · {linkStatus(option.status)}
                </option>
              ))}
            </select>
          ) : (
            <input
              dir="ltr"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              disabled={type === "none"}
              placeholder={t("/shop or https://...")}
            />
          )}
        </Field>
        <label className="st-tick is-full">
          <input
            type="checkbox"
            className="sc-check"
            checked={first ? form.openInNewTab : form.secondaryOpenInNewTab}
            onChange={(e) =>
              setForm((current) =>
                first
                  ? { ...current, openInNewTab: e.target.checked }
                  : { ...current, secondaryOpenInNewTab: e.target.checked },
              )
            }
          />
          {t("Open in new tab")}
        </label>
      </div>
    );
  };

  const saveButton = (tall: boolean) => (
    <button
      type="button"
      onClick={() => void save()}
      disabled={busy || hasPendingHeroImages || !formDirty}
      className={`sc-btn is-primary${tall ? " is-wide" : " st-save"}`}
    >
      {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
      {editorMode === "edit" ? t("Save changes") : t("Create slide")}
    </button>
  );
  const unsaved = hasPendingHeroImages
    ? t("Hero image ready to upload")
    : t("Unsaved Hero changes");
  const newSlideButton = (
    <button type="button" onClick={newSlide} disabled={busy} className="sc-btn st-new">
      <Plus aria-hidden="true" />
      {t("New slide")}
    </button>
  );
  const firstLoad = loading && !slides.length;

  return (
    <>
      {imageEditor.dialog}
      {confirmDialog}
      {loadError ? (
        // Outside the switched-off page: trying again must stay possible.
        <div className="st-top-error">
          <StoreLoadError
            title={
              ar
                ? "ما قدرنا نحمّل البنرات. جرّب مرة تانية قبل ما تعدّل."
                : "Slides could not be loaded. Retry before making changes."
            }
            error={loadError}
            busy={busy}
            onRetry={() => void refresh()}
          />
        </div>
      ) : null}
      <fieldset
        disabled={pageBusy || Boolean(loadError)}
        aria-busy={pageBusy}
        className="sc-page st-page st-hero has-late-actions"
        data-open={record.open || undefined}
      >
        <PageHeader
          eyebrow="Store content / CMS"
          title="Hero banners"
          description={
            ar
              ? "بنرات الواجهة الرئيسية، مواعيد عرضها وروابطها وصورها باللغتين. تتبدّل البنرات المنشورة تلقائيًا كل 5 ثوانٍ حسب ترتيبها."
              : "Hero banners, their schedule, links and images in both languages. Published slides rotate every 5 seconds, in this order."
          }
          badge={
            dirty ? (
              <span role="status">
                <Pill tone="warn">{unsaved}</Pill>
              </span>
            ) : undefined
          }
        >
          <button
            type="button"
            onClick={() => window.open("/", "_blank", "noopener,noreferrer")}
            className="sc-btn is-ghost"
          >
            <ExternalLink aria-hidden="true" />
            {t("View storefront")}
          </button>
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={busy}
            className="sc-btn is-ghost"
          >
            <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
            {t("Refresh")}
          </button>
          {firstLoad || loadError ? null : saveButton(false)}
        </PageHeader>

        {firstLoad ? (
          <RowsSkeleton label={ar ? "عم نحمّل البنرات" : "Loading slides"} rows={3} />
        ) : loadError && !slides.length ? null : (
          <div className="st-hero-grid">
            <section className="st-stack st-hero-list">
              <div className="st-list-head">
                <h2>
                  {t("Slides")} <span className="sc-muted">{slides.length}</span>
                </h2>
                {newSlideButton}
              </div>
              {dirty ? (
                <div className="sc-notice st-phone-draft">
                  <span className="grow">{unsaved}</span>
                  <button
                    type="button"
                    className="sc-link"
                    onClick={() => record.select(selectedId ?? NEW_ITEM)}
                  >
                    {ar ? "كمّل التعديل" : "Continue editing"}
                  </button>
                </div>
              ) : null}
              {slides.length ? (
                <ul className="st-rows">
                  {slides.map((slide, index) => {
                    const badge = statusBadge(slide);
                    const name = slideName(slide, index);
                    return (
                      <li
                        key={slide.id}
                        data-hero-slide={slide.id}
                        data-selected={selectedId === slide.id || undefined}
                        {...drag.row(slide.id)}
                      >
                        {slides.length > 1 ? drag.grip(slide.id) : null}
                        <button
                          type="button"
                          className="st-open"
                          data-catalog-open={slide.id}
                          aria-current={selectedId === slide.id ? "true" : undefined}
                          onClick={() => openSlide(slide)}
                        >
                          <RowPicture src={slide.imageUrl} />
                          <span className="st-row-text">
                            <span className="st-row-name">
                              <bdi>{name}</bdi>
                            </span>
                            <span className="st-row-facts">
                              <Pill tone={badge.tone}>{statusText(badge.label, lang, t)}</Pill>
                              {scheduleNote(slide) ? <span>{scheduleNote(slide)}</span> : null}
                            </span>
                          </span>
                        </button>
                        <RowSwitch
                          label={`${t("Published")}: ${name}`}
                          checked={slide.isPublished}
                          disabled={busy}
                          onChange={() => void togglePublished(slide)}
                        />
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="sc-box sc-empty">
                  <Images className="size-8" aria-hidden="true" />
                  <p className="sc-strong">{t("No hero slides yet.")}</p>
                  <p>
                    {ar
                      ? "اعمل أول بنر: صورة للكمبيوتر وصورة للموبايل، عنوان وزر."
                      : "Create the first slide: a desktop and a mobile image, a title and a button."}
                  </p>
                </div>
              )}
              <p className="st-note" aria-label={ar ? "حالة البنرات" : "Slide status"}>
                {statusText("Live", lang, t)} {liveCount} · {statusText("Scheduled", lang, t)}{" "}
                {scheduledCount} ·{" "}
                <span title={t("Media assets")}>
                  {ar ? "صور المكتبة" : "Library images"} {media.length}
                </span>
              </p>
            </section>

            <div className="st-hero-record">
              <section className="sc-box st-hero-head">
                <button type="button" className="sc-link st-back" onClick={record.close}>
                  <ArrowLeft className="dashboard-directional" aria-hidden="true" />
                  {ar ? "كل البنرات" : "All slides"}
                </button>
                <div className="st-hero-title">
                  <div className="st-row-text">
                    <span className="st-row-facts">
                      {editorMode === "edit" ? t("Editing slide") : t("New slide")}
                      {selected ? (
                        <Pill tone={statusBadge(selected).tone}>
                          {statusText(statusBadge(selected).label, lang, t)}
                        </Pill>
                      ) : null}
                    </span>
                    <h2 id="catalog-record-name" tabIndex={-1}>
                      <bdi>{editorTitle}</bdi>
                    </h2>
                    <p className="sc-muted">{editorSubtitle}</p>
                  </div>
                  {selected ? (
                    <MoreMenu
                      label={ar ? "إجراءات البنر" : "Slide actions"}
                      disabled={busy}
                      items={[
                        {
                          key: "up",
                          label: t("Move slide up"),
                          icon: ArrowUp,
                          disabled: dirty || slides[0]?.id === selected.id,
                          onSelect: () => void move(-1),
                        },
                        {
                          key: "down",
                          label: t("Move slide down"),
                          icon: ArrowDown,
                          disabled: dirty || slides.at(-1)?.id === selected.id,
                          onSelect: () => void move(1),
                        },
                        {
                          key: "duplicate",
                          label: t("Duplicate"),
                          icon: Copy,
                          disabled: dirty,
                          title: dirty
                            ? localizeMessage(
                                "Save or discard unsaved Hero changes before duplicating.",
                              )
                            : undefined,
                          onSelect: () => void duplicate(),
                        },
                        {
                          key: "delete",
                          label: t("Delete"),
                          icon: Trash2,
                          danger: true,
                          onSelect: () => void remove(),
                        },
                      ]}
                    />
                  ) : null}
                </div>
              </section>

              <section className="st-preview-panel st-hero-preview">
                <div className="st-preview-head">
                  <h2>{t("Design & live preview")}</h2>
                  <div
                    className="sc-seg"
                    role="group"
                    aria-label={ar ? "جهاز المعاينة" : "Preview device"}
                  >
                    <button
                      type="button"
                      aria-pressed={previewMode === "mobile"}
                      onClick={() => setPreviewMode("mobile")}
                    >
                      {t("Mobile")}
                    </button>
                    <button
                      type="button"
                      aria-pressed={previewMode === "desktop"}
                      onClick={() => setPreviewMode("desktop")}
                    >
                      {t("Desktop")}
                    </button>
                  </div>
                  <div
                    className="sc-seg"
                    role="group"
                    aria-label={ar ? "لغة المعاينة" : "Preview language"}
                  >
                    {(["ar", "en"] as const).map((code) => (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={language === code}
                        aria-label={code === "ar" ? "العربية" : t("English")}
                        onClick={() => setLanguage(code)}
                      >
                        {code.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <HeroVisualEditor
                  key={selectedId ?? "new"}
                  form={previewForm}
                  onChange={handleVisualEditorChange}
                  mode={previewMode}
                  language={language}
                  tools={
                    <>
                      {activePendingHeroImage ? (
                        <div className="sc-notice st-pending">
                          <span className="grow">
                            <b className="sc-strong">
                              {previewMode === "desktop" ? t("Desktop") : t("Mobile")}{" "}
                              {t("image ready")} · {t("Not uploaded yet")}
                            </b>
                            <span>{t("Review the Hero above, then confirm the upload.")}</span>
                          </span>
                          <span className="st-picks">
                            <button
                              type="button"
                              onClick={() =>
                                void upload(activePendingHeroImage, activePreviewTarget)
                              }
                              disabled={uploading !== null}
                              className="sc-btn is-primary"
                            >
                              {uploading === activePreviewTarget
                                ? t("Uploading…")
                                : t("Confirm upload")}
                            </button>
                            <button
                              type="button"
                              onClick={() => clearPendingHeroImages(activePreviewTarget)}
                              disabled={uploading !== null}
                              className="sc-btn"
                            >
                              {t("Cancel")}
                            </button>
                          </span>
                        </div>
                      ) : null}
                      <div className="st-picks">
                        <button
                          type="button"
                          onClick={() =>
                            (activePreviewTarget === "desktop"
                              ? desktopFileRef.current
                              : mobileFileRef.current
                            )?.click()
                          }
                          disabled={uploading !== null}
                          className="sc-btn"
                        >
                          {uploading === activePreviewTarget ? (
                            <Loader2 className="animate-spin" aria-hidden="true" />
                          ) : (
                            <UploadCloud aria-hidden="true" />
                          )}
                          {activePreviewUrl ? t("Replace image") : t("Upload image")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setMediaTarget(activePreviewTarget)}
                          disabled={uploading !== null}
                          className="sc-btn"
                        >
                          <ImageIcon aria-hidden="true" />
                          {t("Library")}
                        </button>
                        {activePreviewUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              void adjustExistingHero(activePreviewTarget, activePreviewUrl)
                            }
                            disabled={uploading !== null}
                            className="sc-btn"
                          >
                            <Crop aria-hidden="true" />
                            {t("Adjust")}
                          </button>
                        ) : null}
                      </div>
                    </>
                  }
                />
              </section>

              <section className="sc-box st-sections">
                <Fold
                  open
                  title={t("Content")}
                  text={t("Title, subtitle and bilingual button labels.")}
                >
                  {languageSwitch}
                  <div className="st-fields is-two">
                    <Field label={t("Title")}>
                      <input {...written("title")} />
                    </Field>
                    <Field label={t("Eyebrow text")}>
                      <input
                        {...written("eyebrow")}
                        placeholder={language === "ar" ? "مثال: وصل حديثاً" : "e.g. New arrival"}
                      />
                    </Field>
                    <Field wide label={t("Subtitle")}>
                      <textarea rows={2} {...written("subtitle")} />
                    </Field>
                    <Field label={t("Primary button label")}>
                      <input {...written("buttonLabel")} />
                    </Field>
                    <Field label={t("Secondary button label")}>
                      <input
                        {...written("secondaryButtonLabel")}
                        placeholder={language === "ar" ? "اختياري" : "Optional"}
                      />
                    </Field>
                  </div>
                </Fold>

                <Fold
                  open={hasPendingHeroImages}
                  title={t("Media")}
                  text={t("Desktop and mobile Hero images, upload and optimization.")}
                  badge={
                    hasPendingHeroImages ? (
                      <Pill tone="warn">{t("Upload pending")}</Pill>
                    ) : undefined
                  }
                >
                  {languageSwitch}
                  {(["desktop", "mobile"] as const).map((target) => {
                    const isDesktop = target === "desktop";
                    const url = isDesktop ? form.imageUrl : form.mobileImageUrl;
                    const pendingPreviewUrl = pendingPreviewUrls[target];
                    const displayUrl = pendingPreviewUrl || url;
                    const alt = written(isDesktop ? "imageAlt" : "mobileImageAlt");
                    const optimization = lastOptimizations[target];
                    const DeviceIcon = isDesktop ? Monitor : Smartphone;
                    return (
                      <section key={target} className="st-device" data-hero-media={target}>
                        <div className="st-device-row">
                          <span className="st-device-picture">
                            {displayUrl ? (
                              <img src={displayUrl} alt={alt.value} />
                            ) : (
                              <ImageIcon aria-hidden="true" />
                            )}
                          </span>
                          <div className="st-row-text">
                            <h3>
                              <DeviceIcon aria-hidden="true" />
                              {isDesktop ? t("Desktop image") : t("Mobile image")}
                              {pendingPreviewUrl ? (
                                <Pill tone="warn">{t("Ready to upload")}</Pill>
                              ) : null}
                            </h3>
                            <p className="sc-muted">
                              {isDesktop
                                ? t("Required when published · 16:9 landscape")
                                : t("Optional mobile-specific crop · 16:9 landscape")}
                            </p>
                            <p className="sc-muted">
                              {t("JPG / PNG / WebP / AVIF → WebP · max")}{" "}
                              {isDesktop ? "1920" : "1080"} {t("px")}
                            </p>
                          </div>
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
                        <div className="st-picks">
                          <button
                            type="button"
                            onClick={() =>
                              (isDesktop ? desktopFileRef.current : mobileFileRef.current)?.click()
                            }
                            disabled={uploading !== null}
                            className="sc-btn"
                          >
                            {uploading === target ? (
                              <Loader2 className="animate-spin" aria-hidden="true" />
                            ) : (
                              <UploadCloud aria-hidden="true" />
                            )}
                            {t("Upload")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setMediaTarget(target)}
                            disabled={uploading !== null}
                            className="sc-btn"
                          >
                            <ImageIcon aria-hidden="true" />
                            {t("Library")}
                          </button>
                          {url ? (
                            <button
                              type="button"
                              onClick={() => void adjustExistingHero(target, url)}
                              disabled={uploading !== null}
                              className="sc-btn"
                            >
                              <Crop aria-hidden="true" />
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
                              className="sc-btn is-ghost is-danger"
                            >
                              {t("Remove")}
                            </button>
                          ) : null}
                        </div>
                        {pendingHeroImages[target] ? (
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
                        ) : null}

                        {optimization ? (
                          <div className="sc-notice" data-tone="good">
                            <div className="grow st-optimized">
                              <b className="sc-strong">
                                {optimization.mode === "webp"
                                  ? t("Real WebP optimization complete")
                                  : t("Original format preserved")}
                              </b>
                              <dl>
                                {(
                                  [
                                    [t("Before"), optimization.source],
                                    [t("After"), optimization.output],
                                  ] as const
                                ).map(([label, info]) => (
                                  <div key={label}>
                                    <dt>{label}</dt>
                                    <dd>
                                      <bdi dir="ltr">
                                        {[
                                          info.width && info.height
                                            ? `${info.width} × ${info.height}px`
                                            : "",
                                          formatBytes(info.bytes),
                                          imageFormatLabel(info.mimeType),
                                        ]
                                          .filter(Boolean)
                                          .join(" · ")}
                                      </bdi>
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                              <span>{localizeMessage(optimization.note)}</span>
                            </div>
                          </div>
                        ) : null}
                        <Field label={`${t("Alt text")} (${language.toUpperCase()})`}>
                          <input {...alt} disabled={uploading === target} />
                        </Field>
                      </section>
                    );
                  })}
                </Fold>

                <Fold
                  title={t("Link & CTA")}
                  text={t("Primary and optional secondary destinations.")}
                >
                  {linkFields("primary")}
                  <section className="st-group">
                    <h3>{t("Secondary CTA (optional)")}</h3>
                    {linkFields("secondary")}
                  </section>
                </Fold>

                <Fold
                  title={t("Publishing & schedule")}
                  text={
                    <>
                      {form.isPublished ? t("Published") : t("Draft")}{" "}
                      {t("· optional start and end dates.")}
                    </>
                  }
                >
                  <Switch
                    label={t("Published")}
                    hint={t("Subject to schedule dates")}
                    checked={form.isPublished}
                    onChange={(isPublished) => setForm((current) => ({ ...current, isPublished }))}
                  />
                  <div className="st-fields is-two">
                    {(
                      [
                        ["startsAt", t("Starts at")],
                        ["endsAt", t("Ends at")],
                      ] as const
                    ).map(([key, label]) => (
                      <Field
                        key={key}
                        label={label}
                        // The browser draws this field in its own (English) date format.
                        hint={ar && form[key] ? formatDateTime(form[key], lang) : undefined}
                      >
                        <input
                          type="datetime-local"
                          dir="ltr"
                          max={LAST_DATE}
                          value={form[key]}
                          onChange={(e) =>
                            setForm((current) => ({ ...current, [key]: e.target.value }))
                          }
                        />
                      </Field>
                    ))}
                  </div>
                </Fold>

                <Fold
                  title={t("Advanced appearance")}
                  text={t("Overlay, alignment, sizing and positioning controls.")}
                >
                  <div className="st-fields is-two">
                    <Field label={t("Content alignment")}>
                      <select
                        value={form.contentAlignment}
                        onChange={(e) =>
                          setForm((current) => ({
                            ...current,
                            contentAlignment: e.target.value as HeroAlignment,
                          }))
                        }
                      >
                        <option value="start">{t("Start")}</option>
                        <option value="center">{t("Center")}</option>
                        <option value="end">{t("End")}</option>
                      </select>
                    </Field>
                    <Field
                      label={
                        <>
                          {t("Overlay opacity")}
                          <bdi className="tabular-nums">{form.overlayOpacity}%</bdi>
                        </>
                      }
                    >
                      <input
                        type="range"
                        min="0"
                        max="90"
                        step="5"
                        value={form.overlayOpacity}
                        onChange={(e) =>
                          setForm((current) => ({
                            ...current,
                            overlayOpacity: Number(e.target.value),
                          }))
                        }
                      />
                    </Field>
                    <Field label={t("Vertical position")}>
                      <select
                        value={form.visualConfig.vertical}
                        onChange={(e) =>
                          setVisual({ vertical: e.target.value as HeroVisualConfig["vertical"] })
                        }
                      >
                        <option value="top">{t("Top")}</option>
                        <option value="center">{t("Center")}</option>
                        <option value="bottom">{t("Bottom")}</option>
                      </select>
                    </Field>
                    <Field label={t("Title size")}>
                      <select
                        value={form.visualConfig.titleSize}
                        onChange={(e) =>
                          setVisual({ titleSize: e.target.value as HeroVisualConfig["titleSize"] })
                        }
                      >
                        <option value="compact">{t("Compact")}</option>
                        <option value="standard">{t("Standard")}</option>
                        <option value="large">{t("Large")}</option>
                      </select>
                    </Field>
                    <Field label={t("Content width")}>
                      <select
                        value={form.visualConfig.contentWidth}
                        onChange={(e) =>
                          setVisual({
                            contentWidth: e.target.value as HeroVisualConfig["contentWidth"],
                          })
                        }
                      >
                        <option value="narrow">{t("Narrow")}</option>
                        <option value="standard">{t("Standard")}</option>
                        <option value="wide">{t("Wide")}</option>
                      </select>
                    </Field>
                    <Field label={t("Button shape")}>
                      <select
                        value={form.visualConfig.buttonRadius}
                        onChange={(e) =>
                          setVisual({
                            buttonRadius: e.target.value as HeroVisualConfig["buttonRadius"],
                          })
                        }
                      >
                        <option value="soft">{t("Soft")}</option>
                        <option value="rounded">{t("Rounded")}</option>
                        <option value="pill">{t("Pill")}</option>
                      </select>
                    </Field>
                  </div>
                </Fold>
              </section>
              <div className="st-savebar dashboard-bottom-float">{saveButton(true)}</div>
            </div>
          </div>
        )}
      </fieldset>

      {mediaTarget ? (
        <MediaLibraryModal
          assets={media}
          onSelect={chooseMedia}
          onClose={() => setMediaTarget(null)}
        />
      ) : null}
    </>
  );
}
