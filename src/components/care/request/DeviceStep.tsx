import { Input } from "@/components/ui/input";
import type { CareFieldDefinition } from "@/lib/care/fields";
import type { CareRequestDraft } from "@/lib/care/request";
import type { CareCatalog } from "@/lib/care/types";

import { useCareCopy } from "../useCareCopy";
import { CareFieldControl } from "./CareFieldControl";
import { FieldShell } from "./FieldShell";
import { describedBy, problemText, selectClass, type Problems } from "./shared";

type Device = CareRequestDraft["device"];

/** The chain of categories from a root to `id` (at most 20 levels). */
function categoryPath(catalog: CareCatalog, id: string): string[] {
  const byId = new Map(catalog.categories.map((item) => [item.id, item]));
  const path: string[] = [];
  let current = byId.get(id);
  for (let depth = 0; current && depth < 20; depth += 1) {
    path.unshift(current.id);
    current = current.parent_id ? byId.get(current.parent_id) : undefined;
  }
  return path;
}

export function DeviceStep({
  catalog,
  device,
  fields,
  identifiers,
  problems,
  onChange,
}: {
  catalog: CareCatalog;
  device: Device;
  fields: CareFieldDefinition[];
  identifiers: { imei_policy: string; serial_policy: string } | null;
  problems: Problems;
  onChange: (change: (device: Device) => Device) => void;
}) {
  const { copy, ar } = useCareCopy();
  const name = (item: { name_en: string; name_ar: string }) => (ar ? item.name_ar : item.name_en);
  const error = (field: string) =>
    problems[field] ? problemText(copy, field, problems[field]) : undefined;

  const path = device.categoryId ? categoryPath(catalog, device.categoryId) : [];
  const levels: { parent: string | null; selected: string }[] = [
    { parent: null, selected: path[0] ?? "" },
  ];
  for (let index = 0; index < path.length; index += 1) {
    const hasChildren = catalog.categories.some((item) => item.parent_id === path[index]);
    if (!hasChildren) break;
    levels.push({ parent: path[index], selected: path[index + 1] ?? "" });
  }

  const chooseCategory = (level: number, id: string) =>
    onChange((current) => ({
      ...current,
      categoryId: id || (level > 0 ? path[level - 1] : ""),
      deviceTypeId: "",
      modelId: "",
      attributes: {},
    }));

  const types = catalog.types.filter((type) => type.category_id === device.categoryId);
  const models = catalog.models.filter(
    (model) =>
      model.brand_id === device.brandId &&
      (!device.deviceTypeId ||
        !model.device_type_id ||
        model.device_type_id === device.deviceTypeId),
  );
  const nameNeeded = !device.modelId;
  const showSerial = identifiers && identifiers.serial_policy !== "hidden";
  const showImei = identifiers && identifiers.imei_policy !== "hidden";

  return (
    <div className="grid gap-5">
      {levels.map((level, index) => {
        const field = index === 0 ? "device.categoryId" : `device.categoryId.${index}`;
        const options = catalog.categories.filter((item) => item.parent_id === level.parent);
        return (
          <FieldShell
            key={field}
            field={field}
            label={index === 0 ? copy["request.category"] : copy["request.subcategory"]}
            optionalLabel={index === 0 ? undefined : copy["request.optional"]}
            error={index === 0 ? error("device.categoryId") : undefined}
          >
            <select
              {...describedBy(field, index === 0 ? error("device.categoryId") : undefined)}
              className={selectClass}
              value={level.selected}
              onChange={(event) => chooseCategory(index, event.target.value)}
            >
              <option value="">{copy["request.choose"]}</option>
              {options.map((item) => (
                <option key={item.id} value={item.id}>
                  {name(item)}
                </option>
              ))}
            </select>
          </FieldShell>
        );
      })}

      {types.length ? (
        <FieldShell
          field="device.deviceTypeId"
          label={copy["request.deviceType"]}
          optionalLabel={copy["request.optional"]}
          error={error("device.deviceTypeId")}
        >
          <select
            {...describedBy("device.deviceTypeId", error("device.deviceTypeId"))}
            className={selectClass}
            value={device.deviceTypeId}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                deviceTypeId: event.target.value,
                modelId: "",
                serialNumber: "",
                imei: "",
                attributes: {},
              }))
            }
          >
            <option value="">{copy["request.choose"]}</option>
            {types.map((type) => (
              <option key={type.id} value={type.id}>
                {name(type)}
              </option>
            ))}
          </select>
        </FieldShell>
      ) : null}

      {device.categoryId && catalog.brands.length ? (
        <div className="grid gap-5 sm:grid-cols-2">
          <FieldShell
            field="device.brandId"
            label={copy["request.brand"]}
            optionalLabel={copy["request.optional"]}
            error={error("device.brandId")}
          >
            <select
              {...describedBy("device.brandId", error("device.brandId"))}
              className={selectClass}
              value={device.brandId}
              onChange={(event) =>
                onChange((current) => ({ ...current, brandId: event.target.value, modelId: "" }))
              }
            >
              <option value="">{copy["request.brandOther"]}</option>
              {catalog.brands.map((brand) => (
                <option key={brand.id} value={brand.id}>
                  {brand.name}
                </option>
              ))}
            </select>
          </FieldShell>
          {device.brandId && models.length ? (
            <FieldShell
              field="device.modelId"
              label={copy["request.model"]}
              optionalLabel={copy["request.optional"]}
              error={error("device.modelId")}
            >
              <select
                {...describedBy("device.modelId", error("device.modelId"))}
                className={selectClass}
                value={device.modelId}
                onChange={(event) =>
                  onChange((current) => ({ ...current, modelId: event.target.value }))
                }
              >
                <option value="">{copy["request.modelNotListed"]}</option>
                {models.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name}
                  </option>
                ))}
              </select>
            </FieldShell>
          ) : null}
        </div>
      ) : null}

      {device.categoryId && nameNeeded ? (
        <FieldShell
          field="device.customName"
          label={copy["request.customName"]}
          optionalLabel={device.deviceTypeId ? copy["request.optional"] : undefined}
          hint={copy["request.customNameHint"]}
          error={error("device.customName")}
        >
          <Input
            {...describedBy(
              "device.customName",
              error("device.customName"),
              copy["request.customNameHint"],
            )}
            dir="auto"
            className="h-11"
            autoComplete="off"
            value={device.customName}
            onChange={(event) =>
              onChange((current) => ({ ...current, customName: event.target.value }))
            }
          />
        </FieldShell>
      ) : null}

      {showSerial || showImei ? (
        <div className="grid gap-5 sm:grid-cols-2">
          {showSerial ? (
            <FieldShell
              field="device.serialNumber"
              label={copy["request.serial"]}
              optionalLabel={
                identifiers?.serial_policy === "required" ? undefined : copy["request.optional"]
              }
              error={error("device.serialNumber")}
            >
              <Input
                {...describedBy("device.serialNumber", error("device.serialNumber"))}
                dir="ltr"
                className="h-11 font-mono"
                autoComplete="off"
                spellCheck={false}
                value={device.serialNumber}
                onChange={(event) =>
                  onChange((current) => ({ ...current, serialNumber: event.target.value }))
                }
              />
            </FieldShell>
          ) : null}
          {showImei ? (
            <FieldShell
              field="device.imei"
              label={copy["request.imei"]}
              optionalLabel={
                identifiers?.imei_policy === "required" ? undefined : copy["request.optional"]
              }
              error={error("device.imei")}
            >
              <Input
                {...describedBy("device.imei", error("device.imei"))}
                dir="ltr"
                inputMode="numeric"
                className="h-11 font-mono"
                autoComplete="off"
                value={device.imei}
                onChange={(event) =>
                  onChange((current) => ({ ...current, imei: event.target.value }))
                }
              />
            </FieldShell>
          ) : null}
        </div>
      ) : null}

      {fields.map((field) => (
        <CareFieldControl
          key={field.id}
          field={field}
          value={device.attributes[field.key]}
          errorCode={problems[`attributes.${field.key}`]}
          onChange={(value) =>
            onChange((current) => {
              const attributes = { ...current.attributes };
              if (value === undefined) delete attributes[field.key];
              else attributes[field.key] = value;
              return { ...current, attributes };
            })
          }
        />
      ))}
    </div>
  );
}
