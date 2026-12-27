import type { Dispatch, SetStateAction } from "react";
import type { CatalogDetails } from "@/lib/advancedProduct";
import type { ProductSpecificationTemplate, ProductSpecificationValues } from "@/lib/productSpecifications";
import { MAX_CUSTOM_SPECS, readMeasurement, writeCustomMeasurement, type MeasurementKey } from "@/dashboard/lib/productMeasurements";

/** Simple or variable (calculated), then dimensions and weight, saved as specifications. */
export default function ProductMeasurementsRow({
  ar,
  variantCount,
  template,
  templateKeys,
  specifications,
  customSpecs,
  onSpecificationChange,
  setCatalogDetails,
}: {
  ar: boolean;
  variantCount: number;
  template: ProductSpecificationTemplate;
  templateKeys: ReadonlySet<string>;
  specifications: ProductSpecificationValues;
  customSpecs: CatalogDetails["customSpecs"];
  onSpecificationChange: (key: string, value: string) => void;
  setCatalogDetails: Dispatch<SetStateAction<CatalogDetails>>;
}) {
  const fields: Array<{ key: MeasurementKey; label: string; example: string }> = [
    { key: "dimensions", label: ar ? "الطول × العرض × السماكة" : "L × W × H", example: "147 × 70.6 × 7.2 mm" },
    { key: "weight", label: ar ? "الوزن" : "Item weight", example: "162 g" },
  ];
  return (
    <div className="pf-measurements" data-testid="product-measurements">
      <div className="pf-readout">
        <span>{ar ? "الخيارات" : "Attributes"}</span>
        <output>
          {variantCount > 1
            ? ar ? `متعدد (${variantCount} نسخ)` : `Variable (${variantCount})`
            : ar ? "بسيط" : "Simple"}
        </output>
      </div>
      {fields.map(({ key, label, example }) => {
        const measurement = readMeasurement(key, templateKeys, specifications, customSpecs);
        const inTemplate = templateKeys.has(key) && measurement.customIndex < 0;
        const unit = inTemplate
          ? template.sections.flatMap((section) => section.fields).find((field) => field.key === key)?.unit
          : undefined;
        return (
          <label key={key} className="pf-measurement">
            <span>
              {label}
              {unit ? <bdi dir="ltr"> ({unit})</bdi> : null}
            </span>
            <input
              value={measurement.value}
              dir="ltr"
              maxLength={500}
              disabled={measurement.full}
              title={measurement.full
                ? ar ? `وصلت لحد ${MAX_CUSTOM_SPECS} مواصفة مخصصة` : `All ${MAX_CUSTOM_SPECS} custom specifications are used`
                : undefined}
              placeholder={(ar ? "مثال: " : "e.g. ") + (unit ? example.replace(/\s*[a-z]+$/, "") : example)}
              onChange={(event) => {
                const { value } = event.target;
                if (inTemplate) onSpecificationChange(key, value);
                else setCatalogDetails((current) => ({
                  ...current,
                  customSpecs: writeCustomMeasurement(key, value, current.customSpecs),
                }));
              }}
            />
          </label>
        );
      })}
    </div>
  );
}
