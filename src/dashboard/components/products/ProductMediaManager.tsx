import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { reconcileSavedFields } from "@/dashboard/lib/productSave";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Loader2,
  RefreshCw,
  Star,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { toast } from "sonner";
import ProductGalleryTiles from "@/dashboard/components/products/ProductGalleryTiles";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import {
  deleteDashboardProductImage,
  listDashboardProductImages,
  reorderDashboardProductImages,
  replaceDashboardProductImage,
  setDashboardPrimaryProductImage,
  uploadDashboardProductImage,
  updateDashboardProductImageAlt,
  type DashboardProductImage,
} from "@/dashboard/data/catalog";
import {
  PRODUCT_IMAGE_RESOLUTIONS,
  getProductImageResolution,
  inspectProductImageSource,
  setProductImageResolution,
  type ProductImageConversionResult,
  type ProductImageResolution,
  type ProductImageSourceInfo,
} from "@/dashboard/lib/imageProcessing";

const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp,image/avif";

export default function ProductMediaManager({
  productId,
  productTitle,
  onPrimaryChange,
  onBusyChange,
}: {
  productId: string;
  productTitle: string;
  onPrimaryChange: (url: string) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const uploadRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const imageEditor = useSmartImageEditor();
  const [images, setImages] = useState<DashboardProductImage[]>([]);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [altDrafts, setAltDrafts] = useState<Record<string, string>>({});
  useDashboardUnsavedChanges(
    images.some(
      (image) => altDrafts[image.id] !== undefined && altDrafts[image.id] !== image.altText,
    ),
  );
  const [deleteTarget, setDeleteTarget] = useState<DashboardProductImage | null>(null);
  const [replaceTarget, setReplaceTarget] = useState<DashboardProductImage | null>(null);
  useLayoutEffect(() => {
    onBusyChange?.(loading || uploading || busyId !== null);
    return () => onBusyChange?.(false);
  }, [onBusyChange, loading, uploading, busyId]);
  const [resolution, setResolution] = useState<ProductImageResolution>(() =>
    getProductImageResolution(),
  );
  const [pendingInfo, setPendingInfo] = useState<ProductImageSourceInfo[]>([]);
  const [pendingUploadFiles, setPendingUploadFiles] = useState<File[]>([]);
  const [pendingReplaceFile, setPendingReplaceFile] = useState<File | null>(null);
  const [lastConversions, setLastConversions] = useState<ProductImageConversionResult[]>([]);
  const [storedMeta, setStoredMeta] = useState<
    Record<string, { width: number; height: number; bytes?: number }>
  >({});

  const sync = (rows: DashboardProductImage[]) => {
    setImages(rows);
    const primary = rows.find((image) => image.isPrimary) ?? rows[0];
    onPrimaryChange(primary?.url ?? "");
  };

  const load = async () => {
    setLoading(true);
    setLoadError("");
    try {
      sync(await listDashboardProductImages(productId));
    } catch (cause) {
      setLoadError(cause instanceof Error ? cause.message : "Unable to load product images.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  const upload = async (files: File[]) => {
    if (!files.length) return;
    setUploading(true);
    setLastConversions([]);
    try {
      const inspected = await Promise.all(files.map((file) => inspectProductImageSource(file)));
      setPendingInfo(inspected);

      let rows = [...images];
      let nextOrder = rows.reduce((max, image) => Math.max(max, image.sortOrder), -1) + 1;
      let hasPrimary = rows.some((image) => image.isPrimary);
      const conversions: ProductImageConversionResult[] = [];
      for (const file of files) {
        const result = await uploadDashboardProductImage(
          productId,
          file,
          resolution,
          productTitle,
          nextOrder,
          !hasPrimary,
        );
        rows = [...rows, result.image].sort(
          (a, b) =>
            Number(b.isPrimary) - Number(a.isPrimary) ||
            a.sortOrder - b.sortOrder ||
            a.createdAt.localeCompare(b.createdAt),
        );
        nextOrder += 1;
        hasPrimary = hasPrimary || result.image.isPrimary;
        conversions.push(result.conversion);
        setLastConversions([...conversions]);
        sync(rows);
      }
      toast.success(files.length === 1 ? "Image uploaded." : `${files.length} images uploaded.`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Product image upload failed.");
      await load();
    } finally {
      setUploading(false);
      setPendingInfo([]);
    }
  };

  const replace = async (
    file: File,
    target: DashboardProductImage | null = replaceTarget,
    successMessage = "Image replaced.",
  ) => {
    if (!target) return;
    setBusyId(target.id);
    setLastConversions([]);
    try {
      setPendingInfo([await inspectProductImageSource(file)]);
      const result = await replaceDashboardProductImage(target, file, resolution);
      sync(images.map((image) => (image.id === result.image.id ? result.image : image)));
      setLastConversions([result.conversion]);
      toast.success(successMessage);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Image replacement failed.");
    } finally {
      setPendingInfo([]);
      setReplaceTarget(null);
      setPendingReplaceFile(null);
      setBusyId(null);
    }
  };

  const remove = async () => {
    if (!deleteTarget || busyId) return;
    const image = deleteTarget;
    setBusyId(image.id);
    try {
      const result = await deleteDashboardProductImage(image);
      const remaining = images
        .filter((row) => row.id !== image.id)
        .map((row) => ({
          ...row,
          isPrimary: result.promotedImageId ? row.id === result.promotedImageId : row.isPrimary,
        }));
      sync(remaining);
      setDeleteTarget(null);
      toast.success("Image deleted.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Image deletion failed.");
    } finally {
      setBusyId(null);
    }
  };

  const makePrimary = async (image: DashboardProductImage) => {
    if (image.isPrimary || busyId || uploading) return;
    setBusyId(image.id);
    try {
      await setDashboardPrimaryProductImage(productId, image.id);
      sync(images.map((row) => ({ ...row, isPrimary: row.id === image.id })));
      toast.success("Primary image updated.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Primary image update failed.");
    } finally {
      setBusyId(null);
    }
  };

  const move = async (index: number, direction: -1 | 1) => {
    if (busyId || uploading) return;
    const target = index + direction;
    if (target < 0 || target >= images.length) return;

    const reordered = [...images];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    const normalized = reordered.map((image, position) => ({ ...image, sortOrder: position }));
    sync(normalized);
    setBusyId(images[index].id);

    try {
      await reorderDashboardProductImages(
        productId,
        normalized.map((image) => image.id),
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Image order update failed.");
      await load();
    } finally {
      setBusyId(null);
    }
  };

  const saveAlt = async (image: DashboardProductImage) => {
    if (busyId || uploading) return;
    const submitted = altDrafts[image.id] ?? image.altText;
    setBusyId(image.id);
    try {
      const updated = await updateDashboardProductImageAlt(productId, image.id, submitted);
      setImages((current) => current.map((row) => (row.id === updated.id ? updated : row)));
      setAltDrafts((current) => reconcileSavedFields(current, { [image.id]: submitted }, {}));
      toast.success(t("Alternative text saved."));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Saving alternative text failed."));
    } finally {
      setBusyId(null);
    }
  };

  const formatBytes = (bytes?: number) => {
    if (bytes == null || !Number.isFinite(bytes)) return "Size unavailable";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  };

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      images.map(async (image) => {
        try {
          const response = await fetch(image.url, { method: "HEAD" });
          const value = response.headers.get("content-length");
          return [image.id, value ? Number(value) : undefined] as const;
        } catch {
          return [image.id, undefined] as const;
        }
      }),
    ).then((rows) => {
      if (cancelled) return;
      setStoredMeta((current) => {
        const next = { ...current };
        for (const [id, bytes] of rows) {
          const existing = next[id] ?? { width: 0, height: 0 };
          next[id] = { ...existing, ...(bytes ? { bytes } : {}) };
        }
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [images]);

  const adjustUploads = async (files: File[]) => {
    const adjusted: File[] = [];
    for (const file of files) {
      const edited = await imageEditor.editFile(file, {
        title:
          files.length > 1
            ? `${t("Adjust product image")} (${files.indexOf(file) + 1}/${files.length})`
            : "Adjust product image",
        preset: "square",
        transparent: true,
        defaultFit: "contain",
        previewContext: "product",
      });
      if (edited) adjusted.push(edited);
    }
    if (!adjusted.length) return;
    setPendingUploadFiles(adjusted);
    setPendingReplaceFile(null);
  };

  return (
    <div className="space-y-3">
      {imageEditor.dialog}
      <input
        ref={uploadRef}
        type="file"
        multiple
        accept={ACCEPTED_IMAGES}
        className="hidden"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          if (!files.length) return;
          void adjustUploads(files);
        }}
      />
      <input
        ref={replaceRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          event.target.value = "";
          if (!file) return;
          void imageEditor
            .editFile(file, {
              title: "Adjust replacement image",
              preset: "square",
              transparent: true,
              defaultFit: "contain",
              previewContext: "product",
            })
            .then((edited) => {
              if (!edited) return;
              setPendingReplaceFile(edited);
              setPendingUploadFiles([]);
            });
        }}
      />

      <ProductGalleryTiles
        images={[...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary)).map((image) => image.url)}
        disabled={uploading || busyId !== null}
        onBrowse={() => uploadRef.current?.click()}
        onFiles={(files) => {
          const photos = files.filter((file) => ACCEPTED_IMAGES.includes(file.type));
          if (photos.length) void adjustUploads(photos);
        }}
      />
      <button
        type="button"
        className="pf-link"
        aria-expanded={optionsOpen}
        aria-controls="product-gallery-options"
        onClick={() => setOptionsOpen((open) => !open)}
      >
        {ar ? "خيارات إضافية للصور" : "More gallery options"} <bdi dir="ltr">({images.length})</bdi>
        <ChevronDown aria-hidden="true" className={`size-3.5 transition-transform ${optionsOpen ? "rotate-180" : ""}`} />
      </button>

      <div id="product-gallery-options" className="space-y-3" hidden={!optionsOpen}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[10px] text-muted-foreground">
            {t("Uploads are converted to WebP automatically.")}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="pf-photo-resolution flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5">
            <span className="text-[9px] font-bold text-muted-foreground">{t("Resolution")}</span>
            <select
              value={resolution}
              onChange={(event) => {
                const value = event.target.value as ProductImageResolution;
                setResolution(value);
                setProductImageResolution(value);
              }}
              className="bg-transparent text-[10px] font-bold text-slate-600 outline-none"
            >
              {PRODUCT_IMAGE_RESOLUTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={() => uploadRef.current?.click()}
            disabled={uploading}
            className="flex h-9 items-center gap-2 rounded-xl bg-[#5968ea] px-3 text-[10px] font-bold text-white disabled:opacity-50"
          >
            {uploading ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <UploadCloud className="size-3.5" />
            )}
            {uploading ? t("Uploading…") : t("Upload images")}
          </button>
        </div>
      </div>

      </div>

      {pendingUploadFiles.length > 0 ? (
        <div className="space-y-2">
          <ImageOptimizationPreview
            files={pendingUploadFiles}
            resolution={resolution}
            title={t("Product image compression preview")}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingUploadFiles([])}
              disabled={uploading}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={() => {
                const files = pendingUploadFiles;
                setPendingUploadFiles([]);
                void upload(files);
              }}
              disabled={uploading}
              className="h-9 rounded-xl bg-[#5968ea] px-3 text-[10px] font-bold text-white disabled:opacity-50"
            >
              {t("Confirm & upload")}
            </button>
          </div>
        </div>
      ) : null}

      {pendingReplaceFile && replaceTarget ? (
        <div className="space-y-2">
          <ImageOptimizationPreview
            files={[pendingReplaceFile]}
            resolution={resolution}
            title={t("Replacement image compression preview")}
            compact
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPendingReplaceFile(null);
                setReplaceTarget(null);
              }}
              disabled={busyId !== null}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-600"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={() => {
                const file = pendingReplaceFile;
                setPendingReplaceFile(null);
                void replace(file);
              }}
              disabled={busyId !== null}
              className="h-9 rounded-xl bg-[#5968ea] px-3 text-[10px] font-bold text-white disabled:opacity-50"
            >
              {t("Confirm replacement")}
            </button>
          </div>
        </div>
      ) : null}

      {(pendingInfo.length > 0 || lastConversions.length > 0) && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="mb-2 text-[10px] font-bold uppercase tracking-[.12em] text-slate-500">
            {t("Real image size")}
          </div>
          <div className="space-y-2">
            {(lastConversions.length
              ? lastConversions
              : pendingInfo.map((source) => ({ source, output: null, file: null }))
            ).map((item, index) => {
              const source = "source" in item ? item.source : item;
              const output = "output" in item ? item.output : null;
              const reduction =
                output && source.bytes > 0
                  ? Math.max(0, Math.round((1 - output.bytes / source.bytes) * 100))
                  : null;
              return (
                <div
                  key={`${source.name}-${index}`}
                  className="grid gap-2 rounded-xl bg-white p-3 sm:grid-cols-2"
                >
                  <div>
                    <div className="text-[9px] font-bold uppercase tracking-[.12em] text-muted-foreground">
                      {t("Before upload")}
                    </div>
                    <div className="mt-1 text-[11px] font-bold text-slate-700">
                      {source.width} × {source.height} {t("px")}
                    </div>
                    <div className="mt-0.5 text-[10px] text-slate-500">
                      {formatBytes(source.bytes)} ·{" "}
                      {source.mimeType.replace("image/", "").toUpperCase()}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] font-bold uppercase tracking-[.12em] text-[#5968ea]">
                      {t("After upload")}
                    </div>
                    {output ? (
                      <>
                        <div className="mt-1 text-[11px] font-bold text-slate-700">
                          {output.width} × {output.height} {t("px")}
                        </div>
                        <div className="mt-0.5 text-[10px] text-slate-500">
                          {formatBytes(output.bytes)} {t("· WebP")}{" "}
                          {reduction != null ? ` · ${reduction}% smaller` : ""}
                        </div>
                      </>
                    ) : (
                      <div className="mt-1 flex items-center gap-1.5 text-[10px] font-semibold text-muted-foreground">
                        <Loader2 className="size-3 animate-spin" /> {t("Converting & uploading…")}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {loading ? (
        <div className="grid min-h-40 place-items-center rounded-2xl border border-slate-200 bg-slate-50">
          <Loader2 className="size-5 animate-spin text-[#5968ea]" />
        </div>
      ) : loadError ? (
        <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm">
          <p className="break-words">{loadError}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="dashboard-button mt-3 min-h-11 px-4"
          >
            {t("Retry")}
          </button>
        </div>
      ) : images.length ? (
        <div className="grid gap-2" hidden={!optionsOpen}>
          {images.map((image, index) => (
            <div
              key={image.id}
              className={`pf-photo overflow-hidden rounded-lg border bg-white ${
                image.isPrimary ? "border-[#5968ea]" : "border-slate-200"
              }`}
            >
              <div className="pf-photo-image relative overflow-hidden bg-white">
                <img
                  src={image.url}
                  alt={image.altText || productTitle}
                  className="h-full w-full object-contain p-1.5"
                  onLoad={(event) => {
                    const element = event.currentTarget;
                    setStoredMeta((current) => ({
                      ...current,
                      [image.id]: {
                        ...current[image.id],
                        width: element.naturalWidth,
                        height: element.naturalHeight,
                      },
                    }));
                  }}
                />
                {image.isPrimary && (
                  <span className="absolute start-2 top-2 flex items-center gap-1 rounded-full bg-[#5968ea] px-2 py-1 text-[9px] font-bold text-white">
                    <Star className="size-3 fill-current" /> {t("Primary")}
                  </span>
                )}
                {busyId === image.id && (
                  <span className="absolute inset-0 grid place-items-center bg-white/70">
                    <Loader2 className="size-5 animate-spin text-[#5968ea]" />
                  </span>
                )}
              </div>

              <div className="min-w-0 space-y-2 p-2.5">
                <div className="pf-photo-alt">
                <label className="block text-xs font-semibold text-foreground">
                  {t("Alternative text")}
                  <input
                    value={altDrafts[image.id] ?? image.altText}
                    maxLength={500}
                    onChange={(event) =>
                      setAltDrafts((current) => ({ ...current, [image.id]: event.target.value }))
                    }
                    className="mt-1 h-11 w-full rounded-lg border border-border bg-card px-3 text-sm font-normal"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void saveAlt(image)}
                  disabled={
                    busyId !== null ||
                    uploading ||
                    altDrafts[image.id] === undefined ||
                    altDrafts[image.id] === image.altText
                  }
                  className="dashboard-button min-h-11 px-3 text-xs disabled:opacity-40"
                >
                  {t("Save alternative text")}
                </button>
                </div>
                <div className="rounded-lg bg-slate-50 px-2 py-1.5 text-[9px] font-semibold text-muted-foreground">
                  {t("Actual:")}{" "}
                  {storedMeta[image.id]?.width
                    ? `${storedMeta[image.id].width} × ${storedMeta[image.id].height}px`
                    : t("Reading dimensions…")}
                  {storedMeta[image.id]?.bytes
                    ? ` · ${formatBytes(storedMeta[image.id].bytes)}`
                    : ""}
                </div>
                <div className="pf-photo-actions flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void makePrimary(image)}
                    disabled={image.isPrimary || uploading || busyId !== null}
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2 text-[9px] font-bold text-slate-600 disabled:opacity-40"
                  >
                    <Star className="size-3" /> {t("Primary")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void imageEditor
                        .editUrl(image.url, {
                          title: "Adjust existing product image",
                          preset: "square",
                          transparent: true,
                          defaultFit: "contain",
                          previewContext: "product",
                        })
                        .then((edited) => {
                          if (!edited) return;
                          setPendingUploadFiles([]);
                          void replace(
                            edited,
                            image,
                            "Image adjustment saved. Storefront refresh requested.",
                          );
                        });
                    }}
                    disabled={uploading || busyId !== null}
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-indigo-200 px-2 text-[9px] font-bold text-indigo-600 disabled:opacity-40"
                  >
                    {t("Adjust")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReplaceTarget(image);
                      requestAnimationFrame(() => replaceRef.current?.click());
                    }}
                    disabled={uploading || busyId !== null}
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2 text-[9px] font-bold text-slate-600 disabled:opacity-40"
                  >
                    <RefreshCw className="size-3" /> {t("Replace")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(image)}
                    disabled={busyId !== null}
                    className="grid size-8 place-items-center rounded-lg border border-rose-100 text-rose-500 hover:bg-rose-50 disabled:opacity-40"
                    aria-label={t("Delete image")}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                  <span className="text-[9px] text-muted-foreground">
                    {t("Position")} {index + 1}
                  </span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => void move(index, -1)}
                      disabled={index === 0 || uploading || busyId !== null}
                      className="grid size-7 place-items-center rounded-lg border border-slate-200 text-slate-500 disabled:opacity-30"
                      aria-label={t("Move image left")}
                    >
                      <ArrowLeft className="size-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void move(index, 1)}
                      disabled={index === images.length - 1 || uploading || busyId !== null}
                      className="grid size-7 place-items-center rounded-lg border border-slate-200 text-slate-500 disabled:opacity-30"
                      aria-label={t("Move image right")}
                    >
                      <ArrowRight className="size-3" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <DashboardConfirmDialog
        open={deleteTarget !== null}
        title={t("Delete this product image?")}
        description={
          deleteTarget?.isPrimary
            ? "This is the primary image. After deletion, the next image in the gallery will become primary automatically."
            : "The image will be removed from this product and its owned media file will be cleaned up when possible."
        }
        confirmLabel="Delete image"
        pendingLabel="Deleting..."
        pending={Boolean(deleteTarget && busyId === deleteTarget.id)}
        destructive
        onClose={() => {
          if (!busyId) setDeleteTarget(null);
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
