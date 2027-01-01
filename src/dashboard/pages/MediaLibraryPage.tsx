import "@/dashboard/styles/store-content.css";
import { PageHeader } from "@/dashboard/components/layout/PageTitle";
import { Field } from "@/dashboard/components/campaignFormFields";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import { StoreLoadError } from "@/dashboard/components/store-content/StoreParts";
import { useConfirm } from "@/dashboard/components/store-content/useConfirm";
import { useDashboardFormGuard } from "@/dashboard/hooks/useDashboardFormGuard";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useDashboardQueryState } from "@/dashboard/hooks/useDashboardQueryState";
import { useLanguage } from "@/dashboard/i18n";
import {
  Copy,
  Crop,
  Images,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  UploadCloud,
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
  const busy =
    uploading || savingAlt || preparingFile || adjustingId !== null || deletingId !== null;
  const interactionsDisabled = loading || busy || Boolean(loadError);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageEditor = useSmartImageEditor();

  const formGuard = useDashboardFormGuard(Boolean(editing), altText, savingAlt, () =>
    setEditing(null),
  );
  const [confirm, confirmDialog] = useConfirm();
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
      const sure = await confirm({
        title: lang === "ar" ? "حذف الصورة نهائياً؟" : "Delete image permanently?",
        description:
          lang === "ar"
            ? `حذف "${asset.fileName}" نهائيًا؟ لم يتم العثور على استخدام للصورة في المحتوى الحالي.`
            : `Permanently delete "${asset.fileName}"? No current content references were found.`,
        confirmLabel: t("Delete"),
        destructive: true,
      });
      if (!sure || !mounted.current) return;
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

  const openAlt = (asset: DashboardMediaAsset) => {
    if (operationLock.current || loadingRef.current) return;
    setEditing(asset);
    setAltText(asset.altText);
  };
  const uploadDisabled = interactionsDisabled || Boolean(pendingFile);

  return (
    <div className="sc-page st-page has-late-actions" aria-busy={loading || busy}>
      {imageEditor.dialog}
      {confirmDialog}
      <PageHeader
        eyebrow={ar ? "الإدارة / الصور" : "Management / Media"}
        title="Media library"
        description={
          ar
            ? "ارفع صور المتجر، عدّل وصفها البديل وانسخ روابطها لاستخدامها في المحتوى."
            : "Upload store images, edit their alt text and copy links for your content."
        }
        count={loading ? null : assets.length}
      >
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || busy}
          className="sc-btn is-ghost"
        >
          <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
          {t("Refresh")}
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
          disabled={uploadDisabled}
          className="sc-btn is-primary"
        >
          {uploading || preparingFile ? (
            <Loader2 className="animate-spin" aria-hidden="true" />
          ) : (
            <UploadCloud aria-hidden="true" />
          )}
          {t("Upload image")}
        </button>
      </PageHeader>

      {loadError ? (
        <StoreLoadError
          title={ar ? "ما قدرنا نحمّل الصور." : "The media library could not be loaded."}
          error={loadError}
          busy={loading}
          onRetry={() => void load()}
        />
      ) : null}

      {pendingFile ? (
        <section className="sc-box st-waiting">
          <ImageOptimizationPreview
            files={[pendingFile]}
            resolution="1920"
            title={t("Media compression preview")}
            compact
          />
          <p className="sc-muted" role="status">
            {ar
              ? "الصورة جاهزة للرفع. إذا ما مشي الرفع بتضل هون لتجرّب مرة تانية."
              : "Image ready to upload. If the upload fails, it stays here so you can retry."}
          </p>
          <div className="st-waiting-actions">
            <button
              type="button"
              onClick={() => setPendingFile(null)}
              disabled={busy}
              className="sc-btn is-tall"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={() => void upload(pendingFile)}
              disabled={interactionsDisabled}
              className="sc-btn is-tall is-primary"
            >
              {uploading ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {t("Confirm & upload")}
            </button>
          </div>
        </section>
      ) : null}

      <div className="sc-tools">
        <label className="sc-search">
          <span className="sr-only">{t("Search filename, alt text or path...")}</span>
          <Search aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search filename, alt text or path...")}
          />
        </label>
      </div>
      <div className="sc-chips">
        {query.trim() ? (
          <button type="button" onClick={() => setQuery("")} className="sc-link">
            {ar ? "مسح البحث" : "Clear search"}
          </button>
        ) : null}
        <span role="status" className="sc-muted">
          {loading
            ? t("Loading media...")
            : query.trim()
              ? `${filtered.length} / ${assets.length} ${t("assets")}`
              : ar
                ? `${assets.length} صورة${missingAlt ? `، ${missingAlt} بلا وصف بديل` : ""}`
                : `${assets.length} ${assets.length === 1 ? "image" : "images"}${missingAlt ? `, ${missingAlt} without alt text` : ""}`}
        </span>
      </div>

      {loading && !assets.length ? (
        <ul className="st-assets st-assets-loading" aria-hidden="true">
          {Array.from({ length: 10 }, (_, index) => (
            <li key={index}>
              <span className="st-asset-picture" />
            </li>
          ))}
        </ul>
      ) : loadError && !assets.length ? null : filtered.length ? (
        <ul className="st-assets">
          {filtered.map((asset) => (
            <li
              key={asset.id}
              data-media-asset={asset.id}
              data-busy={adjustingId === asset.id || deletingId === asset.id || undefined}
            >
              <button
                type="button"
                className="st-asset-open"
                disabled={interactionsDisabled}
                aria-label={`${t("Edit alt text")}: ${asset.fileName}`}
                title={asset.objectPath}
                onClick={() => openAlt(asset)}
              >
                <span className="st-asset-picture">
                  <img src={asset.url} alt={asset.altText} loading="lazy" decoding="async" />
                </span>
                <span className="st-asset-name" dir="ltr">
                  {asset.fileName}
                </span>
                <span className="sc-muted">
                  <bdi dir="ltr">
                    {asset.mimeType ? formatLabel(asset.mimeType) : t("image")} ·{" "}
                    {bytes(asset.sizeBytes)}
                  </bdi>
                </span>
                <span className={`st-asset-alt${asset.altText ? "" : " is-missing"}`}>
                  {asset.altText || t("No alt text")}
                </span>
              </button>
              <div className="st-asset-tools">
                {adjustingId === asset.id || deletingId === asset.id ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                <button
                  type="button"
                  onClick={() => void copyUrl(asset)}
                  aria-label={`${t("Copy URL")}: ${asset.fileName}`}
                  title={t("Copy URL")}
                  className="sc-btn is-icon"
                >
                  <Copy aria-hidden="true" />
                </button>
                <MoreMenu
                  label={`${ar ? "إجراءات" : "Actions"}: ${asset.fileName}`}
                  disabled={interactionsDisabled}
                  items={[
                    {
                      key: "alt",
                      label: t("Edit alt text"),
                      icon: Pencil,
                      onSelect: () => openAlt(asset),
                    },
                    canDelete && {
                      key: "adjust",
                      label: t("Adjust image"),
                      icon: Crop,
                      onSelect: () => void adjustImage(asset),
                    },
                    canDelete && {
                      key: "delete",
                      label: t("Delete"),
                      icon: Trash2,
                      danger: true,
                      onSelect: () => void remove(asset),
                    },
                  ]}
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="sc-box sc-empty">
          <Images className="size-8" aria-hidden="true" />
          <p className="sc-strong">{t("No media found")}</p>
          <p>
            {query.trim()
              ? ar
                ? "غيّر كلمات البحث أو امسح البحث لتشوف كل الصور."
                : "Try another search or clear the filter to view all images."
              : t("Upload your first image or clear the search.")}
          </p>
          {query.trim() ? (
            <button type="button" onClick={() => setQuery("")} className="sc-btn is-tall">
              {ar ? "مسح البحث" : "Clear search"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploadDisabled}
              className="sc-btn is-tall is-primary"
            >
              <UploadCloud aria-hidden="true" />
              {ar ? "ارفع أول صورة" : "Upload the first image"}
            </button>
          )}
        </div>
      )}

      {!loading ? <GlobalLegacyImageOptimizer enabled={canDelete} /> : null}

      {editing ? (
        <Dialog
          title={t("Image accessibility")}
          subtitle={<bdi dir="ltr">{editing.fileName}</bdi>}
          busy={savingAlt}
          typed={formGuard.dirty}
          onClose={formGuard.close}
          footer={
            <>
              <button
                type="button"
                onClick={formGuard.close}
                disabled={savingAlt}
                className="sc-btn is-tall"
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void saveAlt()}
                disabled={savingAlt || !formGuard.dirty}
                className="sc-btn is-tall is-primary"
              >
                {savingAlt ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
                {t("Save alt text")}
              </button>
            </>
          }
        >
          <div className="st-stack">
            <img src={editing.url} alt="" className="st-asset-large" />
            <p className="sc-muted st-code" dir="ltr">
              {editing.objectPath}
            </p>
            <Field
              label={t("Alt text")}
              hint={
                ar
                  ? "وصّف الصورة باختصار لمستخدمي قارئات الشاشة. ما في حاجة لاسم الملف."
                  : "Briefly describe the image for screen reader users; the filename is not needed."
              }
            >
              <textarea
                dir={altText ? "auto" : undefined}
                value={altText}
                disabled={savingAlt}
                onChange={(e) => setAltText(e.target.value)}
                rows={3}
                placeholder={
                  ar
                    ? "مثال: هاتف iPhone 16 أزرق من الأمام"
                    : "Example: Blue iPhone 16 viewed from the front"
                }
              />
            </Field>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
