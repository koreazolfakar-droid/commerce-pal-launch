import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { reconcileSavedFields } from "@/dashboard/lib/productSave";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Crop,
  Loader2,
  RefreshCw,
  Star,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { toast } from "@/dashboard/lib/toast";
import ProductGalleryBoard from "@/dashboard/components/products/ProductGalleryBoard";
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
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
      toast.success(files.length === 1 ? t("Image uploaded.") : `${files.length} ${t("images uploaded.")}`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Product image upload failed."));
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
      toast.success(t(successMessage));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Image replacement failed."));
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
      toast.success(t("Image deleted."));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Image deletion failed."));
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
      toast.success(t("Primary image updated."));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Primary image update failed."));
    } finally {
      setBusyId(null);
    }
  };

  // The order customers see: the main photo first, then the saved positions.
  const ordered = [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  const selected = ordered.find((image) => image.id === selectedId) ?? ordered[0] ?? null;
  const selectedIndex = selected ? ordered.indexOf(selected) : -1;
  // The main photo always leads, so another photo cannot be placed before it.
  const canReorder = (from: number, to: number) =>
    from !== to && to >= 0 && to < ordered.length && !ordered[from]?.isPrimary && !ordered[to]?.isPrimary;

  const reorder = async (from: number, to: number) => {
    if (busyId || uploading || !canReorder(from, to)) return;

    const reordered = [...ordered];
    const [moved] = reordered.splice(from, 1);
    reordered.splice(to, 0, moved);
    const normalized = reordered.map((image, position) => ({ ...image, sortOrder: position }));
    sync(normalized);
    setBusyId(moved.id);

    try {
      await reorderDashboardProductImages(
        productId,
        normalized.map((image) => image.id),
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Image order update failed."));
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
    <div className="pf-gallery-wrap">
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

      {loading ? (
        <div role="status" className="pf-gallery-loading">
          <Loader2 aria-hidden="true" className="size-5 animate-spin" />
          <span className="sr-only">{t("Loading…")}</span>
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
      ) : (
        <ProductGalleryBoard
          photos={ordered.map((image) => ({
            id: image.id,
            url: image.url,
            alt: image.altText || productTitle,
            primary: image.isPrimary,
            busy: busyId === image.id,
          }))}
          selectedId={selected?.id ?? null}
          onSelect={setSelectedId}
          onBrowse={() => uploadRef.current?.click()}
          onFiles={(files) => {
            const photos = files.filter((file) => ACCEPTED_IMAGES.includes(file.type));
            if (photos.length) void adjustUploads(photos);
          }}
          onReorder={(from, to) => void reorder(from, to)}
          canReorder={canReorder}
          disabled={uploading || busyId !== null}
          hint={ar ? "صورة أمامية واضحة أول شي، وبعدها الخلف والجوانب." : "Add a clear front photo first, then the back and sides."}
          onSelectedLoad={(element) => {
            if (!selected) return;
            setStoredMeta((current) => ({
              ...current,
              [selected.id]: {
                ...current[selected.id],
                width: element.naturalWidth,
                height: element.naturalHeight,
              },
            }));
          }}
        >
          {selected ? (
            <div className="pf-photo-detail">
              <div
                className="pf-photo-actions"
                role="group"
                aria-label={ar ? `خيارات الصورة ${selectedIndex + 1}` : `Options for image ${selectedIndex + 1}`}
              >
                <span>
                <button
                  type="button"
                  onClick={() => void makePrimary(selected)}
                  disabled={selected.isPrimary || uploading || busyId !== null}
                >
                  <Star aria-hidden="true" className="size-3.5" />
                  {ar ? "اجعلها رئيسية" : "Set as main"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const image = selected;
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
                >
                  <Crop aria-hidden="true" className="size-3.5" /> {t("Adjust")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setReplaceTarget(selected);
                    requestAnimationFrame(() => replaceRef.current?.click());
                  }}
                  disabled={uploading || busyId !== null}
                >
                  <RefreshCw aria-hidden="true" className="size-3.5" /> {t("Replace")}
                </button>
                </span>
                <span>
                <button
                  type="button"
                  className="is-icon"
                  onClick={() => void reorder(selectedIndex, selectedIndex - 1)}
                  disabled={!canReorder(selectedIndex, selectedIndex - 1) || uploading || busyId !== null}
                  aria-label={t("Move image earlier")}
                  title={t("Move image earlier")}
                >
                  <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  className="is-icon"
                  onClick={() => void reorder(selectedIndex, selectedIndex + 1)}
                  disabled={!canReorder(selectedIndex, selectedIndex + 1) || uploading || busyId !== null}
                  aria-label={t("Move image later")}
                  title={t("Move image later")}
                >
                  <ArrowRight aria-hidden="true" className="size-4 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  className="is-icon is-danger"
                  onClick={() => setDeleteTarget(selected)}
                  disabled={busyId !== null}
                  aria-label={t("Delete image")}
                  title={t("Delete image")}
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </button>
                </span>
              </div>
              <div className="pf-photo-alt">
                <label className="pf-photo-alt-field">
                  <span>{t("Alternative text")}</span>
                  <input
                    dir="auto"
                    value={altDrafts[selected.id] ?? selected.altText}
                    maxLength={500}
                    onChange={(event) =>
                      setAltDrafts((current) => ({ ...current, [selected.id]: event.target.value }))
                    }
                  />
                </label>
                {/* Shown once the text differs, so an untouched photo stays one line. */}
                {altDrafts[selected.id] !== undefined && altDrafts[selected.id] !== selected.altText ? (
                  <button
                    type="button"
                    className="pf-photo-alt-save"
                    onClick={() => void saveAlt(selected)}
                    disabled={busyId !== null || uploading}
                  >
                    {t("Save alternative text")}
                  </button>
                ) : null}
              </div>
              <p className="pf-photo-meta">
                {t("Actual:")}{" "}
                <bdi dir="ltr">
                  {storedMeta[selected.id]?.width
                    ? `${storedMeta[selected.id].width} × ${storedMeta[selected.id].height}px`
                    : t("Reading dimensions…")}
                  {storedMeta[selected.id]?.bytes ? ` · ${formatBytes(storedMeta[selected.id].bytes)}` : ""}
                </bdi>
              </p>
            </div>
          ) : null}
        </ProductGalleryBoard>
      )}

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

      <div id="product-gallery-options" className="pf-gallery-more" hidden={!optionsOpen}>
        <p>{t("Uploads are converted to WebP automatically.")}</p>
        <label className="pf-photo-resolution">
          <span>{t("Resolution")}</span>
          <select
            value={resolution}
            onChange={(event) => {
              const value = event.target.value as ProductImageResolution;
              setResolution(value);
              setProductImageResolution(value);
            }}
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
          className="pf-gallery-upload"
        >
          {uploading ? (
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          ) : (
            <UploadCloud aria-hidden="true" className="size-4" />
          )}
          {uploading ? t("Uploading…") : t("Upload images")}
        </button>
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
              className="pf-confirm-button"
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
              className="pf-confirm-button is-primary"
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
              className="pf-confirm-button"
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
              className="pf-confirm-button is-primary"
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
