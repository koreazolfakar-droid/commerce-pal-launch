import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { CareCopyKey } from "@/lib/care/copy";
import { careFieldOptionValues, type CareFieldDefinition } from "@/lib/care/fields";
import type { CareRequestDraft, CareRequestStep } from "@/lib/care/request";
import type { CareCatalog } from "@/lib/care/types";

import { useCareCopy } from "../useCareCopy";

function Section({
  title,
  onEdit,
  rows,
}: {
  title: string;
  onEdit: () => void;
  rows: [string, string][];
}) {
  const { copy } = useCareCopy();
  return (
    <section className="rounded-xl border border-border p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} className="h-9">
          {copy["request.edit"]}
          <span className="sr-only"> {title}</span>
        </Button>
      </div>
      <dl className="mt-2 grid gap-2 text-sm">
        {rows
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label} className="grid gap-0.5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-3">
              <dt className="text-muted-foreground">{label}</dt>
              <dd dir="auto" className="min-w-0 whitespace-pre-line break-words">
                {value}
              </dd>
            </div>
          ))}
      </dl>
    </section>
  );
}

export function ReviewStep({
  catalog,
  draft,
  fields,
  termsAccepted,
  onTerms,
  onEdit,
  verification,
}: {
  catalog: CareCatalog;
  draft: CareRequestDraft;
  fields: CareFieldDefinition[];
  termsAccepted: boolean;
  onTerms: (value: boolean) => void;
  onEdit: (step: CareRequestStep) => void;
  verification: ReactNode;
}) {
  const { copy, ar } = useCareCopy();
  const { device, problem, contact } = draft;
  const category = catalog.categories.find((item) => item.id === device.categoryId);
  const type = catalog.types.find((item) => item.id === device.deviceTypeId);
  const brand = catalog.brands.find((item) => item.id === device.brandId);
  const model = catalog.models.find((item) => item.id === device.modelId);
  const name = (item?: { name_en: string; name_ar: string }) =>
    item ? (ar ? item.name_ar : item.name_en) : "";
  const attributeText = (field: CareFieldDefinition) => {
    const value = device.attributes[field.key];
    if (value === undefined || value === null || value === "") return "";
    if (typeof value === "boolean") return value ? copy["request.yes"] : copy["request.no"];
    if (Array.isArray(value)) return value.join(", ");
    if (field.data_type === "select" && !careFieldOptionValues(field).includes(String(value)))
      return "";
    return String(value);
  };

  return (
    <div className="grid gap-4">
      <Section
        title={copy["request.stepDevice"]}
        onEdit={() => onEdit(1)}
        rows={[
          [copy["request.category"], name(category)],
          [copy["request.deviceType"], name(type)],
          [copy["request.brand"], brand?.name ?? ""],
          [copy["request.model"], model?.name ?? ""],
          [copy["request.customName"], device.modelId ? "" : device.customName.trim()],
          [copy["request.serial"], device.serialNumber.trim()],
          [copy["request.imei"], device.imei.trim()],
          ...fields.map(
            (field) =>
              [(ar ? field.label_ar : field.label_en) || field.key, attributeText(field)] as [
                string,
                string,
              ],
          ),
        ]}
      />
      <Section
        title={copy["request.stepProblem"]}
        onEdit={() => onEdit(2)}
        rows={[
          [copy["request.description"], problem.description.trim()],
          [copy["request.symptoms"], problem.symptoms.trim()],
          [copy["request.startedOn"], problem.startedOn],
          [copy["request.note"], draft.customerNote.trim()],
        ]}
      />
      <Section
        title={copy["request.stepContact"]}
        onEdit={() => onEdit(3)}
        rows={[
          [copy["request.name"], contact.name.trim()],
          [copy["request.phone"], contact.phone.trim()],
          [copy["request.email"], contact.email.trim()],
          [
            copy["request.channel"],
            copy[`request.channel.${contact.preferredChannel}` as CareCopyKey] as string,
          ],
        ]}
      />
      <p className="rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">
        {copy["request.dropOff"]}
      </p>
      <div className="grid gap-1.5">
        <label className="flex min-h-11 items-start gap-3 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0 accent-primary"
            checked={termsAccepted}
            onChange={(event) => onTerms(event.target.checked)}
          />
          <span>{copy["request.terms"]}</span>
        </label>
        <a
          href="/terms"
          target="_blank"
          rel="noopener"
          className="ms-8 text-sm text-primary underline-offset-4 hover:underline"
        >
          {copy["request.termsLink"]}
        </a>
      </div>
      {verification}
    </div>
  );
}
