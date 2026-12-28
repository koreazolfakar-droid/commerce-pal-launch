import { ConditionFields, EditorInput, ProfitDetails, WarrantyFields } from "@/dashboard/components/products/AdvancedProductFields";
import { EMPTY_CATALOG_DETAILS, generateVariantOptions, optionalNumber, productCondition, type CatalogDetails } from "@/lib/advancedProduct";
import { latinNumberInput } from "@/lib/numberInput";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { useDashboardModal } from "@/dashboard/hooks/useDashboardModal";
import {
  ArrowDown,
  ArrowUp,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toast } from "@/dashboard/lib/toast";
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
      ...EMPTY_CATALOG_DETAILS, ...variant.details,
      condition: variant.details?.condition || productCondition(variant.options.condition) || "",
      modelNumber: variant.details?.modelNumber || optionText(variant.options, ["Model Number", "model number"]),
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
    (name) => !(/^title$/i.test(name) && sources.every((options) => /^(?:default(?:\s+title)?)?$/i.test(readVariantOption(options, name)))),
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
    details: draft.warrantyOverride || draft.details.condition || draft.details.modelNumber ? details : null,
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
  productImageSources = [],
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
  const [selectedVariants, setSelectedVariants] = useState<string[]>([]);
  const [bulkPrice, setBulkPrice] = useState("");
  const [dimensionText, setDimensionText] = useState("");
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
  const otherOptions = otherOptionNames([editing?.options ?? {}, draft.baseOptions], shownOptionKeys);
  const setOption = (key: string, value: string) =>
    setDraft((current) => ({ ...current, baseOptions: writeVariantOption(current.baseOptions, key, value) }));
  const dirtyVariant = open && (
    JSON.stringify(draft) !== JSON.stringify(savedDraftRef.current) || pendingImageFile !== null
  );
  useDashboardUnsavedChanges(dirtyVariant);
  useLayoutEffect(() => {
    onBusyChange?.(loading || saving || uploading || imageBusy || reordering || deletingVariantId !== null || dirtyVariant);
    return () => onBusyChange?.(false);
  }, [onBusyChange, loading, saving, uploading, imageBusy, reordering, deletingVariantId, dirtyVariant]);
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
    } else if (!otherVariantOptionNames([{ [name]: value }], [...shownOptionKeys, ...otherOptions]).length) {
      toast.error(ar ? "لهذا الخيار خانة خاصة به فوق." : "This option already has its own field above.");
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

  const variantDialogRef = useDashboardModal(requestCloseVariant, open);

  const save = async () => {
    if (saving || mutationLockRef.current || uploading || imageBusy || reordering || deletingVariantId) return;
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
      const [saved] = await saveAdvancedVariantBatch(productId, [{
        id: editing?.id, stockBaseline: editing?.stock, imageBaseline: editing?.imageUrl, input,
      }]);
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
    if (saving || mutationLockRef.current || uploading || imageBusy || reordering || deletingVariantId || open) return;
    const price = optionalNumber(mode === "generate" ? generationPrice : bulkPrice);
    if (price === null || !Number.isFinite(price) || price <= 0) {
      toast.error(ar ? "أدخل سعر بيع أكبر من صفر." : "Enter a selling price greater than zero.");
      return;
    }
    try {
      const batch = mode === "price"
        ? variants.filter((variant) => selectedVariants.includes(variant.id)).map((variant) => ({
            id: variant.id,
            stockBaseline: variant.stock,
            imageBaseline: variant.imageUrl,
            input: buildInput({ ...draftFromVariant(variant), price: String(price) }),
          }))
        : generateVariantOptions(dimensionText).map((entry, index) => ({
            input: {
              ...buildInput({ ...EMPTY_DRAFT, price: String(price), sortOrder: (variants.length + index) * 10 }),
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
    if (!deleteTarget || deletingVariantId || saving || uploading || imageBusy || reordering) return;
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
    if (!file || !editing || imageLockRef.current || uploading || saving || reordering || deletingVariantId) return;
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
    if (!editing || imageLockRef.current || uploading || saving || reordering || deletingVariantId) return;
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

  if (loading) {
    return (
      <div className="grid min-h-36 place-items-center" role="status" aria-live="polite">
        <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
          <Loader2 className="size-5 animate-spin text-indigo-500" />
          {t("Loading variants…")}
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="m-5 rounded-2xl border border-rose-100 bg-rose-50 p-4">
        <div className="text-[11px] font-bold text-rose-700">
          {t("Variants could not be loaded.")}
        </div>
        <div className="mt-1 break-words text-[10px] leading-5 text-rose-600">{loadError}</div>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-3 h-9 rounded-xl border border-rose-200 bg-white px-3 text-[10px] font-bold text-rose-700"
        >
          {t("Retry")}
        </button>
      </div>
    );
  }

  return (
    <div className="pf-variants px-5 py-5">
      {imageEditor.dialog}
      <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="text-[12px] font-bold text-slate-700">
            {variants.length} {t("variant")} {variants.length === 1 ? "" : "s"}
          </div>
          <div className="mt-1 text-[10px] text-muted-foreground">
            {t("Stock changes are recorded in inventory history automatically.")}
          </div>
        </div>
        <button
          type="button"
          onClick={openCreate}
          disabled={saving || uploading || imageBusy || reordering || deletingVariantId !== null}
          className="flex h-9 items-center justify-center gap-2 rounded-xl bg-indigo-50 px-3 text-[10px] font-bold text-indigo-700"
        >
          <Plus className="size-3.5" /> {t("Add variant")}
        </button>
      </div>

      <details className="mb-3 rounded-lg border border-border px-3 py-2">
        <summary className="min-h-6 cursor-pointer text-xs leading-6 font-semibold">{ar ? "توليد مجموعات المتغيرات" : "Generate variant combinations"}</summary>
        <label className="mt-3 grid gap-1 text-xs">
          {ar ? "خيار في كل سطر، وافصل القيم بفواصل" : "One option per line, with comma-separated values"}
          <textarea className="rounded-lg border border-input bg-background p-2" value={dimensionText} maxLength={4000}
            onChange={(event) => setDimensionText(event.target.value)} placeholder={variantGeneratorExample(productType?.id)} />
        </label>
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <EditorInput label={ar ? "سعر البيع" : "Selling price"} value={generationPrice} min={0.01} step={0.01} onChange={setGenerationPrice} />
          <button type="button" disabled={saving || !dimensionText.trim()} onClick={() => void saveBatch("generate")} className="dashboard-button min-h-10 rounded-lg border border-border px-3 text-xs font-semibold">{ar ? "توليد وحفظ" : "Generate and save"}</button>
        </div>
      </details>
      {selectedVariants.length ? (
        <div className="mb-4 flex flex-wrap items-end gap-2 rounded-lg border border-border p-3">
          <EditorInput label={ar ? "سعر المتغيرات المحددة" : "Price for selected variants"} value={bulkPrice} min={0.01} step={0.01} onChange={setBulkPrice} />
          <button type="button" disabled={saving} onClick={() => void saveBatch("price")} className="dashboard-button min-h-10 rounded-lg border border-border px-3 text-xs font-semibold">{ar ? "تطبيق السعر" : "Apply price"} ({selectedVariants.length})</button>
        </div>
      ) : null}
      <div className="space-y-2">
        {variants.map((variant, index) => {
          const color = optionText(variant.options, ["color", "Color", "colour"]);
          const storage = optionText(variant.options, [
            "storage",
            "Storage",
            "capacity",
            "Capacity",
          ]);
          return (
            <div
              key={variant.id}
              className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-[56px_minmax(0,1fr)_auto] sm:items-center"
            >
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground sm:col-span-full">
                <input type="checkbox" checked={selectedVariants.includes(variant.id)}
                  onChange={(event) => setSelectedVariants((current) => event.target.checked
                    ? [...current, variant.id] : current.filter((value) => value !== variant.id))} />
                {ar ? "تحديد للتعديل الجماعي" : "Select for bulk edit"}
              </label>
              <div className="grid size-14 place-items-center overflow-hidden rounded-xl bg-slate-50">
                {variant.imageUrl ? (
                  <img src={variant.imageUrl} alt="" className="size-full object-contain" />
                ) : (
                  <ImageIcon className="size-5 text-slate-300" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="truncate text-[12px] font-bold text-slate-700">
                    {variant.title}
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${
                      variant.isActive
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                        : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {variant.isActive ? t("Active") : t("Inactive")}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                  {color ? (
                    <span>
                      {t("Color:")} {color}
                    </span>
                  ) : null}
                  {storage ? (
                    <span>
                      {t("Storage:")} {storage}
                    </span>
                  ) : null}
                  {localizedVariantOptions(
                    otherOptionNames([variant.options], []).map((name) => ({
                      name, value: readVariantOption(variant.options, name),
                    })),
                    lang,
                  ).map((option) => (
                    <span key={option.name}>{`${option.name}: ${option.value}`}</span>
                  ))}
                  <span>
                    {t("SKU:")} {variant.sku || "—"}
                  </span>
                  <span>
                    {t("Stock:")} {variant.stock}
                  </span>
                  <span>{formatMoney(variant.price)}</span>
                </div>
              </div>
              <div className="flex items-center justify-end gap-1">
                <button
                  type="button"
                  onClick={() => void move(variant, -1)}
                  disabled={index === 0 || reordering || saving || uploading || imageBusy || deletingVariantId !== null}
                  className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-25"
                  aria-label={t("Move variant up")}
                >
                  <ArrowUp className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void move(variant, 1)}
                  disabled={index === variants.length - 1 || reordering || saving || uploading || imageBusy || deletingVariantId !== null}
                  className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-25"
                  aria-label={t("Move variant down")}
                >
                  <ArrowDown className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(variant)}
                  disabled={reordering || saving || uploading || imageBusy || deletingVariantId !== null}
                  className="grid size-8 place-items-center rounded-lg text-indigo-600 hover:bg-indigo-50"
                  aria-label={`Edit ${variant.title}`}
                >
                  <Pencil className="size-3.5" />
                </button>
                {canDelete ? (
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(variant)}
                    disabled={deletingVariantId !== null || reordering || saving || uploading || imageBusy}
                    className="grid size-8 place-items-center rounded-lg text-rose-500 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label={`Delete ${variant.title}`}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
        {!variants.length ? (
          <div className="rounded-2xl border border-dashed border-slate-200 py-10 text-center text-[11px] text-muted-foreground">
            {t(
              "No variants yet. Add one or save the product pricing fields to create a default variant.",
            )}
          </div>
        ) : null}
      </div>

      {open ? (
        <div
          className="fixed inset-0 z-[80] overflow-y-auto bg-slate-950/40 p-4 sm:p-8"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) requestCloseVariant();
          }}
        >
          <div
            className="mx-auto w-full max-w-3xl rounded-2xl bg-white p-5 shadow-2xl"
            ref={variantDialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={t(editing ? "Edit variant" : "Add variant")}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mb-5 flex items-center justify-between">
              <div>
                <div className="text-lg font-bold text-slate-800">
                  {editing ? t("Edit variant") : t("Add variant")}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  {typeFields && productType
                    ? ar
                      ? `الخانات حسب نوع المنتج: ${productType.labelAr}`
                      : `Fields for this product type: ${productType.label}`
                    : t(
                        "Color, storage, identifiers, price, stock and image are stored on the real variant row.",
                      )}
                </div>
              </div>
              <button
                type="button"
                onClick={requestCloseVariant}
                disabled={saving || uploading || imageBusy}
                aria-label={t("Close variant editor")}
                className="grid size-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-50"
              >
                <X className="size-4" />
              </button>
            </div>

            <fieldset disabled={saving || uploading || imageBusy || reordering} className="min-w-0">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t("Variant title")}
                value={draft.title}
                onChange={(value) => setDraft((current) => ({ ...current, title: value }))}
              />
              {showColor ? (
                <div className="sm:col-span-2">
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
                    label={ar ? productType.variantOption.labelAr : productType.variantOption.label}
                    value={draft.storage}
                    suggestions={variantStorageSuggestions(productType.id)}
                    active={activeOption === "storage"}
                    onActivate={() => setActiveOption("storage")}
                    onChange={(value) => setDraft((current) => ({ ...current, storage: value }))}
                  />
                ) : (
                  <Field
                    label={t("Storage / capacity")}
                    value={draft.storage}
                    onChange={(value) => setDraft((current) => ({ ...current, storage: value }))}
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
              <Field
                label={t("SKU")}
                value={draft.sku}
                onChange={(value) => setDraft((current) => ({ ...current, sku: value }))}
              />
              <Field
                label={t("Barcode")}
                value={draft.barcode}
                onChange={(value) => setDraft((current) => ({ ...current, barcode: value }))}
              />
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
                onChange={(value) => setDraft((current) => ({ ...current, compareAt: value }))}
              />
              <Field
                label={t("Stock")}
                type="number"
                integer
                value={draft.stock}
                onChange={(value) => setDraft((current) => ({ ...current, stock: value }))}
              />
            </div>

            <details
              className="mt-4 rounded-lg border border-border"
              open={moreOptionsOpen}
              onToggle={(event) => setMoreOptionsOpen(event.currentTarget.open)}
            >
              <summary className="cursor-pointer p-3 text-sm font-semibold">{ar ? "الحالة والخيارات الإضافية" : "Condition and additional options"}</summary>
              <ConditionFields value={draft.details} onChange={(details) => setDraft((current) => ({ ...current, details }))} />
              <div className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
                {foldedFields.map((field) => (
                  <EditorInput key={field.key} label={ar ? field.labelAr : field.label} value={readVariantOption(draft.baseOptions, field.key)} maxLength={160} onChange={(value) => setOption(field.key, value)} />
                ))}
                {otherOptions.map((name) => (
                  <EditorInput key={name} label={localizedVariantOptions([{ name, value: "" }], lang)[0].name} value={readVariantOption(draft.baseOptions, name)} maxLength={160} onChange={(value) => setOption(name, value)} />
                ))}
                <EditorInput label={ar ? "اسم الخيار المخصص" : "Custom option name"} value={customOptionName} maxLength={64} onChange={setCustomOptionName} />
                <EditorInput label={ar ? "قيمة الخيار المخصص" : "Custom option value"} value={customOptionValue} maxLength={160} onChange={setCustomOptionValue} />
                <button type="button" disabled={!customOptionName.trim() || !customOptionValue.trim()} className="dashboard-button min-h-10 rounded-lg border border-border text-xs" onClick={addCustomOption}>{ar ? "إضافة خيار" : "Add option"}</button>
              </div>
            </details>
            <details className="mt-4 rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-sm font-semibold">{ar ? "الربح والكفالة" : "Profit and warranty"}</summary>
              <div className="mt-3">
                <ProfitDetails price={draft.price} compareAt={draft.compareAt} expectedCost={draft.expectedCost} actualCost={editing?.averageCost} onChange={(expectedCost) => setDraft((current) => ({ ...current, expectedCost }))} />
                <CheckField label={ar ? "كفالة مستقلة للمتغير" : "Override product warranty"} checked={draft.warrantyOverride} onChange={(warrantyOverride) => setDraft((current) => ({ ...current, warrantyOverride }))} />
                {draft.warrantyOverride ? <WarrantyFields value={draft.details.warranty} onChange={(warranty) => setDraft((current) => ({ ...current, details: { ...current.details, warranty } }))} /> : null}
              </div>
            </details>
            {productImageSources.length ? (
              <label className="mt-4 grid gap-1 text-xs">
                {ar ? "ربط صورة من معرض المنتج" : "Link an image from the product gallery"}
                <select className="rounded-lg border border-input bg-background p-2" value={productImageSources.includes(draft.imageUrl) ? draft.imageUrl : ""}
                  onChange={(event) => setDraft((current) => ({ ...current, imageUrl: event.target.value }))}>
                  <option value="">{ar ? "اختر صورة" : "Select an image"}</option>
                  {productImageSources.map((url, index) => <option key={url} value={url}>{ar ? "صورة" : "Image"} {index + 1}</option>)}
                </select>
              </label>
            ) : null}
            <div className="mt-4 grid gap-2 sm:grid-cols-3">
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
              <CheckField
                label={t("Active variant")}
                checked={draft.isActive}
                onChange={(checked) => setDraft((current) => ({ ...current, isActive: checked }))}
              />
            </div>

            <div className="mt-5 rounded-2xl border border-slate-200 p-4">
              <div className="mb-3 text-[11px] font-bold text-slate-600">{t("Variant image")}</div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="grid size-24 place-items-center overflow-hidden rounded-xl bg-slate-50">
                  {draft.imageUrl ? (
                    <img src={draft.imageUrl} alt="" className="size-full object-contain" />
                  ) : (
                    <ImageIcon className="size-6 text-slate-300" />
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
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
                    className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 px-3 text-[10px] font-bold text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {uploading ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <UploadCloud className="size-3.5" />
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
                        className="h-9 rounded-xl border border-indigo-200 px-3 text-[10px] font-bold text-indigo-600 disabled:opacity-50"
                      >
                        {t("Adjust")}
                      </button>
                      <button
                        type="button"
                        onClick={() => void clearImage()}
                        disabled={uploading || imageBusy || saving || reordering}
                        className="h-9 rounded-xl border border-rose-100 px-3 text-[10px] font-bold text-rose-600"
                      >
                        {t("Clear image")}
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
              {pendingImageFile ? (
                <div className="mt-3 space-y-2">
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
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingImageFile(null)}
                      disabled={uploading || imageBusy || saving || reordering}
                      className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-[9px] font-bold text-slate-600"
                    >
                      {t("Cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={() => void upload(pendingImageFile)}
                      disabled={uploading || imageBusy || saving || reordering}
                      className="h-8 rounded-lg bg-[#5968ea] px-2.5 text-[9px] font-bold text-white disabled:opacity-50"
                    >
                      {t("Confirm & upload")}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>

            </fieldset>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={requestCloseVariant}
                disabled={saving || uploading || imageBusy}
                className="h-10 rounded-xl border border-slate-200 px-4 text-[11px] font-bold text-slate-600"
              >
                {t("Cancel")}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving || uploading || imageBusy || reordering}
                className="flex h-10 items-center gap-2 rounded-xl bg-[#5968ea] px-4 text-[11px] font-bold text-white disabled:opacity-50"
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : null} {t("Save variant")}
              </button>
            </div>
          </div>
        </div>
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

function Field({
  label,
  value,
  onChange,
  type = "text",
  placeholder,
  integer = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
  integer?: boolean;
}) {
  const { t } = useLanguage();
  return (
    <label className="block">
      <span className="mb-1.5 block text-[11px] font-bold text-slate-600">{t(label)}</span>
      <input
        value={value}
        type={type === "number" ? "text" : type}
        placeholder={placeholder}
        onChange={(event) =>
          onChange(type === "number" ? latinNumberInput(event.target.value) : event.target.value)
        }
        inputMode={type === "number" ? (integer ? "numeric" : "decimal") : undefined}
        dir={type === "number" ? "ltr" : undefined}
        autoComplete={type === "number" ? "off" : undefined}
        className="h-11 w-full rounded-xl border border-slate-200 px-3 text-base outline-none focus:border-indigo-400"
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
    <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-3 text-[11px] font-semibold text-slate-600">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {t(label)}
    </label>
  );
}
