import { useId } from "react";

import { useCareText } from "@/dashboard/care/useCareText";
import type { CareFieldDefinition, CareFieldOption } from "@/dashboard/data/care";

export const careInputClass = "cr-input";

function optionValue(option: CareFieldOption) {
  return typeof option === "string" ? option : option.value;
}

function optionLabel(option: CareFieldOption, lang: "en" | "ar") {
  if (typeof option === "string") return option;
  return (lang === "ar" ? option.label_ar : option.label_en) || option.value;
}

/** One custom device field, rendered by its data type with the server's limits. */
export function CareFieldInput({
  field,
  value,
  onChange,
  error,
}: {
  field: CareFieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
}) {
  const { t, lang } = useCareText();
  const id = useId();
  const errorId = `${id}-error`;
  const label = lang === "ar" ? field.label_ar : field.label_en;
  const invalid = Boolean(error);
  const described = invalid ? errorId : undefined;
  const heading = (
    <>
      {label}
      {field.is_required ? (
        <span className="cr-required" aria-hidden="true">
          {" "}
          *
        </span>
      ) : null}
    </>
  );

  let control;
  switch (field.data_type) {
    case "number":
    case "integer":
      control = (
        <input
          id={id}
          type="number"
          inputMode={field.data_type === "integer" ? "numeric" : "decimal"}
          step={field.data_type === "integer" ? 1 : "any"}
          min={field.min_value ?? undefined}
          max={field.max_value ?? undefined}
          value={typeof value === "number" ? value : ""}
          onChange={(event) => {
            const next = event.target.value;
            onChange(next === "" || Number.isNaN(Number(next)) ? undefined : Number(next));
          }}
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
          dir="ltr"
        />
      );
      break;
    case "boolean":
      control = (
        <select
          id={id}
          value={value === true ? "true" : value === false ? "false" : ""}
          onChange={(event) =>
            onChange(event.target.value === "" ? undefined : event.target.value === "true")
          }
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
        >
          <option value="">{t("Select…")}</option>
          <option value="true">{t("Yes")}</option>
          <option value="false">{t("No")}</option>
        </select>
      );
      break;
    case "date":
      control = (
        <input
          id={id}
          type="date"
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value || undefined)}
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
        />
      );
      break;
    case "select":
      control = (
        <select
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value || undefined)}
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
        >
          <option value="">{t("Select…")}</option>
          {field.options.map((option) => (
            <option key={optionValue(option)} value={optionValue(option)}>
              {optionLabel(option, lang)}
            </option>
          ))}
        </select>
      );
      break;
    case "multiselect": {
      const selected = Array.isArray(value) ? (value as string[]) : [];
      return (
        <fieldset className="min-w-0" aria-describedby={described}>
          <legend className="cr-label">{heading}</legend>
          <div className="cr-choices">
            {field.options.map((option) => {
              const optionKey = optionValue(option);
              const checked = selected.includes(optionKey);
              return (
                <label key={optionKey} className="cr-choice">
                  <input
                    type="checkbox"
                    className="sc-check"
                    checked={checked}
                    onChange={() =>
                      onChange(
                        checked
                          ? selected.filter((item) => item !== optionKey)
                          : [...selected, optionKey],
                      )
                    }
                  />
                  {optionLabel(option, lang)}
                </label>
              );
            })}
          </div>
          {error ? (
            <p id={errorId} className="cr-error">
              {error}
            </p>
          ) : null}
        </fieldset>
      );
    }
    default:
      control = (
        <input
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.target.value)}
          maxLength={field.max_length ?? 500}
          aria-required={field.is_required}
          aria-invalid={invalid}
          aria-describedby={described}
          className={careInputClass}
        />
      );
  }

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="cr-label">
        {heading}
      </label>
      {control}
      {error ? (
        <p id={errorId} className="cr-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
