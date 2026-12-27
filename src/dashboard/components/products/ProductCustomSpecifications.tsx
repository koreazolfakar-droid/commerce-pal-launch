import type { Dispatch, SetStateAction } from "react";
import { Plus, X } from "lucide-react";
import type { CatalogDetails } from "@/lib/advancedProduct";

const inputClass =
  "h-11 w-full min-w-0 rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 placeholder:text-muted-foreground/80";

/**
 * The product's own specification rows: any name, any value, shown in the
 * store with the other specifications. For details no category field covers,
 * such as "Camera technology: Leica Summilux".
 */
export function ProductCustomSpecifications({
  ar,
  catalogDetails,
  setCatalogDetails,
  hiddenIndexes = [],
}: {
  ar: boolean;
  catalogDetails: CatalogDetails;
  setCatalogDetails: Dispatch<SetStateAction<CatalogDetails>>;
  /** Rows edited elsewhere on the page (dimensions and weight). */
  hiddenIndexes?: readonly number[];
}) {
  const rows = catalogDetails.customSpecs;
  const update = (index: number, patch: Partial<{ name: string; value: string }>) =>
    setCatalogDetails((current) => ({
      ...current,
      customSpecs: current.customSpecs.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)),
    }));
  return (
    <div className="dashboard-custom-specs space-y-3 border-t border-border p-5" data-testid="product-custom-specs">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{ar ? "مواصفات مخصصة" : "Custom specifications"}</h3>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          {ar
            ? "اكتب أي مواصفة ما إلها خانة فوق، بالاسم والقيمة اللي بدك ياهن. بتبيّن بالمتجر مع باقي المواصفات."
            : "Add anything the fields above don't cover, with any name and value. It shows in the store with the other specifications."}
        </p>
      </div>
      {rows.length > hiddenIndexes.length ? (
        <div className="space-y-2">
          {rows.map((spec, index) => hiddenIndexes.includes(index) ? null : (
            <div key={index} className="dashboard-custom-spec-row">
              <input
                aria-label={(ar ? "اسم المواصفة " : "Specification name ") + (index + 1)}
                value={spec.name}
                maxLength={100}
                dir="auto"
                placeholder={ar ? "الاسم، مثال: تقنية الكاميرا" : "Name, e.g. Camera technology"}
                onChange={(event) => update(index, { name: event.target.value })}
                className={inputClass}
              />
              <input
                aria-label={(ar ? "قيمة المواصفة " : "Specification value ") + (index + 1)}
                value={spec.value}
                maxLength={500}
                dir="auto"
                placeholder={ar ? "القيمة، مثال: Leica Summilux" : "Value, e.g. Leica Summilux"}
                onChange={(event) => update(index, { value: event.target.value })}
                className={inputClass}
              />
              <button
                type="button"
                aria-label={(ar ? "حذف المواصفة " : "Remove specification ") + (spec.name || index + 1)}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() =>
                  setCatalogDetails((current) => ({
                    ...current,
                    customSpecs: current.customSpecs.filter((_, rowIndex) => rowIndex !== index),
                  }))
                }
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
      <button
        type="button"
        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-dashed border-border px-3 text-xs font-semibold text-foreground hover:border-primary hover:bg-primary/5 disabled:opacity-50"
        disabled={rows.length >= 24}
        onClick={() =>
          setCatalogDetails((current) => ({
            ...current,
            customSpecs: [...current.customSpecs, { name: "", value: "" }],
          }))
        }
      >
        <Plus className="size-4" aria-hidden="true" />
        {ar ? "إضافة مواصفة" : "Add specification"}
      </button>
    </div>
  );
}
