import "@/dashboard/styles/product-form.css";
import {
  ConditionFields,
  EditorInput,
  ProfitDetails,
  WarrantyFields,
} from "@/dashboard/components/products/AdvancedProductFields";
import { canonicalProductPath, EMPTY_CATALOG_DETAILS, optionalNumber, type CatalogDetails } from "@/lib/advancedProduct";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import {
  buildProductPublishReadiness,
  type ProductReviewIssue,
} from "@/dashboard/lib/productPublishReadiness";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import {
  Archive,
  ArrowLeft,
  Banknote,
  BadgeCheck,
  BadgeDollarSign,
  Boxes,
  Check,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
  Globe,
  Images,
  Layers,
  LayoutGrid,
  ListChecks,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Ruler,
  Save,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tags,
  Trash2,
  Truck,
  Wallet,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ProductConflictDialog from "@/dashboard/components/products/ProductConflictDialog";
import ProductSaveBar from "@/dashboard/components/products/ProductSaveBar";
import ProductCreatePreview from "@/dashboard/components/products/ProductCreatePreview";
import ProductDescriptionFields, { type DescriptionLanguage } from "@/dashboard/components/products/ProductDescriptionFields";
import ProductMeasurementsRow from "@/dashboard/components/products/ProductMeasurementsRow";
import ProductPendingGallery from "@/dashboard/components/products/ProductPendingGallery";
import ProductReviewStrip from "@/dashboard/components/products/ProductReviewStrip";
import ProductStatusLinks from "@/dashboard/components/products/ProductStatusLinks";
import {
  leavesStore,
  productConflictFields,
  productSaveActions,
  productSaveState,
  type ProductConflictField,
  type ProductSaveAction,
} from "@/dashboard/lib/productEditorSafety";
import { countInStockSerials } from "@/dashboard/data/receiving";
import { readMeasurement } from "@/dashboard/lib/productMeasurements";
import ProductColorPicker from "@/dashboard/components/products/ProductColorPicker";
import { toast } from "sonner";
import { useLocation } from "wouter";

import AiAssistPanel from "@/dashboard/components/ai/AiAssistPanel";
import type { DashboardAiFieldDefinition } from "@/dashboard/ai/types";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import ProductSpecificationEditor, {
  extractSpecificationAiPatch,
} from "@/dashboard/components/products/ProductSpecificationEditor";
import {
  ensureDashboardServiceProductImage,
  getDashboardProduct,
  getDashboardRole,
  listDashboardBrands,
  listDashboardCategories,
  listDashboardCollections,
  productKindsAvailable,
  saveDashboardProduct,
  uploadDashboardProductImage,
  type DashboardProduct,
} from "@/dashboard/data/catalog";
import {
  deleteDashboardProductSafe,
  duplicateDashboardProduct,
  loadDashboardProductCollectionIds,
  loadDashboardProductVariants,
  saveAdvancedVariantBatch,
  refreshDashboardProductVariantCache,
  clearDashboardVariantImage,
  setDashboardProductsStatus,
  updateDashboardProductVariant,
  uploadDashboardVariantImage,
  type DashboardProductVariant,
  type DashboardProductVariantInput,
} from "@/dashboard/data/productManagement";
import ServicePackagesEditor, {
  servicePackageIssueText,
  type PendingPackageImage,
} from "@/dashboard/components/products/ServicePackagesEditor";
import {
  emptyServicePackage,
  parsePackagePrice,
  planServicePackageSync,
  chunkVariantBatch,
  servicePackageImagesToClear,
  servicePackagesFromVariants,
  servicePackageCoverImage,
  servicePackageStartingPrice,
  servicePackagesHaveImage,
  validateServicePackages,
  type ServicePackageDraft,
  type ServicePackageValidation,
} from "@/lib/servicePackages";
import { validateProductDraft } from "@/dashboard/lib/validation";
import { reconcileSavedFields } from "@/dashboard/lib/productSave";
import { SITE_URL } from "@/lib/storeConfig";
import { productFormExample } from "@/lib/productFormExamples";
import { Field, OptionalPanel, Panel, SectionHead, SelectField } from "@/dashboard/components/products/ProductEditorFields";
import { ProductSeoPanel } from "@/dashboard/components/products/ProductSeoPanel";
import { ProductCustomSpecifications } from "@/dashboard/components/products/ProductCustomSpecifications";
import { createDashboardBrand, normalizeBrandSlug } from "@/dashboard/data/brands";
import { createDashboardCollection } from "@/dashboard/data/collections";
import {
  attachDashboardCategorySpecTemplate,
  extendDashboardCategorySpecTemplate,
  showDashboardCategoryInStore,
  createDashboardCategory,
} from "@/dashboard/data/categories";
import { ProductTypePicker } from "@/dashboard/components/products/ProductTypePicker";
import { ProductKindFields } from "@/dashboard/components/products/ProductKindFields";
import {
  DEFAULT_PRODUCT_KIND,
  productAttributesForSave,
  productKindById,
  productKindFieldNames,
  productKindForForm,
  validateProductAttributes,
  type ProductAttributes,
} from "@/lib/productKinds";
import {
  loadProductSupplierChoice,
  saveProductPreferredSupplier,
  type ProductSupplierChoice,
} from "@/dashboard/data/supplierMapping";
import { friendlyProductSaveError, isSerialStockError } from "@/dashboard/lib/productSaveErrors";
import ProductSpecificationSetup from "@/dashboard/components/products/ProductSpecificationSetup";
import {
  categoryForProductType,
  isServiceType,
  collectionFitsType,
  PRODUCT_TYPES,
  productFormSectionVisible,
  productTypeExample,
  productTypeForProduct,
  productTypeTemplate,
  productTypeInSentence,
  type ProductFormSection,
  type ProductTypeProfile,
} from "@/dashboard/lib/productTypes";
import { specificationPresetById } from "@/lib/specificationPresets";
import { expandSpecificationTemplate } from "@/lib/specificationTemplateMerge";
import { valuesForHiddenSections } from "@/dashboard/lib/productFormSections";
import { getProductImageResolution } from "@/dashboard/lib/imageProcessing";
import {
  aiSpecificationFieldKey,
  normalizeProductSpecifications,
  specificationKeys,
  validateSpecificationValue,
  type ProductSpecificationTemplate,
  type ProductSpecificationValues,
} from "@/lib/productSpecifications";

const ProductMediaManager = lazy(() => import("@/dashboard/components/products/ProductMediaManager"));
const ProductVariantManager = lazy(() => import("@/dashboard/components/products/ProductVariantManager"));
const ProductCsvImport = lazy(() => import("@/dashboard/components/products/ProductCsvImport"));

type ProductStatus = "Active" | "Draft" | "Archived";
type PendingProductImage = { file: File; preview: string; altText: string };

type ProductDraft = {
  title: string;
  description: string;
  brandId: string;
  categoryId: string;
  status: ProductStatus;
  price: string;
  compareAt: string;
  sku: string;
  barcode: string;
  stock: string;
  imageUrl: string;
  seoTitle: string;
  seoDescription: string;
  productType: string;
  tags: string;
  titleAr: string;
  descriptionAr: string;
};

const EMPTY: ProductDraft = {
  title: "",
  description: "",
  brandId: "",
  categoryId: "",
  status: "Draft",
  price: "",
  compareAt: "",
  sku: "",
  barcode: "",
  stock: "0",
  imageUrl: "",
  seoTitle: "",
  seoDescription: "",
  productType: "",
  tags: "",
  titleAr: "",
  descriptionAr: "",
};

const compactReference = (value: string) =>
  value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * Map an AI-proposed brand/category name to an existing catalog entry.
 * Exact names win; then names that only differ by case, spaces or punctuation
 * ("SAMSUNG", "Samsung."), then the slug. Never guesses between partial matches.
 */
function matchCatalogReference<T extends { name: string; slug?: string | null }>(
  items: T[],
  suggested: string,
): T | undefined {
  const exact = suggested.trim().toLocaleLowerCase();
  const byName = items.find((item) => item.name.trim().toLocaleLowerCase() === exact);
  if (byName) return byName;
  const compact = compactReference(suggested);
  if (!compact) return undefined;
  const loose = items.filter(
    (item) =>
      compactReference(item.name) === compact ||
      (item.slug ? compactReference(item.slug) === compact : false),
  );
  return loose.length === 1 ? loose[0] : undefined;
}

/** AI tags arrive as one line; store them as unique, comma-separated values. */
function normalizeAiTags(value: string) {
  const seen = new Set<string>();
  return value
    .split(/[,،\n]/)
    .map((tag) => tag.replace(/^#+/, "").trim())
    .filter((tag) => {
      const key = tag.toLocaleLowerCase();
      if (!tag || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 20)
    .join(", ");
}

type ServerCopy = { product: DashboardProduct; collectionIds: string[] };

async function loadServerCopy(id: string): Promise<ServerCopy | null> {
  const [product, collectionIds] = await Promise.all([
    getDashboardProduct(id),
    loadDashboardProductCollectionIds(id),
  ]);
  return product && { product, collectionIds };
}

/** A folded section is focused on its heading, the part the keyboard can use. */
function focusTarget(section: HTMLElement) {
  return section instanceof HTMLDetailsElement
    ? section.querySelector<HTMLElement>("summary") ?? section
    : section;
}

export default function ProductFormPage({ id }: { id?: string }) {
  const { t, lang } = useLanguage();
  const ar = lang === "ar";
  const [, navigate] = useLocation();
  const [existing, setExisting] = useState<DashboardProduct | null>(null);
  const [brands, setBrands] = useState<Awaited<ReturnType<typeof listDashboardBrands>>>([]);
  const [categories, setCategories] = useState<Awaited<ReturnType<typeof listDashboardCategories>>>(
    [],
  );
  const [collections, setCollections] = useState<
    Awaited<ReturnType<typeof listDashboardCollections>>
  >([]);
  const [collectionIds, setCollectionIds] = useState<string[]>([]);
  const [brandSearch, setBrandSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [collectionSearch, setCollectionSearch] = useState("");
  const [showAllCollections, setShowAllCollections] = useState(false);
  const [showBrandCreate, setShowBrandCreate] = useState(false);
  const [showCollectionCreate, setShowCollectionCreate] = useState(false);
  const [newBrandName, setNewBrandName] = useState("");
  const [newCollectionName, setNewCollectionName] = useState("");
  const [creatingReference, setCreatingReference] = useState(false);
  const [persistedCollectionIds, setPersistedCollectionIds] = useState<string[]>([]);
  const [variantCount, setVariantCount] = useState(0);
  const [variantRevision, setVariantRevision] = useState(0);
  const [role, setRole] = useState<"admin" | "editor" | null>(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [loadError, setLoadError] = useState("");
  const [loadRevision, setLoadRevision] = useState(0);
  const [saving, setSaving] = useState(false);
  const [mediaBusy, setMediaBusy] = useState(false);
  const [variantsBusy, setVariantsBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState<
    "duplicate" | "hide" | "archive" | "delete" | null
  >(null);
  // "leave-store" is a save whose picked status takes a published product out of the store.
  const [confirmAction, setConfirmAction] = useState<
    "hide" | "archive" | "delete" | "leave-store" | null
  >(null);
  const [conflict, setConflict] = useState<{
    fields: ProductConflictField[];
    saveMine?: () => void;
  } | null>(null);
  // The product as the server last showed it to this page, apart from what is typed.
  const serverCopyRef = useRef<Promise<ServerCopy | null>>(Promise.resolve(null));
  const patchServerCopy = useCallback((patch: Partial<DashboardProduct>) => {
    serverCopyRef.current = serverCopyRef.current.then((copy) =>
      copy ? { ...copy, product: { ...copy.product, ...patch } } : copy,
    );
  }, []);
  const [saved, setSaved] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<ReturnType<typeof validateProductDraft>["errors"]>(
    {},
  );
  const [publishError, setPublishError] = useState("");
  const [publishReviewExpanded, setPublishReviewExpanded] = useState(false);
  const [reviewSpecFocusRequest, setReviewSpecFocusRequest] = useState<{key: string; nonce: number} | null>(null);
  const [form, setForm] = useState<ProductDraft>(EMPTY);
  const [catalogDetails, setCatalogDetails] = useState<CatalogDetails>(EMPTY_CATALOG_DETAILS);
  const [expectedCost, setExpectedCost] = useState("");
  const [serialTracking, setSerialTracking] = useState(false);
  // Kind fields (src/lib/productKinds.ts). The kind follows the product type
  // chosen in "What are you adding?", so the page asks for the type once.
  // false while the database has no kind columns yet: the editor then keeps
  // its previous fields so nothing typed into kind fields is lost on save.
  const [kindsAvailable, setKindsAvailable] = useState<boolean | null>(null);
  const [attributes, setAttributes] = useState<ProductAttributes>({});
  const [showAttributeErrors, setShowAttributeErrors] = useState(false);
  const [supplierChoice, setSupplierChoice] = useState<ProductSupplierChoice | null>(null);
  const [supplierId, setSupplierId] = useState("");
  const [productSlug, setProductSlug] = useState("");
  const [canonicalUrl, setCanonicalUrl] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [descriptionTab, setDescriptionTab] = useState<DescriptionLanguage>("en");
  // "here" is a save made on this page; otherwise it is the last change on the server.
  const [lastSaved, setLastSaved] = useState<{ at: string; here: boolean } | null>(null);
  const [listRevision, setListRevision] = useState(0);
  const [refreshingLists, setRefreshingLists] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [aiOpenSignal, setAiOpenSignal] = useState(0);
  // Auto-save leaves the fields usable, so nothing typed meanwhile is lost.
  const [autosaving, setAutosaving] = useState(false);
  // Fields typed since the last save started; a reload of the variants keeps them.
  const typedFieldsRef = useRef(new Set<string>());
  const variantFieldsRef = useRef<Record<string, string> | null>(null);
  const [saveProblem, setSaveProblem] = useState<"failed" | "conflict" | "">("");
  const [autosavedDraft, setAutosavedDraft] = useState("");
  const attemptedAutosave = useRef("");
  const [newVariantColor, setNewVariantColor] = useState("");
  const [newVariantStorage, setNewVariantStorage] = useState("");
  const [pendingImages, setPendingImages] = useState<PendingProductImage[]>([]);
  const [uploadedImageCount, setUploadedImageCount] = useState(0);
  const queuedPreviewUrlsRef = useRef<string[]>([]);
  const pendingImageInputRef = useRef<HTMLInputElement>(null);
  // A multi-step create can persist the draft before an image/network failure.
  // Keep its ID and successful uploads for safe retries without duplicate rows.
  const partialDraftIdRef = useRef<string | null>(null);
  const uploadedPreviewsRef = useRef(new Set<string>());
  const primaryUploadedUrlRef = useRef("");

  useEffect(
    () => () => queuedPreviewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url)),
    [],
  );

  const stageProductImages = (files: File[]) => {
    const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
    const validFiles = files.filter(
      (file) => allowedTypes.has(file.type) && file.size <= 20 * 1024 * 1024,
    );
    if (validFiles.length !== files.length) {
      toast.error(t("Only JPG, PNG, WebP or AVIF images up to 20 MB are accepted."));
    }
    const remaining = Math.max(0, 12 - pendingImages.length);
    if (validFiles.length > remaining) {
      toast.error(t("You can select up to 12 images per new product."));
    }
    const staged = validFiles.slice(0, remaining).map((file) => {
      const preview = URL.createObjectURL(file);
      queuedPreviewUrlsRef.current.push(preview);
      return { file, preview, altText: "" };
    });
    if (staged.length) {
      setSaved(false);
      setPublishError("");
      setPendingImages((current) => [...current, ...staged]);
    }
  };

  const movePendingImage = (from: number, to: number) => {
    if (uploadedPreviewsRef.current.size) {
      toast.info(t("Finish saving the product before rearranging uploaded images."));
      return;
    }
    setSaved(false);
    setPendingImages((current) => {
      if (to < 0 || to >= current.length || !current[from]) return current;
      const reordered = [...current];
      const [moved] = reordered.splice(from, 1);
      reordered.splice(to, 0, moved);
      return reordered;
    });
  };

  const removePendingImage = (index: number) => {
    if (uploadedPreviewsRef.current.has(pendingImages[index]?.preview)) {
      toast.info(t("Finish saving the product before removing uploaded images."));
      return;
    }
    const removed = pendingImages[index];
    if (!removed) return;
    setSaved(false);
    setPublishError("");
    URL.revokeObjectURL(removed.preview);
    setPendingImages((current) => current.filter((_, position) => position !== index));
  };
  const [stockBaseline, setStockBaseline] = useState(0);
  const [specifications, setSpecifications] = useState<ProductSpecificationValues>({});
  const [aiSpecificationKeys, setAiSpecificationKeys] = useState<Set<string>>(new Set());
  // Category switches must never destroy unfinished merchant edits.
  // Snapshots are session-only and are not sent to Supabase.
  const specificationDraftsRef = useRef(new Map<string, {
    values: ProductSpecificationValues;
    aiKeys: Set<string>;
  }>());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    Promise.all([
      id ? getDashboardProduct(id) : Promise.resolve(null),
      listDashboardBrands(),
      listDashboardCategories(),
      listDashboardCollections(),
      id ? loadDashboardProductCollectionIds(id) : Promise.resolve([]),
      getDashboardRole(),
    ])
      .then(
        ([
          product,
          brandRows,
          categoryRows,
          collectionRows,
          productCollectionIds,
          dashboardRole,
        ]) => {
          if (cancelled) return;
          setExisting(product);
          serverCopyRef.current = Promise.resolve(
            product ? { product, collectionIds: productCollectionIds } : null,
          );
          setLastSaved(product ? { at: product.updatedAt ?? "", here: false } : null);
          setCatalogDetails(product?.catalogDetails ?? EMPTY_CATALOG_DETAILS);
          setExpectedCost(product?.expectedCost == null ? "" : String(product.expectedCost));

          setProductSlug(product?.handle ?? "");
          setCanonicalUrl(product?.catalogDetails?.canonicalPath ?? "");
          setSerialTracking(product?.serialTracking ?? false);
          setAttributes(product?.attributes ?? {});
          setShowAttributeErrors(false);
          setAutosavedDraft("");
          setSaveProblem("");
          setFieldErrors({});
          setPublishError("");
          typedFieldsRef.current.clear();
          variantFieldsRef.current = null;
          attemptedAutosave.current = "";
          setStockBaseline(product?.stock ?? 0);
          setBrands(brandRows);
          setCategories(categoryRows);
          setCollections(collectionRows);
          setCollectionIds(productCollectionIds);
          setPersistedCollectionIds(productCollectionIds);
          setRole(dashboardRole);
          setVariantCount(product?.variantCount ?? 0);
          setSaved(false);
          specificationDraftsRef.current.clear();
          setSpecifications(product?.specifications ?? {});
          setAiSpecificationKeys(new Set());
          if (product) {
            setForm({
              title: product.name,
              description: product.description,
              brandId: product.brandId ?? "",
              categoryId: product.categoryId ?? "",
              status: product.status,
              price: product.status === "Draft" && product.price === 0 ? "" : String(product.price),
              compareAt: product.compareAt == null ? "" : String(product.compareAt),
              sku: product.sku,
              barcode: product.barcode,
              stock: String(product.stock),
              imageUrl: product.image,
              seoTitle: product.seoTitle,
              seoDescription: product.seoDescription,
              productType: product.organization?.productType ?? "",
              tags: product.organization?.tags.join(", ") ?? "",
              titleAr: product.organization?.titleAr ?? "",
              descriptionAr: product.organization?.descriptionAr ?? "",
            });
          } else {
            setForm(EMPTY);
            setNewVariantColor("");
            setNewVariantStorage("");
          }
        },
      )
      .catch((cause) => {
        if (!cancelled)
          setLoadError(cause instanceof Error ? cause.message : "Unable to load product.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id, loadRevision]);

  useEffect(() => {
    let cancelled = false;
    productKindsAvailable()
      .then((available) => {
        if (!cancelled) setKindsAvailable(available);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Supplier is optional and lives in its own table, so a failure here never
  // blocks the product form.
  useEffect(() => {
    let cancelled = false;
    setSupplierChoice(null);
    loadProductSupplierChoice(id)
      .then((choice) => {
        if (cancelled) return;
        setSupplierChoice(choice);
        setSupplierId(choice.preferredSupplierId);
      })
      .catch(() => {
        if (!cancelled) setSupplierChoice({ suppliers: [], preferredSupplierId: "", available: false });
      });
    return () => {
      cancelled = true;
    };
  }, [id, loadRevision]);

  const update = (key: keyof ProductDraft, value: string) => {
    setSaved(false);
    typedFieldsRef.current.add(key);
    if (key in fieldErrors) setFieldErrors((current) => ({ ...current, [key]: undefined }));
    setForm((current) => ({ ...current, [key]: value }));
  };

  const visibleBrands = useMemo(
    () =>
      brands.filter(
        (brand) =>
          brand.id === form.brandId ||
          brand.name.toLocaleLowerCase().includes(brandSearch.trim().toLocaleLowerCase()),
      ),
    [brands, brandSearch, form.brandId],
  );
  const visibleCategories = useMemo(
    () =>
      categories.filter(
        (category) =>
          category.id === form.categoryId ||
          category.name.toLocaleLowerCase().includes(categorySearch.trim().toLocaleLowerCase()),
      ),
    [categories, categorySearch, form.categoryId],
  );
  const matchingCollections = useMemo(
    () =>
      collections.filter(
        (collection) =>
          collectionIds.includes(collection.id) ||
          collection.title
            .toLocaleLowerCase()
            .includes(collectionSearch.trim().toLocaleLowerCase()),
      ),
    [collections, collectionIds, collectionSearch],
  );

  const selectedCategory = useMemo(
    () => categories.find((category) => category.id === form.categoryId) ?? null,
    [categories, form.categoryId],
  );
  const specificationTemplate = useMemo(
    () => selectedCategory?.specTemplate ?? { sections: [] },
    [selectedCategory],
  );
  const allowedSpecificationKeys = useMemo(
    () => new Set(specificationKeys(specificationTemplate)),
    [specificationTemplate],
  );

  const changeCategory = (categoryId: string, templateOverride?: ProductSpecificationTemplate) => {
    if (categoryId === form.categoryId) return;
    if (form.categoryId) {
      specificationDraftsRef.current.set(form.categoryId, {
        values: { ...specifications },
        aiKeys: new Set(aiSpecificationKeys),
      });
    }
    const nextCategory = categories.find((category) => category.id === categoryId);
    const nextTemplate = templateOverride ?? nextCategory?.specTemplate ?? { sections: [] };
    const savedDraft = specificationDraftsRef.current.get(categoryId);
    const nextKeys = new Set(specificationKeys(nextTemplate));
    setSaved(false);
    setForm((current) => ({ ...current, categoryId }));
    setSpecifications(normalizeProductSpecifications(savedDraft?.values ?? specifications, nextTemplate));
    setAiSpecificationKeys(new Set(
      [...(savedDraft?.aiKeys ?? aiSpecificationKeys)].filter((key) => nextKeys.has(key)),
    ));
  };

  const changeSpecification = (key: string, value: string) => {
    if (!allowedSpecificationKeys.has(key)) return;
    setSaved(false);
    setSpecifications((current) => ({ ...current, [key]: value }));
    setAiSpecificationKeys((current) => {
      if (!current.has(key)) return current;
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  };

  const selectedProductType = useMemo(
    () => productTypeForProduct(selectedCategory, form.productType),
    [selectedCategory, form.productType],
  );
  const [typeBusy, setTypeBusy] = useState<string | null>(null);
  // Known types hide options they never use; unknown products keep everything.
  // The kind follows the chosen product type; a category that matches no type
  // keeps the kind the product was saved with.
  const kindFeature = kindsAvailable !== false;
  const kind = productKindById(
    kindFeature ? productKindForForm(selectedProductType?.id, existing?.productKind) : DEFAULT_PRODUCT_KIND,
  );
  // The kind's own section only shows when the kind has fields: a general
  // product or a digital service (whose packages hold each value) has none.
  const showKindPanel = kindFeature && kind.fields.length > 0;
  // Sections that do not apply to the type (src/dashboard/lib/productTypes.ts):
  // hidden, never required, and their saved values are left as they are.
  const showSection = (section: ProductFormSection) =>
    productFormSectionVisible(selectedProductType, section);
  const typeExample = (key: string) =>
    productTypeExample(selectedProductType, key, ar ? "ar" : "en") ??
    productFormExample(key, key.endsWith("Ar") || ar ? "ar" : "en", selectedProductType?.id);
  const kindVariantOptions = new Set(kind.fields.flatMap((field) => field.variantOption ?? []));
  // A kind with its own fields replaces the quick colour/storage inputs: its
  // colour and storage fill the first variant of a new product instead.
  const kindReplacesQuickOptions = kind.id !== DEFAULT_PRODUCT_KIND;
  const variantColorValue = kindVariantOptions.has("color")
    ? (attributes.color ?? "")
    : kindReplacesQuickOptions ? "" : newVariantColor;
  const variantStorageValue = kindVariantOptions.has("storage")
    ? (attributes.storage ?? "")
    : kindReplacesQuickOptions ? "" : newVariantStorage;
  const showVariantStorage =
    !selectedProductType ||
    Boolean(selectedProductType.variantOption) ||
    Boolean(newVariantStorage.trim());
  // IMEI stays per device and optional; the kind only decides whether the switch is offered.
  const showSerialTracking =
    kind.serialTracking !== undefined
      ? kind.serialTracking || serialTracking
      : !selectedProductType || selectedProductType.serialTracking || serialTracking;
  const changeAttribute = (key: string, value: string) => {
    setSaved(false);
    setAttributes((current) => ({ ...current, [key]: value }));
  };

  // Digital services sell packages (variants with a Package option) instead of
  // colour/storage variants, product-level price and stock.
  const servicePackagesMode = isServiceType(selectedProductType);
  // A service lists the collections about it first (an "Alfa" collection for
  // Alfa recharge); the device collections wait behind "Show all".
  const collectionsNarrowed = servicePackagesMode && !showAllCollections && !collectionSearch.trim();
  const visibleCollections = collectionsNarrowed && selectedProductType
    ? matchingCollections.filter((collection) =>
        collectionIds.includes(collection.id) ||
        collectionFitsType(collection.title, selectedProductType, selectedCategory?.name),
      )
    : matchingCollections;
  const hiddenCollectionCount = matchingCollections.length - visibleCollections.length;
  const [servicePackages, setServicePackages] = useState<ServicePackageDraft[]>([]);
  const [packageImages, setPackageImages] = useState<Record<string, PendingPackageImage>>({});
  const [packagesDirty, setPackagesDirty] = useState(false);
  const [packagesLoadedFor, setPackagesLoadedFor] = useState<string | null>(null);
  const [packageValidation, setPackageValidation] = useState<ServicePackageValidation | null>(null);
  /** Rows created by an interrupted save, so a retry updates them instead of adding more. */
  const packageVariantIdsRef = useRef(new Map<string, string>());
  const packagesNeedSync =
    servicePackagesMode &&
    (packagesDirty ||
      Object.keys(packageImages).length > 0 ||
      servicePackages.some((entry) => !entry.variantId));
  const packageStartingPrice = servicePackageStartingPrice(servicePackages);
  // Services have no photo panel: the first package image is the service image,
  // and publishing needs at least one package image (saved or waiting to upload).
  // A digital service may be saved without a name: it is named after its
  // type ("Alfa recharge" / "تعبئة ألفا"). Every other product needs one.
  const serviceDefaultTitle = servicePackagesMode && selectedProductType ? selectedProductType.label : "";
  const serviceDefaultTitleAr = servicePackagesMode && selectedProductType ? selectedProductType.labelAr : "";
  const effectiveTitle = form.title.trim() || serviceDefaultTitle;
  const effectiveTitleAr = form.titleAr?.trim() || (form.title.trim() ? "" : serviceDefaultTitleAr);
  const packageImageReady = servicePackagesMode &&
    servicePackagesHaveImage(servicePackages, Object.keys(packageImages));
  // Keep legacy required attributes synchronized from the package editor.
  // Merchants must never enter the same package name twice.
  const fixedServiceProvider =
    selectedProductType?.id === "alfa-recharge" ? "alfa" :
    selectedProductType?.id === "touch-recharge" ? "touch" : "";
  const effectiveAttributes: ProductAttributes = servicePackagesMode
    ? { ...attributes, ...(fixedServiceProvider ? { provider: fixedServiceProvider } : {}), package: servicePackages[0]?.label?.trim() ?? "" }
    : attributes;
  const hiddenKindFields = servicePackagesMode
    ? ["package", ...(fixedServiceProvider ? ["provider"] : [])]
    : [];

  useEffect(() => {
    if (!servicePackagesMode) return;
    const target = id ?? "new";
    if (packagesLoadedFor === target) return;
    if (!id) {
      setServicePackages((current) => (current.length ? current : [emptyServicePackage()]));
      setPackagesLoadedFor(target);
      return;
    }
    let cancelled = false;
    loadDashboardProductVariants(id)
      .then(({ variants }) => {
        if (cancelled) return;
        const drafts = servicePackagesFromVariants(variants);
        setServicePackages(drafts.length ? drafts : [emptyServicePackage()]);
        setPackagesDirty(false);
        setPackageValidation(null);
        setPackagesLoadedFor(target);
      })
      .catch((cause) => {
        if (!cancelled) toast.error(cause instanceof Error ? cause.message : t("Loading packages failed."));
      });
    return () => {
      cancelled = true;
    };
  }, [servicePackagesMode, id, packagesLoadedFor]);

  const packageImagesRef = useRef(packageImages);
  packageImagesRef.current = packageImages;
  // Previews are revoked as they are replaced; this frees the rest on leave.
  useEffect(
    () => () => {
      for (const image of Object.values(packageImagesRef.current)) URL.revokeObjectURL(image.preview);
    },
    [],
  );

  const changeServicePackages = (next: ServicePackageDraft[]) => {
    setServicePackages(next);
    setPackagesDirty(true);
    setSaved(false);
    setPackageValidation((current) => (current ? validateServicePackages(next) : null));
  };
  const pickPackageImage = (key: string, file: File) => {
    setPackageImages((current) => {
      if (current[key]) URL.revokeObjectURL(current[key].preview);
      return { ...current, [key]: { file, preview: URL.createObjectURL(file) } };
    });
    setPackagesDirty(true);
    setPublishError("");
    setSaved(false);
  };
  const clearPackageImage = (key: string) => {
    setPackageImages((current) => {
      if (!current[key]) return current;
      URL.revokeObjectURL(current[key].preview);
      const rest = { ...current };
      delete rest[key];
      return rest;
    });
    setPackagesDirty(true);
  };

  /**
   * Persist every package/variant change in one PostgreSQL transaction. Media
   * uploads remain retryable external operations; cache refresh is deferred
   * until all uploads have completed so the storefront never sees a half-sync.
   */
  const syncServicePackages = async (productId: string) => {
    const drafts = servicePackages.map((entry) => ({
      ...entry,
      variantId: entry.variantId ?? packageVariantIdsRef.current.get(entry.key),
    }));
    const { variants } = await loadDashboardProductVariants(productId);
    const plan = planServicePackageSync(variants, drafts);
    const existingById = new Map(variants.map((variant) => [variant.id, variant]));
    const batchEntries: Array<{
      key?: string;
      id?: string;
      input: DashboardProductVariantInput;
      stockBaseline?: number;
      imageBaseline?: string;
    }> = [
      ...plan.updates.map((item) => {
        const current = existingById.get(item.id);
        if (!current) throw new Error("A service package variant no longer exists. Reload and try again.");
        return {
          key: item.key,
          id: item.id,
          stockBaseline: current.stock,
          imageBaseline: current.imageUrl,
          input: {
            ...item.input,
            details: current.details ?? null,
            expectedCost: current.expectedCost ?? null,
          } as DashboardProductVariantInput,
        };
      }),
      ...plan.creates.map((item) => ({
        key: item.key,
        input: {
          ...item.input,
          details: null,
          expectedCost: null,
        } as DashboardProductVariantInput,
      })),
      ...plan.deactivate.map((item) => {
        const current = existingById.get(item.id);
        if (!current) throw new Error("A service package variant no longer exists. Reload and try again.");
        return {
          id: item.id,
          stockBaseline: current.stock,
          imageBaseline: current.imageUrl,
          input: {
            ...item.input,
            details: current.details ?? null,
            expectedCost: current.expectedCost ?? null,
          } as DashboardProductVariantInput,
        };
      }),
    ];

    // Each RPC call is one DB transaction of at most 100 rows. Package rows come
    // first, so all of them are saved together in the first call; any later
    // call only switches old rows off. Existing variant IDs and order
    // references are preserved; removed packages are deactivated, not deleted.
    const savedVariants: DashboardProductVariant[] = [];
    const ids = new Map<string, string>();
    const uploadedUrls = new Map<string, string>();
    let wrote = false;
    try {
      for (const chunk of chunkVariantBatch(batchEntries)) {
        savedVariants.push(...(await saveAdvancedVariantBatch(productId, chunk, { refresh: false })));
        wrote = true;
      }
      batchEntries.forEach((entry, index) => {
        if (entry.key && savedVariants[index]) {
          ids.set(entry.key, savedVariants[index].id);
          packageVariantIdsRef.current.set(entry.key, savedVariants[index].id);
        }
      });

      // The batch keeps a saved picture when the new one is empty, so a
      // picture the merchant removed is cleared here.
      for (const variantId of servicePackageImagesToClear(plan.updates, variants, Object.keys(packageImages))) {
        await clearDashboardVariantImage(productId, variantId, { refresh: false });
      }

      for (const [key, pending] of Object.entries(packageImages)) {
        const variantId = ids.get(key) ?? drafts.find((entry) => entry.key === key)?.variantId;
        if (!variantId) throw new Error("The package image could not be linked. Retry saving the packages.");
        const uploaded = await uploadDashboardVariantImage(productId, variantId, pending.file, { refresh: false });
        uploadedUrls.set(key, uploaded.url);
      }
    } finally {
      // Refresh once, also when a later step failed after rows were saved,
      // so the store never keeps showing the old packages.
      if (wrote) refreshDashboardProductVariantCache();
    }
    return {
      drafts: drafts.map((entry) => ({
        ...entry,
        variantId: ids.get(entry.key) ?? entry.variantId,
        imageUrl: uploadedUrls.get(entry.key) ?? entry.imageUrl,
      })),
      variantCount: variants.length + plan.creates.length,
    };
  };

  /** Gives a category with no fields the ready-made template of its type. */
  const prepareCategoryFields = async (categoryId: string, type: ProductTypeProfile) => {
    const template = productTypeTemplate(type.id);
    if (!template) return null;
    const updated = await attachDashboardCategorySpecTemplate(categoryId, template);
    setCategories((current) =>
      current.map((category) =>
        category.id === updated.id ? { ...category, specTemplate: updated.specTemplate } : category,
      ),
    );
    return updated.specTemplate;
  };

  const prepareSelectedCategoryFields = async (type: ProductTypeProfile) => {
    if (!selectedCategory || typeBusy) return;
    setTypeBusy(type.id);
    try {
      const added = await prepareCategoryFields(selectedCategory.id, type);
      // Services have no ready-made fields: say nothing rather than "added".
      if (added?.sections.length) {
        toast.success(ar ? `انضافت حقول ${type.labelAr}.` : `${type.label} fields added.`);
      }
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : ar
            ? "ما قدرنا نضيف الحقول. جرّب مرة تانية."
            : "The fields could not be added. Try again.",
      );
    } finally {
      setTypeBusy(null);
    }
  };

  // Ready-made fields the selected category lacks (e.g. screen protection,
  // graphics and weight for a phone category made with fewer fields).
  const moreSpecificationFields = useMemo(() => {
    if (!selectedCategory || !selectedProductType || isServiceType(selectedProductType)) return null;
    const ready = productTypeTemplate(selectedProductType.id);
    if (!ready) return null;
    const merged = expandSpecificationTemplate(selectedCategory.specTemplate, ready);
    if (!merged.added) return null;
    const present = new Set(specificationKeys(selectedCategory.specTemplate));
    const preview = merged.template.sections
      .flatMap((section) => section.fields)
      .filter((field) => !present.has(field.key))
      .slice(0, 6)
      .map((field) => (ar ? field.labelAr || field.label : field.label));
    return { count: merged.added, preview, template: ready };
  }, [selectedCategory, selectedProductType, ar]);
  const [addingMoreFields, setAddingMoreFields] = useState(false);
  const addMoreSpecificationFields = async () => {
    if (!selectedCategory || !moreSpecificationFields || addingMoreFields) return;
    setAddingMoreFields(true);
    try {
      const { category, added } = await extendDashboardCategorySpecTemplate(
        selectedCategory.id,
        moreSpecificationFields.template,
      );
      setCategories((current) =>
        current.map((item) => (item.id === category.id ? { ...item, specTemplate: category.specTemplate } : item)),
      );
      toast.success(
        ar
          ? `انضاف ${added} حقل لفئة «${category.name}». قيم المنتجات التانية ما تغيّرت.`
          : `Added ${added} fields to “${category.name}”. Other products keep their values.`,
      );
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : ar
            ? "ما قدرنا نضيف الحقول. جرّب مرة تانية."
            : "The fields could not be added. Try again.",
      );
    } finally {
      setAddingMoreFields(false);
    }
  };
  const addCustomSpecifications = (rows: Array<{ name: string; value: string }>) => {
    setCatalogDetails((current) => {
      const taken = new Set(current.customSpecs.map((row) => row.name.trim().toLowerCase()));
      const next = [...current.customSpecs];
      for (const row of rows) {
        const name = row.name.trim().slice(0, 100);
        const value = row.value.trim().slice(0, 500);
        if (!name || !value || taken.has(name.toLowerCase()) || next.length >= 24) continue;
        taken.add(name.toLowerCase());
        next.push({ name, value });
      }
      return { ...current, customSpecs: next };
    });
  };

  const [showingCategory, setShowingCategory] = useState(false);
  /** Turns the selected hidden category on, so its products show under it in the store. */
  const showSelectedCategoryInStore = async () => {
    if (!selectedCategory || selectedCategory.active !== false || showingCategory) return;
    setShowingCategory(true);
    try {
      const updated = await showDashboardCategoryInStore(selectedCategory.id);
      setCategories((current) =>
        current.map((category) =>
          category.id === updated.id ? { ...category, active: updated.active } : category,
        ),
      );
      toast.success(
        ar
          ? `صارت فئة «${updated.nameAr || updated.name}» ظاهرة بالمتجر.`
          : `The “${updated.name}” category now shows in the store.`,
      );
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : ar
            ? "ما قدرنا نظهر الفئة. جرّب مرة تانية."
            : "The category could not be shown. Try again.",
      );
    } finally {
      setShowingCategory(false);
    }
  };

  /**
   * "What are you adding?": select the type's category, giving it ready-made
   * fields when it has none, or create that category when the store lacks it.
   */
  const pickProductType = async (type: ProductTypeProfile) => {
    if (typeBusy) return;
    let category = categoryForProductType(type.id, categories);
    let template = category?.specTemplate;
    setTypeBusy(type.id);
    try {
      if (!category) {
        const preset = specificationPresetById(type.id);
        const used = new Set(categories.map((entry) => entry.slug.toLowerCase()));
        let slug = type.id;
        for (let suffix = 2; used.has(slug); suffix += 1) slug = `${type.id}-${suffix}`;
        const created = await createDashboardCategory({
          id: "",
          name: preset?.label ?? type.categoryLabel ?? type.label,
          nameAr: preset?.labelAr ?? type.categoryLabelAr ?? type.labelAr,
          slug,
          icon: "",
          description: "",
          // Hidden until the merchant turns it on, so a mistaken pick never
          // adds an empty category to the storefront menu.
          active: false,
          order: categories.length + 1,
          featured: false,
          specTemplate: productTypeTemplate(type.id) ?? { sections: [] },
        });
        const nextCategory = {
          id: created.id,
          name: created.name,
          slug: created.slug,
          active: created.active,
          specTemplate: created.specTemplate,
        };
        category = nextCategory;
        template = created.specTemplate;
        setCategories((current) => [...current, nextCategory]);
        toast.success(
          ar
            ? `انضافت فئة «${created.nameAr || created.name}» مع حقولها الجاهزة. هي مخفية عن المتجر لحتى تفعّلها من صفحة الفئات.`
            : `Created the “${created.name}” category with ready-made fields. It stays hidden from the storefront until you turn it on in Categories.`,
        );
      } else if (!category.specTemplate.sections.length) {
        const added = await prepareCategoryFields(category.id, type);
        template = added ?? template;
        // Only when the category really got fields. Services (Alfa, internet,
        // streaming…) have no ready-made fields, so nothing changes for them.
        if (added?.sections.length) {
          toast.success(
            ar
              ? `جهّزنا حقول ${type.labelAr} لفئة «${category.name}».`
              : `Added ${productTypeInSentence(type)} fields to “${category.name}”.`,
          );
        }
      }
      changeCategory(category.id, template);
      // Fill the type when empty, and replace one that only came from an
      // earlier tile (a service hides this field, so it can't be fixed by hand).
      const currentType = (form.productType ?? "").trim();
      // A shared telecom category can't tell its services apart, so there the
      // picked type always replaces the text.
      if (
        !currentType ||
        PRODUCT_TYPES.some((other) => other.label === currentType) ||
        !productTypeForProduct(category, currentType)
      ) {
        if (currentType !== type.label) update("productType", type.label);
      }
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : ar
            ? "ما قدرنا نجهّز هالنوع. جرّب مرة تانية."
            : "This type could not be prepared. Try again.",
      );
    } finally {
      setTypeBusy(null);
    }
  };

  const applyAiPatch = useCallback(
    (values: Record<string, string>) => {
      const brandName = values.brandName?.trim();
      const categoryName = values.categoryName?.trim();
      const brandMatch = brandName ? matchCatalogReference(brands, brandName) : undefined;
      const categoryMatch = categoryName
        ? matchCatalogReference(categories, categoryName)
        : undefined;

      const specPatch = extractSpecificationAiPatch(values);
      const effectiveTemplate = categoryMatch?.specTemplate ?? specificationTemplate;
      const normalizedSpecPatch = normalizeProductSpecifications(specPatch, effectiveTemplate);
      const effectiveKeys = new Set(specificationKeys(effectiveTemplate));
      const switchingCategory = Boolean(categoryMatch && categoryMatch.id !== form.categoryId);
      if (switchingCategory && form.categoryId) {
        specificationDraftsRef.current.set(form.categoryId, {
          values: { ...specifications },
          aiKeys: new Set(aiSpecificationKeys),
        });
      }
      const savedCategoryDraft = switchingCategory
        ? specificationDraftsRef.current.get(categoryMatch!.id)
        : undefined;

      setSaved(false);
      setForm((current) => ({
        ...current,
        ...(values.title !== undefined ? { title: values.title } : {}),
        ...(values.description !== undefined ? { description: values.description } : {}),
        ...(values.seoTitle !== undefined ? { seoTitle: values.seoTitle } : {}),
        ...(values.seoDescription !== undefined ? { seoDescription: values.seoDescription } : {}),
        ...(values.titleAr !== undefined ? { titleAr: values.titleAr } : {}),
        ...(values.descriptionAr !== undefined ? { descriptionAr: values.descriptionAr } : {}),
        ...(values.productType !== undefined ? { productType: values.productType } : {}),
        ...(values.tags !== undefined ? { tags: normalizeAiTags(values.tags) } : {}),
        ...(values.barcode !== undefined && variantCount <= 1 ? { barcode: values.barcode } : {}),
        ...(brandMatch ? { brandId: brandMatch.id } : {}),
        ...(categoryMatch ? { categoryId: categoryMatch.id } : {}),
      }));
      setSpecifications((current) => ({
        ...normalizeProductSpecifications(
          switchingCategory ? savedCategoryDraft?.values ?? current : current,
          effectiveTemplate,
        ),
        ...normalizedSpecPatch,
      }));
      setAiSpecificationKeys((current) => {
        const draftKeys = switchingCategory ? savedCategoryDraft?.aiKeys ?? current : current;
        const next = new Set([...draftKeys].filter((key) => effectiveKeys.has(key)));
        Object.keys(normalizedSpecPatch).forEach((key) => next.add(key));
        return next;
      });

      if (brandName && !brandMatch) {
        toast.info(`AI suggested brand "${brandName}". Create or select that brand before saving.`, {
          ...(role === "admin"
            ? {
                action: {
                  label: ar ? "إنشاء الماركة" : "Create brand",
                  onClick: () => {
                    setNewBrandName(brandName.slice(0, 120));
                    setShowBrandCreate(true);
                    document.getElementById("product-information")?.scrollIntoView({ block: "start" });
                  },
                },
              }
            : {}),
        });
      }
      if (categoryName && !categoryMatch) {
        toast.info(
          `AI suggested category "${categoryName}". Create or select that category before saving.`,
        );
      }
    },
    [brands, categories, specificationTemplate, variantCount, form.categoryId, specifications, aiSpecificationKeys, role, ar],
  );

  const createBrandInline = async () => {
    if (role !== "admin" || creatingReference) return;
    const name = newBrandName.trim();
    if (name.length < 2 || name.length > 120) {
      toast.error(t("Enter a brand name between 2 and 120 characters."));
      return;
    }
    const existingBrand = brands.find(
      (brand) => brand.name.toLocaleLowerCase() === name.toLocaleLowerCase(),
    );
    if (existingBrand) {
      update("brandId", existingBrand.id);
      setBrandSearch("");
      setShowBrandCreate(false);
      return;
    }
    const baseSlug = normalizeBrandSlug(name) || "brand";
    const takenSlugs = new Set(brands.map((brand) => brand.slug.toLowerCase()));
    let slug = baseSlug;
    let suffix = 2;
    while (takenSlugs.has(slug)) slug = `${baseSlug}-${suffix++}`;
    setCreatingReference(true);
    try {
      const brand = await createDashboardBrand({
        id: "",
        name,
        slug,
        description: "",
        active: true,
        featured: false,
        order: brands.length,
      });
      setBrands((current) => [
        ...current,
        {
          id: brand.id,
          name: brand.name,
          slug: brand.slug,
          active: brand.active,
          logo: brand.logo ?? null,
          website: brand.website ?? null,
        },
      ]);
      update("brandId", brand.id);
      setNewBrandName("");
      setBrandSearch("");
      setShowBrandCreate(false);
      toast.success(t("Brand created and selected."));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Brand creation failed."));
    } finally {
      setCreatingReference(false);
    }
  };

  const createCollectionInline = async () => {
    if (role !== "admin" || creatingReference) return;
    const title = newCollectionName.trim();
    if (title.length < 2 || title.length > 180) {
      toast.error(t("Enter a collection name between 2 and 180 characters."));
      return;
    }
    const existingCollection = collections.find(
      (collection) => collection.title.toLocaleLowerCase() === title.toLocaleLowerCase(),
    );
    if (existingCollection) {
      setSaved(false);
      setCollectionIds((current) =>
        current.includes(existingCollection.id) ? current : [...current, existingCollection.id],
      );
      setCollectionSearch("");
      setShowCollectionCreate(false);
      return;
    }
    const baseHandle =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || `collection-${crypto.randomUUID().slice(0, 8)}`;
    const usedHandles = new Set(collections.map((collection) => collection.handle.toLowerCase()));
    let handle = baseHandle;
    let suffix = 2;
    while (usedHandles.has(handle)) handle = `${baseHandle}-${suffix++}`;
    setCreatingReference(true);
    try {
      const collection = await createDashboardCollection({
        title,
        handle,
        titleAr: "",
        description: "",
        imageUrl: "",
        isActive: true,
        isFeatured: false,
        seoTitle: "",
        seoDescription: "",
      });
      setCollections((current) => [
        ...current,
        {
          id: collection.id,
          title: collection.title,
          handle: collection.handle,
          active: collection.isActive,
        },
      ]);
      setCollectionIds((current) => [...new Set([...current, collection.id])]);
      setSaved(false);
      setNewCollectionName("");
      setCollectionSearch("");
      setShowCollectionCreate(false);
      toast.success(t("Collection created and selected."));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Collection creation failed."));
    } finally {
      setCreatingReference(false);
    }
  };

  const variantLocked = variantCount > 1;
  const kindFieldVisibility = { multiVariant: variantLocked };
  const attributeCheck = validateProductAttributes(kind.id, effectiveAttributes, kindFieldVisibility);
  const kindFieldsForReview = {
    total: kind.fields.length,
    invalid: attributeCheck.errors.map((error) => {
      const field = kind.fields.find((entry) => entry.key === error.key);
      return {
        key: error.key,
        label: field?.label ?? error.key,
        labelAr: field?.labelAr ?? error.key,
        message: error.en,
        messageAr: error.ar,
      };
    }),
  };
  const servicePackageCheck = servicePackagesMode ? validateServicePackages(servicePackages) : null;
  const servicePackageReview = servicePackageCheck ? {
    listIssue: servicePackageCheck.listIssue,
    invalid: servicePackageCheck.issues.map((issue) => ({
      index: servicePackages.findIndex((entry) => entry.key === issue.key),
      field: issue.field,
      message: servicePackageIssueText(issue, false),
      messageAr: servicePackageIssueText(issue, true),
    })),
  } : undefined;
  const publishReadiness = buildProductPublishReadiness({
    kindFields: kindFieldsForReview,
    validationErrors: validateProductDraft({ ...form, title: effectiveTitle }, false, variantLocked || servicePackagesMode).errors,
    invalidSpecifications: (showSection("specifications") ? specificationTemplate.sections : []).flatMap((section) =>
      section.fields.flatMap((field) => {
        const message = validateSpecificationValue(field, specifications[field.key] ?? "");
        return message ? [{
          key: field.key,
          label: field.label,
          labelAr: field.labelAr,
          message,
        }] : [];
      }),
    ),
    isNew: !id || existing?.status !== "Active",
    hasPublishImage: servicePackagesMode
      ? packageImageReady
      : !showSection("media") || Boolean(form.imageUrl || existing?.image || pendingImages.length),
    hasAnyImage: servicePackagesMode
      ? packageImageReady || Boolean(existing?.image)
      : Boolean(form.imageUrl || existing?.image || pendingImages.length),
    publishImageSource: servicePackagesMode ? "package" : "product",
    description: form.description,
    brandId: form.brandId,
    // A type without a brand (Alfa, Touch) gets no "select the brand" tip.
    brandApplies: showSection("brand"),
    categoryId: form.categoryId,
    categoryHidden: selectedCategory?.active === false,
    // Services are priced and stocked per package, so product-level SKU and
    // stock tips would point at a hidden panel.
    sku: servicePackagesMode ? "service" : form.sku,
    barcode: form.barcode,
    seoTitle: form.seoTitle,
    seoDescription: form.seoDescription,
    stock: servicePackagesMode ? "1" : form.stock,
    isService: servicePackagesMode,
    servicePackages: servicePackagesMode ? servicePackageReview : undefined,
    specificationFields: showSection("specifications") ? specificationKeys(specificationTemplate).length : 0,
    filledSpecifications: specificationKeys(specificationTemplate).filter((key) =>
      Boolean(specifications[key]?.trim()),
    ).length,
  });
  const detailsChanged =
    JSON.stringify(catalogDetails) !== JSON.stringify(existing?.catalogDetails ?? EMPTY_CATALOG_DETAILS) ||
    optionalNumber(expectedCost) !== (existing?.expectedCost ?? null) ||
    (canonicalProductPath(canonicalUrl, SITE_URL) ?? canonicalUrl) !== (existing?.catalogDetails?.canonicalPath ?? "") ||
    productSlug !== (existing?.handle ?? "") || serialTracking !== (existing?.serialTracking ?? false) ||
    // A kind that only follows the product type is not an edit by itself.
    JSON.stringify(productAttributesForSave(kind.id, effectiveAttributes, kindFieldVisibility)) !==
      JSON.stringify(productAttributesForSave(kind.id, existing?.attributes ?? {}, kindFieldVisibility)) ||
    Boolean(supplierChoice?.available && supplierId !== supplierChoice.preferredSupplierId);
  const formChanged = existing
    ? form.title.trim() !== existing.name ||
      form.description.trim() !== existing.description ||
      form.brandId !== (existing.brandId ?? "") ||
      form.categoryId !== (existing.categoryId ?? "") ||
      form.status !== existing.status ||
      form.imageUrl.trim() !== existing.image ||
      form.seoTitle.trim() !== existing.seoTitle ||
      form.seoDescription.trim() !== existing.seoDescription ||
      form.productType.trim() !== (existing.organization?.productType ?? "") ||
      form.titleAr.trim() !== (existing.organization?.titleAr ?? "") ||
      form.descriptionAr.trim() !== (existing.organization?.descriptionAr ?? "") ||
      JSON.stringify(
        [
          ...new Set(
            form.tags
              .split(/[,،\n]/)
              .map((tag) => tag.trim())
              .filter(Boolean),
          ),
        ].sort(),
      ) !== JSON.stringify([...(existing.organization?.tags ?? [])].sort()) ||
      (!variantLocked &&
        (Number(form.price) !== existing.price ||
          (form.compareAt.trim() ? Number(form.compareAt) : null) !== existing.compareAt ||
          form.sku.trim() !== existing.sku ||
          form.barcode.trim() !== existing.barcode ||
          Number(form.stock) !== stockBaseline)) ||
      JSON.stringify(specifications) !== JSON.stringify(existing.specifications) ||
      JSON.stringify([...collectionIds].sort()) !==
        JSON.stringify([...persistedCollectionIds].sort())
    : JSON.stringify(form) !== JSON.stringify(EMPTY) ||
      Boolean(variantColorValue.trim() || variantStorageValue.trim()) ||
      Object.keys(productAttributesForSave(kind.id, effectiveAttributes)).length > 0 ||
      Object.keys(specifications).length > 0 ||
      collectionIds.length > 0 ||
      pendingImages.length > 0;
  const draftSnapshot = JSON.stringify([
    form, catalogDetails, expectedCost, productSlug, canonicalUrl, serialTracking, specifications, collectionIds,
    variantColorValue, variantStorageValue, kind.id, attributes, supplierId,
  ]);
  const dirty =
    (servicePackagesMode && packagesDirty) ||
    ((detailsChanged || formChanged) && (pendingImages.length > 0 || draftSnapshot !== autosavedDraft));
  const markDraftSaved = useDashboardUnsavedChanges(!loading && dirty);

  const handleSingleVariantChange = useCallback((variant: DashboardProductVariant | null) => {
    if (!variant) return;
    patchServerCopy({
      price: variant.price,
      compareAt: variant.compareAt,
      sku: variant.sku,
      barcode: variant.barcode,
    });
    setStockBaseline(variant.stock);
    setExisting((current) =>
      current
        ? {
            ...current,
            price: variant.price,
            compareAt: variant.compareAt,
            sku: variant.sku,
            barcode: variant.barcode,
            stock: variant.stock,
          }
        : current,
    );
    const fromVariant = {
      price: String(variant.price),
      compareAt: variant.compareAt == null ? "" : String(variant.compareAt),
      sku: variant.sku,
      barcode: variant.barcode,
      stock: String(variant.stock),
    };
    const known: Record<string, string> | null = variantFieldsRef.current;
    variantFieldsRef.current = fromVariant;
    // Decided now, not when the state updates: a save may start in between.
    const typed = new Set(typedFieldsRef.current);
    setForm((current) => {
      const next = { ...fromVariant };
      for (const key of Object.keys(next) as (keyof typeof next)[]) {
        if (typed.has(key) && current[key] !== known?.[key]) next[key] = current[key];
      }

      if (
        current.price === next.price &&
        current.compareAt === next.compareAt &&
        current.sku === next.sku &&
        current.barcode === next.barcode &&
        current.stock === next.stock
      ) {
        return current;
      }

      return { ...current, ...next };
    });
  }, [patchServerCopy]);

  const saveLockRef = useRef(false);
  const submitProduct = (statusOverride?: ProductStatus, confirmed = false) => {
    if (saveLockRef.current) return;
    if (mediaBusy || variantsBusy || creatingReference) return;
    const requestedStatus = statusOverride ?? form.status;
    const isPublishRequest = requestedStatus === "Active" && (
      statusOverride === "Active" || !id || existing?.status !== "Active"
    );
    if (isPublishRequest && !publishReadiness.canPublish) {
      showPublishIssues();
      return;
    }
    if (isPublishRequest && !confirmed) {
      // The review opens in the side drawer, which takes focus.
      setPublishReviewExpanded(true);
      return;
    }
    if (!confirmed && leavesStore(existing?.status, requestedStatus)) {
      setConfirmAction("leave-store");
      return;
    }
    startSave(statusOverride);
  };

  const startSave = (statusOverride?: ProductStatus, automatic = false, overwrite = false) => {
    if (saveLockRef.current) return;
    saveLockRef.current = true;
    typedFieldsRef.current.clear();
    setAutosaving(automatic);
    void guardedSave(statusOverride, automatic, overwrite).finally(() => {
      saveLockRef.current = false;
      setAutosaving(false);
    });
  };

  /** What someone else changed since this page last saw the product. */
  const findOtherEdits = async (productId: string) => {
    const [known, latest] = await Promise.all([serverCopyRef.current, loadServerCopy(productId)]);
    if (!latest) {
      throw new Error(ar
        ? "هالمنتج انمحى. تعديلاتك لسا موجودة بهالصفحة."
        : "This product was deleted. What you typed is still on this page.");
    }
    const before = known ?? (existing && { product: existing, collectionIds: persistedCollectionIds });
    const fields = before
      ? productConflictFields(before.product, latest.product, before.collectionIds, latest.collectionIds)
      : [];
    return { fields, stock: latest.product.stock };
  };

  /** Saves only when the product is still the one this page shows, or on request. */
  const guardedSave = async (
    statusOverride: ProductStatus | undefined,
    automatic: boolean,
    overwrite: boolean,
  ) => {
    const productId = id ?? partialDraftIdRef.current;
    if (productId && !overwrite) {
      if (!automatic) setSaving(true);
      try {
        const { fields } = await findOtherEdits(productId);
        if (fields.length) {
          setSaveProblem("conflict");
          // Autosave never interrupts typing; the save bar says why it stopped.
          if (!automatic) {
            setPublishReviewExpanded(false);
            setConflict({ fields, saveMine: () => startSave(statusOverride, false, true) });
          }
          return;
        }
      } catch (cause) {
        setSaveProblem("failed");
        if (!automatic) {
          toast.error(friendlyProductSaveError(
            cause instanceof Error ? cause.message : "Product save failed.", ar,
          ).message);
        }
        return;
      } finally {
        if (!automatic) setSaving(false);
      }
    }
    await handleSave(statusOverride, automatic);
    // Read back also after a failure: part of the save may have reached the server.
    const savedId = id ?? partialDraftIdRef.current;
    if (savedId) serverCopyRef.current = loadServerCopy(savedId).catch(() => null);
  };

  const loadLatestVersion = () => {
    setConflict(null);
    if (id) {
      setLoadRevision((value) => value + 1);
    } else if (partialDraftIdRef.current) {
      markDraftSaved();
      navigate(`/dashboard/products/${partialDraftIdRef.current}`);
    }
  };

  /** Arabic fields sit behind their own tab; open it before focusing one. */
  const showFieldTab = (fieldKey?: string) => {
    if (fieldKey === "titleAr" || fieldKey === "descriptionAr") setDescriptionTab("ar");
    else if (fieldKey === "description") setDescriptionTab("en");
  };

  /** Unfolds a section before the page moves to it. */
  const revealSection = (sectionId: string) => {
    const target = document.getElementById(sectionId);
    if (target instanceof HTMLDetailsElement) target.open = true;
    return target;
  };

  const jumpToSection = (sectionId: string) => {
    const target = document.getElementById(sectionId);
    if (!target) return;
    if (target instanceof HTMLDetailsElement) target.open = true;
    target.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    focusTarget(target).focus({ preventScroll: true });
  };

  // Reloads the lists the form picks from. It never touches what was typed.
  const refreshLists = async () => {
    const [brandRows, categoryRows, collectionRows] = await Promise.all([
      listDashboardBrands(),
      listDashboardCategories(),
      listDashboardCollections(),
    ]);
    setBrands(brandRows);
    setCategories(categoryRows);
    setCollections(collectionRows);
    setListRevision((value) => value + 1);
  };

  const jumpToPublishIssue = (issue: ProductReviewIssue) => {
    const target = document.getElementById(issue.sectionId);
    if (target instanceof HTMLDetailsElement) target.open = true;
    showFieldTab(issue.fieldKey);
    if (issue.specKey) {
      setReviewSpecFocusRequest((current) => ({
        key: issue.specKey!,
        nonce: (current?.nonce ?? 0) + 1,
      }));
    }
    requestAnimationFrame(() => {
      const field = issue.fieldKey
        ? target?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
            `[data-product-field="${issue.fieldKey}"]`,
          )
        : null;
      // A translated field may be nested inside a collapsed disclosure.
      for (let ancestor = field?.parentElement; ancestor; ancestor = ancestor.parentElement) {
        if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
        if (ancestor === target) break;
      }
      const destination = field && !field.disabled
        ? field
        : issue.id === "missing-image"
          ? target?.querySelector<HTMLElement>("[data-add-image]") ?? target
          : target && focusTarget(target);
      destination?.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
      if (!issue.specKey) destination?.focus({ preventScroll: true });
    });
  };

  /** Marks every field that stops publishing and moves to the first one on the page. */
  const showPublishIssues = () => {
    setPublishReviewExpanded(false);
    setFieldErrors(
      validateProductDraft({ ...form, title: effectiveTitle }, false, variantLocked || servicePackagesMode).errors,
    );
    setShowAttributeErrors(true);
    if (servicePackageCheck && !servicePackageCheck.valid) setPackageValidation(servicePackageCheck);
    const { blockers } = publishReadiness;
    setPublishError(
      blockers.some((issue) => issue.id === "missing-image")
        ? servicePackagesMode
          ? ar ? "أضف صورة لباقة واحدة على الأقل قبل النشر." : "Add an image to at least one package before publishing."
          : t("Add at least one image before publishing.")
        : "",
    );
    const element = (issue: ProductReviewIssue) => {
      const section = document.getElementById(issue.sectionId);
      return (issue.fieldKey && section?.querySelector(`[data-product-field="${issue.fieldKey}"]`)) || section;
    };
    const first = blockers.reduce((earliest, issue) => {
      const a = element(earliest);
      const b = element(issue);
      return a && b && a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING ? issue : earliest;
    });
    jumpToPublishIssue(first);
  };

  /** Fetches the lists and the product. Unsaved work is never replaced without asking. */
  const refreshData = async () => {
    if (refreshingLists || saveLockRef.current || editorBusy) return;
    setRefreshingLists(true);
    try {
      const productId = id ?? partialDraftIdRef.current;
      const [latest] = await Promise.all([
        productId ? findOtherEdits(productId) : Promise.resolve(null),
        refreshLists(),
      ]);
      if (id && !dirty) {
        setLoadRevision((value) => value + 1);
        toast.success(ar ? "تحدّثت بيانات المنتج." : "Product data refreshed.");
      } else if (latest?.fields.length) {
        setConflict({ fields: latest.fields });
      } else {
        // A sale while editing: show the new stock unless a number was typed over it.
        if (latest && latest.stock !== stockBaseline) {
          const { stock } = latest;
          setStockBaseline(stock);
          setExisting((current) => (current ? { ...current, stock } : current));
          setForm((current) =>
            Number(current.stock) === stockBaseline ? { ...current, stock: String(stock) } : current,
          );
        }
        toast.success(ar ? "كل شي محدّث. اللي كتبته ما تغيّر." : "Up to date. What you typed is unchanged.");
      }
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Unable to refresh this section"));
    } finally {
      setRefreshingLists(false);
    }
  };

  const handleSave = async (statusOverride?: ProductStatus, automatic = false) => {
    const status = statusOverride ?? form.status;
    // A service left without a name is saved under its type's name.
    const saveTitle = form.title.trim() ? form.title : serviceDefaultTitle;
    const saveTitleAr = form.titleAr?.trim() || (form.title.trim() ? "" : serviceDefaultTitleAr);
    const validation = validateProductDraft({
      title: saveTitle,
      price: form.price,
      compareAt: form.compareAt,
      sku: form.sku,
      stock: form.stock,
      productType: form.productType,
      tags: form.tags,
      titleAr: form.titleAr,
      descriptionAr: form.descriptionAr,
    }, status !== "Active", variantLocked || servicePackagesMode);
    if (automatic && !validation.valid) return;
    if (servicePackagesMode) {
      // Package edits are saved only on purpose, never by autosave.
      if (automatic && packagesNeedSync) return;
      const packageCheck = validateServicePackages(servicePackages);
      if (!automatic) setPackageValidation(packageCheck.valid ? null : packageCheck);
      if (!packageCheck.valid) {
        if (!automatic) {
          toast.error(ar ? "صحّح الباقات قبل الحفظ." : "Fix the packages before saving.");
          revealSection("product-variants")?.scrollIntoView({ block: "start" });
        }
        return;
      }
    }
    setFieldErrors(validation.errors);
    if (!validation.valid) {
      const firstField = Object.keys(validation.errors)[0];
      showFieldTab(firstField);
      requestAnimationFrame(() => {
        const field = document.querySelector<HTMLInputElement>(`[data-product-field="${firstField}"]`);
        // The field may be inside a folded section.
        const section = field?.closest("details");
        if (section) section.open = true;
        field?.focus();
      });
      return;
    }
    if (servicePackagesMode && status === "Active" && existing?.status !== "Active" && !packageImageReady) {
      setPublishError(ar
        ? "أضف صورة لباقة واحدة على الأقل قبل النشر. أول صورة باقة بتصير صورة الخدمة."
        : "Add an image to at least one package before publishing. The first package image becomes the service image.");
      revealSection("product-variants")?.scrollIntoView({ block: "center" });
      return;
    }
    if (!servicePackagesMode && status === "Active" && existing?.status !== "Active" && !form.imageUrl && pendingImages.length === 0) {
      setPublishError(t("Add at least one image before publishing."));
      document.getElementById("product-media")?.scrollIntoView({ block: "center" });
      return;
    }
    setPublishError("");

    // Fields of the chosen kind: only the fields shown for this kind are checked.
    if (!attributeCheck.valid) {
      if (automatic) return;
      setShowAttributeErrors(true);
      const firstError = attributeCheck.errors[0];
      toast.error(ar ? firstError.ar : firstError.en);
      revealSection("product-kind")?.scrollIntoView({ block: "start" });
      requestAnimationFrame(() => {
        document
          .querySelector<HTMLElement>(`[data-product-field="attribute:${firstError.key}"]`)
          ?.focus();
      });
      return;
    }
    setShowAttributeErrors(false);
    const savedAttributes = productAttributesForSave(kind.id, effectiveAttributes, kindFieldVisibility);

    // Hidden specifications are not checked: their saved values stay as they are.
    for (const section of showSection("specifications") ? specificationTemplate.sections : []) {
      for (const field of section.fields) {
        const issue = validateSpecificationValue(field, specifications[field.key] ?? "");
        if (issue) {
          if (!automatic) toast.error(issue);
          return;
        }
      }
    }

    const canonicalPath = canonicalProductPath(canonicalUrl, SITE_URL);
    if (canonicalPath === null) {
      if (automatic) setSaveProblem("failed");
      else toast.error(ar ? "يجب أن يكون الرابط الأساسي لمنتج على Space Call." : "Canonical URL must point to a Space Call product.");
      return;
    }
    // Sections the product type hides keep what the product already had.
    const sectionValues = valuesForHiddenSections(
      {
        brandId: form.brandId || null,
        specifications: normalizeProductSpecifications(specifications, specificationTemplate),
        details: { ...catalogDetails, canonicalPath },
      },
      {
        brandId: existing?.brandId ?? null,
        specifications: existing?.specifications ?? {},
        details: { ...(existing?.catalogDetails ?? EMPTY_CATALOG_DETAILS), canonicalPath },
      },
      showSection,
    );
    const cleanSpecifications = sectionValues.specifications;
    // A service's product price is its cheapest package. With exactly one
    // variant the editor RPC copies it onto that variant, so pass the same
    // package's compare-at price too; with more, the RPC leaves variants alone.
    const startingPackage = servicePackagesMode
      ? servicePackages.find((entry) => parsePackagePrice(entry.price) === packageStartingPrice)
      : undefined;
    const nextPrice = servicePackagesMode
      ? packageStartingPrice ?? 0
      : Number(form.price) || 0;
    const nextCompareAt = servicePackagesMode
      ? startingPackage?.compareAt.trim() ? parsePackagePrice(startingPackage.compareAt) : null
      : form.compareAt.trim() ? Number(form.compareAt) : null;
    const nextStock = Number(form.stock) || 0;
    const nextCollectionIds = [...new Set(collectionIds)].sort();
    const previousCollectionIds = [...new Set(persistedCollectionIds)].sort();
    const collectionsChanged =
      nextCollectionIds.length !== previousCollectionIds.length ||
      nextCollectionIds.some(
        (collectionId, index) => collectionId !== previousCollectionIds[index],
      );
    const variantFieldsChanged = Boolean(
      id &&
      existing &&
      variantCount <= 1 &&
      (existing.price !== nextPrice ||
        existing.compareAt !== nextCompareAt ||
        existing.sku !== form.sku.trim() ||
        existing.barcode !== form.barcode.trim() ||
        existing.stock !== nextStock),
    );
    const shouldRefreshVariantManager = Boolean(
      id && variantCount <= 1 && (variantCount === 0 || variantFieldsChanged),
    );

    const createWithImages = !id && pendingImages.length > 0;
    const createWithVariantOptions =
      !id && !servicePackagesMode && Boolean(variantColorValue.trim() || variantStorageValue.trim());
    // A service is saved as a draft first, then published once its packages and
    // their images are saved, because the store only publishes a product that
    // has an image, and a service's image is its first package image.
    const createWithPackages =
      servicePackagesMode && (!id || (status === "Active" && existing?.status !== "Active"));
    const createAsDraft = createWithImages || createWithVariantOptions || createWithPackages;
    const syncPackages = servicePackagesMode && !automatic && packagesNeedSync;
    let createdDraftId: string | null = partialDraftIdRef.current;
    setUploadedImageCount(uploadedPreviewsRef.current.size);
    setSaving(true);
    try {
      const productInput = {
        id: id ?? partialDraftIdRef.current ?? undefined,
        title: saveTitle,
        description: form.description,
        brandId: sectionValues.brandId,
        categoryId: form.categoryId || null,
        // A saved product being published keeps its own status (Draft or
        // Archived) until everything is saved; a new one starts as a draft.
        status: createAsDraft ? (existing && existing.status !== "Active" ? existing.status : ("Draft" as const)) : status,
        price: nextPrice,
        compareAt: nextCompareAt,
        sku: form.sku,
        barcode: form.barcode,
        stock: nextStock,
        expectedStock: (id || partialDraftIdRef.current) && !variantLocked && !serialTracking && nextStock !== stockBaseline ? stockBaseline : null,
        imageUrl: servicePackagesMode
          ? servicePackageCoverImage(servicePackages) || form.imageUrl
          : form.imageUrl,
        seoTitle: form.seoTitle,
        seoDescription: form.seoDescription,
        specifications: cleanSpecifications,
        collectionIds: nextCollectionIds,
        advanced: {
          details: sectionValues.details,
          expectedCost: optionalNumber(expectedCost),
          slug: productSlug,
          serialTracking,
        },
        ...(kindFeature ? { kind: { id: kind.id, attributes: savedAttributes } } : {}),
        organization: {
          productType: form.productType?.trim() ?? "",
          tags: [
            ...new Set(
              (form.tags ?? "")
                .split(/[,،\n]/)
                .map((tag) => tag.trim())
                .filter(Boolean),
            ),
          ].sort(),
          titleAr: saveTitleAr,
          descriptionAr: form.descriptionAr?.trim() ?? "",
        },
      };
      const savedProduct = await saveDashboardProduct(productInput);
      // The service was saved under its type's name: show that name too, so
      // the form matches what was saved.
      if (!form.title.trim() && saveTitle.trim()) {
        setForm((current) => current.title.trim() ? current : {
          ...current,
          title: saveTitle,
          titleAr: current.titleAr?.trim() ? current.titleAr : saveTitleAr,
        });
      }
      if (!id) {
        createdDraftId = savedProduct.id;
        partialDraftIdRef.current = savedProduct.id;
      }
      let firstImageUrl = primaryUploadedUrlRef.current;
      if (createWithImages) {
        for (const [position, pending] of pendingImages.entries()) {
          if (uploadedPreviewsRef.current.has(pending.preview)) continue;
          const uploaded = await uploadDashboardProductImage(
            savedProduct.id,
            pending.file,
            getProductImageResolution(),
            pending.altText || saveTitle,
            position,
            position === 0,
          );
          if (position === 0) {
            firstImageUrl = uploaded.image.url;
            primaryUploadedUrlRef.current = firstImageUrl;
          }
          uploadedPreviewsRef.current.add(pending.preview);
          setUploadedImageCount(uploadedPreviewsRef.current.size);
        }
      }
      if (createWithVariantOptions) {
        const { variants } = await loadDashboardProductVariants(savedProduct.id);
        const defaultVariant = variants[0];
        if (!defaultVariant || variants.length !== 1) {
          throw new Error(t("Default variant could not be prepared. Product remains a draft."));
        }
        await updateDashboardProductVariant(defaultVariant.id, {
          title: defaultVariant.title,
          sku: defaultVariant.sku,
          barcode: defaultVariant.barcode,
          price: defaultVariant.price,
          compareAt: defaultVariant.compareAt,
          stock: defaultVariant.stock,
          trackInventory: defaultVariant.trackInventory,
          allowBackorder: defaultVariant.allowBackorder,
          options: {
            ...defaultVariant.options,
            ...(variantColorValue.trim() ? { color: variantColorValue.trim() } : {}),
            ...(variantStorageValue.trim() ? { storage: variantStorageValue.trim() } : {}),
          },
          imageUrl: defaultVariant.imageUrl,
          sortOrder: defaultVariant.sortOrder,
          isActive: defaultVariant.isActive,
        });
      }
      let packageCoverImage = servicePackagesMode ? servicePackageCoverImage(servicePackages) : "";
      if (syncPackages) {
        const synced = await syncServicePackages(savedProduct.id);
        packageCoverImage = servicePackageCoverImage(synced.drafts);
        // A saved service whose first package picture changed: the product
        // image follows it now, since no publishing save comes after.
        if (!createAsDraft && packageCoverImage && packageCoverImage !== productInput.imageUrl) {
          await saveDashboardProduct({
            ...productInput,
            id: savedProduct.id,
            imageUrl: packageCoverImage,
            expectedStock: null,
          });
        }
        for (const image of Object.values(packageImages)) URL.revokeObjectURL(image.preview);
        setPackageImages({});
        setServicePackages(synced.drafts);
        setPackagesDirty(false);
        setPackageValidation(null);
        setVariantCount(synced.variantCount);
      }
      // The store publishes only a product with a gallery image, and the editor
      // adds one only when a product is created, before package pictures are
      // uploaded. So a service gets its first package picture as its gallery
      // image here, before it is published (drafts saved earlier included).
      if (servicePackagesMode && !automatic && packageCoverImage) {
        await ensureDashboardServiceProductImage(savedProduct.id, packageCoverImage, saveTitle);
      }
      // Publish only after images, variant options and packages are fully saved.
      if (createAsDraft && status === "Active" && servicePackagesMode && !packageCoverImage && !form.imageUrl) {
        // No package picture was saved, so the store would refuse to publish.
        throw new Error(ar
          ? "أضف صورة لباقة واحدة على الأقل قبل النشر. الخدمة انحفظت مسودة."
          : "Add an image to at least one package before publishing. The service was saved as a draft.");
      }
      if (createAsDraft && status === "Active") {
        await saveDashboardProduct({
          ...productInput,
          id: savedProduct.id,
          status: "Active",
          imageUrl: servicePackagesMode
            ? packageCoverImage || form.imageUrl
            : firstImageUrl || form.imageUrl,
          expectedStock: null,
        });
      }
      if (savedProduct.kindSaved === false) {
        // The database cannot keep kind fields yet: go back to the previous fields.
        setKindsAvailable(false);
        if (!automatic) {
          toast.error(ar
            ? "انحفظ المنتج، بس حقول النوع ما انحفظت لأن تحديث قاعدة البيانات لسا ما انطبّق."
            : "The product was saved, but its kind fields were not, because the database update is not applied yet.");
        }
      }
      // The supplier link is saved after the product. If it fails the product is
      // still saved, so we only warn instead of failing the whole save.
      if (supplierChoice?.available && supplierId !== supplierChoice.preferredSupplierId) {
        try {
          await saveProductPreferredSupplier(savedProduct.id, supplierId);
          setSupplierChoice((current) =>
            current ? { ...current, preferredSupplierId: supplierId } : current,
          );
        } catch {
          if (!automatic) {
            toast.error(ar
              ? "انحفظ المنتج، بس ما قدرنا نحفظ المورد. جرّب مرة ثانية."
              : "The product was saved, but the supplier could not be saved. Try again.");
          }
        }
      }
      setPersistedCollectionIds(nextCollectionIds);
      if (!savedProduct.variantManagedSeparately) {
        setStockBaseline(savedProduct.stock);
        setForm((current) => ({
          ...current,
          stock: current.stock === form.stock ? String(savedProduct.stock) : current.stock,
        }));
      }

      if (id) {
        const selectedBrand = brands.find((brand) => brand.id === sectionValues.brandId);
        const selectedCategory = categories.find((category) => category.id === form.categoryId);
        setExisting((current) =>
          current
            ? {
                ...current,
                name: saveTitle,
                description: form.description.trim(),
                brandId: sectionValues.brandId,
                brand: selectedBrand?.name ?? "",
                categoryId: form.categoryId || null,
                category: selectedCategory?.name ?? "",
                status,
                handle: savedProduct.handle,
                catalogDetails: productInput.advanced.details,
                serialTracking,
                expectedCost: optionalNumber(expectedCost),
                price: savedProduct.variantManagedSeparately ? current.price : nextPrice,
                compareAt: savedProduct.variantManagedSeparately
                  ? current.compareAt
                  : nextCompareAt,
                stock: savedProduct.variantManagedSeparately ? current.stock : savedProduct.stock,
                sku: savedProduct.variantManagedSeparately ? current.sku : form.sku.trim(),
                barcode: savedProduct.variantManagedSeparately
                  ? current.barcode
                  : form.barcode.trim(),
                image: servicePackagesMode
                  ? (packageCoverImage || form.imageUrl).trim()
                  : form.imageUrl.trim(),
                seoTitle: form.seoTitle.trim(),
                seoDescription: form.seoDescription.trim(),
                specifications: cleanSpecifications,
                organization: productInput.organization,
                productKind: kind.id,
                attributes: savedAttributes,
              }
            : current,
        );
      }

      setSpecifications((current) =>
        reconcileSavedFields(current, specifications, cleanSpecifications),
      );
      // Status buttons override the selector. Synchronize the single draft value
      // only after the server confirms the requested status was persisted.
      setForm((current) => ({
        ...current,
        status: current.status === form.status ? status : current.status,
      }));
      setAiSpecificationKeys(new Set());
      if (!automatic) setCatalogDetails((current) => current === catalogDetails ? productInput.advanced.details : current);
      setSaved(true);
      setLastSaved({ at: new Date().toISOString(), here: true });
      setSaveProblem("");
      setListRevision((value) => value + 1);
      setPublishReviewExpanded(false);
      if (shouldRefreshVariantManager) {
        setVariantRevision((value) => value + 1);
      }
      if (automatic) {
        setAutosavedDraft(draftSnapshot);
        return;
      }
      toast.success(t(
        savedProduct.variantManagedSeparately
          ? collectionsChanged
            ? "Product details and collections saved. Variant pricing and inventory stayed independent."
            : "Product details saved. Variant pricing and inventory stayed independent."
          : collectionsChanged
            ? "Product and collections saved."
            : "Product saved.",
      ));
      if (!id) {
        markDraftSaved();
        navigate(`/dashboard/products/${savedProduct.id}`);
      }
    } catch (cause) {
      setSaveProblem("failed");
      const reason = cause instanceof Error ? cause.message : "Product save failed.";
      const friendly = friendlyProductSaveError(
        reason,
        ar,
        productKindFieldNames,
        id && !automatic && isSerialStockError(reason)
          ? { stock: nextStock, devices: await countInStockSerials(id).catch(() => null) }
          : undefined,
      );
      const message = friendly.message;
      if (friendly.field === "sku" && !automatic) {
        const field = friendly.field;
        setFieldErrors((current) => ({ ...current, [field]: message }));
        requestAnimationFrame(() => {
          document.querySelector<HTMLInputElement>(`[data-product-field="${field}"]`)?.focus();
        });
      }
      if (automatic) {
        // The save bar shows it; a toast would interrupt typing.
      } else if (friendly.link === "receiving") {
        toast.error(message, {
          duration: 15000,
          action: {
            label: ar ? "فتح الاستلام" : "Open Receiving",
            // A new tab, so nothing typed here is lost.
            onClick: () => window.open("/dashboard/receiving", "_blank", "noopener"),
          },
        });
      } else if (createdDraftId) {
        // The server draft exists; keep the unsaved form and queued File objects
        // on screen. Retrying updates the same product instead of inserting another.
        toast.error(
          `${t("Product remains a draft because setup did not finish.")} ${message} ${t("Retry saving to finish setup.")}`,
        );
      } else {
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  };

  // Ctrl/Cmd+S saves like the visible Save button instead of the browser's "Save page".
  const shortcutSave = useRef(() => {});
  shortcutSave.current = () => {
    if (loading || saving || pendingAction !== null) return;
    submitProduct(id ? undefined : "Draft");
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "s" && event.code !== "KeyS") return;
      event.preventDefault();
      shortcutSave.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const autoSaveHandler = useRef(startSave);
  useEffect(() => {
    autoSaveHandler.current = startSave;
  });
  const canAutosave = dirty && !loading && !saving && !mediaBusy && !variantsBusy &&
    !creatingReference && pendingAction === null && pendingImages.length === 0 &&
    !variantColorValue.trim() && !variantStorageValue.trim() && form.status === "Draft" &&
    (!id || existing?.status === "Draft") && Boolean(effectiveTitle);
  useEffect(() => {
    if (!canAutosave || attemptedAutosave.current === draftSnapshot) return;
    const timer = window.setInterval(() => {
      // Photos, variants and dialogs save on their own: wait until they are left.
      if (
        saveLockRef.current ||
        document.querySelector('[role="dialog"]') ||
        document.activeElement?.closest("#product-media, #product-variants")
      ) return;
      window.clearInterval(timer);
      attemptedAutosave.current = draftSnapshot;
      autoSaveHandler.current("Draft", true);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [canAutosave, draftSnapshot]);

  const duplicate = async () => {
    if (!id || pendingAction || saving || mediaBusy || variantsBusy || creatingReference) return;
    setPendingAction("duplicate");
    try {
      const newId = await duplicateDashboardProduct(id);
      toast.success(t("Draft copy created with zero stock and blank SKU/barcode."));
      navigate(`/dashboard/products/${newId}`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Product duplicate failed."));
    } finally {
      setPendingAction(null);
    }
  };

  /** Changes only the status; anything typed stays on the page, unsaved. */
  const changeStatus = async (action: "hide" | "archive") => {
    if (!id || pendingAction || saving || mediaBusy || variantsBusy || creatingReference) return;
    const status = action === "hide" ? "Draft" : "Archived";
    setPendingAction(action);
    try {
      await setDashboardProductsStatus([id], status);
      patchServerCopy({ status });
      setForm((current) => ({ ...current, status }));
      setExisting((current) => (current ? { ...current, status } : current));
      setListRevision((value) => value + 1);
      setConfirmAction(null);
      toast.success(t(action === "hide" ? "Product hidden from the store." : "Product archived safely."));
    } catch (cause) {
      toast.error(
        cause instanceof Error
          ? cause.message
          : t(action === "hide" ? "Product status update failed." : "Product archive failed."),
      );
    } finally {
      setPendingAction(null);
    }
  };

  const remove = async () => {
    if (!id || pendingAction || saving || mediaBusy || variantsBusy || creatingReference || role !== "admin") return;
    setPendingAction("delete");
    try {
      await deleteDashboardProductSafe(id);
      setConfirmAction(null);
      toast.success(t("Product permanently deleted."));
      navigate(dashboardListHref("/dashboard/products"));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : t("Product delete failed."));
    } finally {
      setPendingAction(null);
    }
  };

  const collectionSummary = useMemo(() => {
    if (!collectionIds.length) return ar ? "بدون مجموعات" : "No collections";
    if (collectionIds.length === 1) {
      return (
        collections.find((collection) => collection.id === collectionIds[0])?.title ??
        (ar ? "مجموعة واحدة" : "1 collection")
      );
    }
    return ar ? `${collectionIds.length} مجموعات مختارة` : `${collectionIds.length} collections selected`;
  }, [ar, collectionIds, collections]);

  const publishErrorNote = publishError ? (
    <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">
      {publishError}
    </p>
  ) : null;

  const saveOutOfStore = () => {
    setConfirmAction(null);
    submitProduct(undefined, true);
  };

  const saveActions = productSaveActions(existing?.status ?? null, form.status);
  const saveState = productSaveState({
    saving,
    failed: saveProblem !== "",
    dirty,
    savedAt: lastSaved?.at ?? null,
  });
  const saveTime = lastSaved?.at
    ? new Intl.DateTimeFormat(ar ? "ar-LB" : "en", {
        ...(new Date(lastSaved.at).toDateString() === new Date().toDateString()
          ? {}
          : { day: "numeric", month: "short" }),
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).format(new Date(lastSaved.at))
    : "";
  const saveStateText = {
    saving: t("Saving…"),
    unsaved: t("Unsaved changes"),
    "not-saved": ar ? "لسا ما انحفظ" : "Not saved",
    // The server's time also moves with a sale, so it is named a change, not a save.
    saved: lastSaved?.here
      ? ar ? `انحفظ الساعة ${saveTime}` : `Saved at ${saveTime}`
      : ar ? `محفوظ. آخر تغيير ${saveTime}` : `Saved. Last change ${saveTime}`,
    error: saveProblem === "conflict"
      ? ar ? "ما انحفظ: حدا تاني عدّل المنتج" : "Not saved: someone else changed this product"
      : ar ? "ما انحفظ. جرّب تحفظ مرة تانية" : "Not saved. Try saving again",
  }[saveState];

  // Save actions render once, in the sticky bar that ends the form. The bar sits
  // above the dashboard's own bottom navigation, so the two never compete.
  // Secondary actions stay quiet, so the bar keeps two clear buttons.
  const renderQuietActions = () => (
    <div className="pf-savebar-quiet">
      <button
        type="button"
        aria-expanded={previewOpen}
        aria-controls="product-preview"
        onClick={() => {
          setPreviewOpen(!previewOpen);
          if (!previewOpen) requestAnimationFrame(() => document.getElementById("product-preview")?.scrollIntoView({ block: "nearest" }));
        }}
        className="pf-quiet"
      >
        <Eye aria-hidden="true" className="size-4" />
        {ar ? "معاينة" : "Preview"}
      </button>
    </div>
  );

  const runSaveAction: Record<ProductSaveAction, () => void> = {
    save: () => submitProduct(),
    "save-draft": () => submitProduct("Draft"),
    publish: () => submitProduct("Active"),
  };
  const saveActionLabel: Record<ProductSaveAction, string> = {
    save: "Save changes",
    "save-draft": "Save draft",
    publish: "Publish",
  };
  const renderSaveAction = (action: ProductSaveAction, primary: boolean) => {
    // Ctrl/Cmd+S runs whichever button saves without publishing.
    const shortcut = action !== "publish";
    return (
      <button
        key={action}
        type="button"
        onClick={runSaveAction[action]}
        disabled={editorBusy}
        aria-busy={saving}
        aria-keyshortcuts={shortcut ? "Control+S Meta+S" : undefined}
        title={shortcut ? "Ctrl / ⌘ + S" : undefined}
        className={`dashboard-button inline-flex min-h-11 items-center justify-center gap-2 text-sm font-semibold disabled:cursor-wait disabled:opacity-60 ${
          primary ? "dashboard-button-primary" : ""
        }`}
      >
        {saving ? (
          <Loader2 className="size-4 animate-spin" />
        ) : action === "publish" || saved ? (
          <Check className="size-4" />
        ) : (
          <Save className="size-4" />
        )}
        {t(saveActionLabel[action])}
      </button>
    );
  };
  const renderCreateActions = () => (
    <div role="group" aria-label={t("Product save actions")} className="pf-savebar-actions">
      {saveActions.secondary ? renderSaveAction(saveActions.secondary, false) : null}
      {renderSaveAction(saveActions.primary, true)}
    </div>
  );

  if (loading) {
    return (
      <div className="grid min-h-[420px] place-items-center">
        <Loader2 className="size-6 animate-spin text-indigo-500" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div role="alert" className="rounded-2xl border border-destructive/30 bg-card p-6">
        <p className="text-sm font-semibold text-destructive">{t("Unable to load product.")}</p>
        <p className="mt-2 break-words text-sm text-muted-foreground">{loadError}</p>
        <button
          type="button"
          onClick={() => setLoadRevision((value) => value + 1)}
          className="dashboard-button mt-4 min-h-11 rounded-lg border border-border px-4 text-sm"
        >
          {t("Retry")}
        </button>
      </div>
    );
  }

  if (id && !existing) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-100 bg-rose-50 p-6 text-sm font-semibold text-rose-700"
      >
        {t("Product not found.")}
      </div>
    );
  }

  const aiCurrentData: Record<string, string> = {
    title: form.title,
    description: form.description,
    brandName: brands.find((brand) => brand.id === form.brandId)?.name ?? "",
    categoryName:
      categories.find((category) => category.id === form.categoryId)?.name ?? "",
    barcode: form.barcode,
    seoTitle: form.seoTitle,
    seoDescription: form.seoDescription,
    titleAr: form.titleAr,
    descriptionAr: form.descriptionAr,
    productType: form.productType,
    tags: form.tags,
    ...Object.fromEntries(
      specificationTemplate.sections.flatMap((section) =>
        section.fields.map((field) => [
          aiSpecificationFieldKey(field.key),
          specifications[field.key] ?? "",
        ]),
      ),
    ),
  };
  const aiFields: DashboardAiFieldDefinition[] = [
    {
      key: "title",
      label: "Product title",
      description: "Exact clean product name including model when supported.",
      maxLength: 180,
    },
    {
      key: "description",
      label: "Description",
      description:
        "Original factual ecommerce description based on verified product information.",
      maxLength: 5000,
    },
    {
      key: "brandName",
      label: "Brand",
      description:
        "Exact official brand name. It must map to an existing dashboard brand.",
      review: true,
      maxLength: 120,
    },
    {
      key: "categoryName",
      label: "Category",
      description: "Best matching existing Space Call category.",
      review: true,
      maxLength: 120,
    },
    {
      key: "barcode",
      label: "Barcode / GTIN",
      description: "Only an official exact GTIN/EAN/UPC for this exact product model.",
      review: true,
      maxLength: 80,
    },
    {
      key: "seoTitle",
      label: "SEO title",
      description: "Natural search title for Space Call. Keep product identity accurate.",
      maxLength: 70,
    },
    {
      key: "seoDescription",
      label: "Meta description",
      description: "Useful natural search description without keyword stuffing.",
      maxLength: 180,
    },
    {
      key: "titleAr",
      label: "Arabic title",
      description:
        "Arabic storefront title for the same exact product. Keep brand, model, storage and units in Latin characters.",
      maxLength: 180,
    },
    {
      key: "descriptionAr",
      label: "Arabic description",
      description:
        "Natural Arabic product description with the same verified facts as the English description.",
      maxLength: 5000,
    },
    {
      key: "productType",
      label: "Product type",
      description: "Short singular product type, e.g. Smartphone, Laptop or Wireless Earbuds.",
      maxLength: 120,
    },
    {
      key: "tags",
      label: "Tags",
      description:
        "3 to 8 short comma-separated search tags: brand, product family, type and key variant facts.",
      maxLength: 255,
    },
    ...specificationTemplate.sections.flatMap((section) =>
      section.fields.map((field) => ({
        key: aiSpecificationFieldKey(field.key),
        label: field.label,
        section: section.title,
        sectionAr: section.titleAr,
        unit: field.unit,
        description: `Exact factual specification. ${field.unit ? `Expected unit: ${field.unit}. ` : ""}Do not infer uncertain values.`,
        review: true,
        maxLength: 500,
      })),
    ),
  ];
  const aiFillableCount = aiFields.filter((field) => !(aiCurrentData[field.key] ?? "").trim()).length;

  const supplierField = supplierChoice?.available ? (
          <div>
            <label htmlFor="product-supplier" className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-foreground">
              {ar ? "المورد" : "Supplier"}
              <span className="pf-optional text-[11px] font-normal text-muted-foreground">{ar ? "اختياري" : "Optional"}</span>
            </label>
            <select
              id="product-supplier"
              data-product-field="supplier"
              value={supplierId}
              onChange={(event) => {
                setSaved(false);
                setSupplierId(event.target.value);
              }}
              className="h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground outline-none focus:border-primary"
            >
              <option value="">{ar ? "بدون مورد" : "No supplier"}</option>
              {supplierChoice.suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
              ))}
            </select>
          </div>
  ) : null;

  const editorBusy = saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference;
  const typeField = (
    <ProductTypePicker
      ar={ar}
      categories={categories}
      selectedCategoryId={form.categoryId}
      selectedProductType={form.productType}
      busyTypeId={typeBusy}
      locked={Boolean(id && form.categoryId)}
      disabled={loading || editorBusy}
      onPick={(type) => void pickProductType(type)}
      onShowCategory={() => void showSelectedCategoryInStore()}
      showingCategory={showingCategory}
    />
  );

  // Price, stock and payment: the side column on desktop, right after the basic
  // information on every smaller screen.
  const commercePanels = (
    <>
      <div
        id="product-pricing"
        data-product-section="product-pricing"
        tabIndex={-1}
        className="pf-card"
      >
        <SectionHead
          icon={BadgeDollarSign}
          title={ar ? "السعر" : "Pricing"}
          note={servicePackagesMode
            ? ar ? "من الباقات" : "From the packages"
            : variantLocked ? t("Managed per variant") : null}
        />
        {servicePackagesMode ? (
          <p className="text-sm leading-6 text-muted-foreground" data-testid="service-pricing-note">
            {ar
              ? `كل باقة إلها سعرها بقسم «الباقات والأسعار». المتجر بيعرض الخدمة «بتبدأ من» أرخص باقة متوفرة${packageStartingPrice != null ? `: $${packageStartingPrice}` : ""}.`
              : `Each package has its own price under Packages & prices. The store lists the service from its cheapest available package${packageStartingPrice != null ? `: $${packageStartingPrice}` : ""}.`}
          </p>
        ) : (
        <>
        <div className="grid gap-3">
          <Field
            label={t("Price")}
            type="number"
            value={form.price}
            onChange={(value) => update("price", value)}
            disabled={variantLocked}
            fieldKey="price"
            example={typeExample("price")}
            error={fieldErrors.price}
          />
          <Field
            label={t("Compare-at price")}
            exampleKey="compareAt"
            example={typeExample("compareAt")}
            type="number"
            value={form.compareAt}
            onChange={(value) => update("compareAt", value)}
            disabled={variantLocked}
            fieldKey="compareAt"
            error={fieldErrors.compareAt}
          />
        </div>
        <div className="pf-profit">
        <ProfitDetails
          price={variantLocked ? "" : form.price}
          compareAt={variantLocked ? "" : form.compareAt}
          expectedCost={expectedCost}
          actualCost={existing?.averageCost}
          onChange={setExpectedCost}
          beside={supplierField}
        />
        </div>
        </>
        )}
        {servicePackagesMode ? <div className="grid gap-3">{supplierField}</div> : null}
      </div>
      {servicePackagesMode ? null : (
      <div
        id="product-inventory"
        data-product-section="product-inventory"
        tabIndex={-1}
        className="pf-card"
      >
        <SectionHead
          icon={Boxes}
          title={ar ? "المخزون" : "Inventory"}
          note={variantLocked ? t("Managed per variant") : null}
        />
        <div className="grid gap-3">
          <Field
            label={t("Stock")}
            type="number"
            value={form.stock}
            onChange={(value) => update("stock", value)}
            disabled={variantLocked || serialTracking}
            fieldKey="stock"
            error={fieldErrors.stock}
          />
          <div className="pf-readout" data-testid="product-stock-status">
            <span>{ar ? "حالة المخزون" : "Stock status"}</span>
            <output data-in-stock={Number(form.stock) > 0}>
              {Number(form.stock) > 0 ? (ar ? "متوفر" : "In stock") : (ar ? "غير متوفر" : "Out of stock")}
            </output>
          </div>
        </div>
        <div className="pf-stack">
          <Field
            label={t("SKU")}
            exampleKey="sku"
            example={typeExample("sku")}
            value={form.sku}
            onChange={(value) => update("sku", value)}
            disabled={variantLocked}
            fieldKey="sku"
            dir="ltr"
            error={fieldErrors.sku}
          />
          <Field
            label={t("Barcode")}
            exampleKey="barcode"
            value={form.barcode}
            onChange={(value) => update("barcode", value)}
            disabled={variantLocked}
            dir="ltr"
          />
          {showSerialTracking ? (
            <label className="pf-check" data-testid="product-serial-tracking">
              <input type="checkbox" checked={serialTracking} onChange={(event) => {
                setSerialTracking(event.target.checked);
                if (event.target.checked && !id) update("stock", "0");
              }} />
              {ar ? "تتبّع IMEI والأرقام التسلسلية" : "Track IMEI and serial numbers"}
            </label>
          ) : null}
        </div>
        {variantLocked ? (
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs leading-5 text-foreground">
            {t("This product has")} {variantCount}{" "}
            {t(
              "variants. Price, SKU, barcode and stock are controlled from Variant Manager below so one product-level save cannot overwrite them.",
            )}
          </div>
        ) : null}

        {showSerialTracking && serialTracking ? (
        <div className="pf-block">
              <p className="text-xs leading-5 text-muted-foreground">
                {ar ? "أدخل IMEI 1 أو IMEI 2 أو الرقم التسلسلي لكل وحدة في سند الاستلام. قارئ الباركود يعمل كلوحة مفاتيح."
                  : "Enter IMEI 1, IMEI 2, or a serial number for each device on its receiving record. Barcode scanners can enter these values as keyboard input."}
              </p>
              <a href="/dashboard/receiving" className="w-fit text-sm font-semibold text-primary hover:underline">
                {ar ? "فتح الاستلام" : "Open Receiving"}
              </a>
        </div>
        ) : null}
      </div>
      )}
      {/* What checkout accepts today. Shown for reference, so it cannot be edited here. */}
      <div className="pf-card pf-payment" data-testid="store-payment-methods">
        <SectionHead icon={CreditCard} title={ar ? "طرق الدفع" : "Payment methods"} />
        <ul>
          <li><Banknote aria-hidden="true" className="size-5" />{ar ? "كاش عند التسليم" : "Cash on delivery"}<Check aria-hidden="true" className="pf-payment-check" /></li>
          <li><Wallet aria-hidden="true" className="size-5" /><bdi dir="ltr">Whish Money</bdi><Check aria-hidden="true" className="pf-payment-check" /></li>
        </ul>
        <p>{ar ? "الدفع والضرائب بحسب إعدادات المتجر." : "Payment and taxes follow the store’s settings."}</p>
      </div>
    </>
  );

  // Dimensions and weight have their own fields, so their rows are not listed twice.
  const measurementRows = (["dimensions", "weight"] as const)
    .map((key) => readMeasurement(key, allowedSpecificationKeys, specifications, catalogDetails.customSpecs).customIndex)
    .filter((index) => index >= 0);

  const measurementSummary = (["dimensions", "weight"] as const)
    .map((key) => readMeasurement(key, allowedSpecificationKeys, specifications, catalogDetails.customSpecs).value.trim())
    .filter(Boolean)
    .join(" · ") || (ar ? "الطول والعرض والسماكة" : "Length, width, height");

  const formSections = [
      ...(showKindPanel
        ? [{ id: "product-kind", label: ar ? `تفاصيل ${kind.labelAr}` : `${kind.label} details`, complete: attributeCheck.valid }]
        : []),
      { id: "product-information", label: "General", complete: Boolean(effectiveTitle.trim()) },
      ...(showSection("condition")
        ? [{ id: "product-condition", label: ar ? "الحالة" : "Condition", complete: Boolean(catalogDetails.condition) }]
        : []),
      ...(showSection("warranty")
        ? [{ id: "product-warranty", label: ar ? "الكفالة" : "Warranty", complete: catalogDetails.warranty.type === "none" || Boolean(catalogDetails.warranty.duration) }]
        : []),
      {
        id: "product-variants",
        label: servicePackagesMode ? (ar ? "الباقات" : "Packages") : "Variants",
        complete: servicePackagesMode
          ? validateServicePackages(servicePackages).valid
          : Boolean(variantCount || variantColorValue || variantStorageValue),
      },
      ...(servicePackagesMode
        ? []
        : [{
            id: "product-inventory",
            label: "Inventory",
            complete: variantLocked || (form.stock.trim() !== "" && !validateProductDraft(form).errors.stock),
          }]),
      ...(showSection("media") ? [{
        id: "product-media",
        label: "Media",
        complete: Boolean(form.imageUrl || pendingImages.length || existing?.image),
      }] : []),
      { id: "product-collections", label: "Collections", complete: collectionIds.length > 0 },
      {
        id: "product-organization",
        label: "Product organization",
        complete: Boolean(form.productType || form.tags),
      },
      ...(id ? [{ id: "product-publishing", label: "Publishing", complete: true }] : []),
      ...(showSection("specifications")
        ? [{
            id: "product-specifications",
            label: "Specifications",
            complete: specificationKeys(specificationTemplate).some((key) => Boolean(specifications[key]?.trim())),
          }]
        : []),
      {
        id: "product-seo",
        label: "SEO",
        complete: Boolean(form.seoTitle.trim() && form.seoDescription.trim()),
      },
      ...(id && showSection("shipping") ? [{ id: "product-shipping", label: "Shipping", complete: true }] : []),
      {
        id: "product-pricing",
        label: "Pricing",
        complete: variantLocked || servicePackagesMode || (!validateProductDraft(form).errors.price && !validateProductDraft(form).errors.compareAt),
      },
      ...(id ? [{ id: "product-advanced", label: "Advanced", complete: true }] : []),
  ];

  return (
    <div className="dashboard-product-editor pf-editor">
      <div className="dashboard-editor-header pf-header">
        <div className="pf-title-row">
          {id ? (
            <div className="dashboard-page-eyebrow mb-2">
              {t("Catalog /")} {t("Edit product")}
            </div>
          ) : null}
          <div className="pf-title">
            <button
              type="button"
              onClick={() => navigate(dashboardListHref("/dashboard/products"))}
              className="pf-back"
              aria-label={ar ? "العودة إلى المنتجات" : "Back to products"}
              title={ar ? "العودة إلى المنتجات" : "Back to products"}
            >
              <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
            </button>
            <div>
            <h1 className="dashboard-page-title min-w-0 break-words text-foreground">
              {id || lastSaved ? form.title || t("Edit product") : t("Add a product")}
            </h1>
            {!id ? (
              // A small status pill beside the title, not a bar of its own.
              <span
                data-testid="product-new-status"
                className="inline-flex shrink-0 items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300"
              >
                {t("Draft")}
              </span>
            ) : existing ? (
              // The saved status, read at a glance; the Publishing panel changes it.
              <span
                data-status={existing.status.toLowerCase()}
                className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                  existing.status === "Active"
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                    : existing.status === "Draft"
                      ? "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                      : "border-border bg-muted text-muted-foreground"
                }`}
              >
                {t(existing.status)}
              </span>
            ) : null}
            </div>
          </div>
          <div className="pf-title-meta">
            <button type="button" className="pf-quiet" disabled={refreshingLists || editorBusy} aria-busy={refreshingLists} onClick={() => void refreshData()}>
              <RefreshCw aria-hidden="true" className={`size-3.5 ${refreshingLists ? "animate-spin" : ""}`} />
              {ar ? "تحديث البيانات" : "Refresh data"}
            </button>
          </div>
        </div>
        <div className="pf-toolbar">
        <ProductStatusLinks ar={ar} revision={listRevision} />
        <div className="pf-actions">
          {id ? (
            <details className="dashboard-product-more">
              <summary
                className="dashboard-button flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    const details = event.currentTarget.closest("details");
                    if (details) details.open = false;
                  }
                }}
              >
                {ar ? "إجراءات أخرى" : t("More Actions")}
              </summary>
              <div className="dashboard-product-more-menu">
                <button
                  type="button"
                  onClick={() => navigate("/dashboard/products/new")}
                  disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
                  className="flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                >
                  {t("Add another product")}
                </button>
                {existing?.status === "Active" ? (
                  <a
                    href={`/product/${encodeURIComponent(existing.handle)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-10 items-center rounded-xl border border-primary/30 bg-primary/5 px-3.5 text-sm font-semibold text-primary hover:bg-primary/10"
                  >
                    {t("View product")}
                  </a>
                ) : null}
                <button
                  onClick={() => void duplicate()}
                  disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
                  className="flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                >
                  {pendingAction === "duplicate" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {pendingAction === "duplicate" ? t("Duplicating...") : t("Duplicate")}
                </button>
                {saveActions.canHide ? (
                  <button
                    type="button"
                    onClick={() => setConfirmAction("hide")}
                    disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
                    className="flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-semibold text-foreground hover:bg-muted disabled:opacity-50"
                  >
                    <EyeOff aria-hidden="true" className="size-3.5" /> {t("Hide from store")}
                  </button>
                ) : null}
                <button
                  onClick={() => setConfirmAction("archive")}
                  disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference || form.status === "Archived"}
                  className="flex h-10 items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 text-sm font-semibold text-amber-800 hover:bg-amber-500/15 disabled:opacity-40 dark:text-amber-300"
                >
                  <Archive className="size-3.5" /> {t("Archive")}
                </button>
                {role === "admin" ? (
                  <button
                    onClick={() => setConfirmAction("delete")}
                    disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
                    className="flex h-10 items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 text-sm font-semibold text-destructive hover:bg-destructive/15 disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" /> {t("Delete")}
                  </button>
                ) : null}
              </div>
            </details>
          ) : null}
          {!id ? (
            <>
              <div className="flex flex-wrap gap-2" data-testid="product-new-secondary-actions">
                <button
                  type="button"
                  className="pf-pill"
                  aria-expanded={importOpen}
                  aria-controls="product-csv-import"
                  onClick={() => setImportOpen(!importOpen)}
                >
                  {ar ? "استيراد المنتجات" : "Import Products"}
                </button>
                <a
                  href="/dashboard/products?status=Draft"
                  className="pf-pill"
                >
                  {ar ? "متابعة المسودات" : "Resume drafts"}
                </a>
              </div>
            </>
          ) : null}
          <AiAssistPanel
            disabled={loading || saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
            entity="product"
            query={form.title}
            currentData={aiCurrentData}
            fields={aiFields}
            openSignal={aiOpenSignal}
            categoryTemplates={categories.map((category) => ({
              name: category.name,
              fields: category.specTemplate.sections.flatMap((section) =>
                section.fields.map((field) => ({
                  key: aiSpecificationFieldKey(field.key),
                  label: field.label,
                  section: section.title,
                  sectionAr: section.titleAr,
                  unit: field.unit,
                  description: `Verified specification for the exact model. ${field.unit ? `Expected unit: ${field.unit}.` : ""}`,
                  review: true,
                  maxLength: 500,
                })),
              ),
            }))}
            context={{
              market: "Lebanon",
              store: "Space Call",
              entityId: id ?? existing?.id ?? "",
              officialDomains: [
                brands.find((brand) => brand.id === form.brandId)?.website ?? "",
              ].filter(Boolean),
              availableBrands: brands.map((brand) => ({
                name: brand.name,
                slug: brand.slug,
                website: brand.website ?? "",
              })),
              availableCategories: categories.map((category) => ({
                name: category.name,
                slug: category.slug,
              })),
              specKeys: specificationKeys(specificationTemplate),
            }}
            onApply={applyAiPatch}
          />
          <button
            type="button"
            className="pf-pill"
            data-testid="product-ai-start"
            title={ar ? `${aiFillableCount} خانة فاضية فيه يعبّيها` : `${aiFillableCount} empty fields it can fill`}
            onClick={() => setAiOpenSignal((value) => value + 1)}
            disabled={loading || editorBusy}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            {ar ? "عبّي من اسم الموديل" : "Fill from model name"}
          </button>
        </div>
        </div>
      </div>

      {!id && importOpen ? (
        <div className="mb-6">
          <Suspense fallback={<div role="status" className="text-xs">{t("Loading…")}</div>}>
            <ProductCsvImport categories={categories} />
          </Suspense>
        </div>
      ) : null}

      <div className="pf-heading">
        <h2 id="product-settings-title" className="sr-only">{ar ? "إعدادات المنتج" : "Product settings"}</h2>
        <ProductReviewStrip
          result={publishReadiness}
          sections={formSections}
          open={publishReviewExpanded}
          busy={editorBusy}
          published={existing?.status === "Active"}
          onOpenChange={setPublishReviewExpanded}
          onJumpToIssue={jumpToPublishIssue}
          onJumpToSection={jumpToSection}
          onConfirm={() => submitProduct("Active", true)}
        />
      </div>
      <fieldset
        disabled={(saving && !autosaving) || pendingAction !== null || creatingReference}
        className="pf-layout min-w-0"
      >
          {/* Two independent columns from 900px, so a long section never leaves a
              hole beside it. Below that the columns dissolve into one ordered list. */}
          <section className="pf-essentials" aria-labelledby="product-settings-title" data-testid="product-essentials">
            <div className="pf-column pf-column-main">
              {showSection("media") ? (
                <div id="product-media" data-product-section="product-media" tabIndex={-1} className="pf-card">
                  <SectionHead icon={Images} title={ar ? "صور المنتج" : "Product images"} />
            {id ? (
              <Suspense fallback={<div role="status" className="p-5 text-xs text-muted-foreground">{t("Loading…")}</div>}>
              {/* A save writes the main image, so photos wait for it. */}
              <fieldset disabled={saving} className="contents">
              <ProductMediaManager
                productId={id}
                productTitle={form.title}
                onBusyChange={setMediaBusy}
                onPrimaryChange={(url) => {
                  patchServerCopy({ image: url });
                  if (url) setPublishError("");
                  // Media Manager already persists primary-image changes independently.
                  // Keep the baseline in sync so the unsaved-changes guard does not
                  // mistakenly mark the product dirty after a successful media save.
                  setForm((current) =>
                    current.imageUrl === url ? current : { ...current, imageUrl: url },
                  );
                  setExisting((current) =>
                    current && current.image !== url ? { ...current, image: url } : current,
                  );
                }}
              />
              </fieldset>
              </Suspense>
            ) : (
              <>
                <input
                  ref={pendingImageInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  className="hidden"
                  onChange={(event) => {
                    if (!saving && !creatingReference)
                      stageProductImages(Array.from(event.target.files ?? []));
                    event.target.value = "";
                  }}
                />
                <ProductPendingGallery
                  images={pendingImages}
                  max={12}
                  disabled={saving || creatingReference}
                  isUploaded={(preview) => uploadedPreviewsRef.current.has(preview)}
                  orderLocked={uploadedPreviewsRef.current.size > 0}
                  onBrowse={() => pendingImageInputRef.current?.click()}
                  onFiles={stageProductImages}
                  onMove={movePendingImage}
                  onRemove={removePendingImage}
                  onAltText={(preview, altText) =>
                    setPendingImages((current) =>
                      current.map((item) => (item.preview === preview ? { ...item, altText } : item)),
                    )
                  }
                />
                {saving && pendingImages.length ? (
                  <p role="status" className="text-xs font-semibold text-primary">
                    {t("Uploading images")} {uploadedImageCount}/{pendingImages.length}
                  </p>
                ) : null}
              </>
            )}
            {publishErrorNote}
                </div>
              ) : null}
              <div className="pf-card">
                <SectionHead icon={Package} title={ar ? "المعلومات الأساسية" : "Basic information"} />
              <div
                id="product-information"
                data-product-section="product-information"
                tabIndex={-1}
                className="pf-block"
              >
              <Field
                label={t("Title")}
                value={form.title}
                onChange={(value) => update("title", value)}
                fieldKey="title"
                example={typeExample("title")}
                error={fieldErrors.title}
                required={!servicePackagesMode}
              />
              {/* The type comes right after the name: it opens a picture list
                  of every type and sets the category and its fields. */}
              {typeField}
              <div className="grid gap-4 sm:grid-cols-2">
                {showSection("brand") ? (
                <div className="space-y-1.5">
                  <SelectField
                    label={t("Brand")}
                    exampleKey="brandId"
                    example={typeExample("brandId")}
                    value={form.brandId}
                    onChange={(value) => update("brandId", value)}
                    actions={role === "admin" ? (
                      <button
                        type="button"
                        className="pf-label-action"
                        aria-expanded={showBrandCreate}
                        aria-label={t("Create brand")}
                        title={t("Create brand")}
                        onClick={() => setShowBrandCreate((value) => !value)}
                      >
                        <Plus aria-hidden="true" className="size-3.5" />
                      </button>
                    ) : null}
                    filter={
                      <input
                        type="search"
                        value={brandSearch}
                        onChange={(event) => setBrandSearch(event.target.value)}
                        placeholder={(ar ? "ابحث مثل: " : "Search e.g. ") + typeExample("brandSearch")}
                        aria-label={t("Search brands...")}
                        className="dashboard-select-filter mb-1.5 h-9 w-full rounded-lg border border-border bg-card px-3 text-[12px] text-foreground outline-none focus:border-primary"
                      />
                    }
                  >
                    <option value="">{t("No brand")}</option>
                    {visibleBrands.map((brand) => (
                      <option key={brand.id} value={brand.id}>
                        {brand.name}
                        {brand.active ? "" : t(" (Hidden)")}
                      </option>
                    ))}
                  </SelectField>
                  {role === "admin" ? (
                    <>
                      {showBrandCreate ? (
                        <div className="pf-inline-create">
                          <input
                            value={newBrandName}
                            onChange={(event) => setNewBrandName(event.target.value)}
                            aria-label={t("New brand name")}
                            placeholder={ar ? "مثال: Anker" : "e.g. Anker"}
                            maxLength={120}
                          />
                          <button
                            type="button"
                            disabled={creatingReference}
                            onClick={() => void createBrandInline()}
                            className="pf-confirm-button is-primary"
                          >
                            {creatingReference ? t("Saving…") : t("Create and select")}
                          </button>
                        </div>
                      ) : null}
                    </>
                  ) : null}
                </div>
                ) : null}
                <div className="space-y-1.5">
                  <SelectField
                    label={t("Category")}
                    exampleKey="categoryId"
                    example={typeExample("categoryId")}
                    value={form.categoryId}
                    onChange={changeCategory}
                    filter={
                      <input
                        type="search"
                        value={categorySearch}
                        onChange={(event) => setCategorySearch(event.target.value)}
                        placeholder={(ar ? "ابحث مثل: " : "Search e.g. ") + typeExample("categorySearch")}
                        aria-label={t("Search categories...")}
                        className="dashboard-select-filter mb-1.5 h-9 w-full rounded-lg border border-border bg-card px-3 text-[12px] text-foreground outline-none focus:border-primary"
                      />
                    }
                  >
                    <option value="">{t("No category")}</option>
                    {visibleCategories.map((category) => (
                      <option key={category.id} value={category.id}>
                        {category.name}
                        {category.active ? "" : t(" (Hidden)")}
                      </option>
                    ))}
                  </SelectField>
                </div>
              </div>
              </div>
              <ProductDescriptionFields
                tab={descriptionTab}
                onTabChange={setDescriptionTab}
                description={form.description}
                titleAr={form.titleAr}
                descriptionAr={form.descriptionAr}
                onChange={update}
                example={typeExample}
                errors={{ titleAr: fieldErrors.titleAr, descriptionAr: fieldErrors.descriptionAr }}
              />
              </div>
              <div className="pf-card pf-group pf-group-details">
                <h3 className="pf-group-title">{ar ? "معلومات متقدمة" : "Advanced product information"}</h3>
          {/* What this kind of product adds. */}
          {showKindPanel ? (
          <Panel
            id="product-kind"
            icon={SlidersHorizontal}
            title={ar ? `تفاصيل ${kind.labelAr}` : `${kind.label} details`}
            subtitle={ar ? kind.hintAr : kind.hint}
            defaultOpen={!id}
          >
            <div className="p-5">
              <ProductKindFields
                kindId={kind.id}
                values={attributes}
                onValueChange={changeAttribute}
                errors={showAttributeErrors ? attributeCheck.errors : []}
                multiVariant={variantLocked}
                ar={ar}
                colorImageSources={[...pendingImages.map((image) => image.preview), form.imageUrl]}
                hiddenFields={hiddenKindFields}
              />
            </div>
          </Panel>
          ) : null}

          {showSection("specifications") ? (
          <OptionalPanel
            id="product-specifications"
            icon={ListChecks}
            title={ar ? "المواصفات التقنية" : "Technical Specifications"}
            subtitle={
              selectedCategory
                ? `${selectedCategory.name} · ${specificationKeys(specificationTemplate).filter((key) => specifications[key]?.trim()).length}/${specificationKeys(specificationTemplate).length}`
                : t("Select a category")
            }
            defaultOpen={false}
          >
            <div className="p-5">
              {specificationKeys(specificationTemplate).length ? (
              <ProductSpecificationEditor
                key={form.categoryId || "uncategorized"}
                template={specificationTemplate}
                values={specifications}
                query={form.title}
                aiContext={{
                  market: "Lebanon",
                  store: "Space Call",
                  entityId: id ?? existing?.id ?? "",
                  officialDomains: [
                    brands.find((brand) => brand.id === form.brandId)?.website ?? "",
                  ].filter(Boolean),
                }}
                aiGeneratedKeys={aiSpecificationKeys}
                reviewFocusRequest={reviewSpecFocusRequest}
                onChange={changeSpecification}
                onAiApply={applyAiPatch}
                productTypeId={selectedProductType?.id}
                onAddCustom={addCustomSpecifications}
                moreFields={
                  moreSpecificationFields
                    ? {
                        count: moreSpecificationFields.count,
                        preview: moreSpecificationFields.preview,
                        busy: addingMoreFields,
                        disabled: loading || saving || pendingAction !== null || creatingReference,
                        onAdd: () => void addMoreSpecificationFields(),
                      }
                    : null
                }
              />
              ) : (
                <ProductSpecificationSetup
                  ar={ar}
                  categoryName={selectedCategory?.name ?? null}
                  productType={selectedProductType}
                  busy={Boolean(typeBusy)}
                  disabled={loading || saving || pendingAction !== null || creatingReference}
                  onPrepare={(type) => void prepareSelectedCategoryFields(type)}
                />
              )}
            </div>
            <ProductCustomSpecifications
              ar={ar}
              catalogDetails={catalogDetails}
              setCatalogDetails={setCatalogDetails}
              hiddenIndexes={measurementRows}
            />
          </OptionalPanel>
          ) : null}

          {showSection("specifications") ? (
          <OptionalPanel
            id="product-measurements"
            icon={Ruler}
            title={ar ? "القياسات والوزن" : "Dimensions & weight"}
            subtitle={measurementSummary}
            defaultOpen={false}
          >
            <div className="p-5">
              <ProductMeasurementsRow
                ar={ar}
                variantCount={variantCount}
                template={specificationTemplate}
                templateKeys={allowedSpecificationKeys}
                specifications={specifications}
                customSpecs={catalogDetails.customSpecs}
                onSpecificationChange={changeSpecification}
                setCatalogDetails={setCatalogDetails}
              />
            </div>
          </OptionalPanel>
          ) : null}

          {servicePackagesMode && selectedProductType ? (
            <Panel
              id="product-variants"
              icon={Layers}
              title={ar ? "الباقات والأسعار" : "Packages & prices"}
              subtitle={
                ar
                  ? `${servicePackages.length} باقة${packageStartingPrice != null ? ` · بتبدأ من $${packageStartingPrice}` : ""}`
                  : `${servicePackages.length} packages${packageStartingPrice != null ? ` · from $${packageStartingPrice}` : ""}`
              }
            >
              {publishErrorNote ? <div className="px-5 pt-5">{publishErrorNote}</div> : null}
              <ServicePackagesEditor
                ar={ar}
                serviceLabel={ar ? selectedProductType.labelAr : selectedProductType.label}
                examples={{
                  label: typeExample("packageLabel"),
                  group: typeExample("packageGroup"),
                  price: typeExample("packagePrice"),
                  compareAt: typeExample("packageCompareAt"),
                }}
                packages={servicePackages}
                pendingImages={packageImages}
                validation={packageValidation}
                disabled={saving || pendingAction !== null || (Boolean(id) && packagesLoadedFor !== id)}
                onChange={changeServicePackages}
                onPickImage={pickPackageImage}
                onClearImage={clearPackageImage}
              />
            </Panel>
          ) : (
          <Panel
            id="product-variants"
            icon={Layers}
            defaultOpen={false}
            title={ar ? "المتغيرات والخيارات" : "Variants & Options"}
            subtitle={t("Color · storage · identifiers · price · stock · image")}
          >
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              {!id && kindReplacesQuickOptions ? (
                <p className="text-xs leading-5 text-muted-foreground sm:col-span-2" data-testid="variant-options-from-kind">
                  {ar
                    ? "اللون والسعة (إذا النوع بيطلبهم) بينكتبوا بقسم النوع فوق، وبينحفظوا على النسخة الأولى."
                    : "Color and storage (when the kind has them) are entered in Kind above and saved on the first variant."}
                </p>
              ) : null}
              {!id && !kindReplacesQuickOptions ? (
                <div className="space-y-3 sm:col-span-2">
                  <p className="text-xs text-muted-foreground">
                    {t("Optional. Color and storage are saved on the product variant.")}
                  </p>
                  <ProductColorPicker
                    value={newVariantColor}
                    imageSources={[...pendingImages.map((image) => image.preview), form.imageUrl]}
                    onChange={(value) => {
                      setSaved(false);
                      setNewVariantColor(value);
                    }}
                  />
                  {showVariantStorage ? (
                    <Field
                      label={
                        selectedProductType?.variantOption
                          ? ar
                            ? selectedProductType.variantOption.labelAr
                            : selectedProductType.variantOption.label
                          : t("Storage / capacity")
                      }
                      exampleKey="variantStorage"
                      example={typeExample("variantStorage")}
                      value={newVariantStorage}
                      onChange={(value) => {
                        setSaved(false);
                        setNewVariantStorage(value);
                      }}
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
            {id ? (
              <Suspense fallback={<div role="status" className="p-5 text-xs text-muted-foreground">{t("Loading…")}</div>}>
              <ProductVariantManager
                key={variantRevision}
                productId={id}
                productImageSources={[form.imageUrl, existing?.image ?? ""]}
                onCountChange={setVariantCount}
                onSingleVariantChange={handleSingleVariantChange}
                onBusyChange={setVariantsBusy}
              />
              </Suspense>
            ) : (
              <p className="px-5 pb-4 text-xs text-muted-foreground">
                {t("Save the product first, then add or edit variants.")}
              </p>
            )}
          </Panel>
          )}

          {showSection("condition") ? (
          <OptionalPanel
            id="product-condition"
            icon={BadgeCheck}
            title={ar ? "حالة المنتج" : "Product Condition"}
            defaultOpen={false}
          >
            <ConditionFields value={catalogDetails} onChange={setCatalogDetails} />
          </OptionalPanel>
          ) : null}

          {showSection("warranty") ? (
          <OptionalPanel id="product-warranty" icon={ShieldCheck} defaultOpen={false} title={ar ? "الكفالة" : "Warranty"}>
            <WarrantyFields value={catalogDetails.warranty} onChange={(warranty) => setCatalogDetails((current) => ({ ...current, warranty }))} />
          </OptionalPanel>
          ) : null}
              </div>
            </div>
            <div className="pf-column pf-column-side">
          {previewOpen ? (
            <div id="product-preview" tabIndex={-1}>
            <ProductCreatePreview
              title={form.title}
              brand={brands.find((brand) => brand.id === form.brandId)?.name ?? ""}
              price={servicePackagesMode ? String(packageStartingPrice ?? "") : form.price}
              compareAt={servicePackagesMode ? "" : form.compareAt}
              stock={servicePackagesMode ? "1" : form.stock}
              imageUrl={pendingImages[0]?.preview ?? form.imageUrl}
              color={variantColorValue}
              storage={variantStorageValue}
              status={form.status}
            />
            </div>
          ) : null}
              {commercePanels}
              {id ? (
              <div className="pf-card pf-group">
          <Panel
            id="product-publishing"
            icon={Globe}
            title={ar ? "النشر" : t("Publishing")}
            subtitle={ar ? "الظهور في المتجر" : t("Storefront visibility")}
          >
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground">{ar ? "الحالة الحالية" : t("Current status")}</span>
                <span
                  role="status"
                  className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold text-foreground"
                >
                  {t(existing?.status ?? "Draft")}
                </span>
              </div>
              {id ? (
                <SelectField
                  label={t("Status")}
                  exampleKey="status"
                  value={form.status}
                  onChange={(value) => update("status", value as ProductStatus)}
                >
                  <option value="Active">{t("Active")}</option>
                  <option value="Draft">{t("Draft")}</option>
                  <option value="Archived">{t("Archived")}</option>
                </SelectField>
              ) : null}
              <p className="text-xs leading-5 text-muted-foreground">
                {ar
                  ? "المنتجات المنشورة بس بتظهر بالمتجر. حفظه كمسودة بيخلّيه مخفي."
                  : t(
                      "Only published products appear in the public catalog. Saving a draft keeps it hidden.",
                    )}
              </p>
            </div>
          </Panel>
              </div>
              ) : null}
              <div className="pf-card pf-group pf-group-listing">
                <h3 className="pf-group-title">{ar ? "التنظيم والظهور" : "Organization & visibility"}</h3>
          <OptionalPanel
            id="product-collections"
            icon={LayoutGrid}
            title={t("Collections")}
            subtitle={collectionSummary}
            defaultOpen={false}
          >
            <div className="p-5">
              <div className="mb-3 text-xs leading-5 text-muted-foreground">
                {ar
                  ? "المنتج ممكن يكون بأكثر من مجموعة. الحفظ بيحدّث كل المجموعات المختارة."
                  : t(
                      "A product can now belong to multiple collections. Saving synchronizes the complete membership list.",
                    )}
              </div>
              <input
                type="search"
                value={collectionSearch}
                onChange={(event) => setCollectionSearch(event.target.value)}
                placeholder={(ar ? "مثال: " : "e.g. ") + typeExample("collectionSearch")}
                aria-label={t("Search collections...")}
                className="mb-3 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px] outline-none focus:border-indigo-400"
              />
              <div
                className={
                  visibleCollections.length === 0 && hiddenCollectionCount > 0
                    ? "hidden"
                    : "grid max-h-72 gap-2 overflow-y-auto rounded-xl border border-slate-100 p-2 sm:grid-cols-2"
                }
              >
                {visibleCollections.map((collection) => {
                  const checked = collectionIds.includes(collection.id);
                  return (
                    <label
                      key={collection.id}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-3 text-[11px] font-semibold transition ${checked ? "border-indigo-200 bg-indigo-50 text-indigo-700" : "border-slate-100 text-slate-600 hover:bg-slate-50"}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSaved(false);
                          setCollectionIds((current) =>
                            checked
                              ? current.filter((id) => id !== collection.id)
                              : [...current, collection.id],
                          );
                        }}
                      />
                      <span className="min-w-0 flex-1 truncate">{collection.title}</span>
                      {!collection.active ? (
                        <span className="text-[9px] text-slate-400">{t("Hidden")}</span>
                      ) : null}
                    </label>
                  );
                })}
              </div>
              {hiddenCollectionCount > 0 ? (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  {visibleCollections.length === 0 ? (
                    <span>{ar ? "ما في مجموعة إلها علاقة بهالخدمة بعد." : "No collection is about this service yet."}</span>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setShowAllCollections(true)}
                    className="font-bold text-indigo-600"
                  >
                    {ar ? `اعرض كل المجموعات (${hiddenCollectionCount})` : `Show all collections (${hiddenCollectionCount})`}
                  </button>
                </div>
              ) : null}
              {role === "admin" ? (
                <div className="mt-3 space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowCollectionCreate((value) => !value)}
                    className="text-[11px] font-bold text-indigo-600"
                  >
                    {t("Create collection")}
                  </button>
                  {showCollectionCreate ? (
                    <div className="flex flex-wrap gap-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                      <input
                        value={newCollectionName}
                        onChange={(event) => setNewCollectionName(event.target.value)}
                        aria-label={t("New collection name")}
                        placeholder={ar ? "مثال: عروض الأسبوع" : "e.g. Weekly deals"}
                        maxLength={180}
                        className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                      />
                      <button
                        type="button"
                        disabled={creatingReference}
                        onClick={() => void createCollectionInline()}
                        className="rounded-lg bg-indigo-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-60"
                      >
                        {creatingReference ? t("Saving…") : t("Create and select")}
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </OptionalPanel>

          <OptionalPanel id="product-organization" icon={Tags} defaultOpen={false} title={t("Product organization")}>
            <div className="space-y-4 p-5">
              {/* A service's type is the tile picked above; it is saved without a second field. */}
              {servicePackagesMode ? null : (
                <Field
                  label={t("Type label")}
                  value={form.productType}
                  onChange={(value) => update("productType", value)}
                  fieldKey="productType"
                  example={typeExample("productType")}
                  error={fieldErrors.productType}
                />
              )}
              <Field
                label={t("Tags")}
                value={form.tags}
                onChange={(value) => update("tags", value)}
                fieldKey="tags"
                example={typeExample("tags")}
                error={fieldErrors.tags}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                {t("Separate tags with commas. Tags are used by storefront search.")}
              </p>
            </div>
          </OptionalPanel>
          <ProductSeoPanel
            id="product-seo"
            defaultOpen={false}
            ar={ar}
            form={form}
            update={update}
            productSlug={productSlug}
            setProductSlug={setProductSlug}
            canonicalUrl={canonicalUrl}
            setCanonicalUrl={setCanonicalUrl}
            catalogDetails={catalogDetails}
            setCatalogDetails={setCatalogDetails}
            existing={existing}
            pendingImages={pendingImages}
            productTypeId={selectedProductType?.id}
          />
          {id && showSection("shipping") ? (
          <OptionalPanel
            id="product-shipping"
            icon={Truck}
            defaultOpen={false}
            title={ar ? "التوصيل" : t("Shipping")}
            subtitle={ar ? "إعدادات توصيل على مستوى المتجر" : t("Store-wide delivery configuration")}
          >
            <div className="space-y-3 p-5 text-sm text-muted-foreground">
              <p>
                {ar ? "رسوم التوصيل محددة للمتجر كله، مش لكل منتج لحاله." : t("Delivery fees are configured for the store, not individually per product.")}
              </p>
              <a
                href="/dashboard/settings"
                className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                {ar ? "إدارة إعدادات التوصيل" : t("Manage delivery settings")}
              </a>
            </div>
          </OptionalPanel>
          ) : null}
          {existing ? (
            <OptionalPanel id="product-advanced" icon={Settings2} defaultOpen={false} title={ar ? "إعدادات المنتج" : t("Product settings")}>
              <dl className="space-y-2 p-5 text-sm text-muted-foreground">
                <div className="flex justify-between gap-4">
                  <dt>{t("Handle")}</dt>
                  <dd className="truncate font-mono text-foreground" dir="ltr">{existing.handle}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>{t("Variants")}</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{variantCount}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>{t("Collections")}</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{collectionIds.length}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt>{t("Current stock")}</dt>
                  <dd className="font-semibold tabular-nums text-foreground">{existing.stock}</dd>
                </div>
              </dl>
            </OptionalPanel>
          ) : null}
              </div>
            </div>
          </section>
      </fieldset>
      <p role="note" className="pf-note">
        {ar
          ? "الأمثلة داخل الخانات توضيحية فقط وما بتنحفظ تلقائياً."
          : "Field examples are illustrative only and never save automatically."}
      </p>
      <ProductSaveBar>
        {/* The save state sits beside the buttons that change it. */}
        <div className="pf-savebar-state" data-quiet={saveState === "not-saved" || (saveState === "saved" && !lastSaved?.here)}>
          <span
            role="status"
            className="pf-savebar-dirty"
            data-testid="product-save-state"
            data-state={saveState}
          >
            {saveStateText}
          </span>
        </div>
        {renderQuietActions()}
        {renderCreateActions()}
      </ProductSaveBar>

      <DashboardConfirmDialog
        open={confirmAction === "archive" || (confirmAction === "leave-store" && form.status === "Archived")}
        title={t("Archive this product?")}
        description="The product will be removed from the live storefront but kept in the dashboard, including its variants, media, inventory history and order references."
        confirmLabel="Archive product"
        pendingLabel="Archiving..."
        pending={pendingAction === "archive"}
        onClose={() => {
          if (!pendingAction) setConfirmAction(null);
        }}
        onConfirm={() => {
          if (confirmAction === "archive") void changeStatus("archive");
          else saveOutOfStore();
        }}
      />

      <DashboardConfirmDialog
        open={confirmAction === "hide" || (confirmAction === "leave-store" && form.status !== "Archived")}
        title="Hide this product from the store?"
        description="Customers will no longer see it. It becomes a draft and nothing is deleted. You can publish it again at any time."
        confirmLabel="Hide from store"
        pendingLabel="Hiding..."
        pending={pendingAction === "hide"}
        onClose={() => {
          if (!pendingAction) setConfirmAction(null);
        }}
        onConfirm={() => {
          if (confirmAction === "hide") void changeStatus("hide");
          else saveOutOfStore();
        }}
      />

      <ProductConflictDialog
        fields={conflict?.fields ?? null}
        dirty={dirty}
        onClose={() => setConflict(null)}
        onLoadLatest={loadLatestVersion}
        onSaveMine={conflict?.saveMine && (() => {
          setConflict(null);
          conflict.saveMine?.();
        })}
      />

      <DashboardConfirmDialog
        open={confirmAction === "delete"}
        title={t("Permanently delete this product?")}
        description="Safe deletion is allowed only when the product has no protected stock, order references or inventory history. Otherwise the server will reject the deletion and the product will remain unchanged."
        confirmLabel="Delete permanently"
        pendingLabel="Deleting..."
        pending={pendingAction === "delete"}
        destructive
        onClose={() => {
          if (!pendingAction) setConfirmAction(null);
        }}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
