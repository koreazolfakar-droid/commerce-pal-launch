import { useId, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  Backpack,
  BatteryCharging,
  Check,
  ChevronDown,
  Cable,
  Camera,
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
  productTypeForProduct,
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

const HARDWARE_TYPES = PRODUCT_TYPES.filter((type) => !isServiceType(type));
/** Digital services sit in their own labelled group. */
const SERVICE_TYPES = PRODUCT_TYPES.filter((type) => isServiceType(type));

/**
 * "Product type": one list of every type. Picking one selects (or creates) its
 * category, so the editor shows only the fields that fit that kind of product.
 */
export function ProductTypePicker({
  ar,
  categories,
  selectedCategoryId,
  selectedProductType,
  busyTypeId,
  disabled,
  locked = false,
  onPick,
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
  /** A saved product keeps its type; its category field still changes it. */
  locked?: boolean;
  onPick: (type: ProductTypeProfile) => void;
  /** Turns the selected hidden category on. Omitted: the warning only explains. */
  onShowCategory?: () => void;
  showingCategory?: boolean;
}) {
  const selectId = useId();
  const selectedCategory =
    categories.find((category) => category.id === selectedCategoryId) ?? null;
  const selectedType = productTypeForProduct(selectedCategory, selectedProductType);
  const selectedService = isServiceType(selectedType);
  const name = (type: ProductTypeProfile) => (ar ? type.labelAr : type.label);
  const [open, setOpen] = useState(false);
  const isNew = (type: ProductTypeProfile) => !categoryForProductType(type.id, categories);
  const tile = (type: ProductTypeProfile) => {
    const selected = selectedType?.id === type.id;
    return (
      <button
        key={type.id}
        type="button"
        role="radio"
        aria-checked={selected}
        data-type-id={type.id}
        className={`dashboard-type-tile${selected ? " is-selected" : ""}`}
        onClick={() => {
          setOpen(false);
          if (!selected) onPick(type);
        }}
      >
        <ProductTypeIcon name={type.icon} className="dashboard-type-tile-icon" />
        <span className="line-clamp-2">{name(type)}</span>
        {isNew(type) ? (
          <span className="pf-type-tile-new">{ar ? "فئة جديدة" : "New category"}</span>
        ) : null}
        {selected ? <Check className="dashboard-type-tile-check" aria-hidden="true" /> : null}
      </button>
    );
  };
  const hidden = selectedCategory?.active === false;

  return (
    <>
      <div id="product-type-picker" className="pf-type-field" data-testid="product-type-picker">
        <label htmlFor={selectId}>{ar ? "نوع المنتج" : "Product type"}</label>
        <div className="pf-type-control">
          {busyTypeId ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <ProductTypeIcon name={selectedType?.icon ?? "Package"} className="size-4" />
          )}
          <button
            type="button"
            id={selectId}
            data-testid="product-type-select"
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled || locked || Boolean(busyTypeId)}
            aria-busy={Boolean(busyTypeId)}
            title={locked ? (ar ? "بيتغيّر من خانة الفئة." : "Change it from the category field.") : undefined}
            onClick={() => setOpen(true)}
          >
            <span className="truncate">
              {selectedType
                ? name(selectedType)
                : selectedCategory
                  ? ar ? "منتج عام" : "General"
                  : ar ? "اختار النوع" : "Choose a type"}
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        </div>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          dir={ar ? "rtl" : "ltr"}
          className="dashboard-theme-scope pf-type-dialog"
          data-testid="product-type-dialog"
        >
          <DialogTitle className="pf-type-dialog-title">{ar ? "شو عم تضيف؟" : "What are you adding?"}</DialogTitle>
          <DialogDescription className="pf-type-dialog-hint">
            {ar
              ? "اختار النوع، والصفحة بتجهّزلك الحقول اللي بتناسبه بس."
              : "Pick a type and the editor shows only the fields that fit it."}
          </DialogDescription>
          <div className="pf-type-dialog-body">
            <h3 className="pf-type-dialog-group">{ar ? "منتجات" : "Products"}</h3>
            <div role="radiogroup" aria-label={ar ? "منتجات" : "Products"} className="dashboard-type-grid">
              {HARDWARE_TYPES.map(tile)}
            </div>
            <h3 className="pf-type-dialog-group">{ar ? "خدمات رقمية" : "Digital services"}</h3>
            <p className="pf-type-dialog-hint">
              {ar
                ? "رصيد، باقات، اشتراكات وبطاقات هدايا. ما بتحتاج مواصفات ولا IMEI."
                : "Credit, bundles, subscriptions and gift cards. No specifications or IMEI needed."}
            </p>
            <div role="radiogroup" aria-label={ar ? "خدمات رقمية" : "Digital services"} className="dashboard-type-grid">
              {SERVICE_TYPES.map(tile)}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {selectedType && selectedCategory && selectedService && !locked ? (
        <p role="status" className="pf-type-note" data-testid="product-type-service-hint">
          {ar
            ? "اكتب الباقة أو المبلغ بالضبط بالاسم، وحطّ السعر. ما في حقول مواصفات."
            : "Name the exact plan or amount and set its price. No specification fields are needed."}
        </p>
      ) : null}
        {selectedCategory && hidden ? (
          <div
            role="note"
            data-testid="product-type-hidden-category"
            className="pf-type-note flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-900 dark:text-amber-200 sm:flex-row sm:items-center sm:justify-between"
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
    </>
  );
}
