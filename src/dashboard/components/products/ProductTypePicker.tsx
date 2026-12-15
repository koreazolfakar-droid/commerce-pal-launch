import { useState } from "react";
import {
  BatteryCharging,
  Cable,
  Camera,
  Check,
  ChevronDown,
  Gamepad2,
  Headphones,
  Keyboard,
  Laptop,
  Loader2,
  MemoryStick,
  Monitor,
  Package,
  PlugZap,
  Projector,
  Router,
  Shapes,
  Smartphone,
  Sparkles,
  Speaker,
  Tablet,
  Tv,
  Watch,
  Weight,
  Wind,
  type LucideIcon,
} from "lucide-react";
import {
  PRODUCT_TYPES,
  categoryForProductType,
  productTypeFieldPreview,
  productTypeForCategory,
  productTypeInSentence,
  type ProductTypeProfile,
} from "@/dashboard/lib/productTypes";
import type { ProductSpecificationTemplate } from "@/lib/productSpecifications";

type PickerCategory = {
  id: string;
  name: string;
  slug: string;
  active?: boolean;
  specTemplate: ProductSpecificationTemplate;
};

const TYPE_ICONS: Record<string, LucideIcon> = {
  BatteryCharging,
  Cable,
  Camera,
  Gamepad2,
  Headphones,
  Keyboard,
  Laptop,
  MemoryStick,
  Monitor,
  PlugZap,
  Projector,
  Router,
  Shapes,
  Smartphone,
  Speaker,
  Tablet,
  Tv,
  Watch,
  Weight,
  Wind,
};

/** Line icon for a product type; unknown names fall back to a box. */
export function ProductTypeIcon({ name, className }: { name: string; className?: string }) {
  const Icon = TYPE_ICONS[name] ?? Package;
  return <Icon className={className} strokeWidth={1.6} aria-hidden="true" />;
}

/** Types shown before "More types"; the rest stay one tap away. */
const PRIMARY_COUNT = 8;

/**
 * "What are you adding?" — the first step of a new product. Picking a type
 * selects (or creates) its category so the editor shows only the fields that
 * fit that kind of product.
 */
export function ProductTypePicker({
  ar,
  categories,
  selectedCategoryId,
  busyTypeId,
  disabled,
  onPick,
  onFillWithAi,
}: {
  ar: boolean;
  categories: readonly PickerCategory[];
  selectedCategoryId: string;
  busyTypeId: string | null;
  disabled: boolean;
  onPick: (type: ProductTypeProfile) => void;
  onFillWithAi: () => void;
}) {
  const selectedCategory =
    categories.find((category) => category.id === selectedCategoryId) ?? null;
  const selectedType = productTypeForCategory(selectedCategory);
  const selectedIndex = selectedType
    ? PRODUCT_TYPES.findIndex((type) => type.id === selectedType.id)
    : -1;
  const [showAll, setShowAll] = useState(false);
  const serviceTypes = PRODUCT_TYPES.filter((type) =>
    ["alfa-recharge", "touch-recharge", "internet-bundles", "streaming-subscriptions", "gift-cards"].includes(type.id),
  );
  const expanded = showAll || (selectedIndex >= PRIMARY_COUNT && !serviceTypes.some((type) => type.id === selectedType?.id));
  const visible = expanded
    ? PRODUCT_TYPES
    : [...PRODUCT_TYPES.slice(0, PRIMARY_COUNT), ...serviceTypes];
  const remainingTypes = PRODUCT_TYPES.length - PRIMARY_COUNT - serviceTypes.length;
  const fieldCount = selectedCategory
    ? selectedCategory.specTemplate.sections.reduce(
        (total, section) => total + section.fields.length,
        0,
      )
    : 0;
  const preview = selectedCategory
    ? productTypeFieldPreview(selectedCategory.specTemplate, ar, 4)
    : [];

  return (
    <section
      id="product-type-picker"
      className="dashboard-product-type-picker mb-5 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
      aria-labelledby="product-type-title"
      data-testid="product-type-picker"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="product-type-title" className="text-base font-semibold text-foreground">
            {ar ? "شو عم تضيف؟" : "What are you adding?"}
          </h2>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {ar
              ? "اختار النوع، والصفحة بتجهّزلك الحقول اللي بتناسبه بس."
              : "Pick a type and the editor shows only the fields that fit it."}
          </p>
        </div>
        <button
          type="button"
          onClick={onFillWithAi}
          disabled={disabled}
          className="dashboard-button inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground disabled:opacity-60"
        >
          <Sparkles className="size-4 text-muted-foreground" aria-hidden="true" />
          {ar ? "عبّي من اسم الموديل" : "Fill from model name"}
        </button>
      </div>

      <div
        role="group"
        aria-labelledby="product-type-title"
        id="product-type-options"
        className="dashboard-type-grid"
      >
        {visible.map((type) => {
          const pressed = selectedType?.id === type.id;
          const isNew = !categoryForProductType(type.id, categories);
          const busy = busyTypeId === type.id;
          return (
            <button
              key={type.id}
              type="button"
              aria-pressed={pressed}
              disabled={disabled || Boolean(busyTypeId)}
              onClick={() => onPick(type)}
              data-product-type={type.id}
              className={`dashboard-type-tile${pressed ? " is-selected" : ""}`}
            >
              {busy ? (
                <Loader2 className="dashboard-type-tile-icon animate-spin" aria-hidden="true" />
              ) : (
                <ProductTypeIcon name={type.icon} className="dashboard-type-tile-icon" />
              )}
              <span className="line-clamp-2">{ar ? type.labelAr : type.label}</span>
              {pressed ? (
                <Check className="dashboard-type-tile-check" aria-hidden="true" />
              ) : null}
              {isNew && !pressed ? (
                <span className="sr-only">
                  {ar ? "(بتنعمل فئته لما تختاره)" : "(its category is created when picked)"}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {!expanded ? (
        <button
          type="button"
          aria-expanded={false}
          aria-controls="product-type-options"
          onClick={() => setShowAll(true)}
          className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-primary hover:bg-muted"
        >
          <ChevronDown className="size-4" aria-hidden="true" />
          {ar
            ? `أنواع منتجات إضافية (${remainingTypes})`
            : `More product types (${remainingTypes})`}
        </button>
      ) : null}

      <div role="status" aria-live="polite" className="mt-3 text-xs leading-5">
        {selectedType && selectedCategory && fieldCount > 0 ? (
          <p className="rounded-md border border-border bg-muted/60 px-3 py-2 text-foreground">
            <span className="font-semibold">
              {ar
                ? `${fieldCount} حقل جاهز لـ${selectedType.labelAr}: `
                : `${fieldCount} ${productTypeInSentence(selectedType)} fields ready: `}
            </span>
            {preview.join(ar ? "، " : ", ")}
            {fieldCount > preview.length ? "…" : ""}
            <span className="text-muted-foreground">
              {" "}
              · {ar ? "الفئة" : "Category"}: {selectedCategory.name}
              {selectedCategory.active === false
                ? ar
                  ? " (مخفية عن المتجر)"
                  : " (hidden from storefront)"
                : ""}
            </span>
          </p>
        ) : selectedType && selectedCategory ? (
          <p className="text-muted-foreground">
            {ar
              ? `${selectedType.labelAr}: حدّد الخدمة أو الاشتراك من الاسم والوصف والسعر.`
              : `${selectedType.label}: define the exact service or subscription using its name, description and price.`}
            <span className="text-muted-foreground">
              {" "}
              · {ar ? "الفئة" : "Category"}: {selectedCategory.name}
              {selectedCategory.active === false
                ? ar ? " (مخفية عن المتجر)" : " (hidden from storefront)"
                : ""}
            </span>
          </p>
        ) : selectedCategory && !selectedType ? (
          <p className="text-muted-foreground">
            {ar
              ? `الفئة «${selectedCategory.name}» مش مربوطة بنوع جاهز، فالحقول العامة ظاهرة تحت.`
              : `“${selectedCategory.name}” is not linked to a ready-made type, so the general fields are shown below.`}
          </p>
        ) : !selectedCategory ? (
          <p className="text-muted-foreground">
            {ar
              ? "ما لقيت النوع؟ كمّل عادي واختار الفئة من تحت."
              : "Not listed? Carry on and choose the category below."}
          </p>
        ) : null}
      </div>
    </section>
  );
}
