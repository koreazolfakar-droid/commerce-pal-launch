import "@/dashboard/styles/product-variants.css";
import {
  ConditionFields,
  EditorInput,
  ProfitDetails,
  WarrantyFields,
} from "@/dashboard/components/products/AdvancedProductFields";
import {
  EMPTY_CATALOG_DETAILS,
  generateVariantOptions,
  optionalNumber,
  productCondition,
  type CatalogDetails,
} from "@/lib/advancedProduct";
import { latinNumberInput } from "@/lib/numberInput";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useMediaQuery } from "@/dashboard/hooks/useMediaQuery";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  UploadCloud,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { localizeMessage, toast } from "@/dashboard/lib/toast";
import Dialog from "@/dashboard/components/page/Dialog";
import MoreMenu from "@/dashboard/components/page/MoreMenu";
import Pill from "@/dashboard/components/page/Pill";
import Thumb from "@/dashboard/components/page/Thumb";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import ProductColorPicker from "@/dashboard/components/products/ProductColorPicker";
import { VariantOptionInput } from "@/dashboard/components/products/VariantOptionInput";
import ImageOptimizationPreview from "@/dashboard/components/ImageOptimizationPreview";
import { useSmartImageEditor } from "@/dashboard/components/SmartImageEditor";
import {
  getProductImageResolution,
  setProductImageResolution,
  type ProductImageResolution,
} from "@/dashboard/lib/imageProcessing";
import type { ProductTypeProfile } from "@/dashboard/lib/productTypes";
import {
  GENERAL_VARIANT_OPTION_FIELDS,
  cleanVariantOptions,
  otherVariantOptionNames,
  readVariantOption,
  variantGeneratorExample,
  variantOptionFields,
  variantStorageSuggestions,
  variantTitleFromOptions,
  variantTypeHasColor,
  writeVariantOption,
  type VariantOptionField,
} from "@/dashboard/lib/variantOptionFields";
import { productColorName, productSwatchColor } from "@/lib/productColorPalette";
import { localizedVariantOptions } from "@/lib/productOptionDisplay";

import {
  clearDashboardVariantImage,
  deleteDashboardProductVariant,
  loadDashboardProductVariants,
  reorderDashboardProductVariants,
  saveAdvancedVariantBatch,
  uploadDashboardVariantImage,
  type DashboardProductVariant,
  type DashboardProductVariantInput,
  type DashboardVariantOptionValue,
} from "@/dashboard/data/productManagement";

type VariantDraft = {
  title: string;
  color: string;
  storage: string;
  sku: string;
  barcode: string;
  price: string;
  compareAt: string;
  stock: string;
  trackInventory: boolean;
  allowBackorder: boolean;
  imageUrl: string;
  sortOrder: number;
  isActive: boolean;
  baseOptions: Record<string, DashboardVariantOptionValue>;
  details: CatalogDetails;
  warrantyOverride: boolean;
  expectedCost: string;
};

const EMPTY_DRAFT: VariantDraft = {
  title: "",
  color: "",
  storage: "",
  sku: "",
  barcode: "",
  price: "0",
  compareAt: "",
  stock: "0",
  trackInventory: true,
  allowBackorder: false,
  imageUrl: "",
  sortOrder: 0,
  isActive: true,
  baseOptions: {},
  details: EMPTY_CATALOG_DETAILS,
  warrantyOverride: false,
  expectedCost: "",
};

function optionText(options: Record<string, DashboardVariantOptionValue>, keys: string[]) {
  for (const key of keys) {
    const value = options[key];
    if (typeof value === "string" || typeof value === "number") return String(value);
  }
  return "";
}

function draftFromVariant(variant: DashboardProductVariant): VariantDraft {
  return {
    title: variant.title,
    color: optionText(variant.options, ["color", "Color", "colour"]),
    storage: optionText(variant.options, ["storage", "Storage", "capacity", "Capacity"]),
    sku: variant.sku,
    barcode: variant.barcode,
    price: String(variant.price),
    compareAt: variant.compareAt == null ? "" : String(variant.compareAt),
    stock: String(variant.stock),
    trackInventory: variant.trackInventory,
    allowBackorder: variant.allowBackorder,
    imageUrl: variant.imageUrl,
    sortOrder: variant.sortOrder,
    isActive: variant.isActive,
    baseOptions: { ...variant.options },
    details: {
      ...EMPTY_CATALOG_DETAILS,
      ...variant.details,
      condition: variant.details?.condition || productCondition(variant.options.condition) || "",
      modelNumber:
        variant.details?.modelNumber ||
        optionText(variant.options, ["Model Number", "model number"]),
    },
    warrantyOverride: variant.warrantyOverride === true,
    expectedCost: variant.expectedCost == null ? "" : String(variant.expectedCost),
  };
}

/** Saved options without a field of their own. "Title: Default Title" only says that there is no option. */
function otherOptionNames(
  sources: Array<Record<string, DashboardVariantOptionValue>>,
  shownKeys: readonly string[],
) {
  return otherVariantOptionNames(sources, shownKeys).filter(
    (name) =>
      !(
        /^title$/i.test(name) &&
        sources.every((options) =>
          /^(?:default(?:\s+title)?)?$/i.test(readVariantOption(options, name)),
        )
      ),
  );
}

function buildInput(
  draft: VariantDraft,
  fields: readonly VariantOptionField[] = [],
): DashboardProductVariantInput {
  let options = { ...draft.baseOptions };
  for (const key of ["color", "Color", "colour"]) delete options[key];
  for (const key of ["storage", "Storage", "capacity", "Capacity"]) delete options[key];
  if (draft.color.trim()) options.color = draft.color.trim();
  if (draft.storage.trim()) options.storage = draft.storage.trim();
  delete options.condition;
  if (draft.details.condition) options.condition = draft.details.condition;
  if (draft.details.modelNumber.trim()) options["Model Number"] = draft.details.modelNumber.trim();
  else delete options["Model Number"];
  options = cleanVariantOptions(options);

  const price = Number(draft.price);
  const compareAt = draft.compareAt.trim() ? Number(draft.compareAt) : null;
  const stock = Number(draft.stock);
  // An empty input is not an intentional free product: Number("") becomes 0.
  if (!draft.price.trim() || !Number.isFinite(price) || price < 0)
    throw new Error("Enter a valid variant price.");
  if (compareAt != null && (!Number.isFinite(compareAt) || compareAt < price)) {
    throw new Error("Compare-at price cannot be below the variant selling price.");
  }
  if (!draft.stock.trim() || !Number.isInteger(stock) || stock < 0) {
    throw new Error("Stock must be a non-negative whole number.");
  }

  const details = { ...draft.details };
  if (!draft.warrantyOverride) delete (details as Partial<CatalogDetails>).warranty;
  return {
    details:
      draft.warrantyOverride || draft.details.condition || draft.details.modelNumber
        ? details
        : null,
    expectedCost: optionalNumber(draft.expectedCost),
    title: draft.title.trim() || variantTitleFromOptions(options, fields) || "Default",
    sku: draft.sku,
    barcode: draft.barcode,
    price,
    compareAt,
    stock,
    trackInventory: draft.trackInventory,
    allowBackorder: draft.allowBackorder,
    options,
    imageUrl: draft.imageUrl,
    sortOrder: draft.sortOrder,
    isActive: draft.isActive,
  };
}

function formatMoney(value: number) {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function ProductVariantManager({
  productId,
  productType = null,
  productImageSources: imageSources,
  onCountChange,
  onSingleVariantChange,
  onBusyChange,
}: {
  productId: string;
  /** Decides which option fields the window shows. Null keeps the general ones. */
  productType?: ProductTypeProfile | null;
  productImageSources?: string[];
  onCountChange?: (count: number) => void;
  onSingleVariantChange?: (variant: DashboardProductVariant | null) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  /** Phones have no pencil in the row: the name opens the window and says so. */
  const nameEdits = useMediaQuery("(max-width: 1023px)");
  const productImageSources = [...new Set(imageSources?.filter(Boolean))];
  const [selectedVariants, setSelectedVariants] = useState<string[]>([]);
  const [bulkPrice, setBulkPrice] = useState("");
  const [generating, setGenerating] = useState(false);
  const generatorId = useId();
  const [dimensionText, setDimensionText] = useState("");
  /** The names "Generate and save" would add. Empty while the text is not complete yet. */
  const generated = useMemo(() => {
    try {
      return generateVariantOptions(dimensionText).map((entry) =>
        Object.values(entry).join(" / ").slice(0, 180),
      );
    } catch {
      return [];
    }
  }, [dimensionText]);
  const [generationPrice, setGenerationPrice] = useState("");
  const [customOptionName, setCustomOptionName] = useState("");
  const [customOptionValue, setCustomOptionValue] = useState("");
  const [variants, setVariants] = useState<DashboardProductVariant[]>([]);
  const [canDelete, setCanDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingVariantId, setDeletingVariantId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DashboardProductVariant | null>(null);
  const [uploading, setUploading] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const mutationLockRef = useRef(false);
  const imageLockRef = useRef(false);
  const reorderLockRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const movedRef = useRef<string | null>(null);
  const savedDraftRef = useRef<VariantDraft>(EMPTY_DRAFT);
  const imageEditGenerationRef = useRef(0);
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null);
  const [imageResolution, setImageResolution] = useState<ProductImageResolution>(() =>
    getProductImageResolution(),
  );
  const [editing, setEditing] = useState<DashboardProductVariant | null>(null);
  const [draft, setDraft] = useState<VariantDraft>(EMPTY_DRAFT);
  const [open, setOpen] = useState(false);
  // Fields outside the type that this version needs because it has a value there.
  const [extraFields, setExtraFields] = useState({ color: false, storage: false });
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);
  const [activeOption, setActiveOption] = useState<string | null>(null);
  const typeFields = variantOptionFields(productType?.id);
  const typeOptionKeys = (typeFields ?? []).map((field) => field.key);
  const showColor = variantTypeHasColor(productType?.id) || extraFields.color;
  const showStorage = !typeFields || Boolean(productType?.variantOption) || extraFields.storage;
  // A product without a known type keeps the general fields in the folded section.
  const foldedFields = typeFields ? [] : GENERAL_VARIANT_OPTION_FIELDS;
  const shownOptionKeys = [...typeOptionKeys, ...foldedFields.map((field) => field.key)];
  const otherOptions = otherOptionNames(
    [editing?.options ?? {}, draft.baseOptions],
    shownOptionKeys,
  );
  const setOption = (key: string, value: string) =>
    setDraft((current) => ({
      ...current,
      baseOptions: writeVariantOption(current.baseOptions, key, value),
    }));
  const dirtyVariant =
    open &&
    (JSON.stringify(draft) !== JSON.stringify(savedDraftRef.current) || pendingImageFile !== null);
  useDashboardUnsavedChanges(dirtyVariant);
  useLayoutEffect(() => {
    onBusyChange?.(
      loading ||
        saving ||
        uploading ||
        imageBusy ||
        reordering ||
        deletingVariantId !== null ||
        dirtyVariant,
    );
    return () => onBusyChange?.(false);
  }, [
    onBusyChange,
    loading,
    saving,
    uploading,
    imageBusy,
    reordering,
    deletingVariantId,
    dirtyVariant,
  ]);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageEditor = useSmartImageEditor();
  const onCountChangeRef = useRef(onCountChange);
  const onSingleVariantChangeRef = useRef(onSingleVariantChange);

  useEffect(() => {
    onCountChangeRef.current = onCountChange;
    onSingleVariantChangeRef.current = onSingleVariantChange;
  }, [onCountChange, onSingleVariantChange]);

  const publishState = useCallback((next: DashboardProductVariant[]) => {
    setVariants(next);
    onCountChangeRef.current?.(next.length);
    onSingleVariantChangeRef.current?.(next.length === 1 ? next[0] : null);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const workspace = await loadDashboardProductVariants(productId);
      publishState(workspace.variants);
      setCanDelete(workspace.role === "admin");
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unable to load variants.";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [productId, publishState]);

  useEffect(() => {
    void load();
  }, [load]);

  // A row that moves drops the keyboard focus: give it back to the same menu.
  useLayoutEffect(() => {
    const moved = movedRef.current;
    if (!moved || (document.activeElement && document.activeElement !== document.body)) return;
    movedRef.current = null;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-variant="${moved}"] [aria-haspopup="menu"]`)
      ?.focus({ preventScroll: true });
  }, [variants]);

  const openCreate = () => {
    if (saving || uploading || imageBusy || reordering || deletingVariantId) return;
    imageEditGenerationRef.current += 1;
    const next = { ...EMPTY_DRAFT, baseOptions: {}, sortOrder: variants.length * 10 };
    savedDraftRef.current = next;
    setPendingImageFile(null);
    setCustomOptionName("");
    setCustomOptionValue("");
    setExtraFields({ color: false, storage: false });
    setMoreOptionsOpen(false);
    setActiveOption(null);
    setEditing(null);
    setDraft(next);
    setOpen(true);
  };

  const openEdit = (variant: DashboardProductVariant) => {
    if (saving || uploading || imageBusy || reordering || deletingVariantId) return;
    imageEditGenerationRef.current += 1;
    const next = draftFromVariant(variant);
    savedDraftRef.current = next;
    setPendingImageFile(null);
    setCustomOptionName("");
    setCustomOptionValue("");
    setExtraFields({ color: Boolean(next.color), storage: Boolean(next.storage) });
    // A saved value must be seen, so the folded section starts open when it holds one.
    setMoreOptionsOpen(otherOptionNames([variant.options], typeOptionKeys).length > 0);
    setActiveOption(null);
    setEditing(variant);
    setDraft(next);
    setOpen(true);
  };

  const addCustomOption = () => {
    const name = customOptionName.trim().replace(/\s+/g, " ");
    const value = customOptionValue.trim();
    if (!name || !value) return;
    if (/^(?:__proto__|prototype|constructor)$/i.test(name)) {
      toast.error(ar ? "اختر اسماً آخر لهذا الخيار." : "Choose another name for this option.");
      return;
    }
    if (/^colou?r$/i.test(name) && !showColor) {
      setExtraFields((current) => ({ ...current, color: true }));
      setDraft((current) => ({ ...current, color: value }));
    } else if (/^(?:storage|capacity)$/i.test(name) && !showStorage) {
      setExtraFields((current) => ({ ...current, storage: true }));
      setDraft((current) => ({ ...current, storage: value }));
    } else if (
      !otherVariantOptionNames([{ [name]: value }], [...shownOptionKeys, ...otherOptions]).length
    ) {
      toast.error(
        ar ? "لهذا الخيار خانة خاصة به فوق." : "This option already has its own field above.",
      );
      return;
    } else {
      setOption(name, value);
    }
    setCustomOptionName("");
    setCustomOptionValue("");
  };

  const requestCloseVariant = () => {
    if (saving || uploading || imageBusy) return;
    if (dirtyVariant) {
      setConfirmDiscard(true);
      return;
    }
    imageEditGenerationRef.current += 1;
    setPendingImageFile(null);
    setOpen(false);
  };

  const save = async () => {
    if (
      saving ||
      mutationLockRef.current ||
      uploading ||
      imageBusy ||
      reordering ||
      deletingVariantId
    )
      return;
    let input: DashboardProductVariantInput;
    try {
      input = buildInput(draft, typeFields ?? []);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Invalid variant."));
      return;
    }

    if (pendingImageFile) {
      toast.error(t("Upload or cancel the selected variant image before saving."));
      return;
    }

    mutationLockRef.current = true;
    setSaving(true);
    try {
      const [saved] = await saveAdvancedVariantBatch(productId, [
        {
          id: editing?.id,
          stockBaseline: editing?.stock,
          imageBaseline: editing?.imageUrl,
          input,
        },
      ]);
      if (!saved) throw new Error("Variant save returned no row.");
      const next = [...variants.filter((variant) => variant.id !== saved.id), saved].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt),
      );
      publishState(next);
      setEditing(saved);
      const nextDraft = draftFromVariant(saved);
      savedDraftRef.current = nextDraft;
      setDraft(nextDraft);
      setPendingImageFile(null);
      toast.success(editing ? t("Variant updated.") : t("Variant created."));
      if (!editing) setOpen(false);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Variant save failed."));
    } finally {
      mutationLockRef.current = false;
      setSaving(false);
    }
  };

  const saveBatch = async (mode: "generate" | "price") => {
    if (
      saving ||
      mutationLockRef.current ||
      uploading ||
      imageBusy ||
      reordering ||
      deletingVariantId ||
      open
    )
      return;
    const price = optionalNumber(mode === "generate" ? generationPrice : bulkPrice);
    if (price === null || !Number.isFinite(price) || price <= 0) {
      toast.error(ar ? "أدخل سعر بيع أكبر من صفر." : "Enter a selling price greater than zero.");
      return;
    }
    try {
      const batch =
        mode === "price"
          ? variants
              .filter((variant) => selectedVariants.includes(variant.id))
              .map((variant) => ({
                id: variant.id,
                stockBaseline: variant.stock,
                imageBaseline: variant.imageUrl,
                input: buildInput({ ...draftFromVariant(variant), price: String(price) }),
              }))
          : generateVariantOptions(dimensionText).map((entry, index) => ({
              input: {
                ...buildInput({
                  ...EMPTY_DRAFT,
                  price: String(price),
                  sortOrder: (variants.length + index) * 10,
                }),
                title: Object.values(entry).join(" / ").slice(0, 180),
                options: entry,
              },
            }));
      if (!batch.length) return;
      mutationLockRef.current = true;
      setSaving(true);
      await saveAdvancedVariantBatch(productId, batch);
      setSelectedVariants([]);
      setDimensionText("");
      await load();
      toast.success(ar ? "تم حفظ المتغيرات" : "Variants saved");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Variant batch failed."));
    } finally {
      mutationLockRef.current = false;
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!deleteTarget || deletingVariantId || saving || uploading || imageBusy || reordering)
      return;
    if (!canDelete) {
      toast.error(t("Only admins can permanently delete variants."));
      setDeleteTarget(null);
      return;
    }

    setDeletingVariantId(deleteTarget.id);
    try {
      await deleteDashboardProductVariant(deleteTarget.id);
      const next = variants.filter((row) => row.id !== deleteTarget.id);
      publishState(next);
      setDeleteTarget(null);
      toast.success(t("Variant deleted."));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Variant delete failed."));
    } finally {
      setDeletingVariantId(null);
    }
  };

  const move = async (variant: DashboardProductVariant, direction: -1 | 1) => {
    if (reorderLockRef.current || saving || uploading || imageBusy || deletingVariantId) return;
    const index = variants.findIndex((row) => row.id === variant.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= variants.length) return;
    const next = [...variants];
    [next[index], next[target]] = [next[target], next[index]];
    const normalized = next.map((row, position) => ({ ...row, sortOrder: position * 10 }));
    reorderLockRef.current = true;
    movedRef.current = variant.id;
    setReordering(true);
    publishState(normalized);
    try {
      await reorderDashboardProductVariants(
        normalized.map((row) => ({ id: row.id, sortOrder: row.sortOrder })),
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Variant reorder failed."));
      await load();
    } finally {
      reorderLockRef.current = false;
      setReordering(false);
    }
  };

  const upload = async (file?: File, successMessage?: string) => {
    if (
      !file ||
      !editing ||
      imageLockRef.current ||
      uploading ||
      saving ||
      reordering ||
      deletingVariantId
    )
      return;
    imageLockRef.current = true;
    setUploading(true);
    try {
      const result = await uploadDashboardVariantImage(productId, editing.id, file);
      const next = variants.map((row) =>
        row.id === editing.id ? { ...row, imageUrl: result.url } : row,
      );
      publishState(next);
      const updated = next.find((row) => row.id === editing.id) ?? editing;
      setEditing(updated);
      savedDraftRef.current = { ...savedDraftRef.current, imageUrl: result.url };
      setDraft((current) => ({ ...current, imageUrl: result.url }));
      setPendingImageFile(null);
      toast.success(
        (successMessage && t(successMessage)) ??
          `${t("Variant image optimized to")} ${result.conversion.output.width}×${result.conversion.output.height} WebP.`,
      );
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Variant image upload failed."));
    } finally {
      imageLockRef.current = false;
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
      // Keep the staged edited file when upload fails so Retry does not
      // force the user through the picker and image editor again.
    }
  };

  const clearImage = async () => {
    if (!editing || imageLockRef.current || uploading || saving || reordering || deletingVariantId)
      return;
    imageLockRef.current = true;
    setImageBusy(true);
    try {
      await clearDashboardVariantImage(productId, editing.id);
      const next = variants.map((row) => (row.id === editing.id ? { ...row, imageUrl: "" } : row));
      publishState(next);
      const updated = next.find((row) => row.id === editing.id) ?? editing;
      setEditing(updated);
      savedDraftRef.current = { ...savedDraftRef.current, imageUrl: "" };
      setDraft((current) => ({ ...current, imageUrl: "" }));
      toast.success(t("Variant image cleared."));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Unable to clear variant image."));
    } finally {
      imageLockRef.current = false;
      setImageBusy(false);
    }
  };

  const locked = saving || uploading || imageBusy || reordering || deletingVariantId !== null;
  const allSelected =
    variants.length > 0 && variants.every((variant) => selectedVariants.includes(variant.id));
  const optionName = (name: string) => localizedVariantOptions([{ name, value: "" }], lang)[0].name;

  if (loading) {
    return (
      <div className="pv pf-variants" role="status" aria-live="polite">
        <span className="sr-only">{t("Loading variants…")}</span>
        {[0, 1, 2].map((row) => (
          <div key={row} className="pv-skeleton" aria-hidden="true">
            <i />
            <i />
          </div>
        ))}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="pv pf-variants">
        <div role="alert" className="sc-notice" data-tone="bad">
          <span className="grow">
            <b className="sc-strong">{t("Variants could not be loaded.")}</b>{" "}
            {localizeMessage(loadError, lang)}
          </span>
          <button type="button" onClick={() => void load()} className="sc-btn">
            {t("Retry")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="pv pf-variants">
      {imageEditor.dialog}
      <div className="pv-head">
        <div className="grow">
          <b className="sc-strong">{variantCount(variants.length, ar)}</b>
          <p className="sc-muted">
            {t("Stock changes are recorded in inventory history automatically.")}
          </p>
        </div>
        <button
          type="button"
          className="sc-btn is-ghost"
          aria-expanded={generating}
          aria-controls={generatorId}
          onClick={() => setGenerating((current) => !current)}
        >
          <Layers aria-hidden="true" />
          {ar ? "توليد مجموعة نسخ" : "Generate variant combinations"}
        </button>
        <button type="button" onClick={openCreate} disabled={locked} className="sc-btn">
          <Plus aria-hidden="true" /> {t("Add variant")}
        </button>
      </div>

      {generating ? (
        <div id={generatorId} className="pv-generator">
          <label className="pv-field">
            <span>
              {ar
                ? "خيار بكل سطر، وافصل القيم بفواصل"
                : "One option per line, with comma-separated values"}
            </span>
            <textarea
              value={dimensionText}
              maxLength={4000}
              rows={3}
              dir={dimensionText ? "auto" : "ltr"}
              onChange={(event) => setDimensionText(event.target.value)}
              placeholder={variantGeneratorExample(productType?.id)}
            />
          </label>
          <div className="pv-generator-foot">
            <EditorInput
              label={ar ? "سعر البيع" : "Selling price"}
              value={generationPrice}
              min={0.01}
              step={0.01}
              onChange={setGenerationPrice}
            />
            <button
              type="button"
              disabled={locked || !dimensionText.trim()}
              onClick={() => void saveBatch("generate")}
              className="sc-btn is-tall"
            >
              {ar ? "توليد وحفظ" : "Generate and save"}
            </button>
          </div>
          {generated.length ? (
            <p className="pv-preview" role="status">
              <span>
                {ar
                  ? `رح ينضاف ${variantCount(generated.length, ar)}:`
                  : `Adds ${variantCount(generated.length, ar)}:`}
              </span>
              {generated.slice(0, 6).map((title) => (
                <bdi key={title}>{title}</bdi>
              ))}
              {generated.length > 6 ? <span dir="ltr">+{generated.length - 6}</span> : null}
            </p>
          ) : null}
        </div>
      ) : null}

      {variants.length ? (
        <div className="pv-table" ref={listRef}>
          {selectedVariants.length ? (
            <div className="sc-bulk pv-bulk">
              <input
                type="checkbox"
                className="sc-check"
                checked={allSelected}
                aria-label={ar ? "تحديد كل النسخ" : "Select all variants"}
                onChange={() =>
                  setSelectedVariants(allSelected ? [] : variants.map((variant) => variant.id))
                }
              />
              <b role="status">
                {ar ? `المحدد: ${selectedVariants.length}` : `${selectedVariants.length} selected`}
              </b>
              <label className="pv-bulk-price">
                <span>{ar ? "سعر النسخ المحددة" : "Price for selected variants"}</span>
                <input
                  value={bulkPrice}
                  inputMode="decimal"
                  dir="ltr"
                  autoComplete="off"
                  onChange={(event) => setBulkPrice(latinNumberInput(event.target.value))}
                />
              </label>
              <button
                type="button"
                disabled={locked}
                onClick={() => void saveBatch("price")}
                className="sc-btn"
              >
                {ar ? "تطبيق السعر" : "Apply price"} ({selectedVariants.length})
              </button>
              <button
                type="button"
                className="sc-link sc-bulk-end"
                disabled={locked}
                onClick={() => setSelectedVariants([])}
              >
                {ar ? "مسح التحديد" : "Clear selection"}
              </button>
            </div>
          ) : (
            <div className="pv-row pv-columns">
              <input
                type="checkbox"
                className="sc-check"
                checked={false}
                aria-label={ar ? "تحديد كل النسخ" : "Select all variants"}
                onChange={() => setSelectedVariants(variants.map((variant) => variant.id))}
              />
              <span className="pv-column-name">{ar ? "النسخة" : "Variant"}</span>
              <span className="pv-stock">{t("Stock")}</span>
              <span className="pv-status">{t("Status")}</span>
              <span className="pv-price">{t("Price")}</span>
            </div>
          )}
          <ul>
            {variants.map((variant, index) => {
              const color = optionText(variant.options, ["color", "Color", "colour"]);
              const storage = optionText(variant.options, [
                "storage",
                "Storage",
                "capacity",
                "Capacity",
              ]);
              const swatch = color ? productSwatchColor(color) : null;
              const editLabel = ar ? `تعديل ${variant.title}` : `Edit ${variant.title}`;
              const chosen = selectedVariants.includes(variant.id);
              const level = !variant.trackInventory
                ? "good"
                : variant.stock <= 0
                  ? "out"
                  : variant.stock <= 10
                    ? "low"
                    : "good";
              return (
                <li
                  key={variant.id}
                  data-variant={variant.id}
                  data-selected={chosen || undefined}
                  className="pv-row"
                >
                  <label className="pv-pick">
                    <input
                      type="checkbox"
                      className="sc-check"
                      aria-label={
                        ar
                          ? `تحديد للتعديل الجماعي: ${variant.title}`
                          : `Select for bulk edit: ${variant.title}`
                      }
                      checked={chosen}
                      onChange={(event) =>
                        setSelectedVariants((current) =>
                          event.target.checked
                            ? [...current, variant.id]
                            : current.filter((value) => value !== variant.id),
                        )
                      }
                    />
                  </label>
                  <Thumb src={variant.imageUrl} size={44} />
                  <div className="pv-name">
                    <button
                      type="button"
                      className="sc-row-button"
                      aria-label={nameEdits ? editLabel : undefined}
                      onClick={() => openEdit(variant)}
                      disabled={locked}
                    >
                      <bdi>{variant.title}</bdi>
                    </button>
                    <span className="pv-facts">
                      {color ? (
                        <span className="pv-color">
                          <i
                            aria-hidden="true"
                            data-unknown={swatch ? undefined : true}
                            style={swatch ? { backgroundColor: swatch } : undefined}
                          />
                          <bdi>{productColorName(color, ar ? "ar" : "en")}</bdi>
                        </span>
                      ) : null}
                      {storage ? <bdi>{storage}</bdi> : null}
                      {localizedVariantOptions(
                        otherOptionNames([variant.options], []).map((name) => ({
                          name,
                          value: readVariantOption(variant.options, name),
                        })),
                        lang,
                      ).map((option) => (
                        <span key={option.name}>{`${option.name}: ${option.value}`}</span>
                      ))}
                      <span>
                        SKU: <bdi dir="ltr">{variant.sku || "—"}</bdi>
                      </span>
                    </span>
                  </div>
                  <span className="pv-sums">
                    <span className="pv-stock">
                      <span className="sc-stock" data-stock={level}>
                        <span className="pv-word">{t("Stock:")}</span>
                        <b>{variant.stock}</b>
                        {level === "good" ? null : (
                          <span className="sc-stock-word">
                            {level === "out" ? (ar ? "نفد" : "Out") : ar ? "منخفض" : "Low"}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="pv-status" data-on={variant.isActive}>
                      <Pill tone={variant.isActive ? "good" : "neutral"}>
                        {variant.isActive ? t("Active") : t("Inactive")}
                      </Pill>
                    </span>
                    <span className="pv-price">
                      <bdi dir="ltr">{formatMoney(variant.price)}</bdi>
                      {variant.compareAt != null && variant.compareAt > variant.price ? (
                        <s dir="ltr">{formatMoney(variant.compareAt)}</s>
                      ) : null}
                    </span>
                  </span>
                  <span className="pv-actions">
                    <button
                      type="button"
                      onClick={() => openEdit(variant)}
                      disabled={locked}
                      className="sc-btn is-icon is-ghost pv-edit"
                      aria-label={editLabel}
                    >
                      <Pencil aria-hidden="true" />
                    </button>
                    <MoreMenu
                      label={ar ? `إجراءات ${variant.title}` : `Actions for ${variant.title}`}
                      triggerClassName="sc-btn is-icon is-ghost"
                      items={[
                        {
                          key: "edit",
                          label: t("Edit variant"),
                          icon: Pencil,
                          disabled: locked,
                          onSelect: () => openEdit(variant),
                        },
                        {
                          key: "up",
                          label: t("Move variant up"),
                          icon: ArrowUp,
                          disabled: index === 0 || locked,
                          onSelect: () => void move(variant, -1),
                        },
                        {
                          key: "down",
                          label: t("Move variant down"),
                          icon: ArrowDown,
                          disabled: index === variants.length - 1 || locked,
                          onSelect: () => void move(variant, 1),
                        },
                        canDelete && {
                          key: "delete",
                          label: ar ? `حذف ${variant.title}` : `Delete ${variant.title}`,
                          icon: Trash2,
                          danger: true,
                          disabled: locked,
                          onSelect: () => setDeleteTarget(variant),
                        },
                      ]}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <div className="sc-empty pv-empty">
          <Layers className="size-7" aria-hidden="true" />
          <p>
            {t(
              "No variants yet. Add one or save the product pricing fields to create a default variant.",
            )}
          </p>
        </div>
      )}

      {/* No `typed` here: a press outside, X and Escape all ask before text is lost. */}
      {open ? (
        <Dialog
          wide
          title={t(editing ? "Edit variant" : "Add variant")}
          closeLabel={t("Close variant editor")}
          subtitle={
            typeFields && productType
              ? ar
                ? `الخانات حسب نوع المنتج: ${productType.labelAr}`
                : `Fields for this product type: ${productType.label}`
              : t(
                  "Color, storage, identifiers, price, stock and image are stored on the real variant row.",
                )
          }
          busy={saving || uploading || imageBusy}
          onClose={requestCloseVariant}
          footer={
            <>
              <button
                type="button"
                onClick={requestCloseVariant}
                disabled={saving || uploading || imageBusy}
                className="sc-btn is-tall"
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving || uploading || imageBusy || reordering}
                aria-busy={saving}
                className="sc-btn is-tall is-primary"
              >
                {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}{" "}
                {t("Save variant")}
              </button>
            </>
          }
        >
          <fieldset
            disabled={saving || uploading || imageBusy || reordering}
            className="pv pv-editor"
          >
            <div className="pv-main">
              <Group title={ar ? "الاسم والخيارات" : "Name and options"}>
                <div className="pv-fields">
                  <Field
                    wide
                    label={t("Variant title")}
                    value={draft.title}
                    placeholder={
                      ar
                        ? "إذا تركته فاضي بينكتب من الخيارات"
                        : "Written from the options when empty"
                    }
                    onChange={(value) => setDraft((current) => ({ ...current, title: value }))}
                  />
                  {showColor ? (
                    <div className="pv-wide">
                      <ProductColorPicker
                        value={draft.color}
                        imageSources={[draft.imageUrl, ...productImageSources]}
                        imageFile={pendingImageFile}
                        onChange={(value) => setDraft((current) => ({ ...current, color: value }))}
                      />
                    </div>
                  ) : null}
                  {showStorage ? (
                    productType?.variantOption ? (
                      <VariantOptionInput
                        label={
                          ar ? productType.variantOption.labelAr : productType.variantOption.label
                        }
                        value={draft.storage}
                        suggestions={variantStorageSuggestions(productType.id)}
                        active={activeOption === "storage"}
                        onActivate={() => setActiveOption("storage")}
                        onChange={(value) =>
                          setDraft((current) => ({ ...current, storage: value }))
                        }
                      />
                    ) : (
                      <Field
                        label={t("Storage / capacity")}
                        value={draft.storage}
                        onChange={(value) =>
                          setDraft((current) => ({ ...current, storage: value }))
                        }
                        placeholder={t("e.g. 256GB")}
                      />
                    )
                  ) : null}
                  {(typeFields ?? []).map((field) => (
                    <VariantOptionInput
                      key={field.key}
                      label={ar ? field.labelAr : field.label}
                      value={readVariantOption(draft.baseOptions, field.key)}
                      suggestions={field.suggestions}
                      active={activeOption === field.key}
                      onActivate={() => setActiveOption(field.key)}
                      onChange={(value) => setOption(field.key, value)}
                    />
                  ))}
                </div>
              </Group>

              <Group title={ar ? "السعر والمخزون" : "Price and stock"}>
                <div className="pv-fields">
                  <Field
                    label={t("Price")}
                    type="number"
                    value={draft.price}
                    onChange={(value) => setDraft((current) => ({ ...current, price: value }))}
                  />
                  <Field
                    label={t("Compare-at price")}
                    type="number"
                    value={draft.compareAt}
                    placeholder={ar ? "اختياري" : "Optional"}
                    onChange={(value) => setDraft((current) => ({ ...current, compareAt: value }))}
                  />
                  <Field
                    label={t("Stock")}
                    type="number"
                    integer
                    value={draft.stock}
                    onChange={(value) => setDraft((current) => ({ ...current, stock: value }))}
                  />
                  <Field
                    label={t("SKU")}
                    code
                    value={draft.sku}
                    onChange={(value) => setDraft((current) => ({ ...current, sku: value }))}
                  />
                  <Field
                    wide
                    label={t("Barcode")}
                    code
                    value={draft.barcode}
                    onChange={(value) => setDraft((current) => ({ ...current, barcode: value }))}
                  />
                  <CheckField
                    label={t("Track inventory")}
                    checked={draft.trackInventory}
                    onChange={(checked) =>
                      setDraft((current) => ({ ...current, trackInventory: checked }))
                    }
                  />
                  <CheckField
                    label={t("Allow backorder")}
                    checked={draft.allowBackorder}
                    onChange={(checked) =>
                      setDraft((current) => ({ ...current, allowBackorder: checked }))
                    }
                  />
                </div>
              </Group>

              <details
                className="pv-fold"
                open={moreOptionsOpen}
                onToggle={(event) => setMoreOptionsOpen(event.currentTarget.open)}
              >
                <summary>
                  {ar ? "الحالة والخيارات الإضافية" : "Condition and additional options"}
                  <ChevronDown aria-hidden="true" />
                </summary>
                <div className="pv-fold-body">
                  <ConditionFields
                    value={draft.details}
                    onChange={(details) => setDraft((current) => ({ ...current, details }))}
                  />
                  {foldedFields.length || otherOptions.length ? (
                    <div className="pv-fields">
                      {foldedFields.map((field) => (
                        <EditorInput
                          key={field.key}
                          label={ar ? field.labelAr : field.label}
                          value={readVariantOption(draft.baseOptions, field.key)}
                          maxLength={160}
                          onChange={(value) => setOption(field.key, value)}
                        />
                      ))}
                      {otherOptions.map((name) => (
                        <EditorInput
                          key={name}
                          label={optionName(name)}
                          value={readVariantOption(draft.baseOptions, name)}
                          maxLength={160}
                          onChange={(value) => setOption(name, value)}
                        />
                      ))}
                    </div>
                  ) : null}
                  <div className="pv-custom">
                    <EditorInput
                      label={ar ? "اسم الخيار المخصص" : "Custom option name"}
                      value={customOptionName}
                      maxLength={64}
                      onChange={setCustomOptionName}
                    />
                    <EditorInput
                      label={ar ? "قيمة الخيار المخصص" : "Custom option value"}
                      value={customOptionValue}
                      maxLength={160}
                      onChange={setCustomOptionValue}
                    />
                    <button
                      type="button"
                      disabled={!customOptionName.trim() || !customOptionValue.trim()}
                      className="sc-btn is-tall"
                      onClick={addCustomOption}
                    >
                      {ar ? "إضافة خيار" : "Add option"}
                    </button>
                  </div>
                </div>
              </details>
              <details className="pv-fold">
                <summary>
                  {ar ? "الربح والكفالة" : "Profit and warranty"}
                  <ChevronDown aria-hidden="true" />
                </summary>
                <div className="pv-fold-body">
                  <ProfitDetails
                    price={draft.price}
                    compareAt={draft.compareAt}
                    expectedCost={draft.expectedCost}
                    actualCost={editing?.averageCost}
                    onChange={(expectedCost) =>
                      setDraft((current) => ({ ...current, expectedCost }))
                    }
                  />
                  <CheckField
                    label={ar ? "كفالة خاصة بهالنسخة" : "Override product warranty"}
                    checked={draft.warrantyOverride}
                    onChange={(warrantyOverride) =>
                      setDraft((current) => ({ ...current, warrantyOverride }))
                    }
                  />
                  {draft.warrantyOverride ? (
                    <WarrantyFields
                      value={draft.details.warranty}
                      onChange={(warranty) =>
                        setDraft((current) => ({
                          ...current,
                          details: { ...current.details, warranty },
                        }))
                      }
                    />
                  ) : null}
                </div>
              </details>
            </div>

            <div className="pv-side">
              <Group title={t("Variant image")}>
                <div className="pv-image">
                  {draft.imageUrl ? (
                    <img src={draft.imageUrl} alt="" />
                  ) : (
                    <ImageIcon aria-hidden="true" />
                  )}
                </div>
                <div className="pv-image-actions">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      event.currentTarget.value = "";
                      if (!file) return;
                      const generation = imageEditGenerationRef.current;
                      void imageEditor
                        .editFile(file, {
                          title: "Adjust variant image",
                          preset: "square",
                          transparent: true,
                          defaultFit: "contain",
                          previewContext: "product",
                        })
                        .then((edited) => {
                          if (edited && generation === imageEditGenerationRef.current)
                            setPendingImageFile(edited);
                        });
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={!editing || uploading || imageBusy || saving || reordering}
                    className="sc-btn is-wide"
                  >
                    {uploading ? (
                      <Loader2 className="animate-spin" aria-hidden="true" />
                    ) : (
                      <UploadCloud aria-hidden="true" />
                    )}
                    {editing ? t("Upload / replace") : t("Save variant first")}
                  </button>
                  {editing && draft.imageUrl ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const generation = imageEditGenerationRef.current;
                          void imageEditor
                            .editUrl(draft.imageUrl, {
                              title: "Adjust existing variant image",
                              preset: "square",
                              transparent: true,
                              defaultFit: "contain",
                              previewContext: "product",
                            })
                            .then((edited) => {
                              if (!edited || generation !== imageEditGenerationRef.current) return;
                              void upload(
                                edited,
                                "Variant image adjustment saved. Storefront refresh requested.",
                              );
                            });
                        }}
                        disabled={uploading || imageBusy || saving || reordering}
                        className="sc-btn"
                      >
                        {t("Adjust")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void clearImage()}
                        disabled={uploading || imageBusy || saving || reordering}
                        className="sc-btn is-ghost is-danger"
                      >
                        {t("Clear image")}
                      </button>
                    </>
                  ) : null}
                </div>
                {pendingImageFile ? (
                  <div className="pv-pending">
                    <ImageOptimizationPreview
                      files={[pendingImageFile]}
                      resolution={imageResolution}
                      onResolutionChange={(value) => {
                        setImageResolution(value);
                        setProductImageResolution(value);
                      }}
                      title={t("Variant image compression preview")}
                      compact
                    />
                    <div className="pv-image-actions">
                      <button
                        type="button"
                        onClick={() => setPendingImageFile(null)}
                        disabled={uploading || imageBusy || saving || reordering}
                        className="sc-btn"
                      >
                        {t("Cancel")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void upload(pendingImageFile)}
                        disabled={uploading || imageBusy || saving || reordering}
                        className="sc-btn is-wide"
                      >
                        {t("Confirm & upload")}
                      </button>
                    </div>
                  </div>
                ) : null}
                {productImageSources.length ? (
                  <div
                    className="pv-gallery"
                    role="group"
                    aria-label={
                      ar ? "ربط صورة من صور المنتج" : "Link an image from the product gallery"
                    }
                  >
                    <span className="sc-muted" aria-hidden="true">
                      {ar ? "أو اختار من صور المنتج" : "Or pick one of the product's photos"}
                    </span>
                    {productImageSources.map((url, index) => {
                      const linked = draft.imageUrl === url;
                      return (
                        <button
                          key={url}
                          type="button"
                          aria-pressed={linked}
                          aria-label={`${ar ? "صورة" : "Image"} ${index + 1}`}
                          onClick={() =>
                            setDraft((current) => ({ ...current, imageUrl: linked ? "" : url }))
                          }
                        >
                          <img src={url} alt="" loading="lazy" decoding="async" />
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </Group>
              <Group title={ar ? "الظهور بالمتجر" : "In the store"}>
                <CheckField
                  label={t("Active variant")}
                  checked={draft.isActive}
                  onChange={(checked) => setDraft((current) => ({ ...current, isActive: checked }))}
                />
                <p className="sc-muted">
                  {ar
                    ? "النسخة غير النشطة ما بتظهر للزبائن."
                    : "Shoppers do not see an inactive variant."}
                </p>
              </Group>
            </div>
          </fieldset>
        </Dialog>
      ) : null}

      <DashboardConfirmDialog
        open={confirmDiscard}
        title="Discard unsaved variant changes?"
        description="Changes to this variant have not been saved. Discard them and close the editor?"
        confirmLabel="Discard changes"
        destructive
        onClose={() => setConfirmDiscard(false)}
        onConfirm={() => {
          imageEditGenerationRef.current += 1;
          setConfirmDiscard(false);
          setPendingImageFile(null);
          setOpen(false);
        }}
      />
      <DashboardConfirmDialog
        open={deleteTarget !== null}
        title={t("Delete this variant permanently?")}
        description={
          deleteTarget
            ? `"${deleteTarget.title}" will be permanently removed. The server will reject deletion when protected inventory or order history requires the variant to be preserved.`
            : ""
        }
        confirmLabel="Delete variant"
        pendingLabel="Deleting..."
        pending={deletingVariantId !== null}
        destructive
        onClose={() => {
          if (!deletingVariantId) setDeleteTarget(null);
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}

/** "3 variants", with the Arabic plural forms. */
function variantCount(count: number, ar: boolean) {
  if (!ar) return `${count} ${count === 1 ? "variant" : "variants"}`;
  if (count === 1) return "نسخة واحدة";
  if (count === 2) return "نسختين";
  return `${count} ${count >= 3 && count <= 10 ? "نسخ" : "نسخة"}`;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="pv-group">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  integer = false,
  code = false,
  wide = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  integer?: boolean;
  /** SKU and barcode read left to right in both languages. */
  code?: boolean;
  wide?: boolean;
}) {
  const { t } = useLanguage();
  const number = type === "number";
  return (
    <label className={`pv-field${wide ? " pv-wide" : ""}`}>
      <span>{t(label)}</span>
      <input
        value={value}
        type={number ? "text" : type}
        placeholder={placeholder}
        onChange={(event) =>
          onChange(number ? latinNumberInput(event.target.value) : event.target.value)
        }
        inputMode={number ? (integer ? "numeric" : "decimal") : undefined}
        dir={value && (number || code) ? "ltr" : undefined}
        autoComplete={number ? "off" : undefined}
      />
    </label>
  );
}

function CheckField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const { t } = useLanguage();
  return (
    <label className="pv-check">
      <input
        type="checkbox"
        className="sc-check"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {t(label)}
    </label>
  );
}
