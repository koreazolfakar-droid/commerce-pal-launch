import "@/dashboard/styles/tools.css";
import { useSay } from "@/dashboard/hooks/useSay";
import { useLanguage } from "@/dashboard/i18n";
import Pill from "@/dashboard/components/page/Pill";
import { Loader2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  IMAGE_COMPRESSION_CHANGE_EVENT,
  IMAGE_COMPRESSION_PRESETS,
  PRODUCT_IMAGE_RESOLUTIONS,
  convertProductImageToWebp,
  formatImageBytes,
  getImageCompressionPreset,
  setImageCompressionPreset,
  type ImageBackgroundRemovalOptions,
  type ImageCompressionPreset,
  type ProductImageConversionResult,
  type ProductImageResolution,
} from "@/dashboard/lib/imageProcessing";

type Props = {
  files: File[];
  resolution: ProductImageResolution;
  onResolutionChange?: (value: ProductImageResolution) => void;
  title?: string;
  compact?: boolean;
  backgroundRemoval?: ImageBackgroundRemovalOptions;
  onConfirm?: () => void;
  onCancel?: () => void;
  confirmLabel?: string;
  busy?: boolean;
};

export default function ImageOptimizationPreview({
  files,
  resolution,
  onResolutionChange,
  title = "Image optimization preview",
  compact = false,
  backgroundRemoval,
  onConfirm,
  onCancel,
  confirmLabel: confirmText = "Confirm & upload",
  busy = false,
}: Props) {
  const { t, lang } = useLanguage();
  const say = useSay();
  const confirmLabel = t(confirmText);
  const [compression, setCompression] = useState<ImageCompressionPreset>(() =>
    getImageCompressionPreset(),
  );
  const [results, setResults] = useState<ProductImageConversionResult[]>([]);
  const [error, setError] = useState("");
  const [previewing, setPreviewing] = useState(false);
  const [outputPreviewUrls, setOutputPreviewUrls] = useState<string[]>([]);
  const backgroundRemovalEnabled = Boolean(backgroundRemoval?.enabled);
  const backgroundRemovalTolerance = backgroundRemoval?.tolerance ?? 18;

  useEffect(() => {
    const syncCompression = (event: Event) => {
      const value = (event as CustomEvent<ImageCompressionPreset>).detail;
      if (IMAGE_COMPRESSION_PRESETS.some((option) => option.value === value)) {
        setCompression(value);
      }
    };
    window.addEventListener(IMAGE_COMPRESSION_CHANGE_EVENT, syncCompression);
    return () => window.removeEventListener(IMAGE_COMPRESSION_CHANGE_EVENT, syncCompression);
  }, []);

  useEffect(() => {
    if (!files.length) {
      setResults([]);
      setError("");
      return;
    }

    let cancelled = false;
    setPreviewing(true);
    setError("");

    void (async () => {
      try {
        const next: ProductImageConversionResult[] = [];
        for (const file of files) {
          next.push(
            await convertProductImageToWebp(
              file,
              resolution,
              compression,
              backgroundRemovalEnabled
                ? { enabled: true, tolerance: backgroundRemovalTolerance }
                : undefined,
            ),
          );
        }
        if (!cancelled) setResults(next);
      } catch (cause) {
        if (!cancelled) {
          setResults([]);
          setError(cause instanceof Error ? cause.message : "Unable to preview optimization.");
        }
      } finally {
        if (!cancelled) setPreviewing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [files, resolution, compression, backgroundRemovalEnabled, backgroundRemovalTolerance]);

  useEffect(() => {
    const urls = results.map((item) => URL.createObjectURL(item.file));
    setOutputPreviewUrls(urls);
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, [results]);

  const totals = useMemo(() => {
    const source = results.reduce((sum, item) => sum + item.source.bytes, 0);
    const output = results.reduce((sum, item) => sum + item.output.bytes, 0);
    const reduction = source > 0 ? Math.max(0, Math.round((1 - output / source) * 100)) : 0;
    return { source, output, reduction };
  }, [results]);

  if (!files.length) return null;

  const preset = IMAGE_COMPRESSION_PRESETS.find((option) => option.value === compression);
  const reductionOf = (item: ProductImageConversionResult) =>
    item.source.bytes > 0
      ? Math.max(0, Math.round((1 - item.output.bytes / item.source.bytes) * 100))
      : 0;

  return (
    <div className="te-preview" data-compact={compact || undefined}>
      <div className="te-preview-head">
        <div>
          <strong>{t(title)}</strong>
          <p className="sc-muted">
            {t(
              "Preview is generated locally before upload. Nothing is sent to Storage until you confirm the upload.",
            )}
          </p>
        </div>
        {previewing ? (
          <span role="status" className="sc-muted te-preview-wait">
            <Loader2 className="animate-spin" aria-hidden="true" /> {t("Calculating…")}
          </span>
        ) : null}
      </div>

      <div className="te-preview-fields">
        <label className="sc-field-line">
          <span>{t("Compression")}</span>
          <select
            value={compression}
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value as ImageCompressionPreset;
              setCompression(value);
              setImageCompressionPreset(value);
            }}
          >
            {IMAGE_COMPRESSION_PRESETS.map((option) => (
              <option key={option.value} value={option.value}>
                {t(option.label)}
              </option>
            ))}
          </select>
          <small>{preset ? t(preset.description) : null}</small>
        </label>

        {onResolutionChange ? (
          <label className="sc-field-line">
            <span>{t("Max resolution")}</span>
            <select
              value={resolution}
              disabled={busy}
              onChange={(event) => onResolutionChange(event.target.value as ProductImageResolution)}
            >
              {PRODUCT_IMAGE_RESOLUTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {t(option.label)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="te-preview-fact">
            <span>{t("Max resolution")}</span>
            <strong>
              {resolution === "original" ? (
                t("Original dimensions")
              ) : (
                <bdi dir="ltr">{resolution} px</bdi>
              )}
            </strong>
          </div>
        )}

        {!compact ? (
          <div className="te-preview-fact">
            <span>{t("Selected")}</span>
            <strong>
              {files.length} {files.length === 1 ? t("image") : t("images")}
            </strong>
          </div>
        ) : null}
      </div>

      {error ? (
        <div role="alert" className="sc-notice" data-tone="bad">
          {say(error)}
        </div>
      ) : results.length ? (
        <div className="te-preview-results">
          {results.map((item, index) => (
            <div key={`${item.source.name}-${index}`} className="te-preview-row">
              {backgroundRemovalEnabled && outputPreviewUrls[index] ? (
                <span className="te-preview-picture">
                  <img src={outputPreviewUrls[index]} alt={t("Transparent output preview")} />
                </span>
              ) : null}
              <div className="grow">
                <bdi className="te-preview-name">{item.source.name}</bdi>
                <div className="sc-muted">
                  <bdi dir="ltr">
                    {item.source.width}×{item.source.height} · {formatImageBytes(item.source.bytes)}
                  </bdi>{" "}
                  <span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span>{" "}
                  <bdi dir="ltr">
                    {item.output.width}×{item.output.height} · {formatImageBytes(item.output.bytes)}
                  </bdi>
                </div>
                {backgroundRemovalEnabled ? (
                  <div className="te-preview-note">
                    {t("Transparent background preview · tolerance")} {backgroundRemovalTolerance}
                  </div>
                ) : null}
              </div>
              <Pill tone={reductionOf(item) ? "good" : "neutral"}>
                {reductionOf(item)}
                {t("% smaller")}
              </Pill>
            </div>
          ))}
          {results.length > 1 ? (
            <div className="te-preview-row is-total">
              <span className="grow">{t("Total after optimization")}</span>
              <span>
                <bdi dir="ltr">{formatImageBytes(totals.source)}</bdi>{" "}
                <span aria-hidden="true">{lang === "ar" ? "←" : "→"}</span>{" "}
                <bdi dir="ltr">{formatImageBytes(totals.output)}</bdi> · {totals.reduction}
                {t("% smaller")}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {onConfirm ? (
        <div className="te-preview-foot">
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="sc-btn is-tall w-full sm:w-auto"
            >
              {t("Cancel")}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy || previewing || Boolean(error) || results.length === 0}
            className="sc-btn is-tall is-primary w-full sm:w-auto"
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {busy ? t("Uploading…") : confirmLabel}
          </button>
        </div>
      ) : null}
    </div>
  );
}
