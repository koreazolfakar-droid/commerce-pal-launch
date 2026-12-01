import type { Dispatch, SetStateAction } from "react";
import type { CatalogDetails } from "@/lib/advancedProduct";
import { EditorInput } from "@/dashboard/components/products/AdvancedProductFields";

export function ProductCustomSpecifications({
  ar,
  catalogDetails,
  setCatalogDetails,
}: {
  ar: boolean;
  catalogDetails: CatalogDetails;
  setCatalogDetails: Dispatch<SetStateAction<CatalogDetails>>;
}) {
  return (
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
  );
}
