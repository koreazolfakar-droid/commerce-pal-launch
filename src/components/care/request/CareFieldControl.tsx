import { Input } from "@/components/ui/input";
import { careFieldOptionValues, type CareFieldDefinition } from "@/lib/care/fields";

import { useCareCopy } from "../useCareCopy";
import { FieldShell } from "./FieldShell";
import { describedBy, problemText, selectClass } from "./shared";

function optionLabel(field: CareFieldDefinition, value: string, ar: boolean): string {
  const option = (field.options ?? []).find((item) =>
    typeof item === "string" ? item === value : String(item?.value ?? "") === value,
  );
  if (option && typeof option === "object") {
    const label = ar ? option.label_ar : option.label_en;
    if (typeof label === "string" && label.trim()) return label;
  }
  return value;
}

/** One custom field of the device, with the database's own limits. */
export function CareFieldControl({
  field,
  value,
  onChange,
  errorCode,
}: {
  field: CareFieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  errorCode?: string;
}) {
  const { copy, ar } = useCareCopy();
  const key = `attributes.${field.key}`;
  const label = (ar ? field.label_ar : field.label_en) || field.key;
  const error = errorCode ? problemText(copy, key, errorCode, field.max_length ?? 500) : undefined;
  const aria = describedBy(key, error);
  const optional = field.is_required ? undefined : copy["request.optional"];

  if (field.data_type === "multiselect") {
    const selected = Array.isArray(value) ? (value as string[]) : [];
    return (
      <fieldset
        className="grid gap-2"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${aria.id}-error` : undefined}
      >
        <legend className="mb-1 flex flex-wrap items-baseline gap-x-1.5 text-sm font-medium">
          <span>{label}</span>
          {optional ? (
            <span className="text-xs font-normal text-muted-foreground">({optional})</span>
          ) : null}
        </legend>
        {careFieldOptionValues(field).map((option, index) => (
          <label key={option} className="flex min-h-11 items-center gap-3 text-sm">
            <input
              type="checkbox"
              id={index === 0 ? aria.id : undefined}
              className="h-5 w-5 accent-primary"
              checked={selected.includes(option)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...selected, option]
                    : selected.filter((item) => item !== option),
                )
              }
            />
            {optionLabel(field, option, ar)}
          </label>
        ))}
        {error ? (
          <p id={`${aria.id}-error`} className="text-[13px] text-destructive">
            {error}
          </p>
        ) : null}
      </fieldset>
    );
  }

  let control;
  if (field.data_type === "select" || field.data_type === "boolean") {
    const options =
      field.data_type === "boolean"
        ? [
            { value: "true", label: copy["request.yes"] },
            { value: "false", label: copy["request.no"] },
          ]
        : careFieldOptionValues(field).map((option) => ({
            value: option,
            label: optionLabel(field, option, ar),
          }));
    control = (
      <select
        {...aria}
        className={selectClass}
        value={value === undefined || value === null ? "" : String(value)}
        onChange={(event) => {
          const raw = event.target.value;
          if (!raw) onChange(undefined);
          else onChange(field.data_type === "boolean" ? raw === "true" : raw);
        }}
      >
        <option value="">{copy["request.choose"]}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  } else if (field.data_type === "number" || field.data_type === "integer") {
    control = (
      <Input
        {...aria}
        type="number"
        inputMode={field.data_type === "integer" ? "numeric" : "decimal"}
        dir="ltr"
        className="h-11"
        min={field.min_value ?? undefined}
        max={field.max_value ?? undefined}
        step={field.data_type === "integer" ? 1 : "any"}
        value={typeof value === "number" ? String(value) : ""}
        onChange={(event) => {
          const raw = event.target.value.trim();
          onChange(raw === "" ? undefined : Number(raw));
        }}
      />
    );
  } else if (field.data_type === "date") {
    control = (
      <Input
        {...aria}
        type="date"
        className="h-11"
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value || undefined)}
      />
    );
  } else {
    control = (
      <Input
        {...aria}
        className="h-11"
        maxLength={(field.max_length ?? 500) * 2}
        value={typeof value === "string" ? value : ""}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }

  return (
    <FieldShell field={key} label={label} optionalLabel={optional} error={error}>
      {control}
    </FieldShell>
  );
}
