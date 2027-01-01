import { Field } from "@/dashboard/components/campaignFormFields";
import ListStatusTabs from "@/dashboard/components/layout/ListStatusTabs";
import Pill, { type PillTone } from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import { useConfirm } from "@/dashboard/components/store-content/useConfirm";
import { useLanguage } from "@/dashboard/i18n";
import { ChevronDown, Loader2, RefreshCw, ShieldCheck, Trash2, WandSparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";

import {
  backfillStorefrontProductThumbnails,
  deleteSafeOldOriginals,
  downloadGlobalLegacyImage,
  loadGlobalLegacyImageAssets,
  replaceGlobalLegacyImageWithWebp,
  scanSafeOldOriginals,
  type GlobalImageSource,
  type GlobalLegacyImageAsset,
  type ProductThumbnailBackfillProgress,
  type ProductThumbnailBackfillResult,
  type SafeCleanupScan,
} from "@/dashboard/data/globalImageOptimizer";
import {
  IMAGE_COMPRESSION_PRESETS,
  PRODUCT_IMAGE_RESOLUTIONS,
  convertProductImageToWebp,
  formatImageBytes,
  getImageCompressionPreset,
  imageCompressionQuality,
  setImageCompressionPreset,
  type ImageCompressionPreset,
  type ProductImageConversionResult,
  type ProductImageResolution,
} from "@/dashboard/lib/imageProcessing";

type Row = {
  asset: GlobalLegacyImageAsset;
  conversion?: ProductImageConversionResult;
  error?: string;
  status: "analyzing" | "ready" | "done" | "failed";
};

const SOURCE_LABELS: Record<GlobalImageSource | "all", [string, string]> = {
  all: ["All", "الكل"],
  product: ["Products", "المنتجات"],
  brand: ["Brands", "الماركات"],
  category: ["Categories", "الفئات"],
  hero: ["Hero", "البنرات الرئيسية"],
  section_banner: ["Section banners", "لوحات الأقسام"],
  ad_card: ["Ad cards", "كروت الإعلانات"],
  media: ["Media library", "مكتبة الوسائط"],
};

const COMPRESSION_LABELS_AR: Record<ImageCompressionPreset, string> = {
  light: "ضغط خفيف · جودة 92%",
  balanced: "متوازن · جودة 86%",
  strong: "ضغط قوي · جودة 76%",
  maximum: "أقصى ضغط · جودة 65%",
};

const ROW_STATES: Record<Row["status"], [PillTone, string]> = {
  analyzing: ["info", "Analyzing"],
  ready: ["good", "Ready"],
  done: ["good", "Converted"],
  failed: ["bad", "Failed"],
};

function formatMime(value: string) {
  if (!value) return "";
  return value.replace("image/", "").toUpperCase();
}

export default function GlobalLegacyImageOptimizer({ enabled }: { enabled: boolean }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [confirm, confirmDialog] = useConfirm();
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState<GlobalLegacyImageAsset[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<GlobalImageSource | "all">("all");
  const [resolution, setResolution] = useState<ProductImageResolution>("1920");
  const [compression, setCompression] = useState<ImageCompressionPreset>(() =>
    getImageCompressionPreset(),
  );
  const [rows, setRows] = useState<Row[]>([]);
  const latestRows = useRef(rows);
  latestRows.current = rows;
  const [loading, setLoading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [optimizing, setOptimizing] = useState(false);
  const [cleanupScan, setCleanupScan] = useState<SafeCleanupScan | null>(null);
  const [scanningCleanup, setScanningCleanup] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [thumbnailBackfilling, setThumbnailBackfilling] = useState(false);
  const [thumbnailProgress, setThumbnailProgress] =
    useState<ProductThumbnailBackfillProgress | null>(null);
  const [thumbnailResult, setThumbnailResult] = useState<ProductThumbnailBackfillResult | null>(
    null,
  );
  const sourceFileCache = useRef(new Map<string, File>());
  const previewRunId = useRef(0);
  /** The choice that was just converted; its results stay instead of being analyzed again. */
  const convertedChoice = useRef("");

  const visibleAssets = useMemo(
    () => (filter === "all" ? assets : assets.filter((asset) => asset.source === filter)),
    [assets, filter],
  );
  const selectedAssets = useMemo(
    () => assets.filter((asset) => selected.has(asset.key)),
    [assets, selected],
  );
  const selectedSignature = useMemo(
    () => selectedAssets.map((asset) => asset.key).join("|"),
    [selectedAssets],
  );

  const sourceCounts = useMemo(() => {
    const counts: Record<string, number> = { all: assets.length };
    for (const item of assets) counts[item.source] = (counts[item.source] ?? 0) + 1;
    return counts;
  }, [assets]);

  const totals = useMemo(() => {
    const conversions = rows.flatMap((row) => (row.conversion ? [row.conversion] : []));
    const before = conversions.reduce((sum, item) => sum + item.source.bytes, 0);
    const after = conversions.reduce((sum, item) => sum + item.output.bytes, 0);
    const reduction = before > 0 ? Math.round((1 - after / before) * 100) : 0;
    return { before, after, reduction, count: conversions.length };
  }, [rows]);

  const load = async () => {
    if (!enabled || loading || optimizing) return;
    setLoading(true);
    try {
      const next = await loadGlobalLegacyImageAssets();
      sourceFileCache.current.clear();
      convertedChoice.current = "";
      setAssets(next);
      setSelected(new Set(next.map((asset) => asset.key)));
      setRows([]);
      toast.success(
        `Found ${next.length} image reference${next.length === 1 ? "" : "s"} across the dashboard.`,
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Global image scan failed.");
    } finally {
      setLoading(false);
    }
  };

  const toggleVisible = (checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const item of visibleAssets) {
        if (checked) next.add(item.key);
        else next.delete(item.key);
      }
      return next;
    });
  };

  const analyzeAssets = async (items: GlobalLegacyImageAsset[]) => {
    if (!items.length || optimizing) return;
    const runId = ++previewRunId.current;
    setAnalyzing(true);
    setRows(items.map<Row>((asset) => ({ asset, status: "analyzing" })));

    const next: Row[] = [];
    for (const item of items) {
      if (previewRunId.current !== runId) return;
      try {
        let file = sourceFileCache.current.get(item.key);
        if (!file) {
          file = await downloadGlobalLegacyImage(item);
          sourceFileCache.current.set(item.key, file);
        }
        const conversion = await convertProductImageToWebp(file, resolution, compression);
        if (previewRunId.current !== runId) return;
        next.push({ asset: item, conversion, status: "ready" });
      } catch (cause) {
        next.push({
          asset: item,
          status: "failed",
          error: cause instanceof Error ? cause.message : "Unable to analyze this image.",
        });
      }
      setRows([...next]);
    }
    if (previewRunId.current === runId) setAnalyzing(false);
  };

  const analyze = async () => {
    if (!selectedAssets.length || analyzing || optimizing) return;
    await analyzeAssets(selectedAssets);
  };

  useEffect(() => {
    if (!open || !enabled || !selectedAssets.length || optimizing || loading) return;
    if (convertedChoice.current === `${selectedSignature}~${resolution}~${compression}`) return;
    convertedChoice.current = "";
    const timer = window.setTimeout(() => {
      void analyzeAssets(selectedAssets);
    }, 350);
    return () => window.clearTimeout(timer);
    // Recalculate automatically whenever the chosen output settings or selection changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, enabled, selectedSignature, resolution, compression, optimizing, loading]);

  const scanCleanup = async () => {
    if (scanningCleanup || cleaning || optimizing) return;
    setScanningCleanup(true);
    try {
      const result = await scanSafeOldOriginals();
      setCleanupScan(result);
      if (result.candidates.length) {
        toast.success(
          `Found ${result.candidates.length} safe old original${result.candidates.length === 1 ? "" : "s"} · ${formatImageBytes(result.reclaimableBytes)} reclaimable.`,
        );
      } else {
        toast.success("No safe old originals are waiting for cleanup.");
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Old-original cleanup scan failed.");
    } finally {
      setScanningCleanup(false);
    }
  };

  const cleanOldOriginals = async () => {
    if (!cleanupScan?.candidates.length || cleaning || optimizing) return;
    const confirmed = await confirm({
      title: ar ? "حذف الصور الأصلية القديمة؟" : "Delete old originals?",
      description: localizeMessage(
        `Permanently delete ${cleanupScan.candidates.length} unreferenced old original${cleanupScan.candidates.length === 1 ? "" : "s"} and reclaim about ${formatImageBytes(cleanupScan.reclaimableBytes)}? References will be checked again immediately before deletion. This cannot be undone.`,
      ),
      confirmLabel: t("Delete"),
      destructive: true,
    });
    if (!confirmed) return;

    setCleaning(true);
    try {
      const result = await deleteSafeOldOriginals(cleanupScan.candidates);
      if (result.deleted) {
        toast.success(
          `Deleted ${result.deleted} safe old original${result.deleted === 1 ? "" : "s"} · reclaimed ${formatImageBytes(result.reclaimedBytes)}.`,
        );
      }
      if (result.failed.length) {
        toast.error(
          `${result.failed.length} file${result.failed.length === 1 ? "" : "s"} could not be deleted and were left untouched.`,
        );
      }
      const refreshed = await scanSafeOldOriginals();
      setCleanupScan(refreshed);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Safe cleanup failed.");
    } finally {
      setCleaning(false);
    }
  };

  const backfillProductThumbnails = async () => {
    if (thumbnailBackfilling || loading || analyzing || optimizing || cleaning || scanningCleanup) {
      return;
    }

    const confirmed = await confirm({
      title: ar ? "إنشاء الصور المصغّرة؟" : "Generate thumbnails?",
      description: localizeMessage(
        "Generate lightweight 480px WebP thumbnails for all active primary product images still missing them? Processing stays sequential and original product images remain unchanged.",
      ),
      confirmLabel: ar ? "إنشاء" : "Generate",
    });
    if (!confirmed) return;

    setThumbnailBackfilling(true);
    setThumbnailProgress(null);
    setThumbnailResult(null);

    try {
      const result = await backfillStorefrontProductThumbnails(250, setThumbnailProgress);
      setThumbnailResult(result);

      if (result.processed) {
        const saved = Math.max(0, result.sourceBytes - result.thumbnailBytes);
        toast.success(
          `Generated ${result.processed} product card thumbnail${result.processed === 1 ? "" : "s"} · about ${formatImageBytes(saved)} lighter for card requests.`,
        );
      } else if (!result.failed.length) {
        toast.success("All active primary product images already have card thumbnails.");
      }

      if (result.failed.length) {
        toast.error(
          `${result.failed.length} thumbnail${result.failed.length === 1 ? "" : "s"} could not be generated and the original images remain untouched.`,
        );
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Product thumbnail backfill failed.");
    } finally {
      setThumbnailBackfilling(false);
    }
  };

  const optimize = async () => {
    const ready = rows.filter((row) => row.status === "ready" && row.conversion);
    if (!ready.length || optimizing) return;
    const confirmed = await confirm({
      title: ar ? "تحويل الصور إلى WebP؟" : "Convert images to WebP?",
      description: localizeMessage(
        `Convert ${ready.length} analyzed image reference${ready.length === 1 ? "" : "s"} to WebP and update their database references? Existing source files are kept for safety.`,
      ),
      confirmLabel: ar ? "تحويل" : "Convert",
    });
    if (!confirmed) return;

    // An analysis that still runs would write over the results of the conversion.
    previewRunId.current += 1;
    setAnalyzing(false);
    setOptimizing(true);
    // The analysis went on while the question was open.
    const next = [...latestRows.current];
    const savedByKey = new Map<string, GlobalLegacyImageAsset>();

    for (let index = 0; index < next.length; index += 1) {
      const row = next[index];
      if (row.status !== "ready" || !row.conversion) continue;
      try {
        const saved = await replaceGlobalLegacyImageWithWebp(row.asset, row.conversion.file);
        savedByKey.set(saved.key, saved);
        next[index] = { ...row, asset: saved, status: "done" };
      } catch (cause) {
        next[index] = {
          ...row,
          status: "failed",
          error: cause instanceof Error ? cause.message : "Conversion failed.",
        };
      }
      setRows([...next]);
    }

    if (savedByKey.size) {
      setAssets((current) => current.map((item) => savedByKey.get(item.key) ?? item));
      toast.success(
        `${savedByKey.size} old image reference${savedByKey.size === 1 ? "" : "s"} optimized.`,
      );
    }
    const failed = next.filter((row) => row.status === "failed").length;
    if (failed) toast.error(`${failed} image${failed === 1 ? "" : "s"} need manual review.`);
    convertedChoice.current = `${selectedSignature}~${resolution}~${compression}`;
    setOptimizing(false);
  };

  if (!enabled) return null;

  const allVisibleSelected =
    visibleAssets.length > 0 && visibleAssets.every((asset) => selected.has(asset.key));
  const sourceLabel = (source: GlobalImageSource | "all") => SOURCE_LABELS[source][ar ? 1 : 0];
  const size = (value: string) => <bdi dir="ltr">{value}</bdi>;
  const spin = <Loader2 className="animate-spin" aria-hidden="true" />;

  return (
    <section className="sc-box st-optimizer" data-image-optimizer>
      {confirmDialog}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen((value) => !value);
          if (!open && !assets.length) void load();
        }}
        className="st-optimizer-open"
      >
        <span className="grow">
          <span className="sc-strong">{t("Global old-image WebP optimizer")}</span>
          <span className="sc-sub-line">
            {t("Products, brands, categories, hero and media library in one scan.")}
          </span>
        </span>
        <span className="sc-muted st-optimizer-tag">{t("Admin · safe migration")}</span>
        <ChevronDown aria-hidden="true" />
      </button>

      {open ? (
        <div className="st-optimizer-body">
          <section className="st-part">
            <div className="st-part-head">
              <div className="grow">
                <h2 className="sc-strong">{t("Mobile product-card thumbnails")}</h2>
                <p className="sc-muted">
                  {t(
                    "Creates dedicated 480px WebP files for primary product cards. Product-page originals remain unchanged. Runs one image at a time to stay phone-friendly.",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void backfillProductThumbnails()}
                disabled={
                  thumbnailBackfilling ||
                  loading ||
                  analyzing ||
                  optimizing ||
                  cleaning ||
                  scanningCleanup
                }
                className="sc-btn is-tall"
              >
                {thumbnailBackfilling ? spin : <WandSparkles aria-hidden="true" />}
                {thumbnailBackfilling ? t("Generating…") : t("Generate all missing thumbnails")}
              </button>
            </div>

            {thumbnailProgress ? (
              <div className="st-progress" role="status">
                <span className="grow">
                  {thumbnailBackfilling ? (
                    <>
                      {ar ? "عم نعالج" : "Processing"}: <bdi>{thumbnailProgress.currentLabel}</bdi>
                    </>
                  ) : (
                    t("Thumbnail pass complete")
                  )}
                </span>
                <span>{size(`${thumbnailProgress.completed}/${thumbnailProgress.total}`)}</span>
                <progress
                  aria-label={t("Mobile product-card thumbnails")}
                  max={thumbnailProgress.total || 1}
                  value={thumbnailProgress.completed}
                />
              </div>
            ) : null}

            {thumbnailResult ? (
              <Figures
                items={[
                  [ar ? "صور انعملت" : "Generated", String(thumbnailResult.processed)],
                  [ar ? "بعدها ناقصة" : "Still pending", String(thumbnailResult.remaining)],
                  [
                    ar ? "حجم الصور الأصلية" : "Source bytes",
                    formatImageBytes(thumbnailResult.sourceBytes),
                  ],
                  [
                    ar ? "حجم الصور المصغّرة" : "Card thumbnails",
                    formatImageBytes(thumbnailResult.thumbnailBytes),
                  ],
                ]}
              />
            ) : null}
          </section>

          <section className="st-part">
            <div className="sc-tabs-row">
              <ListStatusTabs<GlobalImageSource | "all">
                label={t("Source")}
                value={filter}
                onChange={setFilter}
                tabs={(Object.keys(SOURCE_LABELS) as Array<GlobalImageSource | "all">).map(
                  (source) => ({
                    value: source,
                    label: sourceLabel(source),
                    count: loading ? null : (sourceCounts[source] ?? 0),
                  }),
                )}
              />
            </div>

            <div className="st-convert">
              <Field label={t("Max resolution")}>
                <select
                  value={resolution}
                  onChange={(event) => {
                    setResolution(event.target.value as ProductImageResolution);
                  }}
                >
                  {PRODUCT_IMAGE_RESOLUTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {t(option.label)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field
                label={
                  <>
                    {t("WebP quality")}
                    <span className="sc-muted">
                      {t("Encoder quality")}{" "}
                      {Math.round(imageCompressionQuality(compression) * 100)}%
                    </span>
                  </>
                }
              >
                <select
                  value={compression}
                  onChange={(event) => {
                    const value = event.target.value as ImageCompressionPreset;
                    setCompression(value);
                    setImageCompressionPreset(value);
                  }}
                >
                  {IMAGE_COMPRESSION_PRESETS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {ar ? COMPRESSION_LABELS_AR[option.value] : option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="st-convert-actions">
                <button
                  type="button"
                  onClick={() => void analyze()}
                  disabled={
                    !selectedAssets.length ||
                    analyzing ||
                    optimizing ||
                    loading ||
                    thumbnailBackfilling
                  }
                  className="sc-btn is-tall"
                >
                  {analyzing ? spin : null}
                  {t("Analyze selected")}
                </button>
                <button
                  type="button"
                  onClick={() => void optimize()}
                  disabled={
                    optimizing ||
                    thumbnailBackfilling ||
                    !rows.some((row) => row.status === "ready")
                  }
                  className="sc-btn is-tall is-primary"
                >
                  {optimizing ? spin : null}
                  {t("Convert all ready")}
                </button>
              </div>
            </div>

            {totals.count ? (
              <Figures
                items={[
                  [ar ? "صور انفحصت" : "Analyzed", String(totals.count)],
                  [t("Before"), formatImageBytes(totals.before)],
                  [t("After"), formatImageBytes(totals.after)],
                  [ar ? "التوفير المتوقع" : "Estimated saving", `${totals.reduction}%`],
                ]}
              />
            ) : null}

            <div className="st-part-head">
              <label className="st-check">
                <input
                  type="checkbox"
                  checked={allVisibleSelected}
                  onChange={(event) => toggleVisible(event.target.checked)}
                />
                <span>
                  {t("Select visible (")}
                  {visibleAssets.length})
                </span>
              </label>
              <span className="sc-muted">
                {ar ? `${selectedAssets.length} محددة` : `${selectedAssets.length} total selected`}
              </span>
              <span className="sc-muted st-safe">
                <ShieldCheck aria-hidden="true" />
                {t("Database reference changes only after WebP upload succeeds")}
              </span>
            </div>

            {visibleAssets.length ? (
              <div className="st-optimize-list" aria-busy={analyzing || optimizing}>
                <div className="st-optimize-head" aria-hidden="true">
                  <span>{t("Image")}</span>
                  <span>{t("Before conversion")}</span>
                  <span>{t("After conversion")}</span>
                  <span>{ar ? "التوفير" : "Saved"}</span>
                  <span>{t("Status")}</span>
                </div>
                <ul>
                  {visibleAssets.map((item) => {
                    const row = rows.find((candidate) => candidate.asset.key === item.key);
                    const conversion = row?.conversion;
                    const saving =
                      conversion && conversion.source.bytes > 0
                        ? Math.round((1 - conversion.output.bytes / conversion.source.bytes) * 100)
                        : null;
                    const mime =
                      formatMime(conversion ? conversion.source.mimeType : item.mimeType) ||
                      (ar ? "صيغة غير معروفة" : "Unknown");
                    return (
                      <li key={item.key} data-optimize={item.key}>
                        <label className="st-check">
                          <input
                            type="checkbox"
                            aria-label={`${t("Use")}: ${item.label}`}
                            checked={selected.has(item.key)}
                            disabled={analyzing || optimizing}
                            onChange={() => {
                              setSelected((current) => {
                                const next = new Set(current);
                                if (next.has(item.key)) next.delete(item.key);
                                else next.add(item.key);
                                return next;
                              });
                              // Automatic preview recalculates for the new selection.
                            }}
                          />
                          <Thumb src={item.url} />
                          <span className="grow">
                            <span className="sc-one-line sc-strong" dir="auto">
                              {item.label}
                            </span>
                            <span className="sc-muted sc-one-line" title={item.fileName}>
                              {sourceLabel(item.source)}
                              {item.fileName === item.label ? null : <> · {size(item.fileName)}</>}
                            </span>
                          </span>
                        </label>
                        <dl className="st-state" data-when={t("Before")}>
                          <dt className="sr-only">{t("Current size")}</dt>
                          <dd className="sc-strong">
                            {conversion
                              ? size(formatImageBytes(conversion.source.bytes))
                              : item.sizeBytes
                                ? size(formatImageBytes(item.sizeBytes))
                                : t("Run Analyze")}
                          </dd>
                          <dt className="sr-only">{t("Current format")}</dt>
                          <dd className="sc-muted">{size(mime)}</dd>
                          <dt className="sr-only">{t("Current resolution")}</dt>
                          <dd className="sc-muted">
                            {conversion
                              ? size(`${conversion.source.width} × ${conversion.source.height}`)
                              : t("Analyze to inspect")}
                          </dd>
                        </dl>
                        <dl className="st-state" data-when={t("After")}>
                          {conversion ? (
                            <>
                              <dt className="sr-only">{t("After WebP size")}</dt>
                              <dd className="sc-strong">
                                {size(formatImageBytes(conversion.output.bytes))}
                              </dd>
                              <dt className="sr-only">{t("After format")}</dt>
                              <dd className="sc-muted">{size("WEBP")}</dd>
                              <dt className="sr-only">{t("New resolution")}</dt>
                              <dd className="sc-muted">
                                {size(`${conversion.output.width} × ${conversion.output.height}`)}
                              </dd>
                            </>
                          ) : (
                            <>
                              <dt className="sr-only">{t("After WebP size")}</dt>
                              <dd className="sc-muted">—</dd>
                            </>
                          )}
                        </dl>
                        <div className="st-saving">
                          {saving !== null && conversion ? (
                            <>
                              <span className={saving >= 0 ? "st-good" : "sc-warn"}>
                                {ar
                                  ? `${saving >= 0 ? "أصغر" : "أكبر"} بـ ${Math.abs(saving)}%`
                                  : saving >= 0
                                    ? `${saving}% smaller`
                                    : `${Math.abs(saving)}% larger`}
                              </span>
                              <span className="sc-muted">
                                {saving < 0
                                  ? size(
                                      `+${formatImageBytes(conversion.output.bytes - conversion.source.bytes)}`,
                                    )
                                  : ar
                                    ? size(
                                        formatImageBytes(
                                          conversion.source.bytes - conversion.output.bytes,
                                        ),
                                      )
                                    : `Saved ${formatImageBytes(conversion.source.bytes - conversion.output.bytes)}`}
                              </span>
                            </>
                          ) : (
                            <span className="sc-muted">—</span>
                          )}
                        </div>
                        <div className="st-optimize-state">
                          {row ? (
                            <Pill tone={ROW_STATES[row.status][0]}>
                              {row.status === "failed" && ar
                                ? "ما مشي"
                                : t(ROW_STATES[row.status][1])}
                            </Pill>
                          ) : (
                            <span className="sc-muted">{t("Not analyzed")}</span>
                          )}
                          {row?.error ? (
                            <span className="sc-bad" title={row.error}>
                              {localizeMessage(row.error)}
                            </span>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : (
              <p role="status" className="sc-muted st-optimize-none">
                {loading
                  ? ar
                    ? "عم نفحص كل الصور…"
                    : "Scanning all images…"
                  : ar
                    ? "ما في صور من هالمصدر."
                    : "No images from this source."}
              </p>
            )}

            <div className="st-part-head">
              <p className="sc-muted grow">
                {t(
                  "JPG, PNG, AVIF and existing WebP are supported. GIF, SVG and HEIC/HEIF are skipped for manual review.",
                )}
              </p>
              <button
                type="button"
                onClick={() => void load()}
                disabled={loading || analyzing || optimizing || thumbnailBackfilling}
                className="sc-btn is-ghost"
              >
                <RefreshCw className={loading ? "animate-spin" : ""} aria-hidden="true" />
                {t("Rescan all sources")}
              </button>
            </div>
          </section>

          <section className="st-part">
            <div className="st-part-head">
              <div className="grow">
                <h2 className="sc-strong">{t("Clean old originals safely")}</h2>
                <p className="sc-muted">
                  {t(
                    "Scans managed media storage and only proposes old files with no current Product, Variant, Brand, Category, Hero, Media Library or Store Logo reference. Optimized files are never cleanup candidates.",
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void scanCleanup()}
                disabled={scanningCleanup || cleaning || optimizing}
                className="sc-btn is-tall"
              >
                {scanningCleanup ? spin : <RefreshCw aria-hidden="true" />}
                {t("Scan old originals")}
              </button>
            </div>

            {cleanupScan ? (
              <>
                <Figures
                  items={[
                    [ar ? "حذفها آمن" : "Safe to delete", String(cleanupScan.candidates.length)],
                    [
                      ar ? "مساحة بترجع" : "Space to reclaim",
                      formatImageBytes(cleanupScan.reclaimableBytes),
                    ],
                    [
                      ar ? "ملفات انفحصت" : "Storage objects scanned",
                      String(cleanupScan.scannedObjects),
                    ],
                    [
                      ar ? "صور مستعملة ومحمية" : "Known references protected",
                      String(cleanupScan.referencedObjects),
                    ],
                  ]}
                />
                {cleanupScan.candidates.length ? (
                  <>
                    <ul className="st-old-files">
                      {cleanupScan.candidates.slice(0, 100).map((item) => (
                        <li key={item.key}>
                          <span className="grow">
                            <bdi dir="ltr" className="st-code">
                              {item.objectPath}
                            </bdi>
                            <span className="sc-muted">
                              <bdi dir="ltr">{item.mimeType || t("image")}</bdi>{" "}
                              {t("· no active database reference")}
                            </span>
                          </span>
                          {size(formatImageBytes(item.sizeBytes))}
                        </li>
                      ))}
                    </ul>
                    <div className="st-part-head">
                      <span className="sc-muted st-safe grow">
                        <ShieldCheck aria-hidden="true" />
                        {t("References are checked again immediately before deletion.")}
                      </span>
                      <button
                        type="button"
                        onClick={() => void cleanOldOriginals()}
                        disabled={cleaning || scanningCleanup || optimizing || thumbnailBackfilling}
                        className="sc-btn is-tall is-danger"
                      >
                        {cleaning ? spin : <Trash2 aria-hidden="true" />}
                        <span>
                          {t("Delete")} {cleanupScan.candidates.length} {t("safe originals ·")}{" "}
                          {size(formatImageBytes(cleanupScan.reclaimableBytes))}
                        </span>
                      </button>
                    </div>
                  </>
                ) : (
                  <p role="status" className="sc-notice" data-tone="good">
                    {t("Nothing is eligible for safe cleanup right now.")}
                  </p>
                )}
              </>
            ) : null}
          </section>
        </div>
      ) : null}
    </section>
  );
}

function Figures({ items }: { items: [label: string, value: string][] }) {
  return (
    <dl className="sc-figures">
      {items.map(([label, value]) => (
        <div key={label} className="sc-figure">
          <dt>{label}</dt>
          <dd>
            <bdi dir="ltr">{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}
