import {
  ConditionFields,
  EditorInput,
  ProfitDetails,
  WarrantyFields,
} from "@/dashboard/components/products/AdvancedProductFields";
import { canonicalProductPath, EMPTY_CATALOG_DETAILS, optionalNumber, type CatalogDetails } from "@/lib/advancedProduct";
import { dashboardListHref } from "@/dashboard/lib/listContext";
import ProductFormMap from "@/dashboard/components/products/ProductFormMap";
import ProductPublishReview from "@/dashboard/components/products/ProductPublishReview";
import {
  buildProductPublishReadiness,
  type ProductReviewIssue,
} from "@/dashboard/lib/productPublishReadiness";
import { useLanguage } from "@/dashboard/i18n";
import { useDashboardUnsavedChanges } from "@/dashboard/hooks/useDashboardUnsavedChanges";
import { Archive, Check, Copy, Loader2, Save, Trash2, UploadCloud } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ProductCreatePreview from "@/dashboard/components/products/ProductCreatePreview";
import ProductColorPicker from "@/dashboard/components/products/ProductColorPicker";
import { toast } from "sonner";
import { useLocation } from "wouter";

import AiAssistPanel from "@/dashboard/components/ai/AiAssistPanel";
import DashboardConfirmDialog from "@/dashboard/components/DashboardConfirmDialog";
import ProductSpecificationEditor, {
  extractSpecificationAiPatch,
} from "@/dashboard/components/products/ProductSpecificationEditor";
import {
  getDashboardProduct,
  getDashboardRole,
  listDashboardBrands,
  listDashboardCategories,
  listDashboardCollections,
  saveDashboardProduct,
  uploadDashboardProductImage,
  type DashboardProduct,
} from "@/dashboard/data/catalog";
import {
  deleteDashboardProductSafe,
  duplicateDashboardProduct,
  loadDashboardProductCollectionIds,
  loadDashboardProductVariants,
  setDashboardProductsStatus,
  updateDashboardProductVariant,
  type DashboardProductVariant,
} from "@/dashboard/data/productManagement";
import { validateProductDraft } from "@/dashboard/lib/validation";
import { reconcileSavedFields } from "@/dashboard/lib/productSave";
import { SITE_URL } from "@/lib/storeConfig";
import { productFormExample } from "@/lib/productFormExamples";
import { createDashboardBrand, normalizeBrandSlug } from "@/dashboard/data/brands";
import { createDashboardCollection } from "@/dashboard/data/collections";
import { getProductImageResolution } from "@/dashboard/lib/imageProcessing";
import {
  aiSpecificationFieldKey,
  normalizeProductSpecifications,
  specificationKeys,
  validateSpecificationValue,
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
  const [pendingAction, setPendingAction] = useState<"duplicate" | "archive" | "delete" | null>(
    null,
  );
  const [confirmAction, setConfirmAction] = useState<"archive" | "delete" | null>(null);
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
  const [productSlug, setProductSlug] = useState("");
  const [canonicalUrl, setCanonicalUrl] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<"saved" | "error" | "">("");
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

  const reorderPendingImage = (index: number, direction: -1 | 1) => {
    if (uploadedPreviewsRef.current.size) {
      toast.info(t("Finish saving the product before rearranging uploaded images."));
      return;
    }
    setSaved(false);
    setPendingImages((current) => {
      const destination = index + direction;
      if (destination < 0 || destination >= current.length) return current;
      const reordered = [...current];
      [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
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
          setCatalogDetails(product?.catalogDetails ?? EMPTY_CATALOG_DETAILS);
          setExpectedCost(product?.expectedCost == null ? "" : String(product.expectedCost));

          setProductSlug(product?.handle ?? "");
          setCanonicalUrl(product?.catalogDetails?.canonicalPath ?? "");
          setSerialTracking(product?.serialTracking ?? false);
          setAutosavedDraft("");
          setAutosaveStatus("");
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

  const update = (key: keyof ProductDraft, value: string) => {
    setSaved(false);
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
  const visibleCollections = useMemo(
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

  const changeCategory = (categoryId: string) => {
    if (categoryId === form.categoryId) return;
    if (form.categoryId) {
      specificationDraftsRef.current.set(form.categoryId, {
        values: { ...specifications },
        aiKeys: new Set(aiSpecificationKeys),
      });
    }
    const nextCategory = categories.find((category) => category.id === categoryId);
    const nextTemplate = nextCategory?.specTemplate ?? { sections: [] };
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

  const applyAiPatch = useCallback(
    (values: Record<string, string>) => {
      const brandName = values.brandName?.trim();
      const categoryName = values.categoryName?.trim();
      const normalizedBrand = brandName?.toLocaleLowerCase();
      const normalizedCategory = categoryName?.toLocaleLowerCase();
      const brandMatch = normalizedBrand
        ? brands.find((brand) => brand.name.trim().toLocaleLowerCase() === normalizedBrand)
        : undefined;
      const categoryMatch = normalizedCategory
        ? categories.find(
            (category) => category.name.trim().toLocaleLowerCase() === normalizedCategory,
          )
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
        toast.info(`AI suggested brand "${brandName}". Create or select that brand before saving.`);
      }
      if (categoryName && !categoryMatch) {
        toast.info(
          `AI suggested category "${categoryName}". Create or select that category before saving.`,
        );
      }
    },
    [brands, categories, specificationTemplate, variantCount, form.categoryId, specifications, aiSpecificationKeys],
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
  const publishReadiness = buildProductPublishReadiness({
    validationErrors: validateProductDraft(form, false, variantLocked).errors,
    invalidSpecifications: specificationTemplate.sections.flatMap((section) =>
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
    hasPublishImage: Boolean(form.imageUrl || existing?.image || pendingImages.length),
    hasAnyImage: Boolean(form.imageUrl || existing?.image || pendingImages.length),
    description: form.description,
    brandId: form.brandId,
    categoryId: form.categoryId,
    sku: form.sku,
    barcode: form.barcode,
    seoTitle: form.seoTitle,
    seoDescription: form.seoDescription,
    stock: form.stock,
    specificationFields: specificationKeys(specificationTemplate).length,
    filledSpecifications: specificationKeys(specificationTemplate).filter((key) =>
      Boolean(specifications[key]?.trim()),
    ).length,
  });
  const detailsChanged =
    JSON.stringify(catalogDetails) !== JSON.stringify(existing?.catalogDetails ?? EMPTY_CATALOG_DETAILS) ||
    optionalNumber(expectedCost) !== (existing?.expectedCost ?? null) ||
    (canonicalProductPath(canonicalUrl, SITE_URL) ?? canonicalUrl) !== (existing?.catalogDetails?.canonicalPath ?? "") ||
    productSlug !== (existing?.handle ?? "") || serialTracking !== (existing?.serialTracking ?? false);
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
      Boolean(newVariantColor.trim() || newVariantStorage.trim()) ||
      Object.keys(specifications).length > 0 ||
      collectionIds.length > 0 ||
      pendingImages.length > 0;
  const draftSnapshot = JSON.stringify([
    form, catalogDetails, expectedCost, productSlug, canonicalUrl, serialTracking, specifications, collectionIds,
    newVariantColor, newVariantStorage,
  ]);
  const dirty = (detailsChanged || formChanged) && (pendingImages.length > 0 || draftSnapshot !== autosavedDraft);
  const markDraftSaved = useDashboardUnsavedChanges(!loading && dirty);

  const handleSingleVariantChange = useCallback((variant: DashboardProductVariant | null) => {
    if (!variant) return;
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
    setForm((current) => {
      const next = {
        price: String(variant.price),
        compareAt: variant.compareAt == null ? "" : String(variant.compareAt),
        sku: variant.sku,
        barcode: variant.barcode,
        stock: String(variant.stock),
      };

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
  }, []);

  const saveLockRef = useRef(false);
  const submitProduct = (statusOverride?: ProductStatus, reviewConfirmed = false) => {
    if (saveLockRef.current) return;
    if (mediaBusy || variantsBusy || creatingReference) return;
    const requestedStatus = statusOverride ?? form.status;
    const isPublishRequest = requestedStatus === "Active" && (
      statusOverride === "Active" || !id || existing?.status !== "Active"
    );
    if (isPublishRequest && (!reviewConfirmed || !publishReadiness.canPublish)) {
      setPublishReviewExpanded(true);
      requestAnimationFrame(() => document.getElementById("product-publish-review")?.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      }));
      return;
    }
    saveLockRef.current = true;
    void handleSave(statusOverride).finally(() => {
      saveLockRef.current = false;
    });
  };

  const jumpToPublishIssue = (issue: ProductReviewIssue) => {
    const target = document.getElementById(issue.sectionId);
    if (target instanceof HTMLDetailsElement) target.open = true;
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
      const destination = field && !field.disabled ? field : target;
      destination?.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
      if (!issue.specKey) destination?.focus({ preventScroll: true });
    });
  };
  const handleSave = async (statusOverride?: ProductStatus, automatic = false) => {
    const status = statusOverride ?? form.status;
    const validation = validateProductDraft({
      title: form.title,
      price: form.price,
      compareAt: form.compareAt,
      sku: form.sku,
      stock: form.stock,
      productType: form.productType,
      tags: form.tags,
      titleAr: form.titleAr,
      descriptionAr: form.descriptionAr,
    }, status !== "Active", variantLocked);
    if (automatic && !validation.valid) return;
    setFieldErrors(validation.errors);
    if (!validation.valid) {
      const firstField = Object.keys(validation.errors)[0];
      requestAnimationFrame(() => {
        document.querySelector<HTMLInputElement>(`[data-product-field="${firstField}"]`)?.focus();
      });
      return;
    }
    if (status === "Active" && existing?.status !== "Active" && !form.imageUrl && pendingImages.length === 0) {
      setPublishError(t("Add at least one image before publishing."));
      document.getElementById("product-media")?.scrollIntoView({ block: "center" });
      return;
    }
    setPublishError("");

    for (const section of specificationTemplate.sections) {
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
      if (automatic) setAutosaveStatus("error");
      else toast.error(ar ? "يجب أن يكون الرابط الأساسي لمنتج على Space Call." : "Canonical URL must point to a Space Call product.");
      return;
    }
    const cleanSpecifications = normalizeProductSpecifications(
      specifications,
      specificationTemplate,
    );
    const nextPrice = Number(form.price) || 0;
    const nextCompareAt = form.compareAt.trim() ? Number(form.compareAt) : null;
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
      !id && Boolean(newVariantColor.trim() || newVariantStorage.trim());
    const createAsDraft = createWithImages || createWithVariantOptions;
    let createdDraftId: string | null = partialDraftIdRef.current;
    setUploadedImageCount(uploadedPreviewsRef.current.size);
    setSaving(true);
    try {
      const productInput = {
        id: id ?? partialDraftIdRef.current ?? undefined,
        title: form.title,
        description: form.description,
        brandId: form.brandId || null,
        categoryId: form.categoryId || null,
        status: createAsDraft ? ("Draft" as const) : status,
        price: nextPrice,
        compareAt: nextCompareAt,
        sku: form.sku,
        barcode: form.barcode,
        stock: nextStock,
        expectedStock: (id || partialDraftIdRef.current) && !variantLocked && !serialTracking && nextStock !== stockBaseline ? stockBaseline : null,
        imageUrl: form.imageUrl,
        seoTitle: form.seoTitle,
        seoDescription: form.seoDescription,
        specifications: cleanSpecifications,
        collectionIds: nextCollectionIds,
        advanced: {
          details: { ...catalogDetails, canonicalPath },
          expectedCost: optionalNumber(expectedCost),
          slug: productSlug,
          serialTracking,
        },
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
          titleAr: form.titleAr?.trim() ?? "",
          descriptionAr: form.descriptionAr?.trim() ?? "",
        },
      };
      const savedProduct = await saveDashboardProduct(productInput);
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
            pending.altText || form.title,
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
            ...(newVariantColor.trim() ? { color: newVariantColor.trim() } : {}),
            ...(newVariantStorage.trim() ? { storage: newVariantStorage.trim() } : {}),
          },
          imageUrl: defaultVariant.imageUrl,
          sortOrder: defaultVariant.sortOrder,
          isActive: defaultVariant.isActive,
        });
      }
      // Publish only after images and variant options are fully saved.
      if (createAsDraft && status === "Active") {
        await saveDashboardProduct({
          ...productInput,
          id: savedProduct.id,
          status: "Active",
          imageUrl: firstImageUrl || form.imageUrl,
          expectedStock: null,
        });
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
        const selectedBrand = brands.find((brand) => brand.id === form.brandId);
        const selectedCategory = categories.find((category) => category.id === form.categoryId);
        setExisting((current) =>
          current
            ? {
                ...current,
                name: form.title.trim(),
                description: form.description.trim(),
                brandId: form.brandId || null,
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
                image: form.imageUrl.trim(),
                seoTitle: form.seoTitle.trim(),
                seoDescription: form.seoDescription.trim(),
                specifications: cleanSpecifications,
                organization: productInput.organization,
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
      setPublishReviewExpanded(false);
      if (shouldRefreshVariantManager) {
        setVariantRevision((value) => value + 1);
      }
      if (automatic) {
        setAutosavedDraft(draftSnapshot);
        setAutosaveStatus("saved");
        return;
      }
      setAutosaveStatus("");
      toast.success(
        savedProduct.variantManagedSeparately
          ? collectionsChanged
            ? "Product details and collections saved. Variant pricing and inventory stayed independent."
            : "Product details saved. Variant pricing and inventory stayed independent."
          : collectionsChanged
            ? "Product and collections saved to Supabase."
            : "Product saved to Supabase.",
      );
      if (!id) {
        markDraftSaved();
        navigate(`/dashboard/products/${savedProduct.id}`);
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Product save failed.";
      if (automatic) {
        setAutosaveStatus("error");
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

  const autoSaveHandler = useRef(handleSave);
  useEffect(() => {
    autoSaveHandler.current = handleSave;
  });
  const canAutosave = dirty && !loading && !saving && !mediaBusy && !variantsBusy &&
    !creatingReference && pendingAction === null && pendingImages.length === 0 &&
    !newVariantColor.trim() && !newVariantStorage.trim() && form.status === "Draft" &&
    (!id || existing?.status === "Draft") && Boolean(form.title.trim());
  useEffect(() => {
    if (!canAutosave || attemptedAutosave.current === draftSnapshot) return;
    const timer = window.setTimeout(() => {
      if (saveLockRef.current) return;
      attemptedAutosave.current = draftSnapshot;
      saveLockRef.current = true;
      void autoSaveHandler.current("Draft", true).finally(() => {
        saveLockRef.current = false;
      });
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [canAutosave, draftSnapshot]);

  const duplicate = async () => {
    if (!id || pendingAction || saving || mediaBusy || variantsBusy || creatingReference) return;
    setPendingAction("duplicate");
    try {
      const newId = await duplicateDashboardProduct(id);
      toast.success("Draft copy created with zero stock and blank SKU/barcode.");
      navigate(`/dashboard/products/${newId}`);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Product duplicate failed.");
    } finally {
      setPendingAction(null);
    }
  };

  const archive = async () => {
    if (!id || pendingAction || saving || mediaBusy || variantsBusy || creatingReference) return;
    setPendingAction("archive");
    try {
      await setDashboardProductsStatus([id], "Archived");
      setForm((current) => ({ ...current, status: "Archived" }));
      setExisting((current) => (current ? { ...current, status: "Archived" } : current));
      setConfirmAction(null);
      toast.success("Product archived safely.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Product archive failed.");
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
      toast.success("Product permanently deleted.");
      navigate(dashboardListHref("/dashboard/products"));
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Product delete failed.");
    } finally {
      setPendingAction(null);
    }
  };

  const collectionSummary = useMemo(() => {
    if (!collectionIds.length) return "No collections";
    if (collectionIds.length === 1) {
      return (
        collections.find((collection) => collection.id === collectionIds[0])?.title ??
        "1 collection"
      );
    }
    return `${collectionIds.length} collections selected`;
  }, [collectionIds, collections]);

  // Keep create actions inside the page flow. A fixed mobile action bar at
  // bottom: 0 competed with Dashboard's fixed bottom navigation (both z-40),
  // hiding the buttons on narrow screens.
  const renderCreateActions = (placement: "header" | "footer") => (
    <div
      role="group"
      aria-label={t("Product save actions")}
      className={`flex w-full min-w-0 flex-wrap gap-2 ${placement === "header" ? "sm:w-auto" : ""}`}
    >
      <button
        type="button"
        onClick={() => submitProduct("Draft")}
        disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
        aria-busy={saving}
        className="dashboard-button inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground disabled:cursor-wait disabled:opacity-60 sm:flex-none"
      >
        {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
        {t("Save as Draft")}
      </button>
      <button
        type="button"
        aria-expanded={previewOpen}
        aria-controls="product-preview"
        onClick={() => {
          setPreviewOpen(!previewOpen);
          if (!previewOpen) requestAnimationFrame(() => document.getElementById("product-preview")?.scrollIntoView({ block: "nearest" }));
        }}
        className="dashboard-button min-h-11 flex-1 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold sm:flex-none"
      >
        {ar ? "معاينة" : "Preview"}
      </button>
      {id ? (
        <button
          type="button"
          onClick={() => submitProduct()}
          disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
          aria-busy={saving}
          className="dashboard-button inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground disabled:opacity-60 sm:flex-none"
        >
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : saved ? (
            <Check className="size-4" />
          ) : (
            <Save className="size-4" />
          )}
          {t("Save changes")}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => submitProduct("Active")}
        disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
        aria-busy={saving}
        className="dashboard-button dashboard-button-primary inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:cursor-wait disabled:opacity-60 sm:flex-none"
      >
        {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
        {t("Publish Product")}
      </button>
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

  return (
    <div className={`dashboard-product-editor ${id ? "" : "pb-24 lg:pb-0"}`}>
      <button
        onClick={() => navigate(dashboardListHref("/dashboard/products"))}
        className="mb-5 text-[11px] font-bold text-slate-500 hover:text-indigo-600"
      >
        {t("← Back to products")}
      </button>

      <div className="dashboard-editor-header mb-7 flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <div className="dashboard-page-eyebrow mb-2">
            {t("Catalog /")} {id ? t("Edit product") : t("New product")}
          </div>
          <h1 className="dashboard-page-title break-words text-foreground">
            {id ? form.title || t("Edit product") : t("Add a product")}
          </h1>
          <p className="dashboard-page-description mt-2 max-w-2xl">
            {t(
              "Product details, multi-collection membership, gallery and variants are connected to the live Supabase catalog.",
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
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
                {t("More Actions")}
              </summary>
              <div className="dashboard-product-more-menu">
                <button
                  type="button"
                  onClick={() => navigate("/dashboard/products/new")}
                  disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
                  className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-[10px] font-bold text-slate-700 disabled:opacity-50"
                >
                  {t("Add another product")}
                </button>
                {existing?.status === "Active" ? (
                  <a
                    href={`/product/${encodeURIComponent(existing.handle)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-10 items-center rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 text-[10px] font-bold text-indigo-700"
                  >
                    {t("View product")}
                  </a>
                ) : null}
                <button
                  onClick={() => void duplicate()}
                  disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
                  className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-[10px] font-bold text-slate-600 disabled:opacity-50"
                >
                  {pendingAction === "duplicate" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {pendingAction === "duplicate" ? t("Duplicating...") : t("Duplicate")}
                </button>
                <button
                  onClick={() => setConfirmAction("archive")}
                  disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference || form.status === "Archived"}
                  className="flex h-10 items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 text-[10px] font-bold text-amber-700 disabled:opacity-40"
                >
                  <Archive className="size-3.5" /> {t("Archive")}
                </button>
                {role === "admin" ? (
                  <button
                    onClick={() => setConfirmAction("delete")}
                    disabled={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
                    className="flex h-10 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-[10px] font-bold text-rose-700 disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" /> {t("Delete")}
                  </button>
                ) : null}
              </div>
            </details>
          ) : null}
          {!id ? (
            <span className="inline-flex min-h-11 items-center rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-700">
              {t("Draft")}
            </span>
          ) : null}
          {renderCreateActions("header")}
          <AiAssistPanel
            disabled={loading || saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
            entity="product"
            query={form.title}
            currentData={{
              title: form.title,
              description: form.description,
              brandName: brands.find((brand) => brand.id === form.brandId)?.name ?? "",
              categoryName:
                categories.find((category) => category.id === form.categoryId)?.name ?? "",
              barcode: form.barcode,
              seoTitle: form.seoTitle,
              seoDescription: form.seoDescription,
              ...Object.fromEntries(
                specificationTemplate.sections.flatMap((section) =>
                  section.fields.map((field) => [
                    aiSpecificationFieldKey(field.key),
                    specifications[field.key] ?? "",
                  ]),
                ),
              ),
            }}
            fields={[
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
            ]}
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
        </div>
      </div>

      <div role="note" className="mb-4 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-xs leading-5 text-foreground">
        {ar
          ? "كل خانة فيها مثال يساعدك تعرف شو تكتب. الأمثلة توضيحية فقط، وما بتنحفظ تلقائياً. اكتب المعلومات الحقيقية للمنتج."
          : "Every field has an example to guide you. Examples are illustrative only and never save automatically. Enter your actual product details."}
      </div>
      {!id ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="dashboard-button min-h-10 rounded-lg border border-border bg-card px-3 text-xs font-semibold"
              aria-expanded={importOpen} aria-controls="product-csv-import" onClick={() => setImportOpen(!importOpen)}>
              {ar ? "استيراد المنتجات" : "Import Products"}
            </button>
            <a href="/dashboard/products?status=Draft" className="dashboard-button inline-flex min-h-10 items-center rounded-lg border border-border bg-card px-3 text-xs font-semibold">
              {ar ? "متابعة المسودات" : "Resume drafts"}
            </a>
          </div>
          {importOpen ? <Suspense fallback={<div role="status" className="text-xs">{t("Loading…")}</div>}>
            <ProductCsvImport categories={categories} />
          </Suspense> : null}
        </div>
      ) : null}
      <ProductPublishReview
        result={publishReadiness}
        expanded={publishReviewExpanded}
        busy={saving || pendingAction !== null || mediaBusy || variantsBusy || creatingReference}
        onToggle={() => setPublishReviewExpanded((current) => !current)}
        onJump={jumpToPublishIssue}
        onConfirm={() => submitProduct("Active", true)}
      />
      <ProductFormMap
        dirty={dirty}
        sections={[
          { id: "product-information", label: "General", complete: Boolean(form.title.trim()) },
          { id: "product-condition", label: ar ? "الحالة" : "Condition", complete: Boolean(catalogDetails.condition) },
          { id: "product-warranty", label: ar ? "الكفالة" : "Warranty", complete: catalogDetails.warranty.type === "none" || Boolean(catalogDetails.warranty.duration) },
          {
            id: "product-variants",
            label: "Variants",
            complete: Boolean(variantCount || newVariantColor || newVariantStorage),
          },
          {
            id: "product-inventory",
            label: "Inventory",
            complete: variantLocked || (form.stock.trim() !== "" && !validateProductDraft(form).errors.stock),
          },
          {
            id: "product-media",
            label: "Media",
            complete: Boolean(form.imageUrl || pendingImages.length || existing?.image),
          },
          { id: "product-collections", label: "Collections", complete: collectionIds.length > 0 },
          {
            id: "product-organization",
            label: "Product organization",
            complete: Boolean(form.productType || form.tags),
          },
          { id: "product-publishing", label: "Publishing", complete: Boolean(id) },
          {
            id: "product-specifications",
            label: "Specifications",
            complete: specificationKeys(specificationTemplate).some((key) => Boolean(specifications[key]?.trim())),
          },
          {
            id: "product-seo",
            label: "SEO",
            complete: Boolean(form.seoTitle.trim() && form.seoDescription.trim()),
          },
          { id: "product-shipping", label: "Shipping", complete: true },
          {
            id: "product-pricing",
            label: "Pricing",
            complete: variantLocked || (!validateProductDraft(form).errors.price && !validateProductDraft(form).errors.compareAt),
          },
          { id: "product-advanced", label: "Advanced", complete: Boolean(id) },
        ]}
      />

      <fieldset
        disabled={saving || pendingAction !== null || creatingReference}
        className="dashboard-editor-grid grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,1fr)]"
      >
        <div className="dashboard-product-main space-y-4">
          <Panel
            id="product-information"
            title={ar ? "المعلومات العامة" : "General Information"}
            subtitle={t("Live catalog fields")}
          >
            <div className="space-y-4 p-5">
              <Field
                label={t("Title")}
                value={form.title}
                onChange={(value) => update("title", value)}
                fieldKey="title"
                error={fieldErrors.title}
              />
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-foreground">
                  {t("Description")}
                </span>
                <textarea
                  aria-label={t("Description")}
                  value={form.description}
                  onChange={(event) => update("description", event.target.value)}
                  rows={6}
                  placeholder={productFormExample("description", ar ? "ar" : "en")}
                  className="w-full resize-y rounded-xl border border-border bg-card p-3 text-sm leading-6 text-foreground outline-none focus:border-primary placeholder:text-muted-foreground"
                />
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  {ar ? "مثال توضيحي: " : "Illustrative example: "}{productFormExample("description", ar ? "ar" : "en")}
                </span>
              </label>
              <details className="rounded-lg border border-border p-3">
                <summary className="min-h-8 cursor-pointer text-sm font-semibold">
                  {t("Arabic translation")}
                </summary>
                <div className="mt-3 space-y-4" dir="rtl">
                  <Field
                    label={t("Arabic title")}
                    value={form.titleAr}
                    onChange={(value) => update("titleAr", value)}
                    fieldKey="titleAr"
                    error={fieldErrors.titleAr}
                  />
                  <label className="block text-sm font-semibold">
                    {t("Arabic description")}
                    <textarea
                      aria-label={t("Arabic description")}
                      data-product-field="descriptionAr"
                      aria-invalid={Boolean(fieldErrors.descriptionAr)}
                      aria-describedby={fieldErrors.descriptionAr ? "product-descriptionAr-error" : undefined}
                      value={form.descriptionAr}
                      rows={4}
                      maxLength={5000}
                      placeholder={productFormExample("descriptionAr", "ar")}
                      onChange={(event) => update("descriptionAr", event.target.value)}
                      className="mt-2 w-full resize-y rounded-lg border border-border bg-card p-3 text-sm leading-6 font-normal text-foreground placeholder:text-muted-foreground"
                    />
                    <span className="mt-1 block text-xs font-normal leading-5 text-muted-foreground">
                      مثال: {productFormExample("descriptionAr", "ar")}
                    </span>
                    {fieldErrors.descriptionAr ? (
                      <span id="product-descriptionAr-error" className="mt-1 block text-xs font-semibold text-rose-700 dark:text-rose-300">
                        {t(fieldErrors.descriptionAr)}
                      </span>
                    ) : null}
                  </label>
                </div>
              </details>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <input
                    type="search"
                    value={brandSearch}
                    onChange={(event) => setBrandSearch(event.target.value)}
                    placeholder={ar ? "ابحث مثل: Samsung" : "Search e.g. Samsung"}
                    aria-label={t("Search brands...")}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                  <SelectField
                    label={t("Brand")}
                    exampleKey="brandId"
                    value={form.brandId}
                    onChange={(value) => update("brandId", value)}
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
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setShowBrandCreate((value) => !value)}
                        className="text-[11px] font-bold text-indigo-600"
                      >
                        {t("Create brand")}
                      </button>
                      {showBrandCreate ? (
                        <div className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
                          <input
                            value={newBrandName}
                            onChange={(event) => setNewBrandName(event.target.value)}
                            aria-label={t("New brand name")}
                            placeholder={ar ? "مثال: Anker" : "e.g. Anker"}
                            maxLength={120}
                            className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px]"
                          />
                          <button
                            type="button"
                            disabled={creatingReference}
                            onClick={() => void createBrandInline()}
                            className="rounded-lg bg-indigo-600 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-60"
                          >
                            {creatingReference ? t("Saving…") : t("Create and select")}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <input
                    type="search"
                    value={categorySearch}
                    onChange={(event) => setCategorySearch(event.target.value)}
                    placeholder={ar ? "ابحث مثل: هواتف" : "Search e.g. Smartphones"}
                    aria-label={t("Search categories...")}
                    className="h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px] outline-none focus:border-indigo-400"
                  />
                  <SelectField
                    label={t("Category")}
                    exampleKey="categoryId"
                    value={form.categoryId}
                    onChange={changeCategory}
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
          </Panel>

          <OptionalPanel
            id="product-condition"
            title={ar ? "حالة المنتج" : "Product Condition"}
            defaultOpen={Boolean(catalogDetails.condition)}
          >
            <ConditionFields value={catalogDetails} onChange={setCatalogDetails} />
          </OptionalPanel>

          <Panel
            id="product-media"
            title={ar ? "صور المنتج" : "Product Media"}
            subtitle={id ? t("Live Supabase product gallery") : t("Images upload after save")}
          >
            {id ? (
              <Suspense fallback={<div role="status" className="p-5 text-xs text-muted-foreground">{t("Loading…")}</div>}>
              <ProductMediaManager
                productId={id}
                productTitle={form.title}
                onBusyChange={setMediaBusy}
                onPrimaryChange={(url) => {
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
              </Suspense>
            ) : (
              <div className="space-y-3 p-5">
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
                <button
                  type="button"
                  onClick={() => pendingImageInputRef.current?.click()}
                  className="dashboard-editor-upload grid min-h-36 w-full place-items-center rounded-xl border-2 border-dashed border-border bg-muted/35 text-center transition-colors hover:border-primary"
                >
                  <span>
                    <UploadCloud className="mx-auto size-5 text-indigo-400" />
                    <span className="mt-2 block text-[11px] font-bold text-slate-600">
                      {t("Select product images")}
                    </span>
                    <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                      {ar ? "مثال: صورة واضحة للواجهة الأمامية، ثم صور الخلف والجوانب" : "Example: clear front image, then back and side views"}
                    </span>
                  </span>
                </button>
                {pendingImages.length ? (
                  <>
                    <div className="text-[11px] font-semibold text-slate-600">
                      {t("Images to upload")} ({pendingImages.length}/12)
                    </div>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                      {pendingImages.map((pending, index) => (
                        <div key={pending.preview} className="min-w-0 space-y-2">
                        <div
                          className="relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-white"
                        >
                          <img
                            src={pending.preview}
                            alt={pending.file.name}
                            className="size-full object-contain"
                          />
                          <button
                            type="button"
                            onClick={() => removePendingImage(index)}
                            disabled={saving || uploadedPreviewsRef.current.has(pending.preview)}
                            aria-label={t("Remove image")}
                            className="absolute end-1 top-1 grid size-6 place-items-center rounded-full bg-rose-600 text-white disabled:opacity-50"
                          >
                            <Trash2 className="size-3" />
                          </button>
                          <div className="absolute bottom-1 end-1 flex gap-1">
                            <button
                              type="button"
                              disabled={saving || uploadedPreviewsRef.current.size > 0 || index === 0}
                              aria-label={t("Move image earlier")}
                              onClick={() => reorderPendingImage(index, -1)}
                              className="rounded bg-white/95 px-2 py-1 text-xs font-bold text-foreground shadow-sm disabled:opacity-40"
                            >
                              ←
                            </button>
                            <button
                              type="button"
                              disabled={
                                saving ||
                                uploadedPreviewsRef.current.size > 0 ||
                                index === pendingImages.length - 1
                              }
                              aria-label={t("Move image later")}
                              onClick={() => reorderPendingImage(index, 1)}
                              className="rounded bg-white/95 px-2 py-1 text-xs font-bold text-foreground shadow-sm disabled:opacity-40"
                            >
                              →
                            </button>
                          </div>
                          {index === 0 ? (
                            <span className="absolute bottom-1 start-1 rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                              {t("Primary")}
                            </span>
                          ) : null}
                        </div>
                        <input
                          aria-label={`${ar ? "النص البديل للصورة" : "Image alternative text"} ${index + 1}`}
                          placeholder={ar ? "النص البديل" : "Alt text"}
                          maxLength={500}
                          className="w-full rounded-md border border-input bg-card px-2 py-1 text-xs"
                          value={pending.altText}
                          disabled={uploadedPreviewsRef.current.has(pending.preview)}
                          onChange={(event) => {
                            const altText = event.target.value;
                            setPendingImages((current) => current.map((item) => item.preview === pending.preview ? { ...item, altText } : item));
                          }}
                        />
                        </div>
                      ))}
                    </div>
                  </>
                ) : null}
                {saving && pendingImages.length ? (
                  <p role="status" className="text-xs font-semibold text-indigo-700">
                    {t("Uploading images")} {uploadedImageCount}/{pendingImages.length}
                  </p>
                ) : null}
                {publishError ? (
                  <p role="alert" className="text-xs text-rose-700">
                    {publishError}
                  </p>
                ) : null}
              </div>
            )}
          </Panel>

          <OptionalPanel
            id="product-collections"
            title={t("Collections")}
            subtitle={collectionSummary}
            defaultOpen={Boolean(id)}
          >
            <div className="p-5">
              <div className="mb-3 text-[10px] leading-4 text-slate-400">
                {t(
                  "A product can now belong to multiple collections. Saving synchronizes the complete membership list.",
                )}
              </div>
              <input
                type="search"
                value={collectionSearch}
                onChange={(event) => setCollectionSearch(event.target.value)}
                placeholder={ar ? "مثال: أحدث المنتجات" : "e.g. New arrivals"}
                aria-label={t("Search collections...")}
                className="mb-3 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-[12px] outline-none focus:border-indigo-400"
              />
              <div className="grid max-h-72 gap-2 overflow-y-auto rounded-xl border border-slate-100 p-2 sm:grid-cols-2">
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

          <Panel
            id="product-variants"
            title={ar ? "المتغيرات والخيارات" : "Variants & Options"}
            subtitle={t("Color · storage · identifiers · price · stock · image")}
          >
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              {!id ? (
                <div className="space-y-4 border-t border-slate-100 pt-4 sm:col-span-2">
                  <div>
                    <div className="text-sm font-bold text-slate-700">{t("Variant options")}</div>
                    <p className="mt-1 text-xs text-slate-500">
                      {t("Optional. Color and storage are saved on the product variant.")}
                    </p>
                  </div>
                  <ProductColorPicker
                    value={newVariantColor}
                    imageSources={[...pendingImages.map((image) => image.preview), form.imageUrl]}
                    onChange={(value) => {
                      setSaved(false);
                      setNewVariantColor(value);
                    }}
                  />
                  <Field
                    label={t("Storage / capacity")}
                    exampleKey="variantStorage"
                    value={newVariantStorage}
                    onChange={(value) => {
                      setSaved(false);
                      setNewVariantStorage(value);
                    }}
                  />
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
              <div className="p-8 text-center text-[11px] text-slate-400">
                {t("Save the product first, then add or edit variants.")}
              </div>
            )}
          </Panel>

          <OptionalPanel id="product-warranty" defaultOpen={false} title={ar ? "الكفالة" : "Warranty"}>
            <WarrantyFields value={catalogDetails.warranty} onChange={(warranty) => setCatalogDetails((current) => ({ ...current, warranty }))} />
          </OptionalPanel>

          <OptionalPanel
            id="product-specifications"
            title={ar ? "المواصفات التقنية" : "Technical Specifications"}
            subtitle={
              selectedCategory
                ? `${selectedCategory.name} · ${specificationKeys(specificationTemplate).filter((key) => specifications[key]?.trim()).length}/${specificationKeys(specificationTemplate).length}`
                : t("Select a category")
            }
            defaultOpen
          >
            <div className="p-5">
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
              />
            </div>
            <div className="space-y-3 border-t border-border p-5">
              <h3 className="text-sm font-semibold">{ar ? "مواصفات مخصصة" : "Custom specifications"}</h3>
              {catalogDetails.customSpecs.map((spec, index) => (
                <div key={index} className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
                  <EditorInput label={ar ? "الاسم" : "Name"} value={spec.name} maxLength={100} onChange={(name) => setCatalogDetails((current) => ({
                    ...current, customSpecs: current.customSpecs.map((row, rowIndex) => rowIndex === index ? { ...row, name } : row),
                  }))} />
                  <EditorInput label={ar ? "القيمة" : "Value"} value={spec.value} maxLength={500} onChange={(value) => setCatalogDetails((current) => ({
                    ...current, customSpecs: current.customSpecs.map((row, rowIndex) => rowIndex === index ? { ...row, value } : row),
                  }))} />
                  <button type="button" className="min-h-10 rounded-lg border border-border px-3 text-xs" onClick={() => setCatalogDetails((current) => ({
                    ...current, customSpecs: current.customSpecs.filter((_, rowIndex) => rowIndex !== index),
                  }))}>{ar ? "حذف" : "Remove"}</button>
                </div>
              ))}
              <button type="button" className="min-h-10 rounded-lg border border-border px-3 text-xs font-semibold" disabled={catalogDetails.customSpecs.length >= 24} onClick={() => setCatalogDetails((current) => ({
                ...current, customSpecs: [...current.customSpecs, { name: "", value: "" }],
              }))}>{ar ? "إضافة مواصفة" : "Add specification"}</button>
            </div>
          </OptionalPanel>

          <OptionalPanel
            id="product-seo"
            title={ar ? "SEO وظهور المنتج" : "SEO & Visibility"}
            subtitle={t("Product search metadata")}
            defaultOpen={Boolean(id)}
          >
            <div className="space-y-4 p-5">
              <Field
                label={t("SEO title")}
                exampleKey="seoTitle"
                value={form.seoTitle}
                onChange={(value) => update("seoTitle", value)}
              />
              <label className="block">
                <span className="mb-1.5 block text-sm font-semibold text-foreground">
                  {t("SEO description")}
                </span>
                <textarea
                  aria-label={t("SEO description")}
                  value={form.seoDescription}
                  onChange={(event) => update("seoDescription", event.target.value)}
                  rows={4}
                  placeholder={productFormExample("seoDescription", ar ? "ar" : "en")}
                  className="w-full resize-y rounded-xl border border-border bg-card p-3 text-sm leading-6 text-foreground outline-none focus:border-primary placeholder:text-muted-foreground"
                />
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                  {ar ? "مثال: " : "Example: "}{productFormExample("seoDescription", ar ? "ar" : "en")}
                </span>
              </label>
              <EditorInput label={ar ? "رابط المنتج (Slug)" : "Product slug"} value={productSlug} maxLength={180} onChange={setProductSlug} />
              <EditorInput label={ar ? "الرابط الأساسي (اختياري)" : "Canonical URL (optional)"} value={canonicalUrl} maxLength={260} onChange={setCanonicalUrl} />
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={catalogDetails.noindex} onChange={(event) => {
                  const noindex = event.target.checked;
                  setCatalogDetails((current) => ({ ...current, noindex }));
                }} />
                {ar ? "إخفاء المنتج من فهرس محركات البحث" : "Exclude from search engine indexing"}
              </label>
              <div
                aria-label={t("Search engine preview")}
                className="min-w-0 rounded-lg border border-border bg-muted/30 p-4"
              >
                <p
                  className="break-words text-xs text-muted-foreground [overflow-wrap:anywhere]"
                  dir="ltr"
                >
                  {SITE_URL}/product/
                  {productSlug || existing?.handle ||
                    (form.title
                      .toLowerCase()
                      .trim()
                      .replace(/[^a-z0-9]+/g, "-")
                      .replace(/^-|-$/g, "") ||
                      "product")}
                </p>
                <p className="mt-1 break-words text-base font-semibold text-primary">
                  {form.seoTitle.trim() || form.title.trim() || t("Product name")}
                </p>
                <p className="mt-1 break-words text-sm leading-6 text-muted-foreground">
                  {form.seoDescription.trim() ||
                    form.description.trim() ||
                    t("Add a description to preview the search listing.")}
                </p>
                <p className="mt-3 text-xs text-muted-foreground">
                  {t("SEO title")}: {form.seoTitle.length}/70 · {t("SEO description")}:{" "}
                  {form.seoDescription.length}/180
                </p>
              </div>
              <div aria-label={ar ? "معاينة المشاركة" : "Open Graph preview"} className="overflow-hidden rounded-lg border border-border bg-muted/30">
                {pendingImages[0]?.preview || form.imageUrl ? <img src={pendingImages[0]?.preview || form.imageUrl}
                  alt="" className="h-32 w-full bg-card object-contain" loading="lazy" /> : null}
                <div className="min-w-0 p-3">
                  <p className="text-xs text-muted-foreground" dir="ltr">{new URL(SITE_URL).host}</p>
                  <p className="break-words text-sm font-semibold">{form.seoTitle || form.title || t("Product name")}</p>
                  <p className="line-clamp-2 break-words text-xs text-muted-foreground">{form.seoDescription || form.description}</p>
                </div>
              </div>
            </div>
          </OptionalPanel>
        </div>
        <aside className="dashboard-product-aside space-y-4">
          <Panel
            id="product-pricing"
            title={ar ? "التسعير والربح" : "Pricing & Profit"}
            subtitle={variantLocked ? t("Managed per variant") : t("Default / single variant")}
          >
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field
                label={t("Price")}
                type="number"
                value={form.price}
                onChange={(value) => update("price", value)}
                disabled={variantLocked}
                fieldKey="price"
                error={fieldErrors.price}
              />
              <Field
                label={t("Compare-at price")}
                exampleKey="compareAt"
                type="number"
                value={form.compareAt}
                onChange={(value) => update("compareAt", value)}
                disabled={variantLocked}
                fieldKey="compareAt"
                error={fieldErrors.compareAt}
              />
            </div>
            <p className="px-5 pb-3 text-xs text-muted-foreground">
              {ar ? "يستخدم هذا المنتج إعدادات الضرائب الحالية للمتجر." : "This product uses the store’s current tax settings."}
            </p>
            <ProfitDetails
              price={variantLocked ? "" : form.price}
              compareAt={variantLocked ? "" : form.compareAt}
              expectedCost={expectedCost}
              actualCost={existing?.averageCost}
              onChange={setExpectedCost}
            />
          </Panel>
          <Panel
            id="product-inventory"
            title={ar ? "المخزون والأرقام التسلسلية" : "Inventory & Serial Numbers"}
            subtitle={variantLocked ? t("Managed per variant") : t("SKU · barcode · stock")}
          >
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <Field
                label={t("SKU")}
                exampleKey="sku"
                value={form.sku}
                onChange={(value) => update("sku", value)}
                disabled={variantLocked}
              />
              <Field
                label={t("Barcode")}
                exampleKey="barcode"
                value={form.barcode}
                onChange={(value) => update("barcode", value)}
                disabled={variantLocked}
              />
              <Field
                label={t("Stock")}
                type="number"
                value={form.stock}
                onChange={(value) => update("stock", value)}
                disabled={variantLocked || serialTracking}
                fieldKey="stock"
                error={fieldErrors.stock}
              />
            </div>
            {variantLocked ? (
              <div className="mx-5 mb-5 rounded-xl border border-indigo-100 bg-indigo-50 p-3 text-[10px] leading-5 text-indigo-700">
                {t("This product has")} {variantCount}{" "}
                {t(
                  "variants. Price, SKU, barcode and stock are controlled from Variant Manager below so one product-level save cannot overwrite them.",
                )}
              </div>
            ) : null}

            <div className="grid gap-2 border-t border-border p-5">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input type="checkbox" checked={serialTracking} onChange={(event) => {
                  setSerialTracking(event.target.checked);
                  if (event.target.checked && !id) update("stock", "0");
                }} />
                {ar ? "تتبّع IMEI والأرقام التسلسلية" : "Track IMEI and serial numbers"}
              </label>
              {serialTracking ? (
                <>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {ar ? "أدخل IMEI 1 أو IMEI 2 أو الرقم التسلسلي لكل وحدة في سند الاستلام. قارئ الباركود يعمل كلوحة مفاتيح."
                      : "Enter IMEI 1, IMEI 2, or a serial number for each device on its receiving record. Barcode scanners can enter these values as keyboard input."}
                  </p>
                  <a href="/dashboard/receiving" className="w-fit text-sm font-semibold text-primary hover:underline">
                    {ar ? "فتح الاستلام" : "Open Receiving"}
                  </a>
                </>
              ) : null}
            </div>
          </Panel>
          {previewOpen ? (
            <div id="product-preview" tabIndex={-1}>
            <ProductCreatePreview
              title={form.title}
              brand={brands.find((brand) => brand.id === form.brandId)?.name ?? ""}
              price={form.price}
              compareAt={form.compareAt}
              stock={form.stock}
              imageUrl={pendingImages[0]?.preview ?? form.imageUrl}
              color={newVariantColor}
              storage={newVariantStorage}
              status={form.status}
            />
            </div>
          ) : null}
          <Panel id="product-organization" title={t("Product organization")}>
            <div className="space-y-4 p-5">
              <Field
                label={t("Product type")}
                value={form.productType}
                onChange={(value) => update("productType", value)}
                fieldKey="productType"
                error={fieldErrors.productType}
              />
              <Field
                label={t("Tags")}
                value={form.tags}
                onChange={(value) => update("tags", value)}
                fieldKey="tags"
                error={fieldErrors.tags}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                {t("Separate tags with commas. Tags are used by storefront search.")}
              </p>
            </div>
          </Panel>
          <Panel
            id="product-publishing"
            title={t("Publishing")}
            subtitle={t("Storefront visibility")}
          >
            <div className="space-y-4 p-5">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-muted-foreground">{t("Current status")}</span>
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
                {t(
                  "Only published products appear in the public catalog. Saving a draft keeps it hidden.",
                )}
              </p>
            </div>
          </Panel>
          <Panel
            id="product-shipping"
            title={t("Shipping")}
            subtitle={t("Store-wide delivery configuration")}
          >
            <div className="space-y-3 p-5 text-sm text-muted-foreground">
              <p>
                {t("Delivery fees are configured for the store, not individually per product.")}
              </p>
              <a
                href="/dashboard/settings"
                className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
              >
                {t("Manage delivery settings")}
              </a>
            </div>
          </Panel>
          {existing ? (
            <Panel id="product-advanced" title={t("Product settings")}>
              <div className="space-y-2 p-5 text-[10px] text-slate-500">
                <div className="flex justify-between gap-4">
                  <span>{t("Handle")}</span>
                  <span className="truncate font-mono text-slate-700">{existing.handle}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>{t("Variants")}</span>
                  <span className="font-bold text-slate-700">{variantCount}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>{t("Collections")}</span>
                  <span className="font-bold text-slate-700">{collectionIds.length}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span>{t("Current stock")}</span>
                  <span className="font-bold text-slate-700">{existing.stock}</span>
                </div>
              </div>
            </Panel>
          ) : null}
          {!existing ? (
            <Panel
              id="product-advanced"
              title={t("Product settings")}
              subtitle={t("Saved product details")}
            >
              <p className="p-5 text-sm leading-6 text-muted-foreground">
                {t("Save the product to view its permanent handle and record details.")}
              </p>
            </Panel>
          ) : null}
        </aside>
      </fieldset>

      <div className="dashboard-product-footer sticky bottom-[calc(3.75rem+env(safe-area-inset-bottom))] z-20 mt-6 rounded-xl border border-border bg-card/95 p-2 shadow-sm backdrop-blur md:bottom-3">
        {autosaveStatus ? <p className="mb-1 px-1 text-xs text-muted-foreground" role="status">
          {autosaveStatus === "saved" && !dirty
            ? (ar ? "تم حفظ المسودة تلقائياً" : "Draft auto-saved")
            : autosaveStatus === "error" ? (ar ? "تعذّر الحفظ التلقائي. احفظ المسودة يدوياً." : "Auto-save failed. Save your draft manually.") : ""}
        </p> : null}
        {renderCreateActions("footer")}
      </div>

      <DashboardConfirmDialog
        open={confirmAction === "archive"}
        title={t("Archive this product?")}
        description="The product will be removed from the live storefront but kept in the dashboard, including its variants, media, inventory history and order references."
        confirmLabel="Archive product"
        pendingLabel="Archiving..."
        pending={pendingAction === "archive"}
        onClose={() => {
          if (!pendingAction) setConfirmAction(null);
        }}
        onConfirm={() => void archive()}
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

function Panel({
  id,
  title,
  subtitle,
  children,
}: {
  id?: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const { t } = useLanguage();
  return (
    <details open
      id={id}
      data-product-section={id}
      tabIndex={-1}
      className="dashboard-editor-panel min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
    >
      <summary className="dashboard-editor-panel-heading cursor-pointer border-b border-border px-5 py-4">
        <div className="text-sm font-semibold text-foreground">{t(title)}</div>
        {subtitle ? <div className="mt-1 text-xs text-muted-foreground">{t(subtitle)}</div> : null}
      </summary>
      {children}
    </details>
  );
}

function OptionalPanel({
  id,
  title,
  subtitle,
  children,
  defaultOpen,
}: {
  id: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  defaultOpen: boolean;
}) {
  const { t } = useLanguage();
  return (
    <details
      id={id}
      data-product-section={id}
      tabIndex={-1}
      className="dashboard-editor-panel group min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
      open={defaultOpen}
    >
      <summary className="dashboard-editor-panel-heading cursor-pointer border-b border-border px-5 py-4 text-sm font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-primary">
        {t(title)}
        {subtitle ? (
          <span className="ms-2 text-xs font-normal text-slate-500">{t(subtitle)}</span>
        ) : null}
      </summary>
      {children}
    </details>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  disabled = false,
  fieldKey,
  exampleKey,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  disabled?: boolean;
  fieldKey?: string;
  exampleKey?: string;
  error?: string;
}) {
  const { t, lang } = useLanguage();
  const key = exampleKey ?? fieldKey ?? "";
  const example = productFormExample(key, lang === "ar" ? "ar" : "en");
  const hintId = key ? `product-example-${key}` : undefined;
  const describedBy = [
    error && fieldKey ? `product-${fieldKey}-error` : "",
    example ? hintId : "",
  ].filter(Boolean).join(" ") || undefined;
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-foreground">
        {t(label)}
        {(["title", "price", "stock"].includes(fieldKey ?? "") && !disabled)
          ? <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">{lang === "ar" ? "مطلوب" : "Required"}</span>
          : <span className="text-[11px] font-normal text-muted-foreground">{lang === "ar" ? "اختياري" : "Optional"}</span>}
      </span>
      <input
        value={value}
        type={type}
        aria-label={t(label)}
        disabled={disabled}
        data-product-field={fieldKey}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        placeholder={example ? (lang === "ar" ? "مثال: " : "e.g. ") + example : undefined}
        inputMode={type === "number" ? (fieldKey === "stock" ? "numeric" : "decimal") : undefined}
        min={type === "number" ? 0 : undefined}
        step={type === "number" ? (fieldKey === "stock" ? 1 : "any") : undefined}
        onChange={(event) => onChange(event.target.value)}
        className={`h-11 w-full rounded-lg border bg-card px-3 text-base text-foreground outline-none focus:border-primary disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground ${error ? "border-rose-500" : "border-border"}`}
      />
      {example ? (
        <span id={hintId} className="mt-1 block text-xs leading-5 text-muted-foreground">
          {lang === "ar" ? "مثال: " : "Example: "}{example}
        </span>
      ) : null}
      {error && fieldKey ? (
        <span
          id={`product-${fieldKey}-error`}
          className="mt-1 block text-xs font-semibold text-rose-700"
        >
          {t(error)}
        </span>
      ) : null}
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  children,
  exampleKey,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  exampleKey?: string;
}) {
  const { t, lang } = useLanguage();
  const example = productFormExample(exampleKey ?? "", lang === "ar" ? "ar" : "en");
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-foreground">{t(label)}</span>
      <select
        aria-label={t(label)}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={exampleKey && example ? `product-example-${exampleKey}` : undefined}
        className="h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground outline-none focus:border-primary"
      >
        {children}
      </select>
      {example ? (
        <span id={`product-example-${exampleKey}`} className="mt-1 block text-xs leading-5 text-muted-foreground">
          {lang === "ar" ? "مثال: " : "Example: "}{example}
        </span>
      ) : null}
    </label>
  );
}
