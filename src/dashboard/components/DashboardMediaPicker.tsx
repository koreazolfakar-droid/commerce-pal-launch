import "@/dashboard/styles/tools.css";
import Dialog from "@/dashboard/components/page/Dialog";
import { useSay } from "@/dashboard/hooks/useSay";
import { useLanguage } from "@/dashboard/i18n";
import { Image as ImageIcon, Loader2, UploadCloud } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "@/dashboard/lib/toast";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";

import {
  loadDashboardMediaWorkspace,
  uploadDashboardMediaImage,
  type DashboardMediaAsset,
} from "@/dashboard/data/media";

export function DashboardMediaPicker({
  value,
  onChange,
  label = "Media",
  preview,
}: {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  /** Replaces the small thumbnail. Pass null when the page shows the picture itself. */
  preview?: ReactNode;
}) {
  const { t } = useLanguage();
  const say = useSay();
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState<DashboardMediaAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageEditor = useSmartImageEditor();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    loadDashboardMediaWorkspace()
      .then(({ assets: rows }) => {
        if (!cancelled) setAssets(rows);
      })
      .catch((cause) => {
        if (!cancelled) {
          setLoadError(cause instanceof Error ? cause.message : "Unable to load media.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, open]);

  const upload = async (file?: File) => {
    if (!file || uploading) return;
    setUploading(true);
    try {
      const asset = await uploadDashboardMediaImage(file, label);
      setAssets((current) => [asset, ...current]);
      onChange(asset.url);
      setOpen(false);
      setPendingFile(null);
      toast.success("Image uploaded to the media library.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Image upload failed.");
    } finally {
      setUploading(false);
      // A refused picture stays ready for another try.
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <div className="te-picker">
      {imageEditor.dialog}
      <div className="te-picker-label">{t(label)}</div>
      <div className="te-picker-line">
        {preview === undefined ? (
          <span className="te-picker-thumb">
            {value ? (
              <img src={value} alt={t("Selected media")} />
            ) : (
              <ImageIcon aria-hidden="true" />
            )}
          </span>
        ) : (
          preview
        )}
        <div data-media-actions className="te-picker-actions">
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={uploading}
            className="sc-btn"
          >
            <ImageIcon aria-hidden="true" /> {t("Select from library")}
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
              void imageEditor
                .editFile(file, {
                  title: `${t("Adjust image")}: ${t(label)}`,
                  preset: "free",
                  transparent: true,
                  defaultFit: "contain",
                })
                .then((edited) => {
                  if (edited) setPendingFile(edited);
                });
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            className="sc-btn"
          >
            {uploading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <UploadCloud aria-hidden="true" />
            )}{" "}
            {t("Upload new")}
          </button>
          {value ? (
            <>
              <button
                type="button"
                onClick={() => {
                  void imageEditor
                    .editUrl(value, {
                      title: `${t("Adjust image")}: ${t(label)}`,
                      preset: "free",
                      transparent: true,
                      defaultFit: "contain",
                    })
                    .then(async (edited) => {
                      if (!edited) return;
                      try {
                        setUploading(true);
                        const asset = await uploadDashboardMediaImage(edited, label);
                        setAssets((current) => [asset, ...current]);
                        onChange(asset.url);
                        toast.success("Adjusted copy saved to the media library.");
                      } catch (cause) {
                        toast.error(
                          cause instanceof Error ? cause.message : "Image adjustment failed.",
                        );
                      } finally {
                        setUploading(false);
                      }
                    });
                }}
                disabled={uploading}
                className="sc-btn is-ghost"
              >
                {t("Adjust image")}
              </button>
              <button
                type="button"
                onClick={() => onChange("")}
                disabled={uploading}
                className="sc-btn is-ghost is-danger"
              >
                {t("Remove image")}
              </button>
            </>
          ) : null}
        </div>
      </div>

      {pendingFile ? (
        <div className="te-picker-pending">
          <ImageOptimizationPreview
            files={[pendingFile]}
            resolution="1920"
            title={t("Upload compression preview")}
            compact
            busy={uploading}
          />
          <div className="te-preview-foot">
            <button
              type="button"
              onClick={() => setPendingFile(null)}
              disabled={uploading}
              className="sc-btn is-tall"
            >
              {t("Cancel")}
            </button>
            <button
              type="button"
              onClick={() => void upload(pendingFile)}
              disabled={uploading}
              className="sc-btn is-tall is-primary"
            >
              {uploading ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {uploading ? t("Uploading…") : t("Confirm & upload")}
            </button>
          </div>
        </div>
      ) : null}

      {open ? (
        <Dialog
          wide
          title={t("Media library")}
          subtitle={t("Choose an uploaded Space Call asset.")}
          busy={uploading}
          onClose={() => setOpen(false)}
        >
          {loading ? (
            <p role="status" className="te-library-state">
              <Loader2 className="animate-spin" aria-hidden="true" /> {t("Loading…")}
            </p>
          ) : loadError ? (
            <div className="sc-notice" data-tone="bad" role="alert">
              <span className="grow">{say(loadError)}</span>
              <button
                type="button"
                className="sc-link"
                onClick={() => setAttempt((current) => current + 1)}
              >
                {t("Try again")}
              </button>
            </div>
          ) : assets.length ? (
            <ul className="sc-media-grid">
              {assets.map((asset) => (
                <li key={asset.id}>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => {
                      onChange(asset.url);
                      setOpen(false);
                    }}
                  >
                    <img
                      src={asset.url}
                      alt={asset.altText || asset.fileName}
                      loading="lazy"
                      decoding="async"
                    />
                    <bdi>{asset.fileName}</bdi>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="te-library-state">{t("No images uploaded yet.")}</p>
          )}
        </Dialog>
      ) : null}
    </div>
  );
}
