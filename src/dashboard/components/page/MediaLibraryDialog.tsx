import "@/dashboard/styles/tools.css";
import Dialog from "@/dashboard/components/page/Dialog";
import { loadDashboardMediaWorkspace, type DashboardMediaAsset } from "@/dashboard/data/media";
import { useLanguage } from "@/dashboard/i18n";
import { localizeMessage } from "@/dashboard/lib/toast";
import { Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

const TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

/** The library's own file, so it can be queued like one picked from the device. */
async function assetFile(asset: DashboardMediaAsset): Promise<File> {
  const response = await fetch(asset.url);
  if (!response.ok) throw new Error("The picture could not be opened.");
  const blob = await response.blob();
  const name = asset.fileName || "photo";
  return new File([blob], name, { type: blob.type || asset.mimeType });
}

/** Pick one or more pictures already in the media library. */
export default function MediaLibraryDialog({
  max,
  onClose,
  onFiles,
}: {
  max: number;
  onClose: () => void;
  onFiles: (files: File[]) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [assets, setAssets] = useState<DashboardMediaAsset[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    let current = true;
    setError("");
    loadDashboardMediaWorkspace()
      .then(({ assets: rows }) => current && setAssets(rows))
      .catch(
        (cause: unknown) =>
          current && setError(cause instanceof Error ? cause.message : "Unable to load media."),
      );
    return () => {
      current = false;
    };
  }, [attempt]);

  const add = async () => {
    setAdding(true);
    setError("");
    try {
      const chosen = picked.flatMap((id) => assets?.find((asset) => asset.id === id) ?? []);
      const files = await Promise.all(chosen.map(assetFile));
      if (files.some((file) => !TYPES.includes(file.type)))
        throw new Error("Only JPG, PNG, WebP or AVIF images up to 20 MB are accepted.");
      onFiles(files);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The picture could not be opened.");
      setAdding(false);
    }
  };

  return (
    <Dialog
      wide
      title={ar ? "مكتبة الوسائط" : "Media library"}
      subtitle={ar ? "اختار صورة أو أكتر للمنتج." : "Choose one or more pictures for the product."}
      busy={adding}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="sc-btn is-tall" disabled={adding} onClick={onClose}>
            {t("Cancel")}
          </button>
          <button
            type="button"
            className="sc-btn is-tall is-primary"
            disabled={adding || !picked.length}
            onClick={() => void add()}
          >
            {adding ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {ar ? `ضيف ${picked.length} صورة` : `Add ${picked.length} pictures`}
          </button>
        </>
      }
    >
      {error ? (
        <div className="sc-notice" data-tone="bad" role="alert">
          <span className="grow">{localizeMessage(error)}</span>
          {assets ? null : (
            <button
              type="button"
              className="sc-link"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {t("Retry")}
            </button>
          )}
        </div>
      ) : null}
      {assets ? (
        assets.length ? (
          <ul className="sc-media-grid">
            {assets.map((asset, index) => {
              const chosen = picked.includes(asset.id);
              return (
                <li key={asset.id}>
                  <button
                    type="button"
                    aria-pressed={chosen}
                    aria-label={
                      asset.altText || asset.fileName || `${ar ? "صورة" : "Picture"} ${index + 1}`
                    }
                    disabled={adding || (!chosen && picked.length >= max)}
                    onClick={() =>
                      setPicked((current) =>
                        chosen ? current.filter((id) => id !== asset.id) : [...current, asset.id],
                      )
                    }
                  >
                    <img src={asset.url} alt="" loading="lazy" decoding="async" />
                    {chosen ? <Check aria-hidden="true" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="sc-muted py-6">
            {ar ? "المكتبة فاضية بعد." : "The library is still empty."}
          </p>
        )
      ) : error ? null : (
        <p role="status" className="sc-inline sc-muted py-6">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t("Loading…")}
        </p>
      )}
    </Dialog>
  );
}
