import { useState } from "react";
import {
  Backpack,
  BatteryCharging,
  Cable,
  Camera,
  Check,
  ChevronDown,
  Disc3,
  Gamepad2,
  Gift,
  Headphones,
  Keyboard,
  Laptop,
  Loader2,
  MemoryStick,
  Monitor,
  MonitorPlay,
  Package,
  PlugZap,
  Projector,
  RadioTower,
  Router,
  Shapes,
  Signal,
  Smartphone,
  Sparkles,
  Speaker,
  Tablet,
  Tv,
  Watch,
  Weight,
  Wifi,
  Wind,
  type LucideIcon,
} from "lucide-react";
import {
  PRODUCT_TYPES,
  categoryForProductType,
  isServiceType,
  productTypeFieldPreview,
  productTypeForProduct,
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
  Backpack,
  BatteryCharging,
  Cable,
  Camera,
  Disc3,
  Gamepad2,
  Gift,
  Headphones,
  Keyboard,
  Laptop,
  MemoryStick,
  Monitor,
  MonitorPlay,
  PlugZap,
  Projector,
  RadioTower,
  Router,
  Shapes,
  Signal,
  Smartphone,
  Speaker,
  Tablet,
  Tv,
  Watch,
  Weight,
  Wifi,
  Wind,
};

/** Line icon for a product type; unknown names fall back to a box. */
export function ProductTypeIcon({ name, className }: { name: string; className?: string }) {
  const Icon = TYPE_ICONS[name] ?? Package;
  return <Icon className={className} strokeWidth={1.6} aria-hidden="true" />;
}

/** Physical types shown before "More product types"; the rest stay one tap away. */
const PRIMARY_COUNT = 8;
const HARDWARE_TYPES = PRODUCT_TYPES.filter((type) => !isServiceType(type));
/** Digital services always show in their own group, so they never hide behind "More". */
const SERVICE_TYPES = PRODUCT_TYPES.filter((type) => isServiceType(type));

/**
 * "What are you adding?" — the first step of a new product. Picking a type
 * selects (or creates) its category so the editor shows only the fields that
 * fit that kind of product.
 */
export function ProductTypePicker({
  ar,
  categories,
  selectedCategoryId,
  selectedProductType,
  busyTypeId,
  disabled,
  onPick,
  onFillWithAi,
  onShowCategory,
  showingCategory = false,
}: {
  ar: boolean;
  categories: readonly PickerCategory[];
  selectedCategoryId: string;
  /** The product type text on the form; it tells services apart in a shared telecom category. */
  selectedProductType: string;
  busyTypeId: string | null;
  disabled: boolean;
  onPick: (type: ProductTypeProfile) => void;
  onFillWithAi: () => void;
  /** Turns the selected hidden category on. Omitted: the warning only explains. */
  onShowCategory?: () => void;
  showingCategory?: boolean;
}) {
  const selectedCategory =
    categories.find((category) => category.id === selectedCategoryId) ?? null;
  const selectedType = productTypeForProduct(selectedCategory, selectedProductType);
  const selectedService = isServiceType(selectedType);
  const selectedHardwareIndex = selectedType
    ? HARDWARE_TYPES.findIndex((type) => type.id === selectedType.id)
    : -1;
  const [showAll, setShowAll] = useState(false);
  // Once a type is picked the grid folds into one line, so the form starts
  // right under it; "Change" opens the grid again.
  const [changing, setChanging] = useState(false);
  const [showServices, setShowServices] = useState(false);
  const collapsed = Boolean(selectedType && selectedCategory) && !changing;
  const servicesOpen = showServices || selectedService;
  // A selected type beyond the first row stays visible without a tap.
  const expanded = showAll || selectedHardwareIndex >= PRIMARY_COUNT;
  const visibleHardware = expanded ? HARDWARE_TYPES : HARDWARE_TYPES.slice(0, PRIMARY_COUNT);
  const remainingTypes = HARDWARE_TYPES.length - PRIMARY_COUNT;
  const fieldCount = selectedCategory
    ? selectedCategory.specTemplate.sections.reduce(
        (total, section) => total + section.fields.length,
        0,
      )
    : 0;
  const preview = selectedCategory
    ? productTypeFieldPreview(selectedCategory.specTemplate, ar, 4)
    : [];

  const renderTile = (type: ProductTypeProfile) => {
    const pressed = selectedType?.id === type.id;
    const isNew = !categoryForProductType(type.id, categories);
    const busy = busyTypeId === type.id;
    return (
      <button
        key={type.id}
        type="button"
        aria-pressed={pressed}
        disabled={disabled || Boolean(busyTypeId)}
        onClick={() => {
          setChanging(false);
          onPick(type);
        }}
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
  };

  return (
    <section
      id="product-type-picker"
      className="dashboard-product-type-picker mb-5 rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-5"
      aria-labelledby="product-type-title"
      data-testid="product-type-picker"
    >
      {collapsed && selectedType ? (
        <div className="dashboard-type-summary" data-testid="product-type-summary">
          <span className="dashboard-type-summary-icon" aria-hidden="true">
            <ProductTypeIcon name={selectedType.icon} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="product-type-title" className="text-sm font-semibold text-foreground">
              {ar ? `عم تضيف: ${selectedType.labelAr}` : `Adding: ${selectedType.label}`}
            </h2>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {ar ? "الفئة" : "Category"}: {selectedCategory?.name}
              {fieldCount > 0
                ? ar ? ` · ${fieldCount} حقل مواصفات` : ` · ${fieldCount} specification fields`
                : ""}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onFillWithAi}
              disabled={disabled}
              aria-label={ar ? "عبّي من اسم الموديل" : "Fill from model name"}
              className="dashboard-button inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 text-xs font-semibold text-foreground disabled:opacity-60"
            >
              <Sparkles className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="hidden sm:inline">{ar ? "عبّي من اسم الموديل" : "Fill from model name"}</span>
            </button>
            <button
              type="button"
              onClick={() => setChanging(true)}
              disabled={disabled}
              aria-controls="product-type-options"
              aria-expanded={false}
              className="dashboard-button inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground disabled:opacity-60"
            >
              {ar ? "غيّر" : "Change"}
            </button>
          </div>
        </div>
      ) : (
      <>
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
        {visibleHardware.map(renderTile)}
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

      <div className="mt-4 border-t border-border pt-3">
        <button
          type="button"
          onClick={() => setShowServices((open) => !open)}
          aria-expanded={servicesOpen}
          aria-controls="product-service-options"
          disabled={selectedService}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-lg text-start"
        >
          <h3 id="product-service-title" className="text-sm font-semibold text-foreground">
            {ar ? "خدمات رقمية" : "Digital services"}
            <span className="ms-1 font-normal text-muted-foreground">({SERVICE_TYPES.length})</span>
          </h3>
          {selectedService ? null : (
            <ChevronDown
              className={`size-4 shrink-0 text-muted-foreground transition-transform ${servicesOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          )}
        </button>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
          {ar
            ? "رصيد، باقات، اشتراكات وبطاقات هدايا. ما بتحتاج مواصفات ولا IMEI."
            : "Credit, bundles, subscriptions and gift cards. No specifications or IMEI needed."}
        </p>
        <div
          role="group"
          aria-labelledby="product-service-title"
          id="product-service-options"
          className="dashboard-type-grid dashboard-service-grid"
          hidden={!servicesOpen}
        >
          {SERVICE_TYPES.map(renderTile)}
        </div>
      </div>

      </>
      )}

      <div role="status" aria-live="polite" className={collapsed ? "text-xs leading-5" : "mt-3 text-xs leading-5"}>
        {collapsed ? null : selectedType && selectedCategory && fieldCount > 0 ? (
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
            </span>
          </p>
        ) : selectedType && selectedCategory && selectedService ? (
          <p
            className="rounded-md border border-border bg-muted/60 px-3 py-2 text-foreground"
            data-testid="product-type-service-hint"
          >
            <span className="font-semibold">
              {ar ? `${selectedType.labelAr}: ` : `${selectedType.label}: `}
            </span>
            {ar
              ? "اكتب الباقة أو المبلغ بالضبط بالاسم، وحطّ السعر. ما في حقول مواصفات."
              : "name the exact plan or amount and set its price. No specification fields are needed."}
            <span className="text-muted-foreground">
              {" "}
              · {ar ? "الفئة" : "Category"}: {selectedCategory.name}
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
        {selectedCategory && selectedCategory.active === false ? (
          <div
            role="note"
            data-testid="product-type-hidden-category"
            className="mt-2 flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-900 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
          >
            <p>
              <span className="font-semibold">
                {ar
                  ? `فئة «${selectedCategory.name}» مخفية عن المتجر. `
                  : `The “${selectedCategory.name}” category is hidden from the store. `}
              </span>
              {ar
                ? "المنتج بيطلع بالبحث وبكل المنتجات، بس ما بيطلع بقائمة الفئات ولا بصفحة الفئة."
                : "The product still shows in search and All products, but not in the category menu or the category's page."}
            </p>
            {onShowCategory ? (
              <button
                type="button"
                onClick={onShowCategory}
                disabled={disabled || showingCategory}
                aria-busy={showingCategory}
                className="dashboard-button inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-amber-500/50 bg-card px-3 text-xs font-semibold text-foreground disabled:opacity-60"
              >
                {showingCategory ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
                {ar ? "أظهر الفئة بالمتجر" : "Show it in the store"}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
