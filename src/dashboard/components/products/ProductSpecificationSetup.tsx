import { Loader2, Plus } from "lucide-react";

import { ProductTypeIcon } from "@/dashboard/components/products/ProductTypePicker";

import {
  isServiceType,
  productTypeFieldPreview,
  productTypeTemplate,
  productTypeInSentence,
  type ProductTypeProfile,
} from "@/dashboard/lib/productTypes";
import { specificationKeys } from "@/lib/productSpecifications";

/**
 * Shown in the specifications panel while the selected category has no fields.
 * Instead of a dead end it offers the ready-made fields of the product type.
 */
export default function ProductSpecificationSetup({
  ar,
  categoryName,
  productType,
  busy,
  disabled,
  onPrepare,
}: {
  ar: boolean;
  categoryName: string | null;
  productType: ProductTypeProfile | null;
  busy: boolean;
  disabled: boolean;
  onPrepare: (type: ProductTypeProfile) => void;
}) {
  const template = productType ? productTypeTemplate(productType.id) : null;
  const fieldCount = template ? specificationKeys(template).length : 0;

  if (!categoryName) {
    return (
      <div
        className="dashboard-spec-setup"
        data-testid="product-spec-setup"
        data-state="no-category"
      >
        <p className="text-sm font-semibold text-foreground">
          {ar ? "اختار نوع المنتج لتطلع حقوله" : "Choose what you are adding to get its fields"}
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {ar
            ? "كل نوع إله حقوله: السماعات بتاخد البلوتوث والبطارية، التلفزيون الشاشة والدقة، والميزان الحمولة والدقّة."
            : "Each type has its own fields: headphones get Bluetooth and battery, TVs get screen and resolution, scales get capacity and precision."}
        </p>
        <a
          href="#product-type-picker"
          className="mt-3 inline-flex text-sm font-semibold text-primary hover:underline"
        >
          {ar ? "اختار النوع ↑" : "Choose the type ↑"}
        </a>
      </div>
    );
  }

  if (productType && isServiceType(productType)) {
    // Recharge, bundles, subscriptions and gift cards need no specification
    // fields, so this is a confirmation rather than a missing setup step.
    const label = ar ? productType.labelAr : productType.label;
    return (
      <div className="dashboard-spec-setup" data-testid="product-spec-setup" data-state="service">
        <p className="text-sm font-semibold text-foreground">
          <ProductTypeIcon name={productType.icon} className="me-1.5 inline size-4 align-[-3px] text-muted-foreground" />
          {ar ? `ما في حاجة لحقول مواصفات لـ${label}` : `${label} needs no specification fields`}
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {ar
            ? "اكتب الباقة أو المبلغ بالضبط باسم المنتج، وحطّ السعر. لأي تفصيل زيادة استعمل «مواصفات مخصصة» تحت."
            : "Put the exact plan or amount in the product name and set its price. Use Custom specifications below for any extra detail."}
        </p>
      </div>
    );
  }

  if (productType && template && fieldCount) {
    const label = ar ? productType.labelAr : productType.label;
    return (
      <div className="dashboard-spec-setup" data-testid="product-spec-setup" data-state="ready">
        <p className="text-sm font-semibold text-foreground">
          <ProductTypeIcon name={productType.icon} className="me-1.5 inline size-4 align-[-3px] text-muted-foreground" />
          {ar
            ? `فئة «${categoryName}» ما فيها حقول بعد`
            : `“${categoryName}” has no specification fields yet`}
        </p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {ar
            ? `حقول ${label} الجاهزة: `
            : `Ready-made ${productTypeInSentence(productType)} fields: `}
          {productTypeFieldPreview(template, ar, 5).join(ar ? "، " : ", ")}…
        </p>
        <button
          type="button"
          className="dashboard-spec-setup-button"
          disabled={disabled || busy}
          onClick={() => onPrepare(productType)}
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Plus className="size-4" aria-hidden="true" />
          )}
          {ar
            ? `جهّز ${fieldCount} حقل لـ${label}`
            : `Add ${fieldCount} ${productTypeInSentence(productType)} fields`}
        </button>
        <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
          {ar
            ? "بتنضاف للفئة كلها، وبتقدر تعدّلها بعدين من صفحة الفئات."
            : "They are added to the whole category; you can edit them later in Categories."}
        </p>
      </div>
    );
  }

  return (
    <div className="dashboard-spec-setup" data-testid="product-spec-setup" data-state="manual">
      <p className="text-sm font-semibold text-foreground">
        {ar
          ? `فئة «${categoryName}» ما فيها حقول مواصفات`
          : `“${categoryName}” has no specification fields`}
      </p>
      <p className="mt-1 text-xs leading-5 text-muted-foreground">
        {ar
          ? "ضيف حقولها من صفحة الفئات، أو استعمل «مواصفات مخصصة» تحت لهالمنتج بس."
          : "Add its fields in Categories, or use Custom specifications below for this product only."}
      </p>
      <a
        href="/dashboard/categories"
        className="mt-3 inline-flex text-sm font-semibold text-primary hover:underline"
      >
        {ar ? "فتح الفئات" : "Open Categories"}
      </a>
    </div>
  );
}
