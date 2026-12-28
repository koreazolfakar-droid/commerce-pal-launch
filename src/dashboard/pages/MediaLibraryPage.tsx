import "@/dashboard/styles/storefront.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import DashboardLoadError from "@/dashboard/components/DashboardLoadError";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import {
  Copy,
  Image as ImageIcon,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import GlobalLegacyImageOptimizer from "@/dashboard/components/GlobalLegacyImageOptimizer";

import {
  deleteDashboardMediaAsset,
  getDashboardMediaUsage,
  loadDashboardMediaWorkspace,
  updateDashboardMediaAltText,
  uploadDashboardMediaImage,
  replaceDashboardMediaAssetWithWebp,
  type DashboardMediaAsset,
} from "@/dashboard/data/media";

function formatLabel(mimeType: string) {
  return mimeType.replace("image/", "").replace("svg+xml", "svg").toUpperCase();
}

function bytes(value: number | null) {
  if (!value) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(2)} MB`;
}

export default function MediaLibraryPage() {
  const { t, lang } = useLanguage();
  const [assets, setAssets] = useState<DashboardMediaAsset[]>([]);
  const [canDelete, setCanDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [savingAlt, setSavingAlt] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useDashboardQueryState<string>("search", "");
  const [editing, setEditing] = useState<DashboardMediaAsset | null>(null);
  const [altText, setAltText] = useState("");
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [preparingFile, setPreparingFile] = useState(false);
  const operationLock = useRef(false);
  const loadingRef = useRef(true);
  const loadRequest = useRef(0);
  const mounted = useRef(true);
  const busy = uploading || savingAlt || preparingFile || adjustingId !== null || deletingId !== null;
  const interactionsDisabled = loading || busy || Boolean(loadError);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageEditor = useSmartImageEditor();

  const formGuard = useDashboardFormGuard(Boolean(editing), altText, savingAlt, () =>
    setEditing(null),
  );
  const modalRef = useDashboardModal(formGuard.close, Boolean(editing));
  useDashboardUnsavedChanges(Boolean(pendingFile) || busy);

  const load = useCallback(async () => {
    if (operationLock.current) return;
    const request = ++loadRequest.current;
    loadingRef.current = true;
    setLoading(true);
    setLoadError("");
    try {
      const workspace = await loadDashboardMediaWorkspace();
      if (!mounted.current || request !== loadRequest.current) return;
      setAssets(workspace.assets);
      setCanDelete(workspace.role === "admin");
    } catch (cause) {
      if (mounted.current && request === loadRequest.current) {
        setLoadError(cause instanceof Error ? cause.message : "Media load failed.");
      }
    } finally {
      if (mounted.current && request === loadRequest.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      loadRequest.current += 1;
    };
  }, [load]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return !needle
      ? assets
      : assets.filter((asset) =>
          [asset.fileName, asset.altText, asset.objectPath]
            .join(" ")
            .toLowerCase()
            .includes(needle),
        );
  }, [assets, query]);

  const prepareFile = async (file?: File) => {
    if (!file || pendingFile || operationLock.current || loadingRef.current || loadError) return;
    operationLock.current = true;
    setPreparingFile(true);
    try {
      const edited = await imageEditor.editFile(file, {
        title: "Adjust media image",
        preset: "free",
        transparent: true,
        defaultFit: "contain",
      });
      if (edited && mounted.current) setPendingFile(edited);
    } catch (cause) {
      if (mounted.current) {
        toast.error(cause instanceof Error ? cause.message : t("Image adjustment failed."));
      }
    } finally {
      operationLock.current = false;
      if (mounted.current) setPreparingFile(false);
    }
  };

  const upload = async (file?: File) => {
    if (!file || operationLock.current || loadingRef.current || loadError) return;
    operationLock.current = true;
    setUploading(true);
    try {
      const asset = await uploadDashboardMediaImage(file);
      if (!mounted.current) return;
      setAssets((current) => [asset, ...current.filter((row) => row.id !== asset.id)]);
      setPendingFile(null);
      toast.success(t("Image uploaded and optimized to WebP."));
    } catch (cause) {
      if (mounted.current) {
        toast.error(cause instanceof Error ? cause.message : t("Media upload failed."));
      }
    } finally {
      operationLock.current = false;
      if (mounted.current) {
        setUploading(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    }
  };

  const saveAlt = async () => {
    if (!editing || operationLock.current || loadingRef.current || loadError) return;
    operationLock.current = true;
    setSavingAlt(true);
    try {
      const saved = await updateDashboardMediaAltText(editing.id, altText);
      if (!mounted.current) return;
      setAssets((current) => current.map((asset) => (asset.id === saved.id ? saved : asset)));
      formGuard.markSaved();
      setEditing(null);
      toast.success(t("Alt text updated."));
    } catch (cause) {
      if (mounted.current) {
        toast.error(cause instanceof Error ? cause.message : t("Alt text update failed."));
      }
    } finally {
      operationLock.current = false;
      if (mounted.current) setSavingAlt(false);
    }
  };

  const adjustImage = async (asset: DashboardMediaAsset) => {
    if (!canDelete || operationLock.current || loadingRef.current || loadError) return;
    // Lock before opening the editor, rather than only when its output starts uploading.
    operationLock.current = true;
    setAdjustingId(asset.id);
    try {
      const edited = await imageEditor.editUrl(asset.url, {
        title: "Adjust media image",
        preset: "free",
        transparent: true,
        defaultFit: "contain",
        outputFormat: "webp",
      });
      if (!edited || !mounted.current) return;
      const next = await replaceDashboardMediaAssetWithWebp(asset, edited);
      if (!mounted.current) return;
      setAssets((current) => current.map((row) => (row.id === asset.id ? next : row)));
      toast.success(t("Image adjustment saved without changing its media URL."));
    } catch (cause) {
      if (mounted.current) {
        toast.error(cause instanceof Error ? cause.message : t("Image adjustment failed."));
      }
    } finally {
      operationLock.current = false;
      if (mounted.current) setAdjustingId(null);
    }
  };

  const remove = async (asset: DashboardMediaAsset) => {
    if (!canDelete) return toast.error(t("Only admins can delete media."));
    if (operationLock.current || loadingRef.current || loadError) return;
    operationLock.current = true;
    setDeletingId(asset.id);
    try {
      const usage = await getDashboardMediaUsage(asset.id);
      if (!mounted.current) return;
      if (usage.length) {
        toast.error(
          `Image is in use: ${usage.map((row) => `${row.source} (${row.record_id})`).join(", ")}`,
        );
        return;
      }
      if (
        !window.confirm(
          lang === "ar"
            ? `حذف "${asset.fileName}" نهائيًا؟ لم يتم العثور على استخدام للصورة في المحتوى الحالي.`
            : `Permanently delete "${asset.fileName}"? No current content references were found.`,
        )
      )
        return;
      await deleteDashboardMediaAsset(asset);
      if (!mounted.current) return;
      setAssets((current) => current.filter((row) => row.id !== asset.id));
      toast.success(t("Media removed."));
    } catch (cause) {
      if (mounted.current) {
        toast.error(cause instanceof Error ? cause.message : t("Media delete failed."));
      }
    } finally {
      operationLock.current = false;
      if (mounted.current) setDeletingId(null);
    }
  };

  const copyUrl = async (asset: DashboardMediaAsset) => {
    try {
      await navigator.clipboard.writeText(asset.url);
      if (mounted.current) toast.success(t("Media URL copied."));
    } catch {
      if (mounted.current) {
        toast.error(
          lang === "ar"
            ? "تعذّر نسخ الرابط. اسمح للمتصفح بالوصول إلى الحافظة وحاول مجددًا."
            : "Unable to copy the URL. Allow clipboard access in your browser and retry.",
        );
      }
    }
  };

  const ar = lang === "ar";
  const missingAlt = assets.filter((asset) => !asset.altText.trim()).length;

  return (
    <div className="sc-sf" aria-busy={loading || busy}>
      {loadError && (
        <DashboardLoadError message={loadError} busy={loading} onRetry={() => void load()} />
      )}
      {imageEditor.dialog}
      <PageHeader
        eyebrow={lang === "ar" ? "الإدارة / الصور" : "Management / Media"}
        title="Media library"
        description={lang === "ar"
          ? "ارفع صور المتجر، عدّل وصفها البديل وانسخ روابطها لاستخدامها في المحتوى."
          : "Upload store images, edit their alt text and copy links for your content."}
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || busy}
          className="dashboard-button"
        >
          <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} /> {t("Refresh")}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/avif"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            event.currentTarget.value = "";
            if (!file) return;
            void prepareFile(file);
          }}
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={interactionsDisabled || Boolean(pendingFile)}
          className="dashboard-button dashboard-button-primary"
        >
          {uploading || preparingFile ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <UploadCloud className="size-4" />
          )}{" "}
          {t("Upload image")}
        </button>
      </PageHeader>

      {!loading ? <GlobalLegacyImageOptimizer enabled={canDelete} /> : null}

      {pendingFile ? (
        <div className="mb-4 space-y-2">
          <ImageOptimizationPreview
            files={[pendingFile]}
            resolution="1920"
            title={t("Media compression preview")}
            compact
          />
          <p className="text-xs text-muted-foreground" role="status">
            {lang === "ar"
              ? "الصورة جاهزة للرفع. إذا فشل الرفع تبقى هنا لإعادة المحاولة."
              : "Image ready to upload. If the upload fails, it stays here so you can retry."}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingFile(null)}
              disabled={busy}
              className="dashboard-button"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={() => void upload(pendingFile)}
              disabled={interactionsDisabled}
              className="dashboard-button dashboard-button-primary"
            >
              {t("Confirm & upload")}
            </button>
          </div>
        </div>
      ) : null}

      <div className="sc-list-panel">
        <div className="sc-list-toolbar">
          <label className="sc-list-search">
            <span className="sr-only">{t("Search filename, alt text or path...")}</span>
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search filename, alt text or path...")}
              aria-label={t("Search filename, alt text or path...")}
              className="sc-list-control"
            />
          </label>
        </div>
        <div className="sc-list-statusbar">
          <span role="status" className="tabular-nums">
            {loading
              ? t("Loading media...")
              : query.trim()
                ? `${filtered.length} / ${assets.length} ${t("assets")}`
                : ar
                  ? `${assets.length} صورة${missingAlt ? `، ${missingAlt} بلا وصف بديل` : ""}`
                  : `${assets.length} ${assets.length === 1 ? "image" : "images"}${missingAlt ? `, ${missingAlt} without alt text` : ""}`}
          </span>
          {query.trim() ? (
            <button type="button" onClick={() => setQuery("")} className="sc-list-text-button">
              {ar ? "مسح البحث" : "Clear search"}
            </button>
          ) : null}
        </div>

        {loading ? (
          <div role="status" aria-label={t("Loading media...")} className="grid min-h-72 place-items-center border-t border-border">
            <Loader2 className="size-5 animate-spin text-primary" />
          </div>
        ) : loadError && !assets.length ? null : filtered.length ? (
          <div className="sc-sf-media-grid border-t border-border p-3">
            {filtered.map((asset) => (
              <article key={asset.id} className="sc-sf-media-card">
                <div className="sc-sf-media-thumb">
                  <img
                    src={asset.url}
                    alt={asset.altText || asset.fileName}
                    loading="lazy"
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="sc-sf-media-body">
                  <div className="sc-sf-media-name" title={asset.fileName} dir="ltr">
                    {asset.fileName}
                  </div>
                  <div className="sc-sf-media-meta">
                    <span>{asset.mimeType ? formatLabel(asset.mimeType) : t("image")}</span>
                    <span dir="ltr">{bytes(asset.sizeBytes)}</span>
                  </div>
                  <div className="sc-sf-media-path" title={asset.objectPath} dir="ltr">
                    {asset.objectPath}
                  </div>
                  <p className={`sc-sf-media-alt ${asset.altText ? "" : "is-missing"}`}>
                    {asset.altText || t("No alt text")}
                  </p>
                </div>
                <div className="sc-sf-media-actions">
                  <button
                    type="button"
                    onClick={() => void copyUrl(asset)}
                    aria-label={`${t("Copy URL")}: ${asset.fileName}`}
                    className="sc-sf-icon-button"
                    title={t("Copy URL")}
                  >
                    <Copy />
                  </button>
                  <button
                    type="button"
                    disabled={interactionsDisabled}
                    aria-label={`${t("Edit alt text")}: ${asset.fileName}`}
                    onClick={() => {
                      if (operationLock.current || loadingRef.current) return;
                      setEditing(asset);
                      setAltText(asset.altText);
                    }}
                    className="sc-sf-icon-button"
                    title={t("Edit alt text")}
                  >
                    <Pencil />
                  </button>
                  {canDelete ? (
                    <button
                      type="button"
                      onClick={() => void adjustImage(asset)}
                      disabled={interactionsDisabled}
                      aria-label={`${t("Adjust image")}: ${asset.fileName}`}
                      className="sc-sf-text-button"
                      title={t("Adjust image")}
                    >
                      {adjustingId === asset.id ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        t("Adjust")
                      )}
                    </button>
                  ) : null}
                  {canDelete ? (
                    <button
                      type="button"
                      onClick={() => void remove(asset)}
                      disabled={interactionsDisabled}
                      aria-label={`${t("Delete")}: ${asset.fileName}`}
                      className="sc-sf-icon-button ms-auto"
                      data-tone="danger"
                      title={t("Delete")}
                    >
                      {deletingId === asset.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
                    </button>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="sc-sf-empty border-t border-border">
            <div>
              <ImageIcon aria-hidden="true" className="mx-auto size-6 text-muted-foreground" />
              <div className="sc-sf-empty-title mt-3">{t("No media found")}</div>
              <p className="sc-sf-empty-text">
                {query.trim()
                  ? ar ? "غيّر كلمات البحث أو امسح البحث لرؤية جميع الصور." : "Try another search or clear the filter to view all images."
                  : t("Upload your first image or clear the search.")}
              </p>
              {query.trim() ? (
                <button type="button" onClick={() => setQuery("")} className="dashboard-button">
                  {ar ? "مسح البحث" : "Clear search"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={interactionsDisabled || Boolean(pendingFile)}
                  className="dashboard-button dashboard-button-primary"
                >
                  <UploadCloud className="size-4" /> {ar ? "ارفع أول صورة" : "Upload the first image"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {editing ? (
        <div
          className="fixed inset-0 z-[80] grid place-items-center bg-slate-950/40 p-4"
          onClick={formGuard.close}
        >
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-label={t("Image accessibility")}
            tabIndex={-1}
            className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="sc-sf-dialog-title">{t("Image accessibility")}</div>
              <button
                type="button"
                onClick={formGuard.close}
                disabled={savingAlt}
                aria-label={t("Close")}
                className="sc-sf-icon-button"
              >
                <X />
              </button>
            </div>
            <img
              src={editing.url}
              alt=""
              className="sc-sf-media-thumb mb-4 max-h-44 w-full rounded-lg border border-border object-contain"
            />
            <label className="block">
              <span className="sc-sf-label">{t("Alt text")}</span>
              <textarea
                value={altText}
                disabled={savingAlt}
                onChange={(e) => setAltText(e.target.value)}
                rows={3}
                placeholder={lang === "ar" ? "مثال: هاتف iPhone 16 أزرق من الأمام" : "Example: Blue iPhone 16 viewed from the front"}
                className="sc-sf-input"
              />
            </label>
            <p className="mt-2 text-xs text-muted-foreground">
              {lang === "ar"
                ? "صِف الصورة باختصار لمستخدمي قارئات الشاشة. لا حاجة لاسم الملف."
                : "Briefly describe the image for screen reader users; the filename is not needed."}
            </p>
            <div className="sc-sf-dialog-actions">
              <button
                type="button"
                onClick={formGuard.close}
                disabled={savingAlt}
                className="dashboard-button"
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void saveAlt()}
                disabled={savingAlt || !formGuard.dirty}
                className="dashboard-button dashboard-button-primary"
              >
                {savingAlt ? <Loader2 className="size-3.5 animate-spin" /> : null}
                {t("Save alt text")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
