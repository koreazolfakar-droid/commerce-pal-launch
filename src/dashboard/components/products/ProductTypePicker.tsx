import { useState } from "react";
import { Check, ChevronDown, Loader2, Sparkles } from "lucide-react";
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
  const expanded = showAll || selectedIndex >= PRIMARY_COUNT;
  const visible = expanded ? PRODUCT_TYPES : PRODUCT_TYPES.slice(0, PRIMARY_COUNT);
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
          <Sparkles className="size-4 text-primary" aria-hidden="true" />
          {ar ? "عبّي من اسم الموديل" : "Fill from model name"}
        </button>
      </div>

      <div
        role="group"
        aria-labelledby="product-type-title"
        id="product-type-options"
        className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-5 lg:grid-cols-8"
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
              className={`relative flex min-h-[4.5rem] flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 text-center text-[11px] font-semibold leading-tight transition-colors disabled:cursor-wait sm:text-xs ${
                pressed
                  ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary"
                  : "border-border bg-background text-foreground hover:border-primary/50 hover:bg-muted"
              }`}
            >
              <span className="text-xl leading-none" aria-hidden="true">
                {busy ? <Loader2 className="size-5 animate-spin text-primary" /> : type.icon}
              </span>
              <span className="line-clamp-2">{ar ? type.labelAr : type.label}</span>
              {pressed ? (
                <Check
                  className="absolute end-1.5 top-1.5 size-3.5 text-primary"
                  aria-hidden="true"
                />
              ) : isNew ? (
                <span className="absolute end-1 top-1 rounded bg-muted px-1 text-[9px] font-semibold text-muted-foreground">
                  {ar ? "جديد" : "New"}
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
            ? `أنواع تانية (${PRODUCT_TYPES.length - PRIMARY_COUNT}): تلفزيون، ميزان، لابتوب…`
            : `More types (${PRODUCT_TYPES.length - PRIMARY_COUNT}): TV, scale, laptop…`}
        </button>
      ) : null}

      <div role="status" aria-live="polite" className="mt-3 text-xs leading-5">
        {selectedType && selectedCategory && fieldCount > 0 ? (
          <p className="rounded-lg bg-success/10 px-3 py-2 text-foreground">
            <span className="font-semibold">
              {ar
                ? `✓ ${fieldCount} حقل جاهز لـ${selectedType.labelAr}: `
                : `✓ ${fieldCount} ${productTypeInSentence(selectedType)} fields ready: `}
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
